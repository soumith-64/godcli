Linkit AI puts your coding agents in one window, with memory they share. This is an early version.

## Which file do I need?

| Computer | File ending in |
| --- | --- |
| Windows | `windows-x64.exe` |
| Mac with an Apple chip (M1 or newer) | `mac-arm64.dmg` |
| Mac with an Intel processor | `mac-x64.dmg` |
| Ubuntu, Debian, Mint and similar | `linux-x64.deb` |
| Other Linux | `linux-x64.AppImage` |

You do not need Node or a terminal. The app uses [Git](https://git-scm.com/downloads) to review and undo changes, so install that too.

## Windows

Open the file. Windows may say "Windows protected your PC", because the file is not signed with a paid certificate. If you trust this project, choose **More info**, then **Run anyway**.

## Mac

1. Open the file and drag Linkit AI into Applications.
2. Open Linkit AI. macOS says that it could not check the app, because it is not signed with a paid Apple certificate. Close that message.
3. If you trust this project, open **System Settings**, then **Privacy & Security**, scroll down and choose **Open Anyway**. This is needed once for each version.

## Linux

- `.deb`: open it with your software installer, or run `sudo apt install ./` followed by the file name.
- `.AppImage`: allow it to run as a program in the file's properties, then open it. On systems that do not let it use Electron's sandbox, such as Ubuntu 24.04, it runs without that protection, so prefer the `.deb` there.

## First steps

Sign in to an agent or add a key on the Agents page. A free key from [Google AI Studio](https://aistudio.google.com/apikey) is enough to begin.

`SHA256SUMS.txt` lets you check that your download is complete and unchanged.

## What has been tested

GitHub built these files from the code of this version, installed each one and opened its first page. The full app was driven step by step on Linux only. Please [report](https://github.com/soumith-64/godcli/issues) what goes wrong.
