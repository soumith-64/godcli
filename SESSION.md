# Session notes

Newest first. Update after every milestone.

## 2026-12-25: Muse Code, and install lines typed as a command (0.8.4)

**Prompted by the owner**, who installed Meta's Muse Code and added its install line as an agent.

- Muse Code is on the Agents page with install, sign-in and key. Linkit starts it with `muse acp`. Not tried with the real program: the build machine cannot reach Meta's site.
- The form for adding an agent recognises a line that installs a program and offers to run it in the terminal. An agent already saved with such a line says what is wrong and no longer runs it.

## 2026-12-25: the README leads to the downloads

- The install section starts with the five downloads and how to open them on each system. Running from the code is now a folded part at its end. The tour page has the same steps.
- The names of the files are given by their endings, because the version in them changes with each release.

## 2026-12-25: links and copying in the terminal (0.8.3)

**Asked for by the owner**, who could not open or copy a sign-in link.

- The app's own permission rule refused every write to the clipboard, so no Copy button worked anywhere. The app's pages may now write to it, and still not read it.
- A click opens an `https` link in the browser and a server on this computer in the preview, also when the address takes several lines. Pointing at a link shows its real address.
- Cmd+C, or Ctrl+C with something selected, copies. A right click offers copy and paste in every text field.

## 2026-12-24: Mac and Linux downloads with each release (0.8.2)

**Asked for by the owner.** `installers.yml` replaces `windows.yml`. It builds the Windows `.exe`, a `.dmg` each for Apple and Intel Macs, and a `.deb` and an AppImage for Linux on Intel and AMD processors. Each is installed and opened on GitHub's machines, and a release is only published when all of them open.

- The Mac app has no Developer ID signature, so macOS asks people to allow it in System Settings.
- The Linux files are built on Ubuntu 22.04 so that they start on older systems too. Where the system forbids Electron's sandbox to an AppImage, as Ubuntu 24.04 does, the AppImage runs without it; the `.deb` keeps it.

## 2026-12-24: empty answers are asked again (0.8.1)

- A model that ends without a word is asked once more, and then an error says so. A small local model did this in GitHub's Windows check and it had counted as a finished answer.

## 2026-12-24: a new agent knows the past work for few tokens (0.8.0)

**Asked for by the owner.** A new agent should know what the last one did without reading the whole memory.

- `memoryGuide` gives a summary once in each session. It has a fixed size. Notes the app wrote are cut to the outcome, and at most three are sent with one message.
- Chats that changed nothing leave no note, so the summary names the latest of them.
- Handover notes are shorter, and list the newest files first. They used to drop the newest when there were many.
- History shows about how many tokens the memory took.
- Measured with OpenAI's o200k tokenizer on a made-up project with 25 finished tasks, in tokens: a new conversation went from 1,696 to 658, and taking over a chat from 821 to 633. Reading the files whole would be about 11,000.

## 2026-12-24: the film and README show Linkit AI and Orchestra

- Filmed again in the renamed app. New scenes: who learned and used each note, Orchestra, and local models. The film is now two minutes.
- The README adds Orchestra, free options, local models, web preview and the Windows download. The tour page has the same steps.
- `docs/media` and `docs/index.html` show 0.7.0, before account sign-in moved to the top of the Agents page.

## 2026-12-24: a film, and a README led by shared memory

**Asked for by the owner.** Shared memory as the main highlight, a highly animated video on GitHub, and a full README with diagrams, architecture, structure and security.

**Changed**
- `docs/media/film.mp4`: 94 seconds, made by `docs/media/src/trailer.html` and `trailer.mjs` from the frames of `record.mjs`. `film.webp` is its short loop for the top of the README.
- `record.mjs` tells Claude Code a rule, then asks Codex and Gemini. It stops if the app did not really give them the note.
- New animated pictures from `diagrams.py`: shared memory, architecture and security. Each line in the security one is what `policy.ts` decides on Automatic.
- README and the scrolling page start with shared memory.

## 2026-12-24: macOS asking for the password no longer stops the app (0.7.5)

