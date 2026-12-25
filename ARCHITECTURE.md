# Architecture

```
Window (React)  <- typed, allowlisted IPC ->  Main process  <- stdio ->  claude / codex / gemini / copilot / agy / muse
src/renderer        src/preload, src/shared     src/main
                                                 |- HTTPS -> models used with a key, Ollama
                                                 |- worker thread: documents, text in images, speech
                                                 |- SQLite, checkpoints, files, Git, terminals
```

## Window: `src/renderer/src`

- `state/app.ts` project, tabs, settings, agents. `state/chat.ts` messages and events per conversation. `state/docs.ts` open files and unsaved edits. All Zustand.
- `components/` is the frame: rail, panels, composer, approvals, agent panel. `features/` is one file per page. Monaco loads only when a file opens.
- `components/Environment.tsx` draws the seasonal background on one canvas. It stops when hidden or when the battery saver setting is on, and fades while typing.

The window is sandboxed with no Node access. It is served from `app://linkit` with a strict Content Security Policy.

## Main process: `src/main`

- `ipc.ts` checks the sender and validates every argument before calling a service.
- `agents/manager.ts` runs turns: checkpoint, open or resume the provider session, add handover and memories, stream events, compare files, save.
- `agents/claude.ts`, `codex.ts` and `acp.ts` translate each provider into the events in `agents/types.ts`. `acp.ts` serves Gemini CLI, Copilot, Antigravity, Muse Code and custom agents. `rpc.ts` is the JSON-RPC client that Codex and ACP share.
- `agents/direct/` runs models that have only an API key, or run in Ollama. It has its own tool loop (read, search, edit, run), and every tool call goes through the same policy. `direct/mcp.ts` adds extensions; the other agents are given the extension list and start them themselves.
- `agents/direct/route.ts` decides, without asking a model, whether a message is conversation or work, and each provider lists its models for both. `agents/direct/index.ts` tries them in turn. When a quick model wants to change something, its reply is dropped and the full model decides. `agents/direct/quota.ts` counts requests on a free Google key.
- `agents/orchestra.ts` runs a team: plan, steps, review, at most one round of fixes. Every step is an ordinary turn in one conversation, so permissions, memory and undo work as usual.
- `shared/problems.ts` turns an error into a plain sentence and says whether trying again makes sense.
- `services/local-models.ts` downloads models through Ollama, `ollama-setup.ts` installs Ollama after checking its signature, and `hardware.ts` reads what the computer has. Nothing it reads is sent anywhere.
- `services/policy.ts` decides every requested action: allow, ask or block. High-risk actions always ask, whatever the permission level.
- `services/checkpoints.ts` snapshots the project before and after a turn into a private Git store in the app data folder. The user's own repository, index and history are not touched. This is how changes are shown and undone, so they are measured, not taken from what the agent says.
- `services/project-memory.ts` keeps shared memory as text in the project's `.linkit` folder: `MEMORY.md` for notes, `ARCHIVE.md` for ones that no longer apply, and `history/` with one file for each conversation. The files are the only copy and are read again when they change; a search index lives in memory while the app runs. Notes not shared with agents are kept in the app data folder instead. The folder has its own `.gitignore`.
- `services/memory.ts` picks what to give an agent, writes the notes after a turn and builds handovers. Once in each session an agent also gets a summary: the person's rules, the latest work and the latest questions, about 300 tokens however long the record is. It is told to search the files instead of reading them whole, and Linkit's own agents get 80 lines at a time.
- `services/workspaces.ts` makes a separate copy of the project in the app data folder, so that several agents can work at once. Applying a copy merges only its changes and can be undone.
- `services/embeddings.ts` ranks memories by meaning when an Ollama embedding model is set.
- `services/media.ts` and `media/` read documents, find text in images and turn speech into text in a worker thread. The speech model is downloaded on request and checked against a known hash.
- `services/redact.ts` removes secrets from logs, stored events and memories.
- `services/credentials.ts` encrypts API keys with Electron `safeStorage`, and refuses to save where no secure store exists.

## Data

`src/main/db/migrations.ts` holds the versioned schema. The file is backed up before each migration. Tables: projects, settings, conversations, sessions, messages, attachments, events, checkpoints, file_changes, memories (only until each project's are moved into its folder), memory_vectors, tasks, usage_records.

## Decisions

| Choice | Reason |
| --- | --- |
| Electron's built-in `node:sqlite` | No native module to compile for each platform |
| Own JSON-RPC client | Codex and ACP use the same framing, and it is about one file |
| `fs.watch` recursive | Built in on both target platforms |
| Checkpoints outside the project | Never changes the user's repository |
| Provider sessions reopened when model or permission changes | Settings apply the same way for every provider |
