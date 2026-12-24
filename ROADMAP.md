# Roadmap

"Done" means built and covered by an automated run on Linux. Nothing has been run on macOS or Windows yet.

## Phase 1: working application. Done
Launch, onboarding, project folders, file tree, editor, terminal, Claude Code, activity, approvals, change review and undo, history that survives a restart.

## Phase 2: more agents. Done, except where noted
- [x] Codex, Gemini CLI, custom ACP agents, model and effort choice, API keys
- [ ] Antigravity: adapter written, never run against the real program
- [ ] A real signed-in account with any provider
- [ ] Switch to another agent automatically at a usage limit (today it is one click)
- [ ] Local models through Ollama, GitHub Copilot

## Phase 3: shared memory and handover. Mostly done
- [x] Per-project memory, search, import and export, sharing choice per agent, editable handover
- [ ] Import AGENTS.md and CLAUDE.md into memory, meaning-based search, conflict detection

## Phase 4: richer input. Started
- [x] Image paste, drop and pick
- [ ] Voice with local Whisper, screenshots, crop and annotate, OCR, PDF and Office files, HEIC

## Phase 5: working together. Started
- [x] One agent after another, task list and board
- [ ] Agents in parallel with Git worktrees, roles, comparing answers, breaking a request into tasks

## Phase 6: polish. Started
- [x] Agent colours, seasons by region, light and dark, high contrast, reduced motion, focus mode, command palette
- [ ] Split editor and terminal, custom permission profiles, extensions page, project bookmarks, screen reader pass

## Phase 7: release
- [x] Icon and packaging setup. The macOS app folder and the Windows app folders build on Linux; the packaged Linux app starts
- [ ] `.dmg` and `.exe` built and tried on real machines
- [ ] Signing and notarisation (needs the owner's certificates)
- [ ] Updates
