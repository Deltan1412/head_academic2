# head_academic v3 → one-click desktop app on **macOS (MacBook)**

**Status:** ✅ implemented (2026-07-29). Companion to `DESKTOP_APP_PLAN.md` (Linux). This one is standalone — you can execute it without reading the other — but the deep rationale for the shared architecture lives there.

> Implementation notes vs. this plan: auth went straight to the delta-② fallback (`pathToClaudeCodeExecutable` → the installed `~/.local/bin/claude`), so **all** SDK platform binaries are excluded from the bundle (~150 MB saved) and no Keychain prompt appears. `server/.env` is never packaged — the Gamma key belongs in `~/Library/Application Support/head_academic/config.json` (`"gammaApiKey"`). Lifecycle is quit-on-close. The vault stays in this repo via that same config file.

---

## 1. Context

Same goal as the Linux plan: replace "run `dev.sh`, get two terminal windows, open `localhost:5173` yourself" with **double-click one icon in Applications → the app opens in its own window**.

The architecture is identical. What changes on a MacBook is a specific, finite set of platform realities — nine of them, in §3. Two are genuinely blocking and are the reason this needs its own document.

**Assumed:** a MacBook you have physical access to. Apple Silicon (M1–M4) is the default path; Intel notes are marked `[Intel]`.

---

## 2. Target architecture (unchanged from Linux)

```
┌─ Electron main process (desktop/main.mjs) ──────────────────┐
│  1. pick a free port                                         │
│  2. spawn server: process.execPath + ELECTRON_RUN_AS_NODE=1  │
│     env: PORT, VAULT_DIR, GUIDANCE_PATH, WEB_DIST            │
│  3. poll /api/health until ok (splash meanwhile)             │
│  4. BrowserWindow.loadURL('http://127.0.0.1:PORT')           │
│  5. on quit → SIGTERM the child                              │
└──────────────────────────────────────────────────────────────┘
             ▼
┌─ Express (127.0.0.1:PORT) ──────────────────────────────────┐
│   /api/*   existing routers (unchanged)                      │
│   /*       express.static(web/dist)   ← NEW                  │
└──────────────────────────────────────────────────────────────┘
             ▼
   ~/head_academic/vault/  +  head_academic_v3.md   (outside the .app)
```

**The key move, and why the frontend needs zero changes:** every API call in `web/src/` is a bare relative path (`/api/...`) — no base-URL constant, no `VITE_*` var, nothing pinned to `:3000`. Serving the built SPA from Express and loading `http://127.0.0.1:PORT` (**not** `file://`) makes them all resolve correctly, keeps the SSE stream in `web/src/lib/sse.ts:17` working, and makes CORS moot.

---

## 3. The nine macOS deltas

### 🔴 Blocking

**① The Claude binary is a per-platform optional dependency — you cannot build the Mac app from this Linux machine.**

Verified from `server/package-lock.json`: `@anthropic-ai/claude-agent-sdk@0.3.214` declares eight `optionalDependencies`, one per platform, including `-darwin-arm64` and `-darwin-x64`. `npm install` fetches **only the one matching the current machine**. This Linux box has `linux-x64` + `linux-x64-musl` and **no darwin binary whatsoever**.

So: **`git clone` on the MacBook and `npm install` there.** Don't copy `node_modules` across.

> `npm install --os=darwin --cpu=arm64` can cross-install, but that flag needs npm ≥10 and this box has 9.2.0. Irrelevant anyway — `electron-builder` cannot produce a `.dmg` from Linux (that needs macOS tooling), and on Apple Silicon every binary must carry at least an ad-hoc signature, which needs `codesign`. Build on the Mac.

**② Auth lives in the macOS Keychain, not a file.**

On Linux the Agent SDK reads `~/.claude/.credentials.json`. On macOS, Claude Code stores its OAuth credentials in the **login Keychain** instead. Keychain access is gated per *accessing binary*, and your app will be an unsigned/ad-hoc-signed Electron build — not the Anthropic-signed `claude` CLI that was originally granted access.

