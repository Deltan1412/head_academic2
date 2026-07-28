# Head Academic — Installation Guide

This guide shows you how to install the **Head Academic** desktop app on a Mac, from zero to a working app.

There are two ways to install:

- **Way A — from the installer file (`.dmg`)** → fast and easy. Use this if you already have the file `Head Academic-3.0.0-arm64.dmg`.
- **Way B — build it from the source code** → use this if you don't have the installer file, or you want to develop the app.

Both ways need **Step 1** first. Do the steps in order.

---

## What you need

| Requirement | Why |
|---|---|
| A Mac with an **Apple Silicon** chip (M1, M2, M3, M4…) | The app is built for this chip. |
| A **Claude subscription** (Pro or Max) | The app's AI runs on your Claude account. |
| Internet connection | For downloads and the AI. |

> Not sure which chip your Mac has? Click the **** menu → **About This Mac**. If it says "Apple M1/M2/M3/M4", you are good.

---

## Step 1 — Install Claude and log in (required)

The app does not have its own AI login. It uses the **Claude** command-line tool installed on your Mac. You only do this once.

1. Open the **Terminal** app (press `Cmd + Space`, type `Terminal`, press Enter).

2. Copy and paste this line, then press Enter:

   ```bash
   curl -fsSL https://claude.ai/install.sh | bash
   ```

3. When it finishes, close the Terminal window, open a **new** one, and type:

   ```bash
   claude
   ```

4. Claude starts and asks you to log in. Follow the instructions on screen and log in with your **Claude subscription account** (it opens a browser page).

5. When you are logged in, type `/exit` to leave Claude.

✅ **Check:** type this in Terminal and press Enter:

```bash
ls ~/.local/bin/claude
```

If it prints the path (no "No such file" error), Step 1 is done.

---

## Way A — Install from the `.dmg` file

### Step 2 — Copy the app to the Mac

1. Get the file **`Head Academic-3.0.0-arm64.dmg`** onto the Mac (AirDrop, USB drive, or download).
2. Double-click the `.dmg` file.
3. In the window that opens, **drag the Head Academic icon into the Applications folder**.
4. Close the window and eject the disk image (right-click it on the Desktop → Eject).

### Step 3 — Allow the app to open (one time only)

Because the app is not from the App Store, macOS blocks it the first time and shows a message like *"Head Academic is damaged and can't be opened"*. **The app is not damaged** — this is just a security lock. Remove it:

1. Open **Terminal**.
2. Paste this line and press Enter:

   ```bash
   xattr -dr com.apple.quarantine "/Applications/Head Academic.app"
   ```

You only ever do this once.

### Step 4 — First launch

1. Press `Cmd + Space`, type **Head Academic**, press Enter.
2. You will briefly see a small "starting the server…" window, then the app opens.
3. Click **New chat** and send a short message like *"hello"*. If you get a reply, everything works. 🎉

On the very first launch, the app creates its own folder at `~/head_academic/` where all your courses, chats, and notes are stored.

**You are done.** The rest of this guide is optional extras and help if something goes wrong.

---

## Way B — Build from the source code

Only follow this if you skipped Way A. You need two extra tools:

### Step 2 — Install the build tools

1. Install **Node.js** (version 20.12 or newer): download the "LTS" installer from <https://nodejs.org> and run it.
2. Install **Git** if you don't have it — in Terminal, type `git --version`; if macOS offers to install "command line developer tools", click Install.

✅ **Check:** `node --version` in Terminal prints `v20.12` or higher.

### Step 3 — Download the code and install its packages

In Terminal, run these lines one at a time:

```bash
git clone <YOUR-REPO-URL> head_academic2
cd head_academic2/server && npm install
cd ../web && npm install
cd .. && npm install
```

✅ **Check:** this must print a folder name, not an error:

```bash
ls server/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64
```

### Step 4 — Build the app

```bash
npm run dist
```

Wait a minute or two. When it finishes, your installer is at:

```
release/Head Academic-3.0.0-arm64.dmg
```

and the ready app is at `release/mac-arm64/Head Academic.app`.

### Step 5 — Install and launch

Copy the app into Applications and open it:

```bash
cp -R "release/mac-arm64/Head Academic.app" /Applications/
open "/Applications/Head Academic.app"
```

Click **New chat**, send *"hello"*, and check you get a reply. 🎉

