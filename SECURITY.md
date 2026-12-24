# Security

## Report a problem

Please do not open a public issue. Use **Report a vulnerability** on the repository's Security tab, and include the steps and the version. If the button is missing, open an issue that says only that you have a security report, without details.

There are no published releases yet, so fixes go to the main branch.

## What the app protects

- API keys are encrypted with the system's own store (Keychain on macOS, DPAPI on Windows). Where there is no secure store, the app refuses to save them.
- The window is sandboxed, has no Node access, and can only make a fixed list of calls. Every argument is checked.
- File access from the window stays inside the open project.
- Risky commands, such as deleting folders or pushing, always ask first, whatever the permission level.
- Keys are removed from logs, stored events and memories. The filter knows common key formats and cannot catch every secret.
- Shared memory and a copy of each conversation are plain text in the project's `.neurodesk` folder. It has its own `.gitignore`, so Git leaves it out unless you delete that file. Any program that can read the project can read them.
- A project from someone else can come with its own `.neurodesk` folder, and agents would read its notes. Look at it first, as you would at an AGENTS.md file.
- There is no telemetry.

## What it cannot protect

- An installed agent such as Claude Code runs as you, with your access. NeuroDesk passes on the permission questions the agent asks, and it cannot stop something the agent does without asking.
- Extensions (MCP servers) are programs that you choose to run. Add only those you trust.
- What you send to a provider is handled under that provider's terms. Local models keep everything on your machine.
- Removing secrets works on known patterns, so an unusual one may be missed.
