// A pretend phone for the demo and the tests. It has a few screens and remembers what was done to it.
import type { Spot } from "./actions.ts";
import type { Phone, Window } from "./operator.ts";
import type { Line } from "./screen.ts";

export const SCREENS: Record<string, Line[]> = {
  home: [
    { text: "Notes", x: 0.2, y: 0.3 },
    { text: "Messages", x: 0.5, y: 0.3 },
    { text: "Maps", x: 0.8, y: 0.3 },
  ],
  notes: [
    { text: "All Notes", x: 0.3, y: 0.1 },
    { text: "Shopping", x: 0.3, y: 0.3 },
    { text: "New note", x: 0.8, y: 0.95 },
  ],
  note: [
    { text: "Shopping list", x: 0.3, y: 0.1 },
    { text: "Done", x: 0.9, y: 0.1 },
  ],
  chat: [
    { text: "Rosa Lindqvist", x: 0.5, y: 0.1 },
    { text: "are you coming tonight?", x: 0.4, y: 0.6 },
    { text: "Send", x: 0.9, y: 0.95 },
  ],
  inUse: [{ text: "iPhone in Use", x: 0.5, y: 0.5 }],
  blank: [],
};

const LEADS_TO: Record<string, string> = { Notes: "notes", Messages: "chat", Shopping: "note" };

export class FakePhone implements Phone {
  done: string[] = [];
  entries: Record<string, unknown>[] = [];
  held = false;
  focused = 0;
  isStopped = false;
  place: Window = { id: 7, x: 100, y: 50, width: 300, height: 600, front: true };
  /** Called after each read of the screen, so a test can change things behind our back. */
  afterRead: (reads: number) => void = () => {};
  private reads = 0;

  constructor(public screen: string = "home") {}

  stopped() {
    return this.isStopped;
  }
  hold() {
    if (this.held) return null;
    this.held = true;
    return () => void (this.held = false);
  }
  async focus() {
    this.focused++;
  }
  async window() {
    return { ...this.place };
  }
  async read() {
    const lines = SCREENS[this.screen]!;
    this.afterRead(++this.reads);
    return lines;
  }
  async click(at: Spot) {
    this.done.push(`click ${at.x},${at.y}`);
    const hit = SCREENS[this.screen]!.find((line) => {
      const x = this.place.x + line.x * (this.place.width - 1);
      const y = this.place.y + line.y * (this.place.height - 1);
      return Math.abs(x - at.x) <= 1 && Math.abs(y - at.y) <= 1;
    });
    this.screen = (hit && LEADS_TO[hit.text]) ?? this.screen;
  }
  async drag(from: Spot, to: Spot) {
    this.done.push(`drag ${from.x},${from.y} to ${to.x},${to.y}`);
  }
  async type(text: string) {
    this.done.push(`type ${text}`);
  }
  async home() {
    this.done.push("home");
    this.screen = "home";
  }
  log(entry: Record<string, unknown>) {
    this.entries.push(entry);
  }
  async wait() {}
}
