# NeuroDesk AI

Your agents. Your memory. Your machine.

NeuroDesk is a desktop app for macOS and Windows that puts the coding agents you already use in one window: Claude Code, Codex, Gemini CLI, Antigravity, or any other agent that speaks the Agent Client Protocol. They share one memory of each project, so you can hand a task from one to another without explaining it again.

It runs the agents installed on your computer. There is no NeuroDesk account, server or telemetry.

**Status: early build (0.1.0).** Developed and tested on Linux. It has not yet been run on macOS or Windows, or with a signed-in provider account. See [ROADMAP.md](ROADMAP.md) for what is missing.

## Run it

You need [Node.js](https://nodejs.org) 22.12 or later, Git, and at least one agent, for example `npm install -g @anthropic-ai/claude-code`.

```
npm install
npm run build
npm start
```

`npm run dev` starts it with live reload.

## Build an installer

Run this on the system you are building for. Files appear in `release/`; nothing is uploaded.

```
npm run dist:mac    # .dmg for Apple Silicon and Intel
npm run dist:win    # .exe for x64 and ARM64
```

The installers are not signed or notarised, so macOS and Windows will warn before opening them.

## Your data

Conversations, memories, tasks and history are in one SQLite file in the app's data folder: `~/Library/Application Support/NeuroDesk AI` on macOS, `%APPDATA%\NeuroDesk AI` on Windows. API keys are encrypted with the system keychain. Nothing is written to your repositories except what an agent or you change.

What you send to an agent goes to that agent's provider under its own terms, including any shared memories and handover notes. NeuroDesk shows which memories were shared, and lets you edit a handover first.

## Agents

| Agent | How it connects | Sign-in |
| --- | --- | --- |
| Claude Code | Official Agent SDK, running your installed `claude` | In Claude Code itself, or an API key |
| Codex | `codex app-server` | ChatGPT through Codex's own sign-in, or an API key |
| Gemini CLI | `gemini --acp` | API key, or Code Assist Standard or Enterprise |
| Antigravity | `agy acp` | In Antigravity itself |

Since 18 June 2026 Gemini CLI no longer accepts personal Google accounts. Antigravity is Google's replacement for them.

NeuroDesk is not affiliated with Anthropic, OpenAI or Google.
