# Roadmap

"Done" means built and covered by an automated run on Linux with scripted models. On macOS the tests pass and the app installs and starts, but nobody has clicked through it there yet. With a real key, only one short message to Gemini has been answered. On Windows, GitHub's checks install it from nothing, pass the tests and open the first page with `npm start`; nobody has clicked through it there and the installer is untested.

## Phase 1: working application. Done
Launch, onboarding, project folders, file tree, editor, terminal, Claude Code, activity, approvals, change review and undo, history that survives a restart.

## Phase 2: more agents. Built
- [x] Claude Code, Codex, Gemini CLI, GitHub Copilot, custom ACP agents, model and effort choice
- [x] Models used with only an API key, one key for each company: Google AI Studio, Claude, OpenAI, Grok, and any service that uses the OpenAI format
- [x] Local models through Ollama
- [x] A model chosen for each message: the fastest for conversation, a stronger one for work, and the next one when a model is slow or busy
- [x] A guard for Google's free limit, with warnings at 50, 85 and 90%
- [x] Optional takeover by another agent at a usage limit
- [ ] Antigravity: adapter written, never run against the real program
- [x] A real answer: Gemini 3.5 Flash Lite with a free Google key, on a Mac, first word after 2.2 s
- [ ] A real coding task, and a real account, key or local model with any other provider

## Phase 3: shared memory and handover. Built
- [x] Per-project memory, search, import and export, sharing choice per agent, editable handover
- [x] Kept as text files in the project, on by default, with a record of every conversation. Every agent gets what is relevant by itself
- [x] Import from AGENTS.md, CLAUDE.md and similar files, a warning when a new memory is close to an old one
- [x] Search by meaning with a local embedding model (tested with a scripted Ollama only)

## Phase 4: richer input. Built
- [x] Images, including HEIC; PDF, Word, Excel and PowerPoint files; text copied out of images
- [x] Speech to text on the computer with Whisper
- [ ] Screenshots with cut, draw and box: built, never tried on a real screen

## Phase 5: working together. Built
- [x] Agents side by side, each in its own copy of the project, with the answers compared and one applied
- [x] Roles, breaking a goal into tasks, task list and board, a view of everything running

## Phase 6: polish. Built
- [x] Agent colours, seasons by region, light and dark, high contrast, reduced motion, focus mode, command palette
- [x] Snow or floating particles around the message box, which move away from the pointer
- [x] Names beside the icons on the left, split view and terminal, permission rules, extensions (MCP), project bookmarks
- [x] Main pages checked against WCAG 2.1 AA with axe
- [ ] A pass with a real screen reader

## Phase 8: beyond an editor
- [x] Web preview, background servers, and errors on a page handed to the agent
- [x] Another model when one is busy, and a permission that lets commands run
- [x] Free ways to use models, shown together; local models downloaded in the app; everything ready connects by itself
- [x] One chat for each folder, and tabs that stay where they are
- [x] A separate window that shows what the agent is doing
- [x] Orchestra: several agents working through one goal, with rule sets
- [x] Another agent when one takes too long, and plain messages instead of raw errors
- [x] Local models matched to the computer, with Ollama installed by the app (the install itself has not run on Windows or macOS yet)
- [ ] Agents that look at and click through their own page
- [ ] A plan the person can comment on before work starts
- [ ] Skills, scheduled tasks, several projects at once, completion while typing

## Phase 7: release
- [x] Icon and packaging setup. The packaged Linux app passes the whole end-to-end run
- [x] Contributor files and a check workflow for macOS, Windows and Linux
- [x] `.dmg` built on a Mac, installed and started (Apple silicon)
- [ ] `.exe` built and tried on Windows
- [ ] Signing and notarisation (needs the owner's certificates)
- [ ] Updates (needs public releases first)
