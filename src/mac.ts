// The real phone, through the iPhone Mirroring app on a Mac.
import { appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Spot } from "./actions.ts";
import type { Phone, Window } from "./operator.ts";
import { parseLines, type Line } from "./screen.ts";

const ROOT = join(import.meta.dir, "..");
export const STOP_FILE = join(ROOT, "STOP");
const LOG_FILE = join(ROOT, "log", "actions.jsonl");
const HELPER_SOURCE = join(ROOT, "scripts", "mirror.swift");
const HELPER = join(ROOT, ".cache", "mirror");
const KEYS = join(ROOT, "scripts", "keys.applescript");
const APP = "iPhone Mirroring";
const PORT = 47631;

/** Run a command and insist that it worked. */
export async function run(command: string[], timeout = 20_000): Promise<string> {
  const child = Bun.spawn(command, { stdout: "pipe", stderr: "pipe", timeout, killSignal: "SIGKILL" });
  const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  const code = await child.exited;
  if (code !== 0) throw new Error(`${command[0]} failed (${code}): ${(err || out).trim().slice(0, 300)}`);
  return out;
}

/** True unless we are sure the stop file isn't there. */
export function isStopped(file = STOP_FILE): boolean {
  try {
    lstatSync(file);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ENOENT";
  }
}

/** A lock that macOS drops by itself if we crash: only one process can listen on a port. */
export function holdPort(port = PORT): (() => void) | null {
  try {
    const server = Bun.listen({ hostname: "127.0.0.1", port, socket: { data() {} } });
    return () => server.stop(true);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EADDRINUSE") return null;
    throw error;
  }
}

/** cliclick reads a bare minus sign as "move by", so a screen left of the main one needs "=". */
export function clickArg(command: string, at: Spot): string {
  const number = (n: number) => (n < 0 ? `=${n}` : `${n}`);
  return `${command}:${number(at.x)},${number(at.y)}`;
}

export function appendLog(entry: Record<string, unknown>, file = LOG_FILE): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n", { mode: 0o600 });
}

/** The Swift helper, compiled on first use and again when its source changes. */
export async function helper(...args: string[]): Promise<string> {
  if (!existsSync(HELPER) || statSync(HELPER_SOURCE).mtimeMs > statSync(HELPER).mtimeMs) {
    mkdirSync(dirname(HELPER), { recursive: true });
    await run(["xcrun", "swiftc", "-O", HELPER_SOURCE, "-o", HELPER], 120_000);
  }
  return run([HELPER, ...args]);
}

/** Read the text in one window. Only that window is captured, not what is behind or over it. */
export async function readWindow(id: number): Promise<Line[]> {
  const folder = mkdtempSync(join(tmpdir(), "phone-operator-"));
  try {
    const picture = join(folder, "screen.png");
    await run(["screencapture", "-x", "-o", `-l${id}`, picture]);
    return parseLines(await helper("read", picture));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

export async function findWindow(app = APP): Promise<Window> {
  return JSON.parse(await helper("window", app)) as Window;
}

export const mac: Phone = {
  stopped: () => isStopped(),
  hold: () => holdPort(),
  async focus() {
    await findWindow(); // fails here if the app isn't open, instead of opening it
    await run(["osascript", "-e", `tell application "${APP}" to activate`]);
    await Bun.sleep(400);
  },
  window: () => findWindow(),
  read: (window) => readWindow(window.id),
  click: async (at) => void (await run(["cliclick", clickArg("c", at)])),
  drag: async (from, to) => void (await run(["cliclick", clickArg("dd", from), "w:40", clickArg("du", to)])),
  type: async (text) => void (await run(["osascript", KEYS, APP, "type", text])),
  home: async () => void (await run(["osascript", KEYS, APP, "home"])),
  log: (entry) => appendLog(entry),
  wait: (ms) => Bun.sleep(ms),
};
