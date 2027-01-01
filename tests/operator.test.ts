import { describe, expect, test } from "bun:test";
import type { Action } from "../src/actions.ts";
import { FakePhone } from "../src/fake-phone.ts";
import { act } from "../src/operator.ts";

const actions: Action[] = [
  { do: "tap-text", label: "Notes" },
  { do: "tap", at: { x: 0.2, y: 0.3 }, seen: "Notes" },
  { do: "swipe", from: { x: 0.5, y: 0.8 }, to: { x: 0.5, y: 0.2 }, seen: "Notes" },
  { do: "type", text: "hi", seen: "Notes" },
  { do: "home" },
];

/** Each way things can go wrong, and the reason it should be refused with. */
const trouble: [string, (phone: FakePhone) => void, string][] = [
  ["stopped before it starts", (p) => (p.isStopped = true), "stopped"],
  ["stopped while reading", (p) => (p.afterRead = () => (p.isStopped = true)), "stopped"],
  ["another action running", (p) => (p.held = true), "another action is running"],
  ["window moved while reading", (p) => (p.afterRead = () => (p.place.x += 5)), "the mirror window moved"],
  ["window moved down while reading", (p) => (p.afterRead = () => (p.place.y += 5)), "the mirror window moved"],
  ["window got wider while reading", (p) => (p.afterRead = () => (p.place.width += 5)), "the mirror window moved"],
  ["window got taller while reading", (p) => (p.afterRead = () => (p.place.height += 5)), "the mirror window moved"],
  ["window replaced while reading", (p) => (p.afterRead = () => (p.place.id += 1)), "the mirror window moved"],
  ["another app came to the front", (p) => (p.afterRead = () => (p.place.front = false)), "another app is in front"],
  ["nothing readable", (p) => (p.screen = "blank"), "can't read anything on the screen"],
  ["phone in use", (p) => (p.screen = "inUse"), 'the phone says "iphone in use"'],
];

for (const action of actions) {
  describe(action.do, () => {
    test("works, is logged, and lets go of the phone", async () => {
      const phone = new FakePhone();
      expect(await act(phone, action)).toEqual({ ok: true });
      expect(phone.done).toHaveLength(1);
      expect(phone.focused).toBe(1);
      expect(phone.entries.map((e) => e.result)).toEqual(["starting", "done"]);
      expect(phone.held).toBe(false);
    });

    for (const [name, cause, reason] of trouble) {
      test(`${name}: refused, nothing touched`, async () => {
        const phone = new FakePhone();
        cause(phone);
        const heldByOther = phone.held;
        expect(await act(phone, action)).toEqual({ ok: false, reason });
        expect(phone.done).toEqual([]);
        expect(phone.entries).toHaveLength(1);
        expect(phone.entries[0]).toMatchObject({ result: "refused", reason });
        expect(phone.held).toBe(heldByOther);
      });
    }

    test("nothing happens if the log can't be written", async () => {
      const phone = new FakePhone();
      phone.log = () => {
        throw new Error("disk full");
      };
      await expect(act(phone, action)).rejects.toThrow("disk full");
      expect(phone.done).toEqual([]);
      expect(phone.held).toBe(false);
    });
  });
}

test("the screen changed since the agent looked: refused", async () => {
  for (const action of actions.filter((a) => a.do !== "home")) {
    const phone = new FakePhone("chat");
    expect((await act(phone, action)).ok).toBe(false);
    expect(phone.done).toEqual([]);
  }
});

test("looks once more when a label is missing, then acts on the second look", async () => {
  const phone = new FakePhone("blank");
  phone.afterRead = () => (phone.screen = "home");
  expect(await act(phone, actions[0]!)).toEqual({ ok: true });

  const never = new FakePhone("chat");
  let reads = 0;
  never.afterRead = (n) => (reads = n);
  await act(never, actions[0]!);
  expect(reads).toBe(2);
});

test("taps land where the label is now, in Mac coordinates", async () => {
  const phone = new FakePhone();
  phone.place = { ...phone.place, x: -1280, y: 200 };
  await act(phone, { do: "tap-text", label: "Notes" });
  expect(phone.done).toEqual(["click -1220,380"]);
  expect(phone.screen).toBe("notes");
});

test("the edges of the screen are inside the window", async () => {
  const phone = new FakePhone(); // covers 100 to 399 across and 50 to 649 down
  await act(phone, { do: "swipe", from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, seen: "Notes" });
  expect(phone.done).toEqual(["drag 100,50 to 399,649"]);
});

test("a bad action is refused before the phone is looked at", async () => {
  const phone = new FakePhone();
  const result = await act(phone, { do: "type", text: "send this\n", seen: "Notes" });
  expect(result).toEqual({ ok: false, reason: "only plain keyboard characters, no line breaks" });
  expect(phone.focused).toBe(0);
  expect(phone.done).toEqual([]);
});

test("stopped or busy: the mirror window isn't pulled to the front", async () => {
  for (const field of ["isStopped", "held"] as const) {
    const phone = new FakePhone();
    phone[field] = true;
    await act(phone, { do: "home" });
    expect(phone.focused).toBe(0);
  }
});

test("two actions at once: one goes, one is refused", async () => {
  const phone = new FakePhone();
  const results = await Promise.all([act(phone, actions[0]!), act(phone, actions[0]!)]);
  expect(results.map((r) => r.ok)).toEqual([true, false]);
  expect(phone.done).toHaveLength(1);
});

test("if the tap itself fails, the log says it may have landed", async () => {
  const phone = new FakePhone();
  phone.click = async () => {
    throw new Error("cliclick failed");
  };
  await expect(act(phone, actions[0]!)).rejects.toThrow("cliclick failed");
  expect(phone.entries.map((e) => e.result)).toEqual(["starting", "unknown"]);
  expect(phone.held).toBe(false);
});

test("typed text never reaches the log", async () => {
  const phone = new FakePhone();
  await act(phone, { do: "type", text: "hunter2", seen: "Notes" });
  phone.screen = "chat";
  await act(phone, { do: "type", text: "hunter2", seen: "Notes" });
  expect(phone.entries).toHaveLength(3);
  expect(JSON.stringify(phone.entries)).not.toContain("hunter2");
});
