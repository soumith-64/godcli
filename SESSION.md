# Session notes

Newest first. Update after every milestone.

## 2026-12-24: a film, and a README led by shared memory

**Asked for by the owner.** Shared memory as the main highlight, a highly animated video on GitHub, and a full README with diagrams, architecture, structure and security.

**Changed**
- `docs/media/film.mp4`: 94 seconds, made by `docs/media/src/trailer.html` and `trailer.mjs` from the frames of `record.mjs`. `film.webp` is its short loop for the top of the README.
- `record.mjs` tells Claude Code a rule, then asks Codex and Gemini. It stops if the app did not really give them the note.
- New animated pictures from `diagrams.py`: shared memory, architecture and security. Each line in the security one is what `policy.ts` decides on Automatic.
- README and the scrolling page start with shared memory.

**To do.** Add orchestra mode to the film and README once it is built.

## 2026-12-24: README and tour match the project memory files

The README explains `.neurodesk`, and the clips and video were filmed again with it, the names beside the icons and the snow. `encode.mjs` crops the clips for the wider bar on the left.

## 2026-12-24: shared memory in the project folder

**Asked for by the owner.** Memory as text files in the project instead of the database, collected and given to every agent without setting anything up, and something playful around the message box.

**Changed**
- `.neurodesk/MEMORY.md`, `ARCHIVE.md` and `history/`, made when a project is opened. Old memories move out of the database the first time a project is used; the database file is backed up first.
- Every exchange is written to the conversation's own file. Lasting statements such as "Always use pnpm" become notes, word for word.
- Greetings get no memory. An agent does not get notes from the conversation it is already in.
- Deleting a conversation, clearing data and the retention setting also cover the files.
- Snow and particles (`Flurry.tsx`), with a button in the message box.

**Decisions.** Git ignores the folder by default, since the record holds whole conversations. Agents get relevant notes and the place to look, not the whole record, to keep answers fast.

**Not checked.** On a Mac or with a real model. How well a real model uses the history folder is unknown.

## 2026-12-24: README and tour cover every phase

README.md, the clips, the video and `docs/index.html` now describe the app with every phase built, and say what is untested. After the app changes, film again with `docs/media/src/record.mjs` and `encode.mjs`, then copy the new times from `marks.json` into `docs/index.html`.

## 2026-12-24: faster answers

**Result.** On the owner's Mac the same message now starts to answer after 2.2 s (Gemini 3.5 Flash Lite). The model searched the project first, which cost a second request, so a plain greeting is now sent without tools or project instructions (`isGreeting`). With tools merely switched off it took 2.1 s, of which connecting was 0.09 s, so the rest is Google. The shorter request has not been timed on a real key.

**Why.** The first real message, "hi" on a free Google key, got no answer in three minutes. The app had prepared it in 0.15 s; Google was busy (one 503 in AI Studio), and the app waited without a word.

**Changed**
- Automatic model choice for Gemini, Claude, OpenAI and Grok keys. A short message goes to a small model, and work goes to a stronger one. A model that sends nothing within 3.5 s (40 s for work), or refuses, is replaced by the next. The answer shows its model and the time to its first word.
- The request no longer waits for the checkpoint; the first change does.
- Google's free limit is counted here, because Google has no way to ask for it. The defaults, 20 a day for Flash and 500 for Flash-Lite, are from third-party readings and can be edited in Settings, Agents.
- Names beside the icons on the left.
- Quitting while an agent program was still ending could raise an error after the database had closed. Fixed.

**Checked on Linux.** 105 tests, and the end-to-end run from source and packaged, with a scripted Google that stays silent.

**Not checked.** An answer from the real Google service with this version.

## 2026-12-24: every phase built

**State.** Phases 2 to 6 are built and phase 7 is ready for a first try on a Mac. [ROADMAP.md](ROADMAP.md) lists what is open.

**Checked on Linux**
- 97 unit and integration tests, type check and lint (warnings only).
- The end-to-end run, both from source and against the packaged app. It now also covers comparing two agents in separate copies, breaking down a goal, documents, text in images, speech with the real Whisper model, split view, extensions, and an accessibility check of every main page.

**Checked on macOS** (Apple silicon, macOS 27)
- Type check, 83 tests (14 skipped, mostly for agents that are not installed), the `.dmg` build, and that the installed app starts and stays open.
- It has a local signature only, so Gatekeeper will stop it on other Macs.

**Not checked**
- Clicking through the app on Windows or macOS. The Windows installer. A real coding task. Any real account, key or local model other than Gemini. Antigravity.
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
- The Windows installer needs Windows (or Wine) to build, and the `.dmg` needs macOS.
- A turn with a real provider account. Antigravity at all.

**Next**
1. Run on the owner's Mac: `npm install && npm run build && npm start`. Look at the terminal, traffic lights, keychain prompt and a real Claude Code turn.
2. `npm run dist:mac` there.
3. Voice input and screenshots (Phase 4), or parallel agents (Phase 5).
