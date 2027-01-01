// What the text reader saw, and the questions we ask about it. No device needed.

/** One line of text on the phone. x and y are its centre, from 0 to 1 across the window. */
export interface Line {
  text: string;
  x: number;
  y: number;
}

/** Screens the mirror shows when the phone can't be worked from the Mac. */
const IN_USE = ["iphone in use", "camera in use"];
const IN_USE_WHOLE_LINE = ["connect"];

const clean = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

/** Throws on anything that isn't a list of lines, so a broken reader can't pass as a blank screen. */
export function parseLines(json: string): Line[] {
  const data: unknown = JSON.parse(json);
  if (!Array.isArray(data)) throw new Error("the text reader didn't return a list");
  return data.map((item) => {
    const { text, x, y } = (item ?? {}) as Partial<Line>;
    if (typeof text !== "string" || !isFraction(x) || !isFraction(y)) {
      throw new Error("the text reader returned a line without text or a position");
    }
    return { text, x, y };
  });
}

export function isFraction(n: unknown): n is number {
  return typeof n === "number" && n >= 0 && n <= 1;
}

/** The "in use" message on screen, if there is one. */
export function inUse(lines: Line[]): string | null {
  const seen = lines.map((line) => clean(line.text));
  return (
    IN_USE.find((phrase) => seen.some((text) => text.includes(phrase))) ??
    IN_USE_WHOLE_LINE.find((phrase) => seen.includes(phrase)) ??
    null
  );
}

/** Is this label on screen as whole words? "Note" is not found in "Notes". */
export function shows(lines: Line[], label: string): boolean {
  const escaped = clean(label).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const whole = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "u");
  return lines.some((line) => whole.test(clean(line.text)));
}

/** Lines that are exactly this label. A tap needs there to be one. */
export function named(lines: Line[], label: string): Line[] {
  return lines.filter((line) => clean(line.text) === clean(label));
}
