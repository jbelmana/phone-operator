# phone-operator

[![tests](https://github.com/jbelmana/phone-operator/actions/workflows/tests.yml/badge.svg)](https://github.com/jbelmana/phone-operator/actions/workflows/tests.yml)

This lets an AI agent work an iPhone through the iPhone Mirroring app on a Mac. The agent reads the screen, picks one action, and runs a command such as `tap-text "Notes"`. Before anything is touched, the program reads the screen again. If the label the agent was going by is gone, the action is refused.

I pulled it out of a private project of mine that works my own iPhone. In June 2026 one of its taps landed in an open chat, because the screen had changed after the AI looked at it. That's why the second look is there. The code here was rewritten so other people can read it. Built with Claude Code.

## On a real phone

<img src="docs/calculator.png" alt="Calculator on the phone showing 12+30 and 42" width="200" align="right">

I ran it on my iPhone once, on 1 January 2027, with Claude Code choosing the commands. It went to the home screen, swiped to the App Library, opened Calculator, did a sum by tapping the keys, typed `12+30`, tapped `=` and went home. A tap meant for the earlier screen was refused.

That run also showed three things the tests had missed:

- The script that sends keys had a bug, so `home` and `type` didn't work at all. It's fixed.
- Taps were logged without the time. Also fixed.
- Two taps on the App Library search box did nothing, though they were reported as done. "done" means the tap was sent, not that the phone did anything with it. That's why the agent reads the screen after every action. I don't know yet why that box ignores them.

Of the refusals, only the missing label has come up on the real thing. The others, and a Mac screen to the left of the main one, haven't been tried there. The tests cover them with a pretend phone.

<br clear="right">

## Run it

You need [Bun](https://bun.sh). The demo runs on a pretend phone and touches nothing:

```
bun install
bun demo
```

It opens a note and types into it, then things start going wrong. Part of what it prints:

```
Type into it
  done: type oat milk

Someone opens a chat by hand. The agent still thinks it is in the note
  refused: the screen has changed, "Shopping list" is gone

The phone is unlocked and in use
  refused: the phone says "iphone in use"

Stop is hit while the agent is reading the screen
  refused: stopped
```

The tests run with `bun run test`. They check which Mac commands would be run without running them. Only the text reader, the lock, the log and the stop file are tested for real, and the text reader only on a Mac.

For a real phone you need a Mac with iPhone Mirroring set up and open, the Xcode command line tools, and [cliclick](https://github.com/BlueM/cliclick). macOS will ask for the Accessibility, Screen Recording and Automation permissions. An agent that can run commands can follow [SKILL.md](SKILL.md). If the agent runs its commands in a sandbox, these have to run outside it.

```
bun phone screen
bun phone tap-text "All Notes"
bun phone tap 0.9 0.05 --seen "All Notes"
bun phone swipe 0.5 0.8 0.5 0.2 --seen "All Notes"
bun phone type "oat milk" --seen "Shopping list"
bun phone home
bun phone stop
```

## How an action is checked

Every action goes through one function, `act` in [operator.ts](src/operator.ts):

1. Is the stop file there? `bun phone stop` creates it, and nothing works until you delete it.
2. Is another action running? An agent can run two commands at once, and the second would be acting on a screen the first is about to change.
3. Read the text in the mirror window. Nothing readable, or a message that the phone is in use or locked, means no.
4. Is the label still there? `--seen` is a label from the screen the agent decided on. For `tap-text` the thing being tapped is checked too, and there has to be exactly one. `home` can go without a label, because it's the way out of most screens. The text reader sometimes misses a small label, so it looks twice before refusing.
5. Is the window still in the same place, and in front? Was stop hit in the meantime?
6. Write to the log, then act. If the log can't be written, nothing happens. Typed text is logged only as a length, but labels are logged as they are.

The rules for steps 3 and 4 are plain functions in [actions.ts](src/actions.ts). [operator.test.ts](tests/operator.test.ts) runs every action against every kind of trouble and checks that the phone wasn't touched.

## What I changed from the private one

- It could press home, open an app, or send a key or a raw tap without checking the screen. Here every action goes through the steps above. `home` still works without a label.
- It opened apps by typing the name into search and pressing Return. If search didn't open, both went into whatever did have the cursor. Here the agent goes home and taps the icon.
- It took a picture of that part of the Mac's screen, so it could read text from a window behind the phone. Once it tapped the app behind. This one captures the mirror window by itself.
- If the text reader failed, the screen looked blank, and a blank screen was allowed. Now it's refused.
- Typed text can't contain a line break, because that's the Return key and in a chat app it sends the message.

## What it does not do

- There is still a gap. Reading the text in the picture takes about half a second on my Mac, and the phone can change between that picture and the tap.
- It checks that a label is there, not that the screen is the right one. "Done" is on a lot of screens, so the agent has to pick a good label.
- It doesn't judge the action. If the agent decides to tap "Delete" and that label is on the screen, it gets tapped.
- It can't stop an agent that goes around it. An agent with a shell can delete the stop file or move the mouse itself. It is only there for mistakes.
- Text on the phone can try to trick the agent. SKILL.md tells it not to listen, and nothing enforces that.
- It looks at the mirror window alone, so it can't see a notification or panel floating over it. That would take the tap.
- Every command that looks at the screen brings the mirror to the front first, even if it is then refused. If you are typing in another app at that moment, the keys go to the phone.
- A screen with no text, such as a full-screen photo, refuses everything, even `home`.
- It only types plain English keyboard characters, and it only knows the "in use" and "unlock" messages in English. A page or chat that happens to contain "iPhone in use" or "unlock your iPhone" is refused too.

## Licence

MIT
