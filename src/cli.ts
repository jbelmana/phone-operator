// What the agent runs. Exit code 0: done. 1: refused. 2: something broke.
import { closeSync, openSync } from "node:fs";
import { parseArgs } from "node:util";
import type { Action } from "./actions.ts";
import { mac, STOP_FILE } from "./mac.ts";
import { act, type Phone } from "./operator.ts";
import { inUse } from "./screen.ts";

export const USAGE = `usage:
  bun phone screen                              list the text on the phone and where it is
  bun phone tap-text <label>                    tap the one line that says exactly this
  bun phone tap <x> <y> --seen <label>          tap a spot, from 0 to 1 across the window
  bun phone swipe <x> <y> <x> <y> --seen <label>
  bun phone type <text> --seen <label>
  bun phone home
  bun phone stop                                refuse everything until you delete the STOP file

--seen is a label from the screen you decided on. If it has gone, nothing happens.`;

class UsageError extends Error {}

/** Turn the command line into an action, or throw. */
export function parse(args: string[]): Action | "screen" | "stop" {
  let parsed;
  try {
    parsed = parseArgs({ args, options: { seen: { type: "string" } }, allowPositionals: true });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
  const [command, ...rest] = parsed.positionals;
  const { seen } = parsed.values;
  const expect = (count: number) => {
    if (rest.length !== count) throw new UsageError(`${command} takes ${count} values, got ${rest.length}. Quote text with spaces.`);
  };
  const needSeen = () => {
    if (seen === undefined) throw new UsageError(`${command} needs --seen <label>`);
    return seen;
  };
  const number = (index: number) => {
    const value = rest[index]!.trim() === "" ? NaN : Number(rest[index]);
    if (!Number.isFinite(value)) throw new UsageError(`not a number: "${rest[index]}"`);
    return value;
  };
  const spot = (index: number) => ({ x: number(index), y: number(index + 1) });

  if (command === "tap") return expect(2), { do: "tap", at: spot(0), seen: needSeen() };
  if (command === "swipe") return expect(4), { do: "swipe", from: spot(0), to: spot(2), seen: needSeen() };
  if (command === "type") return expect(1), { do: "type", text: rest[0]!, seen: needSeen() };
  if (seen !== undefined) throw new UsageError(`${command} doesn't take --seen`);
  if (command === "tap-text") return expect(1), { do: "tap-text", label: rest[0]! };
  if (command === "home" || command === "screen" || command === "stop") {
    expect(0);
    return command === "home" ? { do: "home" } : command;
  }
  throw new UsageError(command ? `unknown command: ${command}` : "no command given");
}

async function showScreen(phone: Phone): Promise<number> {
  if (phone.stopped()) return console.log("refused: stopped"), 1;
  await phone.focus();
  const lines = await phone.read(await phone.window());
  for (const line of lines) console.log(`${line.x.toFixed(3)} ${line.y.toFixed(3)} ${JSON.stringify(line.text)}`);
  const busy = inUse(lines);
  if (busy) console.log(`the phone says "${busy}", so every action will be refused`);
  return 0;
}

export async function main(args: string[], phone: Phone = mac): Promise<number> {
  try {
    const action = parse(args);
    if (action === "stop") {
      closeSync(openSync(STOP_FILE, "a"));
      console.log(`stopped. Delete ${STOP_FILE} to allow actions again.`);
      return 0;
    }
    if (action === "screen") return await showScreen(phone);
    const result = await act(phone, action);
    console.log(result.ok ? "done" : `refused: ${result.reason}`);
    return result.ok ? 0 : 1;
  } catch (error) {
    console.error(error instanceof UsageError ? `${error.message}\n\n${USAGE}` : String(error));
    return 2;
  }
}

if (import.meta.main) process.exit(await main(Bun.argv.slice(2)));
