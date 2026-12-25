<div align="center">

<p><img src="docs/media/hero.svg" alt="Linkit AI. Your agents. Your memory. Your machine. Three AI helpers take turns writing in one shared notebook." width="100%"></p>

**Tell one AI something once. Every AI you use knows it.**

[Watch the film](#watch-the-film) · [Shared memory](#one-memory-for-every-ai) · [Orchestra mode](#orchestra-mode-a-whole-team-on-one-task) · [Agents together](#many-agents-one-window) · [Security](#security) · [Architecture](#architecture) · [Install it](#install-it-step-by-step)

**[⬇ Download for Windows, Mac or Linux](https://github.com/soumith-64/godcli/releases/latest)** · **[Which file do I need?](#1-download-it)**

**New to AI?** Start with [what this is, in plain words](#what-is-this-in-plain-words).

</div>

> [!NOTE]
> **This is an early version (0.8).** It works on Linux, where it is developed and tested. On a Mac with an Apple chip it installs, starts and has answered short messages using a real Google key. GitHub's automatic checks install every download and open its first page, but nobody has clicked through the app on Windows yet. Tasks that change files have only been tried with scripted AI replies, and so has Orchestra mode. [What works today](#what-works-today) has the honest list.

## Watch the film

<p><a href="docs/media/film.mp4"><img src="docs/media/film.webp" alt="Animated film. One AI is told to write amounts by the handful, and the next one has no idea. With Linkit AI the rule is written down in the project, and Codex and Gemini both know it. Then Gemini, Claude Code and Codex build a search box as a team." width="100%"></a></p>

**[▶ Play the whole film, about two minutes, with captions](docs/media/film.mp4)** · [Or watch the plain screen recording](docs/media/tour.mp4)

This is the real app running the real Claude Code, Codex and Gemini programs. The AI's replies were written in advance, so filming needed no paid account. The memory is not staged: the filming script stops if the app did not really give Codex and Gemini the note.

## One memory for every AI

Every AI starts out knowing nothing about you. You explain your project to Claude, then you open Codex and explain it all again. **Linkit AI keeps one memory for each project and gives it to every agent.** You do not have to set anything up.

<p><img src="docs/media/shared-memory.svg" alt="You tell Claude Code something once. It is saved as text in the .linkit folder of your project, with passwords and keys taken out. Codex and Gemini are then told the notes that fit the question." width="100%"></p>

### 1. You say it once

*"Always write amounts by the handful, never in grams."* Linkit notices a lasting rule like this and writes it down word for word. It also notes what each task did and which files changed.

<p><img src="docs/media/remember.webp" alt="Claude Code adds a recipe. The steps show Remembered: Always write amounts by the handful. The note is then shown on the Shared memory page and in the MEMORY.md file." width="100%"></p>

### 2. Every other agent knows it

A new conversation, with a different AI from a different company. Nobody repeats the rule. Codex writes the next recipe in handfuls, and Gemini can tell you why.

<p><img src="docs/media/knows.webp" alt="Codex is asked for a tomato chutney recipe. Its steps show Shared 1 memory with Codex, and the recipe uses handfuls. Gemini is asked how amounts are written here and answers: by the handful, never in grams." width="100%"></p>

### 3. You can see who learned what

The Shared memory page shows which agent wrote each note and which agents used it. Every line there is something that really happened.

<p><img src="docs/media/flow.webp" alt="The Shared memory page. On the left, the agents that learned the notes. On the right, the agents that used them. Below, a list such as: Gemini used a note learned by Claude Code." width="100%"></p>

### 4. You can open it, read it and change it

The memory is not hidden in a database or on a server. It is ordinary text in your own project:

```
your-project/
├── .linkit/
│   ├── MEMORY.md      what every agent should know
│   ├── ARCHIVE.md     old notes, kept but no longer given to agents
│   ├── history/       one file for each past conversation
│   └── .gitignore     keeps all of this out of Git
└── ... your own files
```

<details>
<summary><b>See what is inside MEMORY.md</b></summary>

```markdown
## Preferences

### Always write amounts by the handful, never in grams.
Always write amounts by the handful, never in grams.

## Completed work

### Add a tomato chutney recipe
Request: Add a tomato chutney recipe
Outcome reported by the agent: The tomato chutney recipe is ready. ...
Files: recipes/tomato-chutney.html (added)
```

Each note also has a small hidden line that says when it was written and by which agent. You can add a note by typing a `###` heading with text under it. Linkit reads the file again whenever it changes.
</details>

<details>
<summary><b>How it chooses what to tell an agent</b></summary>

Sending everything every time would be slow and would cost you more. So for each message Linkit:

1. takes the notes you **pinned**,
2. searches the rest for notes that match your words,
3. stops at a size limit, which you can change in Settings,
4. leaves out notes this conversation already has.

A new conversation also starts with one short summary of the latest work, so an agent knows what the last one did. It is told where the files are too, so it can look up older work when you mention it. A simple "hello" gets no notes at all. If you use Ollama, you can switch on search by meaning, so "colours" also finds "palette".
</details>

<details>
<summary><b>How you stay in charge of it</b></summary>

- **Edit, pin, archive or delete** any note on the Shared memory page, or in the file itself.
- **Hide a note** from all agents. Hidden notes are kept outside the project.
- **Choose which agents** may read the memory, or turn automatic notes off.
- **Clear old conversations** by hand, or after a number of days.
- Known kinds of passwords and keys are removed before anything is written. See [Security](#security).
</details>

## Orchestra mode: a whole team on one task

Describe one task, press **Start the team**, and several agents work on it together. One plans, others build, and one checks the result. They all share the project's memory, so nobody starts from nothing.

<p><img src="docs/media/orchestra.webp" alt="The Orchestra page. A team is chosen: Gemini leads, Claude Code builds and Codex reviews. The task is to add a search box, and the recipe website beside it changes while they work." width="100%"></p>

```mermaid
flowchart LR
    You([You describe a task]) --> Lead[Lead makes a plan<br/>of up to 5 steps]
    Lead --> A[Builder]
    Lead --> B[Designer or tester]
    A --> Review{Reviewer<br/>checks it}
    B --> Review
    Review -- Looks right --> Done([Finished, and you can undo it])
    Review -- Needs a fix --> Fix[One round of fixes] --> Done
    Memory[(Shared memory)] -.-> Lead & A & B & Review
```

| Ready-made teams | Who is in it |
| --- | --- |
| **Build and check** | A lead, a builder and a reviewer |
| **Full team** | A lead, a designer, a coder, a tester and a reviewer |
| **Quick pair** | A lead and two builders |

You choose which AI has each job, and you can make your own teams.

**Give the team rules.** Pick from ready-made sets: *Clean code*, *Security first*, *Test first*, *Quick prototype*, *Web pages for everyone* and *Explain simply*. Change them, write your own, or bring in a rules file you already have.

**You are still the boss.** Approvals, undo and shared memory work as they do in a normal chat. You can stop at any time, or open the team in its own window and watch each step.

> A team uses more of your plan or key than one agent does, because several of them are working. For small jobs, one agent is enough.

## Many agents, one window

Claude Code, Codex, Gemini, Grok, a free model on your own computer: they all work in the same window, on the same project, with the same memory.

### If one gets stuck, another takes over

When an agent is too busy, reaches its limit or sends nothing for 90 seconds, another one you have connected carries on. The chat tells you who took over. You can change the waiting time or turn this off in Settings.

Errors are written as one plain sentence that says what to do. The technical text is there if you want it.

### Swap helpers in the middle of a job

One agent is stuck, or has reached its usage limit? Choose **Switch agent**. Linkit writes a handover note with the goal, the files changed and what is left. You can read and edit the note before it is sent. Then the next agent carries on.

The whole window changes colour too, so you always know who you are talking to.

<p><img src="docs/media/handover.webp" alt="Claude Code hands its task to Codex. The handover note is shown for checking, the window turns from orange to green, and Codex finishes the job." width="100%"></p>

### Ask several AIs at once

Not sure which one is better? Give the same task to several. Each works in its own copy of your project, so nothing real changes. Read the answers side by side and apply the one you like. This costs as much as asking each one separately.

<p><img src="docs/media/compare.webp" alt="Claude Code, Codex and Gemini each write an About page, side by side. The person applies Claude Code's version to the project." width="100%"></p>

### See everything they did

The memory, the task list and the history are shared too. You can always check who did what, and when.

<p><img src="docs/media/memory.webp" alt="The Shared memory page, the Tasks page and the History page, each showing the recipe website work." width="100%"></p>

### Give each one a job

Create roles, such as a reviewer that may only read, and use them in any chat.

## What is this, in plain words?

**Never used AI before? Start here.**

An **AI model** is a program that has learned from a huge amount of writing. You type to it in normal words and it answers in normal words. ChatGPT, Claude and Gemini are well-known ones.

A **coding agent** is an AI that can also *do* things. It can open the files in your project, change them and run programs. Think of a builder who comes to your house, where a chatbot only gives advice over the phone.

There are several of these agents, made by different companies. Each normally lives in a **terminal**, the plain black window where you type commands. And each one starts out knowing nothing about what you did with the others.

**Linkit AI is the site office for all your builders:**

| At a building site | In Linkit AI |
| --- | --- |
| You explain what you want built | You type a message in normal words |
| Different builders have different strengths | Gemini, Claude, ChatGPT's models, Grok and others |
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

<p><img src="docs/media/ask.webp" alt="A person types: Add a dark mode button to my recipe website. Claude Code lists its steps, then asks permission before writing a file. The person chooses Approve once, and the work is finished." width="100%"></p>

## What else you can do

### Start free, or with an AI you already have

If you already pay for Claude or ChatGPT, sign in to Claude Code or Codex with that plan. Otherwise paste a key and start. There are free ways in too:

| Free option | What you get |
| --- | --- |
| **Gemini** | A free key with a Google account. About 20 requests a day to each Flash model and 500 to Flash-Lite |
| **OpenRouter** | A free key. 50 requests a day to its free models |
| **Groq** | A free key, including OpenAI's open models. About 100 requests a day for each model |
| **A local model** | No key and no daily limit. It runs on your own computer |
| **Codex** | May work with a free ChatGPT account, but OpenAI does not promise it |

These limits were checked in December 2026. The companies can change them at any time.

<p><img src="docs/media/keys.webp" alt="The Agents page lists the free options, Gemini, OpenRouter and Groq, each with its own Add key button. Choosing one opens a box to paste the key into." width="100%"></p>

### Run an AI on your own computer

Linkit looks at your computer's memory and graphics and shows which free models will fit. Pick one and it is downloaded for you, together with [Ollama](https://ollama.com), the free program that runs it.

<p><img src="docs/media/local.webp" alt="A list called Models on this computer. It shows the memory, processor and free disk space, then models such as Ornith, Llama and Gemma with their size and how well each one runs here." width="100%"></p>

<details>
<summary><b>Which models can I choose?</b></summary>

| Model | From | Download | Memory your computer needs |
| --- | --- | --- | --- |
| Llama 3.2, 3B | Meta | 2 GB | 8 GB |
| Qwen 3, 4B | Alibaba | 2.5 GB | 8 GB |
| Ornith 9B | Ornith | 5.6 GB | 16 GB |
| Gemma 4, E4B | Google | 9.5 GB | 16 GB |
| GPT-OSS 20B | OpenAI | 14 GB | 24 GB |
| Qwen 3 Coder, 30B | Alibaba | 19 GB | 32 GB |
| Muse Glimmer 1.5, 30B | Meta | 19 GB | 32 GB |
| Nemotron 3.5 Lightning, 30B | NVIDIA | 25 GB | 48 GB |
| Qwen 4, 35B | Alibaba | 37 GB | 64 GB |
| GPT-OSS 120B | OpenAI | 65 GB | 96 GB |

Small models are good for questions and weaker at code. Claude can't be downloaded, because Anthropic runs it only on its own servers.
</details>

### Let it choose the model

With a key you don't have to choose a model. On **Automatic**, short messages go to a fast model and real work goes to a stronger one. If a model is slow or busy, the next one takes over, and each answer shows which model wrote it.

On Google's free tier, Linkit counts your requests and warns you before the day's limit. The count is an estimate, because Google doesn't share the exact number.

### Watch your website change

Making a web page? It opens in a tab beside the chat and updates as the agent works. You can see it at tablet and phone width, and if the page has an error, you can hand that to the agent.

### See every change, in colour

Green lines were added. Red lines were removed. Linkit works this out by comparing your files before and after, so it does not depend on the AI telling the truth about what it did.

<p><img src="docs/media/review.webp" alt="Opening a changed file. The four new lines are highlighted in green." width="100%"></p>

### Change your mind

Undo one file and keep the rest. This works even if you have never used Git.

<p><img src="docs/media/undo.webp" alt="Choosing Undo this change on style.css. The file is marked as undone while the other change stays." width="100%"></p>

### Make it yours

Let the colours follow your agent, or pick one theme and keep it. There is light mode, high contrast, reduced motion, and a quiet background that follows the season where you live, monsoon included. Snow falls around the message box and settles on top of it. One button there changes it to floating particles or turns it off.

<p><img src="docs/media/themes.webp" alt="The same conversation shown in six colour themes: violet, orange, green, blue, purple and silver." width="100%"></p>

### And much more

| Feature | What it does |
| --- | --- |
| **Speak instead of typing** | Your voice is turned into text on your own computer. The first use downloads a speech model of about 200 MB. |
| **Hand it documents** | PDF, Word, Excel, PowerPoint and pictures, including iPhone photos. You can also copy the text out of a picture. |
| **Break down a big goal** | Describe what you want, get a list of small tasks, and keep the ones you agree with. |
| **Set your own rules** | Commands that are always fine, and commands that are never allowed. |
| **Add extensions** | Extra tools, such as a web browser, through the open Model Context Protocol (MCP). |
| **Work like a developer** | Code editor, terminal, split view, project search, Git changes, command palette and focus mode. |

## You stay in control

You choose how much the agents may do alone, and you can change it in any conversation.

| Setting | What it means | Good for |
| --- | --- | --- |
| **Read only** | It can look and explain. It cannot change anything. | Learning how a project works |
| **Ask first** | It asks before every edit and every command. | Everyone, especially at the start |
| **Automatic** | It edits and runs routine checks alone. It still asks when something is risky. | People who know the project well |
| **Allow commands** | It edits and runs commands alone, except ones known to be risky. | Projects you could lose without worry |

Risky things need your yes on every setting: deleting folders, publishing, files outside your project, and files that look like they hold passwords. You can allow extra folders in your own rules.

## Security

An agent can change files and run commands, so it needs limits. This is what happens on **Automatic**:

<p><img src="docs/media/security.svg" alt="Reading a page of your project and running npm test go ahead. Opening .env, or running rm -rf, sudo or git push, asks you first. A command on your block list is refused." width="100%"></p>

| What is protected | How |
| --- | --- |
| **Your keys** | Encrypted with your computer's own secure store: Keychain on a Mac, DPAPI on Windows. If there is no secure store, Linkit refuses to save the key. It never writes one as plain text. |
| **Your secrets** | Passwords and keys are removed before anything goes into logs, history or shared memory. |
| **Your files** | Reading or changing something outside the project asks first. So does opening files that usually hold keys, such as `.env`. |
| **Your computer** | Deleting folders, `sudo`, `git push`, publishing, and scripts straight from the internet always ask, even on **Allow commands**. |
| **Your work** | A private copy is taken before each task, so changes can be shown and undone. This is on unless you turn off checkpoints in Settings. Your own Git history is not touched. |
| **Your privacy** | No Linkit account, no Linkit server, no tracking. Shared memory stays out of Git unless you choose otherwise. |

<details>
<summary><b>Which secrets are recognised</b></summary>

Private key blocks, keys in the formats of OpenAI, Anthropic, Google, GitHub, AWS and Slack, login tokens (JWT), passwords inside web addresses, and anything written like `password=...` or `API_KEY: ...`. An unusual secret can be missed, so do not paste one into a chat.
</details>

<details>
<summary><b>How the app itself is locked down</b></summary>

- The window runs in a sandbox with no access to Node.js or your files. It can only make calls from a fixed list.
- The engine checks who sent each call and validates every value in it.
- A strict Content Security Policy blocks scripts and connections from anywhere else. Links open in your own browser, and only over HTTPS.
- The microphone can be used only in the seconds after you press its button.
- The speech model is checked against a known fingerprint after it is downloaded.
</details>

<details>
<summary><b>What it cannot protect you from</b></summary>

- An installed agent such as Claude Code is its own program and runs with your access. Linkit passes on what it asks. It cannot stop something the agent does without asking.
- Extensions are programs too. Add only ones you trust.
- What you send to an AI company is handled under that company's terms. A local model keeps it on your computer.
- If someone sends you a project with a `.linkit` folder in it, read it first. Agents would read those notes.
</details>

Found a problem? [SECURITY.md](SECURITY.md) says how to report it privately.

## Where your things live

<p><img src="docs/media/your-computer.svg" alt="Your files, chats, memories, history, settings and encrypted keys stay on your computer. Your message, and files the AI reads, go to the AI company you chose, and the answer comes back." width="100%"></p>

- There is **no Linkit account, no Linkit server and no tracking**.
- With an online AI, the model runs at the company that makes it. Your messages, the files the agent reads, and any memories or handover notes you share go to that company under its own terms.
- With a local model, the AI runs on your computer too.
- API keys are encrypted using your computer's own secure storage.

<details>
<summary>The exact folder</summary>

Shared memory is in the `.linkit` folder inside each project:

- `MEMORY.md` holds the notes agents can use, and `ARCHIVE.md` holds old ones.
- `history/` has one file for each conversation.

Git ignores this folder, so it isn't uploaded with your code unless you delete the `.gitignore` file inside it. Linkit adds that file when it makes the folder, so if you made a `.linkit` folder yourself, add a `.gitignore` with a single `*` in it. If you send someone the whole project folder another way, such as a zip, delete `.linkit` from the copy first, because it contains your conversations.

Conversations, tasks, activity and settings are in the app's own folder:

- macOS: `~/Library/Application Support/Linkit AI`
- Windows: `%APPDATA%\Linkit AI`

The app was called NeuroDesk AI before version 0.7. If you used it then, it keeps using the `NeuroDesk AI` folder, so your chats and keys are still there. A project's `.neurodesk` folder is renamed to `.linkit` the first time you use it.

Notes you keep from the agents are stored there too, outside the project.
</details>

## Install it, step by step

You don't need a terminal, and you don't need to know how to code.

### 1. Download it

**[Open the download page](https://github.com/soumith-64/godcli/releases/latest)** and choose the file for your computer. The names also have a version number in them, so look at how they end:

| Your computer | The file ends in |
| --- | --- |
| Windows | `windows-x64.exe` |
| Mac with an Apple chip (M1 or newer) | `mac-arm64.dmg` |
| Mac with an Intel processor | `mac-x64.dmg` |
| Ubuntu, Debian, Mint and similar | `linux-x64.deb` |
| Other Linux | `linux-x64.AppImage` |

Not sure which Mac you have? Open the Apple menu and choose **About This Mac**. If it says **Chip**, choose `mac-arm64.dmg`. If it says **Processor**, choose `mac-x64.dmg`.

Install [Git](https://git-scm.com/downloads) as well. Linkit uses it to show and undo changes.

The files are not signed with a paid certificate, so Windows and macOS warn you the first time. This is how to open them if you trust this project:

<details open>
<summary><b>On Windows</b></summary>

1. Open the file you downloaded.
2. If it says *"Windows protected your PC"*, choose **More info**, then **Run anyway**.
</details>

<details open>
<summary><b>On a Mac</b></summary>

1. Open the file and drag Linkit AI into **Applications**.
2. Open Linkit AI. macOS says that it could not check the app. Close that message.
3. Open **System Settings**, then **Privacy & Security**. Scroll down and choose **Open Anyway**.

You need to do this once for each new version. After an update, macOS may also ask again for your password and for permission to open your project's folder.
</details>

<details open>
<summary><b>On Linux</b></summary>

- **`.deb`:** open it with your software installer. Or run `sudo apt install ./` followed by the file name, in the folder where you saved it.
- **`.AppImage`:** open the file's properties, allow it to run as a program, then open it.

If your system can use the `.deb`, choose that. Some systems, such as Ubuntu 24.04, don't let an AppImage use Electron's sandbox, and there it runs without that protection.
</details>

### 2. Choose how to connect an AI

Linkit does not contain an AI. It connects to one you choose. **You only need one of these.**

| | Good if | What you do |
| --- | --- | --- |
| **A. A key** (easiest) | You want to start quickly | Get a key now and paste it into the app in step 3 |
| **B. An account you already have** | You have a paid Claude plan or a ChatGPT account | On the **Agents** page, find Claude Code or Codex under **Sign in with your account**. One button installs it and opens its own sign-in |
| **C. A local model** | You want privacy and have a strong computer, ideally with 16 GB of memory | On the **Agents** page, pick a model that fits your computer. Linkit downloads it and Ollama for you |

An **API key** is a long password that lets a program use an AI service. Never share one or post it online. Each key works only for the company that gave it to you:

| Key from | Gives you | Cost |
| --- | --- | --- |
| [Google AI Studio](https://aistudio.google.com/apikey) | Gemini models | Has a free tier with limits. On it, Google may use what you send to improve its products |
| [Claude Console](https://platform.claude.com/settings/keys) | Claude models | Pay for what you use, separate from a Claude subscription |
| [OpenAI Platform](https://platform.openai.com/api-keys) | OpenAI models | Pay for what you use, separate from a ChatGPT plan |
| [xAI Console](https://console.x.ai) | Grok models | Pay for what you use |

[OpenRouter](https://openrouter.ai/keys) and [Groq](https://console.groq.com/keys) have free keys too. You can also add Mistral, DeepSeek, LM Studio or any other service that uses the OpenAI format.

### 3. Your first five minutes

1. Follow the short setup. When it says **Choose your agents**, pick the company your key is from and paste the key. Agents you installed are found for you.
2. Leave the permission setting on **Ask first**.
3. Choose **Open folder** and pick a project. No project? Make an empty folder and pick that.
4. Choose **New conversation** and try one of these:
   - *"Explain what is in this folder as if I have never coded."*
   - *"Make a simple web page about my favourite cricket team."*
   - *"Find spelling mistakes in this project and fix them."*
5. When it asks for approval, read what it wants to do, then choose **Approve once** or **Reject**.

### Or run it from the code

You only need this to change the app, or if there is no download for your computer.

<details>
<summary><b>Show the steps</b></summary>

**1. Open a terminal**

- **Mac:** press <kbd>⌘</kbd> <kbd>Space</kbd>, type `Terminal`, press <kbd>Return</kbd>.
- **Windows:** press the <kbd>Windows</kbd> key, type `PowerShell`, press <kbd>Enter</kbd>.
- **Linux:** open the app called Terminal.

A window with a blinking cursor opens. You paste a line, press Enter, and wait for it to finish.

**2. Install two free tools**

- **[Node.js](https://nodejs.org)** runs the app's code. Download the version marked LTS and click through the installer.
- **[Git](https://git-scm.com/downloads)** downloads the project and keeps track of changes.

**Close the terminal and open a new one.** Then check both:

```
node --version
git --version
```

You should see two version numbers. The first one, for Node.js, must be **22.12 or higher**, such as `v22.12.0` or `v24.1.0`.

If it is lower, such as `v20`, you have an old Node.js. Install the LTS version from [nodejs.org](https://nodejs.org) over it. On Windows you can paste this instead:

```
winget install OpenJS.NodeJS.LTS
```

Then open a new terminal and check again.

**3. Download and start Linkit AI**

Paste these one at a time. The third can take a few minutes.

```
git clone https://github.com/soumith-64/godcli.git
cd godcli
npm install
npm start
```

`npm install` also downloads Electron, the program that shows the app's window, which is a little over 100 MB. If your Node.js is too old, it stops and tells you how to update.

`npm start` prepares the app and opens the Linkit AI window.

Next time you only need the `cd godcli` and `npm start` lines.
</details>

## If something goes wrong

<details>
<summary><b>"command not found" or "is not recognized"</b></summary>

The tool is not installed, or the terminal was open while you installed it. Close the terminal, open a new one and try again. If it still fails, repeat the step that installs it.
</details>

<details>
<summary><b>"Cannot find native binding" or "ERR_REQUIRE_ESM"</b></summary>

Your Node.js is too old. Newer copies of Linkit AI say this in plain words when you run `npm install`.

1. Install the LTS version from [nodejs.org](https://nodejs.org). On Windows you can use `winget install OpenJS.NodeJS.LTS`.
2. Close the terminal, open a new one, and check that `node --version` shows 22.12 or higher.
3. Go back to the project with `cd godcli`, then run `npm install` and `npm start`.
</details>

<details>
<summary><b>"Error: Electron uninstall"</b></summary>

Electron, the program that shows the app's window, was not downloaded. In the `godcli` folder, run these two lines:

```
node node_modules/electron/install.js
npm start
```
</details>

<details>
<summary><b>The app can't find Claude Code or Codex</b></summary>

Type `claude --version` or `codex --version` in the terminal. If you see a version number, open the **Agents** page in Linkit and choose **Look again**. If not, use the install button next to it on that page.
</details>

<details>
<summary><b>"Key not accepted"</b></summary>

Copy the key again without spaces, and check that it is from the right company. A Google key doesn't work for Claude, for example. Some companies also need you to add a payment method first.
</details>

<details>
<summary><b>The agent says "Signed out"</b></summary>

Open the **Agents** page and choose **Sign in**, or run `claude` or `codex` in the terminal and sign in there. Linkit never sees your password.
</details>

<details>
<summary><b>Something else</b></summary>

[Open an issue](https://github.com/soumith-64/godcli/issues). Say what you did, what you expected and what happened. A screenshot helps a lot, but check that it doesn't show a key or password.
</details>

## What works today

"Works" means it is built and covered by an automated run on Linux, where the AI's replies are scripted.

| | Status |
| --- | --- |
| Projects, files, editor, terminal, search, Git changes | Works |
| Claude Code and Codex, with approvals, review and undo | Works |
| Gemini CLI, and other agents that speak the Agent Client Protocol | Built. No signed-in turn tried yet |
| Shared memory, tasks, history, handover between agents | Works |
| Orchestra mode | Works with scripted replies. Not tried with real accounts yet |
| Web preview, and moving on from a stuck agent | Works |
| Comparing agents, roles, rules, extensions, split view | Works |
| Documents, text from pictures, speech to text | Works |
| Gemini, Claude, OpenAI, Grok and local models used directly | Built. Gemini has answered short messages with a real key. The others, and tasks that change files, are not tried yet |
| Downloading Ollama and a model inside the app | Works in GitHub's automatic checks on Mac and Windows. Not tried on a person's computer yet |
| GitHub Copilot and Antigravity | Built. Not tried with a real account |
| Taking screenshots | Built. Not tried on a real screen |
| macOS | Installs, starts and answers a message on an Apple chip. Not tried out fully yet |
| Windows | Installs and opens its first page in GitHub's automatic checks. Not tried by a person yet |
| Downloads | [Windows, Mac and Linux](https://github.com/soumith-64/godcli/releases/latest). GitHub installs and opens each one before it is published. None has a paid certificate |

[ROADMAP.md](ROADMAP.md) has the full plan.

## Questions people ask

**Do I need to know how to code?**
Not to try it. You can ask for changes in normal words and ask the agent to explain them. For anything important, have someone who can read the code check it. AI makes mistakes, and it can sound sure while it is wrong.

**Is it free?**
Linkit AI is free and open source under the [MIT licence](LICENSE). The AI companies may charge you, depending on your plan or key. Local models are free.

**Can it break my project?**
An agent can make a bad change, like a person can. That is why **Ask first** shows you each one and why you can undo it. Undo covers files in your project. It can't reverse what a command did elsewhere, so read commands before you approve them.

**Does it work without the internet?**
The app opens and your files, chats and memories are there. Online AIs need the internet to answer. A local model doesn't, once it is downloaded.

**Why not use each agent's own app?**
If one agent does everything you need, that may be the better choice. Linkit helps when you use more than one, or want one place to see, approve and undo what they do.

## Words you will meet

| Word | Meaning |
| --- | --- |
| **Agent** | An AI that can act on your files, not only chat |
| **Orchestra** | Several agents working on one task as a team |
| **Project** | A folder with the files of one thing you are making |
| **Terminal** | A window where you type commands to your computer |
| **Diff** | A before-and-after view of a file |
| **Git** | A tool that remembers every saved version of a project |
| **API key** | A long password that lets a program use an AI service |
| **Local model** | An AI that runs on your own computer |
| **Token** | A small piece of a word. AI use is measured in tokens |
| **Context** | How much an AI can keep in mind at once |
| **Open source** | Software whose code anyone may read and improve |

## The scrolling tour

There is also a page where the screen recording moves as you scroll. GitHub can't run it inside a README, so download the project and open [`docs/index.html`](docs/index.html) in your browser.

## Architecture

You don't need this part to use the app. It is for the curious.

<p><img src="docs/media/architecture.svg" alt="The window you see, made with React and locked in a sandbox, talks to the engine through a fixed list of checked calls. The engine holds the agent manager, shared memory, permission policy, checkpoints, key store, and files, Git and terminal. Below it are the agent programs, models used with your key, your project and the app folder." width="100%"></p>

### What happens when you send one message

```mermaid
sequenceDiagram
    actor You
    participant App as Linkit AI
    participant Memory as .linkit
    participant Agent as Claude, Codex, Gemini...
    You->>App: "Add a tomato chutney recipe"
    App->>App: Take a private copy, for undo
    App->>Memory: Which notes fit this message?
    Memory-->>App: "Always write amounts by the handful"
    App->>Agent: Your message and the notes
    Agent->>App: I want to write chutney.html
    App->>You: Is this all right?
    You->>App: Approve
    App->>Agent: Go ahead
    Agent-->>App: Done
    App->>App: Compare the files before and after
    App->>Memory: Write down what was done
    App->>You: The answer, and every changed line
```

### Where the code is

```
godcli/
├── src/
│   ├── main/                the engine
│   │   ├── agents/          one file for each kind of agent, the manager and Orchestra
│   │   │   └── direct/      models used with a key, or through Ollama
│   │   ├── services/        shared memory, permissions, undo, keys, Git, files
│   │   ├── media/           documents, text in pictures, speech
│   │   ├── db/              chats and settings, in SQLite
│   │   └── ipc.ts           every call the window may make, checked
│   ├── preload/             the narrow bridge between the two
│   ├── renderer/            the window, in React
│   └── shared/              types and colour themes used by both
├── tests/                   unit, integration, and runs of the real app
└── docs/                    this page's pictures, and the scrolling tour
```

<details>
<summary><b>Choices we made, and why</b></summary>

| Choice | Why |
| --- | --- |
| Memory as text files, not a database | You and any agent can read it, and it moves with the project |
| Your own installed `claude` and `codex` | They sign in by themselves, and Linkit never sees your login |
| Changes are measured by comparing files | It does not depend on what the AI says it did |
| Undo copies are kept outside your project | Your own Git history is never touched |
| Short messages go to a fast model | A quick question should get a quick answer |
</details>

[ARCHITECTURE.md](ARCHITECTURE.md) goes deeper.

## For developers

Electron, React, TypeScript, SQLite, Monaco and xterm.js. The window is sandboxed with no Node access, and every call from it is typed, allowlisted and validated.

| Agent | How it connects |
| --- | --- |
| Claude Code | Official Agent SDK, running your installed `claude` |
| Codex | `codex app-server` |
| Gemini, Claude, OpenAI, Grok, Ollama and OpenAI-format services | Called directly with your key |
| Gemini CLI | `gemini --acp` |
| GitHub Copilot | Agent Client Protocol |
| Antigravity | `agy acp` |
| Yours | Any command that speaks the [Agent Client Protocol](https://agentclientprotocol.com) |

| Command | Does |
| --- | --- |
| `npm run dev` | Start with live reload |
| `npm test` | Unit and integration tests |
| `npm run typecheck`, `npm run lint` | Check types and lint |
| `npm run e2e` | Build, then drive the real app. Needs `claude` and `codex` installed, but no account |
| `npm run dist:win`, `npm run dist:mac`, `npm run dist:linux` | Build unsigned installers into `release/`. Nothing is uploaded |

Read [ARCHITECTURE.md](ARCHITECTURE.md) for how the parts fit together and [AGENTS.md](AGENTS.md) for the project's rules. The clips on this page are made by the scripts in [`docs/media/src`](docs/media/src), so they can be filmed again when the app changes.

## Help build it

You don't have to write code. Trying the app on a Mac or Windows PC and reporting what happened is the most useful thing right now. Clearer words and translations help too.

To change code, start with [CONTRIBUTING.md](CONTRIBUTING.md). It has the setup, the checks to run and good first places to help. Everyone is expected to follow the [code of conduct](CODE_OF_CONDUCT.md), and security problems go through [SECURITY.md](SECURITY.md), not a public issue.

---

<div align="center">
Linkit AI is not affiliated with Anthropic, OpenAI, Google or xAI. Product names belong to their owners.
</div>
