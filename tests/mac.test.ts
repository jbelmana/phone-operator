// The parts of the real phone that can be tested without one.
import { afterAll, describe, expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { appendLog, clickArg, helper, holdPort, isStopped, macPhone, parseWindow, runCommand as run } from "../src/mac.ts";
import { main } from "../src/cli.ts";
import { act } from "../src/operator.ts";
import { named, parseLines } from "../src/screen.ts";

const folder = mkdtempSync(join(tmpdir(), "phone-operator-test-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

test("stopped unless we are sure the file isn't there", () => {
  expect(isStopped(join(folder, "STOP"))).toBe(false);
  writeFileSync(join(folder, "STOP"), "");
  expect(isStopped(join(folder, "STOP"))).toBe(true);
  symlinkSync(join(folder, "nowhere"), join(folder, "broken-link"));
  expect(isStopped(join(folder, "broken-link"))).toBe(true);
  expect(isStopped(join(folder, "STOP", "inside-a-file"))).toBe(true);
});

test("only one process can hold the phone, and a crash lets go of it", async () => {
  const port = 47632;
  const code = `import { holdPort } from ${JSON.stringify(join(import.meta.dir, "../src/mac.ts"))};
    console.log(holdPort(${port}) ? "held" : "busy"); await Bun.sleep(60_000);`;
  const other = Bun.spawn(["bun", "-e", code], { stdout: "pipe" });
  try {
    const first = await other.stdout.getReader().read();
    expect(new TextDecoder().decode(first.value)).toBe("held\n");
    expect(holdPort(port)).toBeNull();
  } finally {
    other.kill("SIGKILL");
    await other.exited;
  }
  const release = holdPort(port);
  expect(release).not.toBeNull();
  expect(holdPort(port)).toBeNull();
  release!();
  const again = holdPort(port);
  expect(again).not.toBeNull();
  again!();
});

describe("the commands the real phone would run", () => {
  const keys = join(import.meta.dir, "../scripts/keys.applescript");

  /** The mirror window is open and shows "Notes". Commands are kept instead of run. */
  function pretendMac(window: object | null = { id: 42, x: 10, y: 20, width: 101, height: 201, front: true }) {
    const commands: string[][] = [];
    const run = async (command: string[]) => {
      commands.push(command);
      if (command[1] === "window" && !window) throw new Error("iPhone Mirroring isn't open");
      if (command[1] === "window") return JSON.stringify(window);
      return command[1] === "read" ? '[{"text":"Notes","x":0.5,"y":0.5}]' : "";
    };
    const own = mkdtempSync(join(folder, "mac-"));
    const files = { stopFile: join(own, "STOP"), logFile: join(own, "log.jsonl") };
    return { phone: macPhone({ run, port: 47633, ...files }), commands, ...files };
  }

  test("each action, after the app is brought to the front and its own window is read", async () => {
    const spot = { x: 0.5, y: 0.5 };
    const cases = [
      [{ do: "tap-text", label: "Notes" }, ["cliclick", "c:60,120"]],
      [{ do: "swipe", from: spot, to: { x: 0.5, y: 0 }, seen: "Notes" }, ["cliclick", "dd:60,120", "w:40", "du:60,20"]],
      [{ do: "type", text: 'say "hi" & return', seen: "Notes" }, ["osascript", keys, "iPhone Mirroring", "type", 'say "hi" & return']],
      [{ do: "home" }, ["osascript", keys, "iPhone Mirroring", "home"]],
    ] as const;
    for (const [action, last] of cases) {
      const { phone, commands, logFile } = pretendMac();
      expect(await act(phone, action)).toEqual({ ok: true });
      expect(commands.at(-1)).toEqual([...last]);
      const activate = commands.findIndex(([, flag]) => flag === "-e");
      expect(commands[activate]).toEqual(["osascript", "-e", 'tell application "iPhone Mirroring" to activate']);
      const captures = commands.filter(([program]) => program === "screencapture");
      const picture = captures[0]!.at(-1)!;
      expect(captures).toEqual([["screencapture", "-x", "-o", "-l42", picture]]);
      expect(commands.indexOf(captures[0]!)).toBeGreaterThan(activate);
      expect(existsSync(dirname(picture))).toBe(false); // no pictures of the phone left behind
      expect(readFileSync(logFile, "utf8").trim().split("\n")).toHaveLength(2);
    }
  }, 20_000);

  test("a window on a screen to the left", async () => {
    const { phone, commands } = pretendMac({ id: 42, x: -1280, y: 20, width: 101, height: 201, front: true });
    await act(phone, { do: "swipe", from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, seen: "Notes" });
    expect(commands.at(-1)).toEqual(["cliclick", "dd:=-1280,20", "w:40", "du:=-1180,220"]);
    await act(phone, { do: "tap-text", label: "Notes" });
    expect(commands.at(-1)).toEqual(["cliclick", "c:=-1230,120"]);
  });

  test("the app isn't open: nothing else is run, so it isn't opened either", async () => {
    const { phone, commands } = pretendMac(null);
    await expect(act(phone, { do: "home" })).rejects.toThrow("isn't open");
    expect(commands.filter(([, what]) => what !== "window" && what !== "swiftc")).toEqual([]);
  });

  test("the stop command makes the file that stops it", async () => {
    const { phone, commands, stopFile } = pretendMac();
    const quiet = spyOn(console, "log").mockImplementation(() => {});
    expect(await main(["stop"], phone, stopFile)).toBe(0);
    quiet.mockRestore();
    expect(await act(phone, { do: "home" })).toEqual({ ok: false, reason: "stopped" });
    expect(commands).toEqual([]);
  });

  test("another process has the phone", async () => {
    const { phone, commands } = pretendMac();
    const release = holdPort(47633)!;
    expect(await act(phone, { do: "home" })).toEqual({ ok: false, reason: "another action is running" });
    release();
    expect(commands).toEqual([]);
  });

  test("a window answer with a number missing is an error", () => {
    expect(() => parseWindow('{"id":1,"x":0,"y":0,"width":300,"front":true}')).toThrow();
    expect(parseWindow('{"id":1,"x":0,"y":0,"width":3,"height":6}').front).toBe(false);
  });
});

test("a screen to the left of the main one gets real coordinates, not a move", () => {
  expect(clickArg("c", { x: 120, y: 340 })).toBe("c:120,340");
  expect(clickArg("c", { x: -1220, y: 380 })).toBe("c:=-1220,380");
});

test("the log is added to, and only you can read it", () => {
  const file = join(folder, "log", "actions.jsonl");
  appendLog({ do: "tap", at: { x: 0.5, y: 0.5 }, result: "starting" }, file);
  appendLog({ do: "home", result: "done" }, file);
  const entries = readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line));
  expect(entries.map((entry) => entry.result)).toEqual(["starting", "done"]);
  expect(entries[0].at).toEqual({ x: 0.5, y: 0.5 });
  for (const entry of entries) expect(Date.parse(entry.time)).toBeGreaterThan(0);
  expect(statSync(file).mode & 0o077).toBe(0);
});

test("a command that fails or hangs is an error", async () => {
  expect(await run(["echo", "hi"])).toBe("hi\n");
  await expect(run(["sh", "-c", "echo broken >&2; exit 3"])).rejects.toThrow("sh failed (3): broken");
  await expect(run(["sleep", "30"], 100)).rejects.toThrow("sleep failed");
});

describe.skipIf(process.platform !== "darwin")("on a Mac", () => {
  test("reads the labels in a picture of a screen", async () => {
    const lines = parseLines(await helper(["read", join(import.meta.dir, "screen.png")]));
    const edit = named(lines, "Edit");
    expect(edit).toHaveLength(1);
    expect(edit[0]!.x).toBeCloseTo(0.89, 1);
    expect(edit[0]!.y).toBeCloseTo(0.05, 1);
    for (const label of ["All Notes", "Shopping", "Trip to Lisbon", "New note"]) expect(named(lines, label)).toHaveLength(1);
  }, 120_000);

  test("a picture it can't open and an app that isn't open are errors, not blank screens", async () => {
    await expect(helper(["read", join(folder, "missing.png")])).rejects.toThrow("can't open the picture");
    await expect(helper(["window", "No Such App"])).rejects.toThrow("No Such App isn't open");
  }, 120_000);
});
