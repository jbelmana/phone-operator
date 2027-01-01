// The actions an agent can ask for, and the decision to allow or refuse each one.
// Everything here is plain data in, plain data out.
import { isFraction, named, shows, unavailable, type Line } from "./screen.ts";

export interface Spot {
  x: number;
  y: number;
}

/**
 * `seen` is a label from the screen the agent was looking at when it decided.
 * Tapping a label already checks that label, and home is the way out of most screens,
 * so those two can go without.
 */
export type Action =
  | { do: "tap-text"; label: string; seen?: string }
  | { do: "tap"; at: Spot; seen: string }
  | { do: "swipe"; from: Spot; to: Spot; seen: string }
  | { do: "type"; text: string; seen: string }
  | { do: "home"; seen?: string };

export type Step =
  | { do: "click"; at: Spot }
  | { do: "drag"; from: Spot; to: Spot }
  | { do: "type"; text: string }
  | { do: "home" };

export type Decision = { ok: true; step: Step } | { ok: false; reason: string; lookAgain: boolean };

const MAX_TEXT = 500;

const refuse = (reason: string, lookAgain = false): Decision => ({ ok: false, reason, lookAgain });
const onScreen = (spot: Spot) => isFraction(spot.x) && isFraction(spot.y);

/** Problems we can see without looking at the phone. */
export function problemWith(action: Action): string | null {
  if (action.seen !== undefined && (action.seen.match(/[\p{L}\p{N}]/gu) ?? []).length < 2) {
    return "--seen needs a label with at least two letters or digits";
  }
  if (action.do === "home") return null;
  if (action.do === "tap-text") return action.label.trim() ? null : "no label given";
  if (action.do === "tap") return onScreen(action.at) ? null : "the spot is outside the screen";
  if (action.do === "swipe") {
    return onScreen(action.from) && onScreen(action.to) ? null : "the swipe leaves the screen";
  }
  if (action.text.length > MAX_TEXT) return `text is over ${MAX_TEXT} characters`;
  // A line break is the Return key, which sends the message in most chat apps.
  // macOS also types the wrong letter for most characters outside this range.
  if (!/^[\x20-\x7e]+$/.test(action.text)) return "only plain keyboard characters, no line breaks";
  return null;
}

/** Given what is on the phone right now, what exactly do we do? */
export function decide(lines: Line[], action: Action): Decision {
  if (lines.length === 0) return refuse("can't read anything on the screen", true);
  const message = unavailable(lines);
  if (message) return refuse(`the phone says "${message}"`);
  if (action.seen !== undefined && !shows(lines, action.seen)) {
    return refuse(`the screen has changed, "${action.seen}" is gone`, true);
  }

  if (action.do === "home") return { ok: true, step: { do: "home" } };
  if (action.do === "tap-text") {
    const found = named(lines, action.label);
    if (found.length === 0) return refuse(`"${action.label}" is not on the screen`, true);
    if (found.length > 1) return refuse(`"${action.label}" is on the screen ${found.length} times`);
    return { ok: true, step: { do: "click", at: { x: found[0]!.x, y: found[0]!.y } } };
  }
  if (action.do === "tap") return { ok: true, step: { do: "click", at: action.at } };
  if (action.do === "swipe") return { ok: true, step: { do: "drag", from: action.from, to: action.to } };
  return { ok: true, step: { do: "type", text: action.text } };
}

/** For the log: what was asked, with typed text reduced to its length. */
export function forLog(action: Action): Record<string, unknown> {
  if (action.do !== "type") return { ...action };
  return { do: "type", characters: action.text.length, seen: action.seen };
}
