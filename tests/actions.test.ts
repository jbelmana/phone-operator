import { describe as group, expect, test } from "bun:test";
import { decide, describe, problemWith, type Action } from "../src/actions.ts";
import { SCREENS } from "../src/fake-phone.ts";
import { inUse, named, parseLines, shows } from "../src/screen.ts";

const line = (text: string, x = 0.5, y = 0.5) => ({ text, x, y });
const middle = { x: 0.5, y: 0.5 };

group("reading the screen", () => {
  test("a broken answer throws instead of looking like a blank screen", () => {
    for (const bad of ["", "null", "{}", '[{"text":"Hi"}]', '[{"text":"Hi","x":2,"y":0}]', '[{"text":1,"x":0,"y":0}]', "[null]"]) {
      expect(() => parseLines(bad)).toThrow();
    }
    expect(parseLines('[{"text":"Hi","x":0.1,"y":0.2}]')).toEqual([line("Hi", 0.1, 0.2)]);
  });

  test("labels match whole words, whatever the capitals or spacing", () => {
    expect(shows([line("All  NOTES (12)")], "all notes")).toBe(true);
    expect(shows([line("Abandoned")], "Done")).toBe(false);
    expect(shows([line("Notes")], "Note")).toBe(false);
    expect(shows([line("Señora")], "Se")).toBe(false);
    expect(shows([line("What?")], "What.")).toBe(false);
  });

  test("a tap label has to be the whole line", () => {
    expect(named([line("Edit Done"), line("done")], "Done")).toEqual([line("done")]);
  });

  test("knows when the phone is in use", () => {
    expect(inUse([line("Your iPhone in Use right now")])).toBe("iphone in use");
    expect(inUse([line("iPhone Camera in Use")])).toBe("camera in use");
    expect(inUse([line("Connect")])).toBe("connect");
    expect(inUse([line("Connect with friends")])).toBeNull();
  });
});

group("deciding", () => {
  const all: Action[] = [
    { do: "tap-text", label: "Notes" },
    { do: "tap", at: middle, seen: "Notes" },
    { do: "swipe", from: middle, to: { x: 0.5, y: 0.1 }, seen: "Notes" },
    { do: "type", text: "hi", seen: "Notes" },
    { do: "home" },
  ];

  for (const action of all) {
    test(`${action.do}: allowed on the right screen, refused on a blank one or one in use`, () => {
      expect(decide(SCREENS.home!, action).ok).toBe(true);
      expect(decide([], action).ok).toBe(false);
      expect(decide([...SCREENS.home!, line("iPhone in Use")], action).ok).toBe(false);
    });
    if (action.do !== "home") {
      test(`${action.do}: refused once the label has gone`, () => {
        expect(decide(SCREENS.chat!, action)).toMatchObject({ ok: false, lookAgain: true });
      });
    }
  }

  test("two lines with the same label are refused, not guessed between", () => {
    expect(decide([line("Edit", 0.1), line("Edit", 0.9)], { do: "tap-text", label: "Edit" })).toMatchObject({
      ok: false,
      reason: '"Edit" is on the screen 2 times',
    });
  });
});

group("problems we can see up front", () => {
  const type = (text: string): Action => ({ do: "type", text, seen: "Notes" });

  test("text can't press Return or hold characters the Mac would mistype", () => {
    for (const text of ["send\n", "send\r", "tab\t", "\u001b", "caf\u00e9", "\u{1F600}", "", "a".repeat(501)]) {
      expect(problemWith(type(text))).toBeString();
    }
    expect(problemWith(type('say "hi" \\ & return'))).toBeNull();
  });

  test("spots stay on the screen", () => {
    for (const at of [{ x: 1.01, y: 0 }, { x: 0, y: -0.1 }, { x: NaN, y: 0 }]) {
      expect(problemWith({ do: "tap", at, seen: "Notes" })).toBeString();
      expect(problemWith({ do: "swipe", from: middle, to: at, seen: "Notes" })).toBeString();
    }
  });

  test("a label too short to mean anything is refused", () => {
    for (const seen of ["", " ", ".", "a", "..."]) expect(problemWith({ do: "tap", at: middle, seen })).toBeString();
    expect(problemWith({ do: "tap-text", label: " " })).toBeString();
  });
});

test("the log gets the length of typed text, never the text", () => {
  const entry = describe({ do: "type", text: "my secret", seen: "Notes" });
  expect(entry).toEqual({ do: "type", characters: 9, seen: "Notes" });
});
