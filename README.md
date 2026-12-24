<div align="center">

<p><img src="docs/media/hero.svg" alt="NeuroDesk AI. Your agents. Your memory. Your machine. Three AI helpers take turns writing in one shared notebook." width="100%"></p>

**Several AI coding helpers. One friendly window. One shared memory.**

[See it work](#see-it-work) · [What is this?](#what-is-this-in-plain-words) · [Features](#what-you-can-do) · [Install it](#install-it-step-by-step) · [Questions](#questions-people-ask) · [For developers](#for-developers)

</div>

> [!NOTE]
> **This is an early build (0.1.0).** It works on Linux, where it is developed and tested. It has not been run on macOS or Windows yet, or with a signed-in AI account. [What works today](#what-works-today) has the honest list.

## See it work

Someone has a small recipe website and wants a dark mode button. They type that sentence. That is all the "coding" they do.

<p><img src="docs/media/ask.webp" alt="A person types: Add a dark mode button to my recipe website. Claude Code lists its steps, then asks permission before writing a file. The person chooses Approve once, and the work is finished." width="100%"></p>

**[Watch the one-minute tour with captions](docs/media/tour.mp4)**

This is the real app running the real Claude Code and Codex programs. The AI's replies were written in advance, so filming needed no paid account.

## What is this, in plain words?

**Never used AI before? Start here.**

An **AI model** is a program that has learned from a huge amount of writing. You type to it in normal words and it answers in normal words. ChatGPT, Claude and Gemini are well-known ones.

A **coding agent** is an AI that can also *do* things. It can open the files in your project, change them and run programs. Think of a builder who comes to your house, where a chatbot only gives advice over the phone.

There are several of these agents, made by different companies. Each normally lives in a **terminal**, the plain black window where you type commands. And each one starts out knowing nothing about what you did with the others.

**NeuroDesk AI is the site office for all your builders:**

| At a building site | In NeuroDesk AI |
| --- | --- |
| You explain what you want built | You type a message in normal words |
| Different builders have different strengths | Claude Code, Codex, Gemini CLI and others |
| A shared notebook means nobody asks you twice | **Shared memory** of each project |
| Builders check with you before knocking down a wall | **Approvals** before files change |
| You can say "put that back" | **Undo** for any single change |
| It all happens on your land | It all runs on **your own computer** |

## How it works

<p><img src="docs/media/how-it-works.svg" alt="Four steps. You ask in normal words. The AI plans and shows its steps. You decide yes or no. It is done, and you can undo it." width="100%"></p>

1. **You ask.** "Add a dark mode button." "Why does this page load slowly?" "Explain this project to me."
2. **The AI plans.** You see each step as it happens: which file it is reading, what it wants to change.
3. **You decide.** In the normal setting, it stops and shows you before it changes a file or runs a command.
4. **It is done.** You see exactly what changed. If you don't like it, undo it.

## What you can do

### See every change, in colour

Green lines were added. Red lines were removed. NeuroDesk works this out by comparing your files before and after, so it does not depend on the AI telling the truth about what it did.

<p><img src="docs/media/review.webp" alt="Opening a changed file. The four new lines are highlighted in green." width="100%"></p>

### Swap helpers in the middle of a job

One agent is stuck, or has reached its usage limit? Choose **Switch agent**. NeuroDesk writes a handover note with the goal, the files changed and what is left. You can read and edit the note before it is sent. Then the next agent carries on.

The whole window changes colour too, so you always know who you are talking to.

<p><img src="docs/media/handover.webp" alt="Claude Code hands its task to Codex. The handover note is shown for checking, the window turns from orange to green, and Codex finishes the job." width="100%"></p>

### Change your mind

Undo one file and keep the rest. This works even if you have never used Git.

<p><img src="docs/media/undo.webp" alt="Choosing Undo this change on style.css. The file is marked as undone while the other change stays." width="100%"></p>

### Never explain it twice

When a job is finished, NeuroDesk saves a short note about it. The next time you ask for something related, the agent gets the notes that matter. You can read, edit, delete or hold back any of them. There is also a task list, and a history of everything the agents did.

<p><img src="docs/media/memory.webp" alt="The Shared memory page, the Tasks page and the History page, each showing the recipe website work." width="100%"></p>

### Make it yours

Let the colours follow your agent, or pick one theme and keep it. There is light mode, high contrast, reduced motion, and a quiet background that follows the season where you live, monsoon included.

<p><img src="docs/media/themes.webp" alt="The same conversation shown in six colour themes: violet, orange, green, blue, purple and silver." width="100%"></p>

**Also inside:** a code editor, a terminal, search across your project, Git changes, image attachments, a command palette and a distraction-free focus mode.

## You stay in control

You choose how much the agents may do alone, and you can change it in any conversation.

| Setting | What it means | Good for |
| --- | --- | --- |
| **Read only** | It can look and explain. It cannot change anything. | Learning how a project works |
| **Ask first** | It asks before every edit and every command. | Everyone, especially at the start |
| **Automatic** | It edits and runs routine checks alone. It still asks when something is risky. | People who know the project well |

Some things **always** need your yes unless the conversation is read only, where they are blocked: deleting folders, publishing, files outside your project, and files that look like they hold passwords.

## Where your things live

<p><img src="docs/media/your-computer.svg" alt="Your files, chats, memories, history, settings and encrypted keys stay on your computer. Your message, and files the AI reads, go to the AI company you chose, and the answer comes back." width="100%"></p>

- There is **no NeuroDesk account, no NeuroDesk server and no tracking**.
- The AI itself runs at the company that makes it. Your messages, the files the agent reads, and any memories or handover notes you share go to that company under its own terms.
- API keys are encrypted using your computer's own secure storage.

<details>
<summary>The exact folder</summary>

Conversations, memories, tasks and history are in one SQLite file:

- macOS: `~/Library/Application Support/NeuroDesk AI`
- Windows: `%APPDATA%\NeuroDesk AI`

Nothing is added to your project except what you or an agent change.
</details>

## Install it, step by step

There is no ready-made installer yet, so for now you build the app on your computer. It is mostly copy and paste.

### 1. Open a terminal

- **Mac:** press <kbd>⌘</kbd> <kbd>Space</kbd>, type `Terminal`, press <kbd>Return</kbd>.
- **Windows:** press the <kbd>Windows</kbd> key, type `PowerShell`, press <kbd>Enter</kbd>.

A window with a blinking cursor opens. You paste a line, press Enter, and wait for it to finish.

### 2. Install two free tools

- **[Node.js](https://nodejs.org)**, version 22.12 or later. It runs the app's code. Download the version marked LTS and click through the installer.
- **[Git](https://git-scm.com/downloads)**. It downloads the project and keeps track of changes.

Close the terminal and open it again. Then check that both are there:

```
node --version
git --version
```

Two version numbers mean you are ready.

### 3. Get at least one AI agent

NeuroDesk does not contain an AI. It connects to the ones you have. **You only need one.**

| Agent | Made by | What you need | How to install |
| --- | --- | --- | --- |
| **Claude Code** | Anthropic | A paid Claude plan, or an API account | [Official guide](https://code.claude.com/docs/en/setup) |
| **Codex** | OpenAI | A ChatGPT account (the free plan has limited use), or an API key | [Official guide](https://developers.openai.com/codex/cli) |
| **Gemini CLI** | Google | A Gemini API key, or a Code Assist business licence | [Official guide](https://geminicli.com/docs/) |

An **API key** is a long password that lets a program use an AI service, usually paid by how much you use. Never share one or post it online.

After installing Claude Code or Codex, type `claude` or `codex` in the terminal once and follow the sign-in steps.

### 4. Download and start NeuroDesk AI

Paste these one at a time. The third can take a few minutes.

```
git clone https://github.com/soumith-64/godcli.git
cd godcli
npm install
npm run build
npm start
```

The NeuroDesk AI window opens. Next time you only need the `cd godcli` and `npm start` lines.

### 5. Your first five minutes

1. Follow the short setup. It finds the agents on your computer.
2. Leave the permission setting on **Ask first**.
3. Choose **Open folder** and pick a project. No project? Make an empty folder and pick that.
4. Choose **New conversation** and try one of these:
   - *"Explain what is in this folder as if I have never coded."*
   - *"Make a simple web page about my favourite cricket team."*
   - *"Find spelling mistakes in this project and fix them."*
5. When it asks for approval, read what it wants to do, then choose **Approve once** or **Reject**.

## If something goes wrong

<details>
<summary><b>"command not found" or "is not recognized"</b></summary>

The tool is not installed, or the terminal was open while you installed it. Close the terminal, open a new one and try again. If it still fails, repeat step 2 or 3.
</details>

<details>
<summary><b>The app says no agents were found</b></summary>

Type `claude --version` or `codex --version` in the terminal. If you see a version number, open the **Agents** page in NeuroDesk and choose **Look again**. If not, repeat step 3.
</details>

<details>
<summary><b>The agent says "Signed out"</b></summary>

Open the **Agents** page and choose **Sign in**, or run `claude` or `codex` in the terminal and sign in there. NeuroDesk never sees your password.
</details>

<details>
<summary><b>GitHub says the repository was not found</b></summary>

The project is private until its owner opens it. You need to be invited before you can download it.
</details>

<details>
<summary><b>Something else</b></summary>

[Open an issue](https://github.com/soumith-64/godcli/issues). Say what you did, what you expected and what happened. A screenshot helps a lot, but check that it doesn't show a key or password.
</details>

## What works today

"Works" means it is built and covered by an automated run on Linux.

| | Status |
| --- | --- |
| Projects, files, editor, terminal, search, Git changes | Works |
| Claude Code and Codex, with approvals, review and undo | Works |
| Gemini CLI and other agents that speak the Agent Client Protocol | Built. Gemini CLI connects, but no signed-in turn has been tried |
| Shared memory, tasks, history, handover between agents | Works |
| Antigravity | Written, not tried with the real program |
| macOS and Windows | Built for, not run yet |
| Local models, voice input, agents working in parallel, ready-made installers | Not yet |

[ROADMAP.md](ROADMAP.md) has the full plan.

## Questions people ask

**Do I need to know how to code?**
Not to try it. You can ask for changes in normal words and ask the agent to explain them. For anything important, have someone who can read the code check it. AI makes mistakes, and it can sound sure while it is wrong.

**Is it free?**
NeuroDesk AI doesn't charge anything. The AI companies may charge for their agents, depending on your plan.

**Can it break my project?**
An agent can make a bad change, like a person can. That is why **Ask first** shows you each one and why you can undo it. Undo covers files in your project. It can't reverse what a command did elsewhere, so read commands before you approve them.

**Does it work without the internet?**
The app opens and your files, chats and memories are there. The agents above need the internet to answer.

**Why not use each agent's own app?**
If one agent does everything you need, that may be the better choice. NeuroDesk helps when you use more than one, or want one place to see, approve and undo what they do.

## Words you will meet

| Word | Meaning |
| --- | --- |
| **Agent** | An AI that can act on your files, not only chat |
| **Project** | A folder with the files of one thing you are making |
| **Terminal** | A window where you type commands to your computer |
| **Diff** | A before-and-after view of a file |
| **Git** | A tool that remembers every saved version of a project |
| **Token** | A small piece of a word. AI use is measured in tokens |
| **Context** | How much an AI can keep in mind at once |
| **Open source** | Software whose code anyone may read and improve |

## The scrolling tour

There is also a page where the film above moves as you scroll. GitHub can't run it inside a README, so download the project and open [`docs/index.html`](docs/index.html) in your browser.

## For developers

Electron, React, TypeScript, SQLite, Monaco and xterm.js. The window is sandboxed with no Node access, and every call from it is typed, allowlisted and validated.

| Agent | How it connects |
| --- | --- |
| Claude Code | Official Agent SDK, running your installed `claude` |
| Codex | `codex app-server` |
| Gemini CLI | `gemini --acp` |
| Antigravity | `agy acp` |
| Yours | Any command that speaks the [Agent Client Protocol](https://agentclientprotocol.com) |

| Command | Does |
| --- | --- |
| `npm run dev` | Start with live reload |
| `npm test` | Unit and integration tests |
| `npm run typecheck`, `npm run lint` | Check types and lint |
| `npm run e2e` | Build, then drive the real app. Needs `claude` and `codex` installed, but no account |
| `npm run dist:mac`, `npm run dist:win` | Build an unsigned installer into `release/`. Nothing is uploaded |

Read [ARCHITECTURE.md](ARCHITECTURE.md) for how the parts fit together and [AGENTS.md](AGENTS.md) for the project's rules. The clips on this page are made by the scripts in [`docs/media/src`](docs/media/src), so they can be filmed again when the app changes.

## Help build it

You don't have to write code. Trying the app on a Mac or Windows PC and reporting what happened is the most useful thing right now. Clearer words and translations help too.

To change code, open an issue to say what you plan, make a branch, run `npm test` and `npm run typecheck`, and open a pull request.

---

<div align="center">
NeuroDesk AI is not affiliated with Anthropic, OpenAI or Google. Product names belong to their owners.
</div>
