// What the agent runs. Exit code 0: done. 1: refused. 2: something broke.
import { closeSync, openSync } from "node:fs";
import { parseArgs } from "node:util";
import type { Action } from "./actions.ts";
import { macPhone, STOP_FILE } from "./mac.ts";
import { act, type Phone } from "./operator.ts";
import { unavailable } from "./screen.ts";

export const USAGE = `usage:
  bun phone screen                              list the text on the phone and where it is
  bun phone tap-text <label>                    tap the one line that says exactly this
  bun phone tap <x> <y> --seen <label>          tap a spot, from 0 to 1 across the window
  bun phone swipe <x> <y> <x> <y> --seen <label>
  bun phone type <text> --seen <label>
  bun phone home
  bun phone stop                                refuse everything until you delete the STOP file

--seen is a label from the screen you decided on. If it has gone, nothing happens.
tap-text and home take it too, but don't need it. Text that starts with - goes last, after --:
  bun phone type --seen <label> -- "-5 degrees"`;

/** How many values each command takes. */
const COMMANDS = new Map([["screen", 0], ["tap-text", 1], ["tap", 2], ["swipe", 4], ["type", 1], ["home", 0], ["stop", 0]]);

class UsageError extends Error {}

/** Turn the command line into an action, or throw. */
export function parse(args: string[]): Action | "screen" | "stop" {
  const { positionals, seen } = split(args);
  const [command = "", ...rest] = positionals;
  const count = COMMANDS.get(command);
  if (count === undefined) throw new UsageError(command ? `unknown command: ${command}` : "no command given");
  if (rest.length !== count) {
    throw new UsageError(`${command} takes ${count} values, got ${rest.length}. Quote text with spaces.`);
  }

  if (command === "screen" || command === "stop") {
    if (seen !== undefined) throw new UsageError(`${command} doesn't take --seen`);
    return command;
  }
  const optional = seen === undefined ? {} : { seen };
  if (command === "tap-text") return { do: "tap-text", label: rest[0]!, ...optional };
  if (command === "home") return { do: "home", ...optional };

  if (seen === undefined) throw new UsageError(`${command} needs --seen <label>`);
  if (command === "type") return { do: "type", text: rest[0]!, seen };
  const [x, y, toX, toY] = rest.map(number);
  if (command === "tap") return { do: "tap", at: { x: x!, y: y! }, seen };
  return { do: "swipe", from: { x: x!, y: y! }, to: { x: toX!, y: toY! }, seen };
}

function split(args: string[]) {
  try {
    const { positionals, values } = parseArgs({ args, options: { seen: { type: "string" } }, allowPositionals: true });
    return { positionals, seen: values.seen };
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
}

function number(text: string): number {
  const value = text.trim() === "" ? NaN : Number(text);
  if (!Number.isFinite(value)) throw new UsageError(`not a number: "${text}"`);
  return value;
}

async function showScreen(phone: Phone): Promise<number> {
  if (phone.stopped()) {
    console.log("refused: stopped");
    return 1;
  }
  await phone.focus();
  const lines = await phone.read(await phone.window());
  for (const line of lines) console.log(`${line.x.toFixed(3)} ${line.y.toFixed(3)} ${JSON.stringify(line.text)}`);
  if (lines.length === 0) console.log("(no text on the screen)");
  const message = unavailable(lines);
  if (message) console.log(`the phone says "${message}", so every action will be refused`);
  return 0;
}

export async function main(args: string[], phone: Phone = macPhone(), stopFile = STOP_FILE): Promise<number> {
  try {
    const action = parse(args);
    if (action === "stop") {
      closeSync(openSync(stopFile, "a"));
      console.log(`stopped. Delete ${stopFile} to allow actions again.`);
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
