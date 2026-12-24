# Session notes

Newest first. Update after every milestone.

## 2026-12-24: animated README and scrolling tour

README.md is rewritten for beginners. `docs/` holds its pictures, clips and video, and `docs/index.html`, a page that plays the film as you scroll. They describe the first working version below. After the app changes, film again with `docs/media/src/record.mjs` and `encode.mjs`, then copy the new times from `marks.json` into `docs/index.html`.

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
