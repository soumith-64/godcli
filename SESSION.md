# Session notes

Newest first. Update after every milestone.

## 2026-12-24: README and tour cover every phase

README.md, the clips, the video and `docs/index.html` now describe the app with every phase built, and say what is untested. After the app changes, film again with `docs/media/src/record.mjs` and `encode.mjs`, then copy the new times from `marks.json` into `docs/index.html`.

## 2026-12-24: every phase built

**State.** Phases 2 to 6 are built and phase 7 is ready for a first try on a Mac. [ROADMAP.md](ROADMAP.md) lists what is open.

**Checked on Linux**
- 97 unit and integration tests, type check and lint (warnings only).
- The end-to-end run, both from source and against the packaged app. It now also covers comparing two agents in separate copies, breaking down a goal, documents, text in images, speech with the real Whisper model, split view, extensions, and an accessibility check of every main page.

**Checked on macOS** (Apple silicon, macOS 27)
- Type check, 83 tests (14 skipped, mostly for agents that are not installed), the `.dmg` build, and that the installed app starts and stays open.
- It has a local signature only, so Gatekeeper will stop it on other Macs.

**Not checked**
- Windows. Clicking through the app on macOS. Any real account, key or local model. Antigravity.
- Capturing a screenshot, the microphone prompt on macOS, extensions through the real Gemini CLI, and the GitHub workflow.

**Next**
1. The owner tries it with a real Google AI Studio key.
2. Fix what that finds, then signing if the owner wants it.

## 2026-12-24: first working version

**State.** Phase 1 is complete on Linux, with most of phases 2 and 3 and parts of 4 to 7. [ROADMAP.md](ROADMAP.md) lists what is missing.

**Checked on Linux**
- 66 unit and integration tests, type check and lint. Lint gives two warnings, about copying a list before changing it, which is deliberate.
- An end-to-end run of the real app: onboarding, editing, a file changed outside the app, terminal, Claude Code with an approval, reviewing the change, handover to Codex, undo, every main page, restart, and refused calls from the window.
- Those runs used the real Claude Code 2.1.358 and Codex 0.180.0 programs, but a scripted model instead of a signed-in account. Gemini CLI 0.74.1 completed its handshake and reported signed out.
- The packaged Linux app starts, finds agents and opens a terminal. Unsigned macOS (Apple Silicon) and Windows app folders build.

**Not checked**
- Running on macOS or Windows. The Windows installer needs Windows (or Wine) to build, and the `.dmg` needs macOS.
- A turn with a real provider account. Antigravity at all.

**Next**
1. Run on the owner's Mac: `npm install && npm run build && npm start`. Look at the terminal, traffic lights, keychain prompt and a real Claude Code turn.
2. `npm run dist:mac` there.
3. Voice input and screenshots (Phase 4), or parallel agents (Phase 5).
