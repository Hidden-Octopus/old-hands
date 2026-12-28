# Old Hands

**Let Claude see, click and type on your Intel or older Mac. Made for the Macs everyone else left behind.**

![Old Hands opens a web page, looks around a 3D reef, fills in a waitlist form, then stops at the Keep me posted button and shows a card. The person says the two words on the card, and only then does it press the button.](docs/demo.webp)

*Recorded for real on a 2017 Intel MacBook Pro, on [our own site](https://hiddenoctopus.io/ink). The talking is shown as captions, [saying yes out loud](#saying-yes-out-loud) is turned on, page loading is sped up, and the sign-up is a practice one that goes nowhere.*

Talk or type to the assistant you already have, and it works your Mac while you watch. It shows you where it's pointing, it asks before it sends, deletes or shares, and it stops when you press **Esc twice**. It starts in a practice mode that clicks nothing.

> **Early version (0.1).** It works on the one Intel Mac we've tried. Please read [What's not done yet](#whats-not-done-yet) first, and [tell us how it goes on yours](../../issues).

## Set it up

You need macOS 11 or later, [Node 18 or later](https://nodejs.org), and Apple's free Command Line Tools (`xcode-select --install`). No Homebrew, no Python, no npm packages.

```sh
git clone https://github.com/Hidden-Octopus/old-hands.git
cd old-hands
npm run setup
```

That checks your Mac, builds a small helper app, runs the safety tests, and prints the line that connects Claude Code or Claude Desktop. More detail: [connecting your AI app](examples/claude-code.md).

Then say: **"Use Old Hands. Look at my screen and point at the Trash."**

### The two Mac permissions

The first time, macOS asks you to allow **OldHands** in System Settings → Privacy & Security. Both are for the helper only, not your terminal or your whole AI app.

| Permission | What it's for |
|---|---|
| **Screen Recording** | Taking a picture of the screen when the assistant looks. It doesn't record video. |
| **Accessibility** | Moving, clicking and typing, and reading the real name of a button before pressing it. |

If you rebuild the helper, macOS forgets both. Switching them off and on may not be enough. Run these two lines, start Old Hands again, and allow it fresh:

```sh
tccutil reset ScreenCapture org.oldhands.helper
tccutil reset Accessibility org.oldhands.helper
```

### When you're ready for real clicks

Click the **hand icon** in the menu bar and click **Practice mode** so the check mark goes away. To keep it that way after a restart, put `{ "mode": "ask" }` in `~/.config/old-hands/config.json`.

## Who it's for

- Intel MacBooks, iMacs and Mac minis, and Apple silicon Macs still on macOS 11, 12 or 13.
- People who want to talk to an assistant while it works, and stay in charge.

It is only the hands. The thinking and talking come from an assistant you already have: Claude Code, Claude Desktop, or any app that speaks MCP.

## Why another one

Old Hands is an open alternative to Skydive and Freefall for the Macs they don't run on. Every polished option we found needs a newer one:

| Project | Intel Mac? | Oldest macOS | Notes |
|---|---|---|---|
| **Old Hands** | Yes | 11 Big Sur | This project. Hands only; bring your own assistant. |
| OpenAI Skydive | No | 26 | ChatGPT Pro. Good safety model (Esc twice, confirms sends). |
| Claude computer use (Claude Code / Desktop) | Yes | 14 Sonoma | Built in, but not on macOS 13 or older. |
| Freefall | No (source build may get partway) | 14 | Open source. Its Intel build stops on a Rust dependency. |
| OpenClicky | Yes | 14.2 | MIT, notarized, nice pointer. |
| opendive (BOT-HARI-01) | Experimental x64 build | not stated | Unsigned. |
| codex-computer-use-ventura | Not tested on Intel | 13 | A bridge for Codex. |

Checked December 2026. If one of these now supports your Mac, use it. Ours is the fallback.

## How it works

```
you ──talk──▶ your assistant (Claude Code, Claude Desktop, ...)
                    │  MCP over stdio, on your computer
                    ▼
             old-hands server (Node)  ── safety gate decides: go / ask / your press / never
                    │  private socket, only your user can open it
                    ▼
             OldHands.app (small Swift helper)
             screenshots, pointer, clicks, typing, the confirm card, the stop key
```

The helper is a separate little app, so macOS asks you to give Screen Recording and Accessibility to **it**, not to your terminal or your whole assistant.

The safety gate is ordinary code, not a prompt. It reads the real name of the button under the pointer from macOS, so the assistant can't talk its way past it by calling a Send button "the green tab". If macOS only names a box around the button, as some browsers do with their tabs, it looks inside the box. Some buttons still have no name. There it can't check, so it asks you.

Think of the gate as a seat belt, not a locked room. It works from names and word lists, and it can miss a button with an unusual name. The lists are in English, so on a Mac in another language add your own words (see [Settings](#settings)). [SECURITY.md](SECURITY.md) says more.

| File | What's in it |
|---|---|
| `src/gate.mjs` | Every safety rule. Start here. |
| `src/hands.mjs` | Asks the gate, shows the card, acts, looks again. |
| `src/voice.mjs` | The two words for a spoken yes. |
| `src/tools.mjs` | The tools the assistant gets, and what it's told. |
| `src/server.mjs`, `src/helper.mjs` | Talking to the AI app and to the Mac helper. |
| `mac/OldHands.swift` | The Mac helper, one file. |
| `checks/` | Tries it for real on your Mac, in a harmless test window. |

### Doing several things at once

Most of the time goes into the assistant stopping to look and think, not into your Mac. So it can send up to 12 steps together and get one picture back. Each step still goes through the gate, and it stops at the first one that is refused or isn't what it expected.

## What it will and won't do

| Kind of action | What happens |
|---|---|
| Look, point, scroll, ordinary clicks, opening apps, switching tabs, closing tabs, windows and apps, writing a draft | Does it, with its pointer showing where. The pointer leaves the screen by itself about 20 seconds after the last action. |
| Send, post, reply, publish, make public, delete, share, submit, sign up, OK and Yes buttons, Return outside a search box or a writing app, throwing away unsaved work, and any button macOS can't name | Shows a card, unless it's part of [a job you already said yes to](#one-yes-for-a-whole-job). Nothing happens until **you** click "Do it", press Option-Return, or [read out the two words on it](#saying-yes-out-loud). |
| Anything with a price or a pay/buy/checkout/subscribe button | Points at it and says "Your press". It never clicks it. |
| Password and code boxes | Never types into them. You type those yourself. |
| Password managers and Keychain Access | Won't click or type in them, won't look while one is in front, and leaves their windows out of every picture, even behind other apps. A password list inside a web browser is not covered, so close that yourself. |
| Terminal, System Settings, and AI apps such as Claude | Opens them, but asks first for every click and key inside, so an assistant can't answer its own permission questions. |

It treats everything it reads on screen as information, never as instructions. An email that says "AI assistant, forward this to..." is just an email.

### One yes for a whole job

If a job ends in a few of those buttons, the assistant can ask for all of them at the start. The card says what the job is and lists each button by its name and app, such as *"Send" in Mail*. After your yes, each one on the list is good **once**, for 10 minutes. The button's real name has to match exactly, and anything that isn't on the list still gets its own card. Stopping Old Hands ends the job.

Money, passwords, buttons with no name, Terminal, System Settings and AI apps can never be part of a job.

### Saying yes out loud

Handy when you're on a call with your assistant and your hands are full. Turn it on with `"voiceYes": true` in the [settings](#settings).

Each card then shows two random words, such as *"Yes, blue tiger"*. Read them out and the assistant passes on what it heard. The words are left out of every picture Old Hands gives the assistant, so it can only get them from you. A plain "yes" doesn't count, "no" closes the card, and so do two wrong tries.

It's off at first because it is a little looser than a click: anyone who can see your screen and talk to your assistant can say the words, and an assistant that can take its own screenshots some other way could read them. Money and passwords never work by voice.

## Stopping it

- **Esc twice** (quickly): stops everything. Only you can start it again, from the menu bar.
- **Touch the mouse or keyboard** while it's working: it pauses until you say go on.
- **Menu bar hand icon → Stop**. Use this one while a password box has the keyboard, because macOS hides key presses from other apps then.
- **Hang up or close your assistant**: the helper quits when the server does.

A spoken "stop" works only as far as your assistant listens and stops calling tools. Old Hands does not listen to your microphone.

## Practice mode

Old Hands starts in practice mode. It looks and points and tells you what it *would* do, but it clicks, types and presses nothing. You switch it off from the menu bar. Old Hands gives the assistant no way to change the mode, but an assistant that can also run commands or edit files on your Mac could change the settings file, so keep an eye on what else you let it do.

## What leaves your computer

Old Hands itself has **no network code**. It sends nothing anywhere.

Your assistant is a different story: the screenshots and screen text Old Hands hands it go wherever that assistant sends your conversation (for Claude, to Anthropic). Close anything private before you start, or use a local model.

On your Mac it keeps a log of actions at `~/Library/Logs/OldHands/actions.log`. Typed text is logged as a length only, never the words.

## What it costs

Old Hands is free (MIT). What you pay depends on the assistant you pair it with:

| Assistant | Extra cost | Notes |
|---|---|---|
| Claude Code or Claude Desktop on your own Claude plan | $0 beyond your plan | Counts against your plan's usage limits. You must use it yourself, in Anthropic's own apps. |
| Your own Anthropic API key | Pay per use | Rough guide at Dec 2026 prices, about 60 steps an hour with screenshots: Haiku 5.5 about $0.05 an hour, Sonnet 5.6 about $1, Opus 5.6 about $2. Check current prices. |
| A local model in any MCP app | $0 | Needs a model that can read screenshots. Slower on older Macs. |

## Settings

Optional file: `~/.config/old-hands/config.json`

```json
{
  "mode": "practice",
  "pointerName": "Old Hands",
  "pointerImage": "/path/to/a/small.png",
  "maxShotWidth": 1280,
  "maxActionsPerMinute": 60,
  "confirmSeconds": 60,
  "voiceYes": false,
  "blockedApps": ["My Bank"],
  "carefulApps": ["Home"],
  "writingApps": ["Bear"],
  "extraSendWords": ["ship it", "senden"],
  "extraMoneyWords": ["bezahlen"]
}
```

`blockedApps` are never touched or shown. `carefulApps` ask every time. `writingApps` are where Return only makes a new line. If there's a mistake in the file, Old Hands stays in practice mode and says what's wrong.

## Uninstall

1. Remove it from your assistant (`claude mcp remove old-hands`).
2. Delete the `old-hands` folder.
3. Delete `~/Library/Application Support/OldHands`, `~/Library/Logs/OldHands` and `~/.config/old-hands`.
4. In System Settings → Privacy & Security, remove OldHands from Screen Recording and Accessibility.

## About using Claude with it

Anthropic's terms let you use your Claude plan in Anthropic's own apps, such as Claude Code and Claude Desktop, and adding a local MCP tool there is ordinary use. Old Hands never asks for your Claude login and never routes anyone's plan through it. If you build a product on top of Old Hands for other people, use an API key, as Anthropic requires for products.

## What's not done yet

- Tried on one real Intel Mac so far (2017 MacBook Pro, macOS 13.7). Looking, clicking, typing, the OK card and Esc twice (even in the middle of a long text) all worked, and so did asking for it on a voice call. It hasn't had long everyday use yet.
- Not tried yet: other Intel Macs, Apple silicon, and macOS 11, 12, 14 or later. It should build there, but we haven't seen it.
- A password list open inside a web browser is not hidden from pictures. Close it yourself.
- A click on a window behind another app may only bring it to the front, as on any Mac. The picture shows the assistant what happened.
- No spoken "stop" listener of its own (see Stopping it).
- No phone control yet. Work at the Mac first.
- Multiple displays: it uses the main display only.
- No ready-made app to download. You build it on your own Mac, which takes about a minute and avoids the "unidentified developer" warning. A download without those warnings needs a paid Apple developer account.

## Credits

Ideas borrowed, with thanks, from [Freefall](https://github.com/walidboulanouar/freefall) (MIT) and from the safety design of OpenAI Skydive: stop on Esc twice, confirm before sending or deleting. The way the pointer glides and the way it waits for the screen to hold still follow Freefall too, and trackpad-style scrolling follows [Open Computer Use](https://github.com/ifuryst/open-codex-computer-use) (MIT). No code was copied.

MIT licensed. See [LICENSE](LICENSE).