> **If the build fails with "Electron failed to install correctly"**, npm's downloader glitched. Fix it with these three lines, then run `npm run dist` again:
>
> ```bash
> curl -L -o /tmp/electron.zip https://github.com/electron/electron/releases/download/v33.4.11/electron-v33.4.11-darwin-arm64.zip
> rm -rf node_modules/electron/dist && unzip -q /tmp/electron.zip -d node_modules/electron/dist
> printf 'Electron.app/Contents/MacOS/Electron' > node_modules/electron/path.txt
> ```

---

## Optional settings

All optional settings live in **one small file**:

```
~/Library/Application Support/head_academic/config.json
```

Create it if it doesn't exist. Everything in it is optional. Full example:

```json
{
  "vaultDir": "/Users/you/head_academic2/vault",
  "guidancePath": "/Users/you/head_academic2/head_academic_v3.md",
  "gammaApiKey": "sk-gamma-xxxxxxxx"
}
```

| Setting | What it does |
|---|---|
| `gammaApiKey` | Your Gamma API key. With it, finished lessons are pushed to Gamma as real slide decks. Without it, decks are saved as markdown files instead — everything else still works. |
| `vaultDir` | Use a specific folder for all app data (for example the `vault/` folder inside the git repo, so it stays version-controlled). Leave it out to use the default `~/head_academic/vault`. |
| `guidancePath` | The house-style file the AI follows. Leave it out to use the default copy. |

After editing this file, quit and reopen the app.

---

## Everyday things to know

- **Closing the window quits the app.** If lessons are still generating, the app warns you first — quitting would lose that work.
- **Your data is plain files.** Chats, courses, and lessons are markdown files in your vault folder. Deleting the app never deletes your data.
- **Stay logged in to Claude.** If chat ever stops with an auth error, open Terminal, run `claude`, and log in again.
- **Copy and paste work normally** (`Cmd+C`, `Cmd+V`), and Gamma deck links open in your normal browser.

---

## If something goes wrong

| Problem | Fix |
|---|---|
| *"Head Academic is damaged and can't be opened"* | It's not damaged. Run the quarantine command from Way A, Step 3. |
| App opens, but chat replies with an auth error | Run `claude` in Terminal and log in again. Also check `ls ~/.local/bin/claude` prints a path. |
| *"Head Academic failed to start"* dialog | Read the message — it shows the real error. The full log is at `~/Library/Logs/Head Academic/server.log`. |
| Slide decks are not appearing in Gamma | Add your `gammaApiKey` to the config file (see Optional settings), then restart the app. |
| A lesson is stuck on "generating" after a crash | Open the lesson in the Materials panel and press **Stop** — it resets to pending so you can generate it again. |
| Want a clean start | Quit the app and delete the vault folder (default `~/head_academic/`). ⚠️ This deletes all chats and courses. |

---

## Updating the app (after code changes)

1. Quit the app.
2. In the repo folder: `npm run dist`
3. Replace the installed copy:

   ```bash
   rm -rf "/Applications/Head Academic.app"
   cp -R "release/mac-arm64/Head Academic.app" /Applications/
   ```

Editing the house-style file or vault notes needs **no** rebuild — the AI reads them fresh on every turn.

---

## Uninstalling

Deleting the app **never deletes your chats and courses** — they are plain files in your vault folder, outside the app.

**Basic:** quit the app, then drag **Head Academic** from Applications to the Trash. Done.

**Full cleanup** (also removes settings, caches, and logs):

```bash
rm -rf "/Applications/Head Academic.app"
rm -rf "$HOME/Library/Application Support/head_academic"   # your config.json
rm -rf "$HOME/Library/Application Support/Head Academic"   # internal cache
rm -rf "$HOME/Library/Logs/Head Academic"                  # logs
```

**Only if you want your data gone too** — this erases all chats and courses, there is no undo:

```bash
rm -rf ~/head_academic
```

(If your config pointed the vault at a git repo instead, just leave the repo alone — the data stays safe there.)

> **On the Mac you build on:** Spotlight can still find and launch the build copy of the app
> inside the repo, at `release/mac-arm64/Head Academic.app`. Delete that folder too (or the
> whole `release/` folder) — `npm run dist` recreates it anytime. The `.dmg` file is fine to
> keep; Spotlight does not launch apps from inside it.

The Claude command-line tool is separate and is not removed by any of the above.