After an update macOS also asks for the Mac password before the app may read saved keys, and the app stood still until then. `Credentials.unlock` now reads them with Electron's asynchronous call, a notice says what the question is for, and agents without a saved key connect meanwhile.

## 2026-12-24: macOS asking about a folder no longer stops the app (0.7.4)

This is the real cause of the stuck first starts on the owner's Mac; the entry below about 0.7.3 blamed the wrong thing. The project was in Downloads. After each update macOS asks again whether the app may open that folder, and the file watcher waited for the answer on the main thread, so nothing else ran for 85 seconds. `askForFolder` now asks first without blocking, the window opens meanwhile and says what macOS is asking, and a refusal is explained.

Tried on the owner's Mac: the folder question no longer blocks. A Developer ID signature would end both questions after updates.

## 2026-12-24: agents connect even when the window is covered (0.7.3)

On the owner's Mac no agent connected for 98 seconds after the first start of 0.7.2. The window had been drawn after 2.4 s, but the app waited for its `show` event, which macOS sends only once the window is not covered by others. That this was the case is a deduction from the log and Electron's behaviour. The app now goes on when the window is ready, and after five seconds at the latest.

Merging twice in a row cancelled the release of 0.7.1. Builds on `main` are no longer cancelled.

## 2026-12-24: installing Ollama on Windows (0.7.2)

GitHub's Windows check refused the genuine installer: started from PowerShell 7, Windows PowerShell inherits modules it cannot load and reads no signature. The app now leaves that setting out, and says so when a signature cannot be read.

Ollama's own script also shows a second trap. Ollama starts at the end of its own installation and kept the installer's output open, which the app was waiting on. It now waits for the installer alone, and then for the copy of Ollama that is already starting. The same check passed on macOS.

## 2026-12-24: signing in with an account comes first

**Asked for by the owner**, who could not find Claude Code and Codex any more: they were below the free services.

- The Agents page starts with "Sign in with your account". One button installs an agent, opens its sign-in when the installation is done, and the agent then connects by itself (`lib/connect.ts`).
- Each agent takes less room; its version and abilities are under "Details".
- Agents that are not set up can be chosen in the message box and in onboarding, and lead to the Agents page.
- On a Mac, Codex is also found inside the ChatGPT app. Found on the owner's Mac; not run from there yet.

## 2026-12-24: the app is called Linkit AI

**Asked for by the owner.** It was NeuroDesk AI until now, and the project folder was `.neurodesk`. Notes below use the new names.

- `src/main/home.ts` keeps using the old data folder, database and keychain name on a computer that has them, so chats, settings and saved keys stay. A new installation uses the new names.
- A project's `.neurodesk` folder is renamed to `.linkit` the first time the project is used.
- The colour theme's id stays `neurodesk`, because it is stored in people's settings.
- The installers are `Linkit-AI-<version>-...`, and the app id is `ai.linkit.desktop`. On a Mac it installs beside the old app, which should be removed.

**Not checked.** That a key saved on a Mac under the old name can still be read.

## 2026-12-24: Orchestra, a live window, visible memory and local models (0.7.0)

**Asked for by the owner.** Shared memory as the headline, a team mode with rule sets, a separate window that shows what an agent does, no raw errors, moving on from slow agents, and local models that fit the computer.

**Changed**
- Orchestra page (`agents/orchestra.ts`, `shared/orchestra.ts`, `features/Orchestra.tsx`): a lead plans at most five steps, members do them, a reviewer checks. Teams and rules are ready made, and people can write their own.
- `?activity=<id>` opens `features/Activity.tsx` in its own window. It shows only what agents report.
- `shared/problems.ts` turns errors into one plain sentence; the raw text stays under "Technical details". A lost connection is tried once more without a word.
- An agent that sends nothing for 90 s is replaced by another connected one (`watch` in `manager.ts`; four times longer for local models). The chat says who took over. It can be turned off in Settings, Agents.
- Shared memory shows who learned a note and who used it (`MemoryFlow.tsx`, `Notes.tsx`).
- `services/hardware.ts` reads memory, processor, graphics and disk space. It stays on the computer. `shared/local-models.ts` says which models fit. `services/ollama-setup.ts` downloads Ollama from ollama.com, checks its signature and starts it, then the model is downloaded and connected.
- Anthropic offers no Claude to download, and Amazon's open model needs a server (checked 24 December 2026). The app says so and never puts another model under those names.

