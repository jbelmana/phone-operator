// The one path to the phone. Every action goes through `act`.
import { decide, forLog, problemWith, type Action, type Spot, type Step } from "./actions.ts";
import type { Line } from "./screen.ts";

/** The mirror window on the Mac. `front` means keys typed now would go to it. */
export interface Window {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  front: boolean;
}

export interface Phone {
  stopped(): boolean;
  /** Take the phone for one action. Null if another action has it. */
  hold(): (() => void) | null;
  /** Bring the mirror window to the front. */
  focus(): Promise<void>;
  window(): Promise<Window>;
  read(window: Window): Promise<Line[]>;
  click(at: Spot): Promise<void>;
  drag(from: Spot, to: Spot): Promise<void>;
  type(text: string): Promise<void>;
  home(): Promise<void>;
  log(entry: Record<string, unknown>): void;
  wait(ms: number): Promise<void>;
}

export type Result = { ok: true } | { ok: false; reason: string };

const LOOKS = 2; // the text reader sometimes misses a small label once
const BETWEEN_LOOKS_MS = 300;
const SETTLE_MS = 600; // let the screen finish moving before anyone reads it again

export async function act(phone: Phone, action: Action): Promise<Result> {
  const asked = forLog(action);
  const refuse = (reason: string): Result => {
    phone.log({ ...asked, result: "refused", reason });
    return { ok: false, reason };
  };

  const problem = problemWith(action);
  if (problem) return refuse(problem);
  if (phone.stopped()) return refuse("stopped");
  const release = phone.hold();
  if (!release) return refuse("another action is running");

  try {
    await phone.focus();
    for (let look = 1; ; look++) {
      const window = await phone.window();
      const decision = decide(await phone.read(window), action);
      if (!decision.ok) {
        if (!decision.lookAgain || look === LOOKS) return refuse(decision.reason);
        await phone.wait(BETWEEN_LOOKS_MS);
        continue;
      }
      // Reading takes a moment, so check again that nothing moved and nobody hit stop.
      const now = await phone.window();
      if (!sameWindow(window, now)) return refuse("the mirror window moved");
      if (!now.front) return refuse("another app is in front");
      if (phone.stopped()) return refuse("stopped");

      phone.log({ ...asked, result: "starting" }); // if this can't be written, nothing happens
      try {
        await perform(phone, decision.step, now);
      } catch (error) {
        phone.log({ ...asked, result: "unknown", reason: String(error).slice(0, 300) });
        throw error;
      }
      phone.log({ ...asked, result: "done" });
      await phone.wait(SETTLE_MS);
      return { ok: true };
    }
  } finally {
    release();
  }
}

function perform(phone: Phone, step: Step, window: Window): Promise<void> {
  const place = (spot: Spot): Spot => ({
    x: Math.round(window.x + spot.x * (window.width - 1)), // 1 is the last pixel, not the one after it
    y: Math.round(window.y + spot.y * (window.height - 1)),
  });
  if (step.do === "click") return phone.click(place(step.at));
  if (step.do === "drag") return phone.drag(place(step.from), place(step.to));
  if (step.do === "type") return phone.type(step.text);
  return phone.home();
}

function sameWindow(a: Window, b: Window): boolean {
  return a.id === b.id && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}
