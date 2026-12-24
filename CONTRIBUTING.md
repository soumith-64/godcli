# Contributing

Thank you for helping. Small, focused changes are the easiest to review.

## Set up

You need Node 22.12 or newer and Git.

```sh
npm install
npm run dev
```

You do not need an account, a key or any agent installed to work on the app. The tests use scripted models.

## Before you open a pull request

```sh
npm run typecheck
npm run lint
npm test
npm run e2e
```

`npm run e2e` drives the real window and needs the `claude` and `codex` programs on your PATH. It never signs in to them. On a machine with no display, put `xvfb-run -a` in front.

## Where things are

[ARCHITECTURE.md](ARCHITECTURE.md) explains the parts, and [AGENTS.md](AGENTS.md) holds the rules and conventions. Coding agents read that file too. [ROADMAP.md](ROADMAP.md) lists what is missing.

Good places to start:

- **Try it on your machine.** Reports from Windows, Intel Macs and different agents are worth as much as code.
- **Add a provider that uses the OpenAI format.** See `src/main/agents/direct/index.ts`.
- **Add an agent that speaks the Agent Client Protocol.** See `src/main/agents/acp.ts`.

## Three rules that are never relaxed

1. The screen shows only what really happened. No invented progress, activity or usage.
2. Sign-in belongs to each provider's own program. NeuroDesk never reads its tokens or cookies, and never works around a usage limit.
3. Apart from shared memory in `.neurodesk`, which Git ignores, nothing is written into a person's project unless they or their agent asked for it.

By contributing you agree that your work is released under the [MIT licence](LICENSE).
