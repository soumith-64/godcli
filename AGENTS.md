# Linkit AI: shared project knowledge

Local-first Electron app that puts installed coding agents in one window with shared project memory. Architecture: [ARCHITECTURE.md](ARCHITECTURE.md). Plan: [ROADMAP.md](ROADMAP.md). Current state: [SESSION.md](SESSION.md).

## Commands

| Command | Does |
| --- | --- |
| `npm run dev` | Start with live reload |
| `npm run typecheck`, `npm run lint` | Check types and lint |
| `npm test` | Unit and integration tests |
| `npm run e2e` | Build, then drive the real app |
| `npm run dist:mac`, `dist:win`, `dist:linux` | Make the installer on that system |

Integration and end-to-end tests run the real `claude`, `codex` and `gemini` programs from PATH against scripted local model servers. No account or tokens are used. Tests for a program that is not installed are skipped; `npm run e2e` needs both `claude` and `codex`. On a machine without a display, use `xvfb-run -a npm run e2e`. Set `E2E_SHOTS=<existing folder>` for screenshots, `E2E_APP=<program>` to test a packaged app, and `E2E_SPEECH=<unpacked sherpa-onnx-whisper-base folder>` to test speech with the real model.

## Rules from the owner

- Never push, publish, deploy or release without explicit permission. Merging a new version number in `package.json` into `main` publishes a release.
- Commits are in the owner's name only: no Claude author, committer, `Co-Authored-By` or session line. The owner asked for this on 24 December 2026.
- Never show made-up activity, progress, usage or connections. Everything on screen must come from an event an agent or the system reported.
- Never claim to show an agent's hidden reasoning.
- Never read or copy provider login tokens or cookies, and never store a key in plain text, logs, SQLite or a repository.
- The only Linkit files in a user's project are shared memory, in `.linkit`, which Git ignores from the start. The owner asked for this on 24 December 2026. Never force-push or hard-reset.
- Secrets are removed before anything is written to `.linkit`.
- Never overwrite unsaved editor changes or drop attachments silently.
- No accounts, telemetry, ads, payments or paid services.
- Do not say something works on a platform until it has been run there.

## Conventions

- TypeScript strict, no `any`. Domain types live in `src/shared/types.ts`.
- A new call from the window needs three edits: `src/shared/ipc.ts` (type and allowlist) and a zod-checked handler in `src/main/ipc.ts`, then `api('name', ...)`.
- Database changes are new entries at the end of `src/main/db/migrations.ts`. Never edit one that has shipped.
- The app was called NeuroDesk AI until 0.7.0. `src/main/home.ts` and `rename` in `project-memory.ts` carry old data over; do not remove them.
- Every file path from the window goes through `resolveInside`.
- Colours come from tokens in `src/shared/themes.ts`; `tests/unit/appearance.test.ts` checks their contrast.
- Interface text is plain and short, in British spelling. No provider logos: agents get a letter and a colour.
- A Zustand selector must not build a new array or object, or the page renders forever.
- An effect must not return `scrollIntoView(...)`: Chromium now returns a promise from it and React treats it as a cleanup function.

## Provider facts worth keeping

- Anthropic does not allow third-party apps to offer Claude.ai login. Linkit runs the user's own unmodified `claude`, which handles its own sign-in, or takes an API key. Never bundle the Claude program (`electron-builder.yml` excludes it).
- Claude Code gives newer models its task tools only with `CLAUDE_CODE_ENABLE_TODO_TOOLS=1`. The plan panel depends on it.
- Since 18 June 2026 Gemini CLI refuses personal Google accounts. It needs an API key or a business licence.
- Google's free keys allow very few requests to Flash (about 20 a day) and far more to Flash-Lite (about 500). The count is for each project and starts again at midnight Pacific time. Google offers no way to read it.
- Electron no longer downloads its program during `npm install`. `scripts/get-electron.mjs` does it after an install, and again before `npm start` and `npm run dev` if it is missing; without it electron-vite says "Electron uninstall".
- Anthropic has no downloadable Claude. Never show another company's model as Claude or ChatGPT. OpenAI's downloadable models are called GPT-OSS.
- `LIVE_OLLAMA=1 npx vitest run tests/live` really installs Ollama and downloads a model. It belongs in GitHub's checks, not on someone's computer.
- npm only warns when Node is too old, then skips rolldown's native part, so the build fails with "Cannot find native binding". `scripts/check-node.mjs` stops first and says what to do. Installing again with a newer Node repairs the folder.
- Codex types can be regenerated with `codex app-server generate-ts`.
- node-pty ships its macOS helper without the executable bit; `scripts/fix-pty.mjs` corrects it on install and when packaging.
