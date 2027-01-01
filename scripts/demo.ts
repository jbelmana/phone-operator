// A short run on a pretend phone. It touches nothing on your Mac.
import type { Action } from "../src/actions.ts";
import { FakePhone } from "../src/fake-phone.ts";
import { act } from "../src/operator.ts";

const phone = new FakePhone("home");

async function attempt(what: string, action: Action) {
  const before = phone.done.length;
  const result = await act(phone, action);
  console.log(`${what}\n  ${result.ok ? `done: ${phone.done[before]}` : `refused: ${result.reason}`}\n`);
}

console.log("PRETEND PHONE. Nothing real is touched.\n");
await attempt("Open Notes", { do: "tap-text", label: "Notes" });
await attempt("Open the shopping note", { do: "tap-text", label: "Shopping" });
await attempt("Type into it", { do: "type", text: "oat milk", seen: "Shopping list" });

phone.screen = "chat";
await attempt("Someone opens a chat by hand. The agent still thinks it is in the note", {
  do: "type",
  text: "eggs",
  seen: "Shopping list",
});
await attempt("It tries to tap Done from the old screen", { do: "tap", at: { x: 0.9, y: 0.95 }, seen: "Done" });

phone.screen = "inUse";
await attempt("The phone is unlocked and in use", { do: "home" });

phone.screen = "home";
phone.afterRead = () => void (phone.isStopped = true);
await attempt("Stop is hit while the agent is reading the screen", { do: "tap-text", label: "Maps" });