**Checked on Linux.** Unit and integration tests, and the end-to-end run with scripted models.

**Not checked.** Installing Ollama on Windows or macOS: the `local-models` job in `check.yml` does it, but has not run. Orchestra with real accounts. Anything here by hand on a Mac or on Windows.

## 2026-12-24: web preview, busy models, commands without asking, Windows download

**Asked for by the owner.** An in-app web preview, moving on when a model is busy, letting agents run commands, and an `.exe` people can download from GitHub.

**Changed**
- Web preview tab (`Preview.tsx`, `state/preview.ts`): project pages through the `preview:` protocol, and servers on this computer. It loads again when files change, has tablet and phone widths, and offers a page's errors to the agent. Hidden files and credentials are never served.
- `run_command` takes `background`, for web servers (`services/servers.ts`). They are listed under Running and end with the app.
- A Google model the person chose no longer has to answer alone: when it is busy or used up, another Google model answers and the app says so (`switchWhenBusy`). `limitFallback` now also covers an agent that is too busy.
- "Allow commands" permission (`full`, stored as `automatic` with `run_all`), and "Allow all commands here" on an approval. Commands recognised as risky, blocked commands, credentials and files outside the project still ask.
- `windows.yml` builds the installer, installs it, opens it, and publishes a release when a new version number reaches `main`.

- "Free to use" on the Agents page: Gemini, OpenRouter (Automatic uses only its free models), Groq, local models, and Codex with a ChatGPT account. OpenAI's own way to share a ChatGPT plan with other apps covers only Plus and Pro (checked 24 December 2026), so it is not a free route.
- Local models are downloaded in the app (`services/local-models.ts`), and Ollama is started when it is installed but closed. They answer one at a time, and Compare can use several of them.
- Everything that is ready connects by itself at the start (`connectAll`), and an agent being installed or signed in connects when it is done (`expect`). What the person disconnected stays away.
- Each folder has one chat it returns to (`chatId`). New tabs go to the end, the live view is no longer a tab, and the agent named at the top is the one in the folder's chat instead of the default.

**Not checked.** On a Mac, on Windows by hand, with a real model, or with a real OpenRouter, Groq or Ollama.

## 2026-12-24: faster tasks, and files and commands shown live

**Asked for by the owner.** Faster execution, a terminal that is easy to find, and the files an agent writes shown as it works.

**Changed**
- Small, clear work (`isBrief`) starts with low thinking on Gemini Flash. It returns to Google's default after six steps or as soon as something fails.
- The model gets the project's file names at the start and is asked to do several things in one reply. Neighbouring reads run together. A command is skipped when an earlier step in the same reply failed.
- Search reads 32 files at a time. A busy command updates the window about 12 times a second instead of for every line. The window no longer waits for the login shell.
- The log records the time for each tool, the wait for approval and the whole turn.
- `Live.tsx`: files and commands beside the conversation, opened by `follow` in `state/live.ts` when the agent starts one. A file is marked as proposed until it is approved. Google sends a whole file at once, so it appears at once; there is no made-up typing.
- "Terminal" is in the bar on the left. The button at the top right is now "Bottom panel".

**Checked on Linux.** 124 tests, and the end-to-end run from source with a scripted Google.

**Not checked.** How much time this saves with the real Google service.

## 2026-12-24: README and tour match the project memory files

The README explains `.linkit`, and the clips and video were filmed again with it, the names beside the icons and the snow. `encode.mjs` crops the clips for the wider bar on the left.

## 2026-12-24: shared memory in the project folder

**Asked for by the owner.** Memory as text files in the project instead of the database, collected and given to every agent without setting anything up, and something playful around the message box.

**Changed**
- `.linkit/MEMORY.md`, `ARCHIVE.md` and `history/`, made when a project is opened. Old memories move out of the database the first time a project is used; the database file is backed up first.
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
