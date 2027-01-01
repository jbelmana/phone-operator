import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { main, parse } from "../src/cli.ts";
import { FakePhone } from "../src/fake-phone.ts";

let out: string[];
const spies: { mockRestore(): void }[] = [];
beforeEach(() => {
  out = [];
  const keep = (text: unknown) => void out.push(String(text));
  spies.push(spyOn(console, "log").mockImplementation(keep), spyOn(console, "error").mockImplementation(keep));
});
afterEach(() => spies.splice(0).forEach((spy) => spy.mockRestore()));

test("reads every command", () => {
  expect(parse(["tap-text", "All Notes"])).toEqual({ do: "tap-text", label: "All Notes" });
  expect(parse(["tap", "0.9", "0.1", "--seen", "Done"])).toEqual({ do: "tap", at: { x: 0.9, y: 0.1 }, seen: "Done" });
  expect(parse(["swipe", "0.5", "0.8", "0.5", "0.2", "--seen", "Maps"])).toEqual({
    do: "swipe", from: { x: 0.5, y: 0.8 }, to: { x: 0.5, y: 0.2 }, seen: "Maps",
  });
  expect(parse(["type", "--seen", "Notes", "--", "-5 degrees"])).toEqual({ do: "type", text: "-5 degrees", seen: "Notes" });
  expect(parse(["home"])).toEqual({ do: "home" });
  expect(parse(["home", "--seen", "Notes"])).toEqual({ do: "home", seen: "Notes" });
  expect(parse(["tap-text", "Send", "--seen", "Rosa"])).toEqual({ do: "tap-text", label: "Send", seen: "Rosa" });
});

test("anything unclear is an error, and the phone isn't touched", async () => {
  const bad = [
    [], ["launch", "Notes"], ["tap", "0.5", "0.5"], ["tap", "0.5", "--seen", "Notes"], ["tap", "x", "0.5", "--seen", "Notes"],
    ["tap", "", "0.5", "--seen", "Notes"], ["tap-text", "All", "Notes"], ["screen", "--seen", "Maps"],
    ["constructor"],
    ["type", "hi"], ["type", "two", "words", "--seen", "Notes"], ["home", "now"], ["home", "--force"],
  ];
  for (const args of bad) {
    const phone = new FakePhone();
    expect(await main(args, phone)).toBe(2);
    expect(phone.done).toEqual([]);
  }
});

test("a refusal exits with 1, so a chain of commands stops", async () => {
  expect(await main(["tap-text", "Notes"], new FakePhone())).toBe(0);
  expect(await main(["tap-text", "Notes"], new FakePhone("chat"))).toBe(1);
  expect(out).toEqual(["done", 'refused: "Notes" is not on the screen']);
});

test("screen lists the text, and says when the phone is in use", async () => {
  expect(await main(["screen"], new FakePhone())).toBe(0);
  expect(out[0]).toBe('0.200 0.300 "Notes"');
  await main(["screen"], new FakePhone("inUse"));
  expect(out.at(-1)).toContain("every action will be refused");
  await main(["screen"], new FakePhone("blank"));
  expect(out.at(-1)).toBe("(no text on the screen)");
  const stopped = new FakePhone();
  stopped.isStopped = true;
  expect(await main(["screen"], stopped)).toBe(1);
});
