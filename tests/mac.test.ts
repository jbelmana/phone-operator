// The parts of the real phone that can be tested without one.
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendLog, clickArg, helper, holdPort, isStopped, run } from "../src/mac.ts";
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
  const first = await other.stdout.getReader().read();
  expect(new TextDecoder().decode(first.value)).toBe("held\n");
  expect(holdPort(port)).toBeNull();
  other.kill("SIGKILL");
  await other.exited;
  const release = holdPort(port);
  expect(release).not.toBeNull();
  expect(holdPort(port)).toBeNull();
  release!();
});

test("a screen to the left of the main one gets real coordinates, not a move", () => {
  expect(clickArg("c", { x: 120, y: 340 })).toBe("c:120,340");
  expect(clickArg("c", { x: -1220, y: 380 })).toBe("c:=-1220,380");
});

test("the log is added to, and only you can read it", () => {
  const file = join(folder, "log", "actions.jsonl");
  appendLog({ do: "home", result: "starting" }, file);
  appendLog({ do: "home", result: "done" }, file);
  const entries = readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line));
  expect(entries.map((entry) => entry.result)).toEqual(["starting", "done"]);
  expect(statSync(file).mode & 0o077).toBe(0);
});

test("a command that fails or hangs is an error", async () => {
  expect(await run(["echo", "hi"])).toBe("hi\n");
  await expect(run(["sh", "-c", "echo broken >&2; exit 3"])).rejects.toThrow("sh failed (3): broken");
  await expect(run(["sleep", "30"], 100)).rejects.toThrow("sleep failed");
});

describe.skipIf(process.platform !== "darwin")("on a Mac", () => {
  test("reads the labels in a picture of a screen", async () => {
    const lines = parseLines(await helper("read", join(import.meta.dir, "screen.png")));
    const edit = named(lines, "Edit");
    expect(edit).toHaveLength(1);
    expect(edit[0]!.x).toBeCloseTo(0.89, 1);
    expect(edit[0]!.y).toBeCloseTo(0.05, 1);
    for (const label of ["All Notes", "Shopping", "Trip to Lisbon", "New note"]) expect(named(lines, label)).toHaveLength(1);
  }, 120_000);

  test("a picture it can't open and an app that isn't open are errors, not blank screens", async () => {
    await expect(helper("read", join(folder, "missing.png"))).rejects.toThrow("can't open the picture");
    await expect(helper("window", "No Such App")).rejects.toThrow("No Such App isn't open");
  }, 120_000);
});