Expect a system prompt on first agent turn: *"head_academic wants to use your confidential information stored in Claude Code-credentials."* Click **Always Allow**.

Two things to watch: the prompt may reappear after a rebuild (an ad-hoc signature isn't stable across builds), and if it's *denied* rather than prompted, agent turns will fail with an auth error and no obvious cause.

**Test this in Phase 0, step 3 — before building anything.** If it misbehaves, the fallback is the SDK's `pathToClaudeCodeExecutable` option pointed at your Homebrew/npm-installed `claude` CLI: that binary is Anthropic-signed and already holds the Keychain grant, sidestepping the issue entirely — and it drops ~250 MB off the app as a bonus.

### 🟡 Will silently break things if missed

**③ No application menu → Cmd+C / Cmd+V / Cmd+A stop working.**

An Electron app with no menu on macOS has no keyboard shortcuts. This app is a chat composer plus a markdown editor (`MaterialViewer.tsx`) — unusable without copy/paste. On Linux this doesn't come up.

Fix: `Menu.setApplicationMenu(Menu.buildFromTemplate([...]))` with the standard `{ role: 'appMenu' }`, `{ role: 'editMenu' }`, `{ role: 'viewMenu' }`, `{ role: 'windowMenu' }` roles. Five lines, non-negotiable.

**④ Closing the window does not quit the app.**

macOS convention: the app stays in the Dock with no windows. The Linux plan kills the server child on window close — do that here and you get a Dock icon that reopens to a dead backend.

Pick one and implement it deliberately:
- **Quit on close** (simplest, recommended): `app.on('window-all-closed', () => app.quit())` — no `process.platform` exemption, i.e. deliberately un-Mac-like but honest for a single-window tool.
- **Stay resident:** keep the server alive, and handle `app.on('activate')` to recreate the window pointed at the still-running port.

Whichever you choose, `before-quit` must still SIGTERM the child, and Cmd+Q must be caught by the in-flight-generation guard (§4, Phase 2 step 9).

**⑤ App Nap / background throttling.**

macOS aggressively throttles timers in backgrounded windows — more so than Linux. `MaterialsPanel.tsx:53` polls every 4 s and `ThinkingBubble.tsx:9` ticks every 1 s, and the SSE connection must survive the app being behind another window during a long generation.

Fix: `webPreferences: { backgroundThrottling: false }`. Verify by starting a course generation, hiding the app for two minutes, and confirming progress kept flowing.

**⑥ Gatekeeper quarantine.**

An unsigned/ad-hoc app downloaded or copied around gets quarantined; macOS reports *"head_academic is damaged and can't be opened"* — a misleading message that has nothing to do with corruption.

Fix, once, after install: `xattr -dr com.apple.quarantine /Applications/head_academic.app`. (Right-click → Open also works for the first launch.) A locally-built app usually escapes this, but note it so the error is recognizable if it appears.

### 🟢 Mechanical

**⑦ The vault path must be configurable — it cannot be baked in.**

The Linux plan bakes `/home/tony/Documents/GitHub/head_academic2/vault` in as a default. That path does not exist on macOS (`/Users/<you>/…`). So the config-override file that was *optional* on Linux is **mandatory** here.

Resolution order for `VAULT_DIR` and `GUIDANCE_PATH`, resolved in `desktop/main.mjs`:
1. `~/Library/Application Support/head_academic/config.json` — `{ "vaultDir": "...", "guidancePath": "..." }`
2. repo-relative paths when `!app.isPackaged` (dev mode)
3. `~/head_academic/vault`, seeded on first run by copying `vault/memory/` + `vault/templates/` + `head_academic_v3.md` out of the app's resources

The vault must live **outside** the `.app` bundle regardless — a signed bundle's contents are read-only and writing into them invalidates the signature.

> Keep the vault inside your git clone if you want `vault/memory/` and `head_academic_v3.md` to stay version-controlled and hand-editable (they are today, and the README tells you to edit the corpus by hand). Just point `config.json` at the clone.

**⑧ `dev.sh` doesn't work on macOS.**

It probes for `ptyxis`/`gnome-terminal`/`konsole`/`xterm` (none exist) and uses `ss -ltn` (Linux-only). Either port it — `osascript -e 'tell app "Terminal" to do script "..."'` plus `lsof -nP -iTCP:5173 -sTCP:LISTEN` — or skip it, since the Electron shell replaces it. Worth 15 minutes only if you'll develop on the Mac.

**⑨ Case-insensitive filesystem.**

APFS is case-insensitive by default; ext4 is not. Course slugs under `vault/courses/<slug>/` that differ only in case would collide on the Mac and not on Linux. Low risk (slugs are generated lowercase), but it's the kind of thing that only shows up once. No action — just know it.

---

## 4. Step-by-step plan

### Phase 0 — On the MacBook, de-risk before writing anything

Three unknowns, ~30 minutes, all cheaper to learn now:

1. **Toolchain.** Node **≥ 20.12** (`process.loadEnvFile` in `server/src/config.ts` requires it — 20.12 is the floor, not 20.0), plus Xcode Command Line Tools (`xcode-select --install`) for `codesign`.
2. **Clone and install natively** — `git clone`, then `npm install` in **both** `server/` and `web/`. Confirm `server/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude` exists (`-darwin-x64` `[Intel]`). If it's missing, nothing else will work.
3. **Keychain + baseline (delta ②).** `claude` login on the Mac if not already, then `cd server && npm run dev` and send one chat turn from the browser. This proves Keychain auth works *before* Electron is in the picture — so if the packaged app later fails, you know the shell caused it.
4. **`tsx` under Electron's Node** — the server has no build step and runs TS live. Install Electron, then:
   `ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron --import tsx server/src/index.ts`
   and `curl localhost:3000/api/health`. **If this fails**, compile the server instead: emit to `server/dist/` (flip `noEmit`, switch `moduleResolution` to `NodeNext`). Layout-safe — `dirname(dirname(server/dist/index.js))` is still `server/`, so `serverRoot` resolves identically, and the source already uses `.js` import specifiers. Decide here, before building on top.

### Phase 1 — Make the server serve the SPA *(identical on both platforms)*

- **`server/src/index.ts`** — mount `express.static(config.webDist)` **after** the `/api/*` routers; change `app.listen(config.port, ...)` → `app.listen(config.port, '127.0.0.1', ...)`; add an `inFlight` count to `/api/health` for the quit guard.
- **`server/src/config.ts`** — add `webDist: process.env.WEB_DIST ?? resolveFromServer('../web/dist')`; make CORS env-driven: `webOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:5173'` (currently a hardcoded literal).
- **`server/package.json`** — move `tsx` from `devDependencies` → `dependencies`.

No path-resolution changes are needed: **verified** that `process.loadEnvFile()` does *not* overwrite already-set env vars, so values injected by Electron win over `server/.env`.

Routing is hash-based (`#/c/<id>`), so `express.static` alone suffices — no history-fallback catch-all.

**Checkpoint (the real gate):** `cd web && npm run build`, `cd server && npm start`, open `http://localhost:3000` in Safari with Vite **stopped**. Chat must stream, Materials must load, a course `.md` must open. If this doesn't work, Electron will not fix it.

### Phase 2 — Electron shell

Root `package.json` (there is none today):

```jsonc
{
  "name": "head-academic-desktop",
  "private": true,
  "type": "module",
  "main": "desktop/main.mjs",
  "scripts": {
    "build:web": "npm --prefix web run build",
    "start":     "npm run build:web && electron .",
    "dist":      "npm run build:web && electron-builder --mac --arm64"
  },
  "devDependencies": { "electron": "^33", "electron-builder": "^25" }
}
```

`[Intel]` use `--x64`. For both: `--arm64 --x64` (universal, roughly doubles the size).

`desktop/main.mjs` — shared logic plus the macOS deltas:

1. `app.requestSingleInstanceLock()` — second launch focuses the window instead of spawning a second server.
2. Free port via `net.createServer()` on port 0 — permanently kills the "port already in use" failure class.
3. Resolve `server/`, `web/dist` from `app.isPackaged ? process.resourcesPath : repoRoot`; resolve vault + guidance via **the delta ⑦ chain**.
4. Spawn `process.execPath` with `ELECTRON_RUN_AS_NODE=1` and `{ PORT, VAULT_DIR, GUIDANCE_PATH, WEB_DIST }`. Pipe stdout/stderr to the main log.
5. Health-gate on `/api/health` (150 ms poll, ~20 s timeout) behind a splash; on timeout `dialog.showErrorBox` with captured stderr, not a blank window.
6. `loadURL('http://127.0.0.1:PORT')`, `contextIsolation: true`, `nodeIntegration: false`, **`backgroundThrottling: false`** (delta ⑤). No preload — the renderer is a plain web app over HTTP.
7. **`Menu.setApplicationMenu(...)`** with standard roles (delta ③).
8. `setWindowOpenHandler` → `shell.openExternal` for the `target="_blank"` Gamma deck links (`MaterialViewer.tsx:69`, `CourseCard.tsx:121`, `MaterialsCourse.tsx:187`); deny everything else.
9. **Lifecycle per delta ④** — chosen `window-all-closed` behavior, `before-quit` SIGTERM → SIGKILL after ~3 s, and a confirm dialog when `/api/health` reports `inFlight > 0` (background generation is in-memory and non-durable — quitting loses it).

### Phase 3 — Package

```jsonc
"build": {
  "appId": "io.wildcats.head-academic",
  "productName": "head_academic",
  "files": ["desktop/**", "package.json"],
  "extraResources": [
    { "from": "server",   "to": "server",
      "filter": ["**/*",
                 "!node_modules/@anthropic-ai/claude-agent-sdk-linux-*/**",
                 "!node_modules/@anthropic-ai/claude-agent-sdk-win32-*/**",
                 "!**/*.check.ts", "!.env.example"] },
    { "from": "web/dist", "to": "web/dist" }
  ],
  "mac": {
    "target": ["dmg", "zip"],
    "category": "public.app-category.education",
    "icon": "desktop/icon.icns",
    "identity": null
  }
}
```

Why `extraResources` and not `files`: the spawned server is **plain Node and cannot read inside `app.asar`**, and the ~250 MB `claude` binary must be a real executable on disk. `process.resourcesPath` is `Contents/Resources` inside the `.app` — the same main-process code works on both platforms.

Also needed:
- **`desktop/icon.icns`**, 1024×1024 source. (`iconutil -c icns icon.iconset`, or let electron-builder convert a 512+ `build/icon.png`.) You'll need to supply artwork.
- `identity: null` skips real signing. electron-builder still applies an **ad-hoc** signature, which Apple Silicon requires — don't remove it.
- **`.gitignore`** — `dist/` already covers `web/dist`; add `release/`. Delete the stray untracked root `package-lock.json` (93 B, no matching `package.json`).
- ⚠️ **`server/.env` ships inside `extraResources` with your real `GAMMA_API_KEY`.** Fine for a personal build; strip it before handing the `.dmg` to anyone.

**Not doing:** notarization, hardened runtime, an Apple Developer certificate. All three matter only for distributing to other people; §7 covers what changes if that shifts.

Expected size: ~400 MB arm64-only (Electron ~150 MB + Claude binary ~250 MB), roughly double for universal. The delta ② fallback — `pathToClaudeCodeExecutable` → your installed `claude` CLI — cuts it to ~150 MB.

### Phase 4 — Install

`npm run dist` → `release/head_academic-3.0.0-arm64.dmg`. Open it, drag to Applications, launch from Spotlight or pin to the Dock. If Gatekeeper complains, apply the delta ⑥ `xattr` command. That's the one click.

---

## 5. Files touched

**Modified:** `server/src/index.ts` (static serving, 127.0.0.1 bind, `inFlight`), `server/src/config.ts` (`webDist`, env-driven `webOrigin`), `server/package.json` (`tsx` → deps), `.gitignore`.

**New:** root `package.json`, `desktop/main.mjs` (~180 lines — the extra ~30 over Linux are deltas ③④⑤⑦), `desktop/icon.icns`.

**Unchanged:** all of `web/src/` — the payoff of same-origin serving — plus every `/api` router, `server/src/vault/`, and `server/src/agent/`.

---

## 6. Verification (run in order — each gate catches a different failure class)

1. `server/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude` exists.
2. `cd web && npm run build` → `web/dist/index.html`. *(`tsc` runs first with `noUnusedLocals` on — strict. Verified clean on Linux today.)*
3. **Same-origin, no Electron:** `npm start` in `server/`, open `http://localhost:3000` with Vite stopped. Chat streams token-by-token (proves SSE), Materials polling refreshes, a course `.md` opens (proves the raw `fetch` in `courses.ts:52`), a Gamma link renders.
4. **Keychain (②):** a chat turn from the *packaged* app completes. Expect the Keychain prompt once → Always Allow.
5. **Menu (③):** Cmd+C / Cmd+V / Cmd+A work in the chat composer and the MaterialViewer editor.
6. **Lifecycle (④):** close the window → whichever behavior you chose, and `lsof -nP -iTCP:<port> -sTCP:LISTEN` shows **nothing** after quit. Launch twice → one window, one server process.
7. **Throttling (⑤):** start a generation, hide the app 2 minutes, return — progress advanced and SSE never dropped.
8. **External links:** a Gamma deck link opens in Safari/Chrome, not an Electron popup.
9. **Vault (⑦):** after a chat turn, new files under `<vaultDir>/.sessions/` and a fresh line in `<vaultDir>/.logs/<date>/*.jsonl` — at your configured path, **not** inside `head_academic.app`.
10. **Relocation:** launch from Spotlight with no terminal open and no cwd anywhere near the repo. This catches every remaining relative-path bug.
11. **Cold start:** quit, relaunch — previous sessions and courses all still listed.

---

## 7. Things to flag before we start

1. **You must have the MacBook in hand.** Delta ① makes remote/cross-building impractical. Everything from Phase 0 onward happens on that machine — I can write the code from here, but the build and every verification step run there.
2. **Deltas ① and ② are the only real unknowns.** ③–⑨ are known quantities with known fixes. Phase 0 resolves both in about 30 minutes; do not skip it.
3. **Phase 1's checkpoint is the honest test.** Once `http://localhost:3000` serves the full working app with Vite stopped, Electron is a thin wrapper. Nearly all remaining risk sits before that line.
4. **Delta ④ needs your call** — quit-on-close (simplest) vs. stay-resident (Mac-native). I'd take quit-on-close for a single-window tool, but it's a preference, not a technical constraint.
5. **The `bypassPermissions` posture.** The agent runs with `permissionMode: 'bypassPermissions'` (`server/src/agent/runner.ts`) and the server currently binds *all* interfaces. On a laptop that joins cafés and airport Wi-Fi this matters more than on a desktop. The `127.0.0.1` bind in Phase 1 is not optional here.
6. **In-flight generation is still lost on quit.** The guard warns you; it doesn't make jobs durable. Making them resumable is separate, larger work — flagging it, not proposing it.
7. **`vault/.settings.json` and `.materials.json` are git-tracked but mutate at runtime**, so they'll show as dirty constantly. Pre-existing; worth cleaning up separately.
8. **If you later want to give this to your client (the teacher):** add an Apple Developer ID ($99/yr), real signing, notarization, and hardened runtime; strip `server/.env`; and add onboarding UI for the Claude login and Gamma key — the app currently assumes a logged-in `claude` CLI on the host, which a non-developer won't have. That's a meaningfully larger scope. Say the word and I'll plan it.
```
