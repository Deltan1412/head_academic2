# head_academic v3 → one-click desktop app (Electron)

**Status:** proposal, not yet implemented. Walk through this first, then we build it.

---

## 1. Context

Today the app is two npm projects that must be started by hand:

```
server/   Express on :3000, run via `tsx watch src/index.ts`   (no build step)
web/      Vite dev server on :5173, proxies /api → :3000
```

Starting it means `bash dev.sh`, which shells out to a GUI terminal emulator and opens **two terminal windows**, then you open `http://localhost:5173` yourself. If port 5173 is taken, Vite silently falls back to 5174 and the backend's hardcoded CORS origin rejects it — the app looks broken with no error.

**Goal:** double-click one icon → the app opens in its own window, backend running invisibly, no terminals, no ports to remember.

**Decisions already made:**
- Target: **Electron desktop app**
- Audience: **just you, this machine** (Debian 13, x86_64, Node v20.19.2) — so no installers for strangers, no code signing, no Windows/macOS builds.

---

## 2. Target architecture

```
┌─ Electron main process (main.mjs) ──────────────────────────┐
│                                                              │
│  1. pick a free port (e.g. 43117)                            │
│  2. spawn server as a child process:                         │
│       process.execPath + ELECTRON_RUN_AS_NODE=1              │
│       env: PORT, VAULT_DIR, GUIDANCE_PATH, WEB_DIST          │
│  3. poll /api/health until ok  (show splash meanwhile)        │
│  4. BrowserWindow.loadURL('http://127.0.0.1:43117')          │
│  5. on quit → SIGTERM the child                              │
│                                                              │
└──────────────────────────────────────────────────────────────┘
             │ spawns
             ▼
┌─ Express (127.0.0.1:43117) ─────────────────────────────────┐
│   /api/*        existing routers (unchanged)                 │
│   /*            express.static(web/dist)   ← NEW             │
└──────────────────────────────────────────────────────────────┘
             │ reads/writes
             ▼
   /home/tony/Documents/GitHub/head_academic2/vault/   (stays in the repo)
   /home/tony/Documents/GitHub/head_academic2/head_academic_v3.md
```

**The key move: serve the built frontend from Express, and point the Electron window at `http://127.0.0.1:PORT` — not `file://`.**

Why this matters — it makes the frontend changes **zero**:

- Every API call in `web/src/` uses a bare relative path (`/api/...`). There is no base-URL constant, no `VITE_*` env var, nothing hardcoded to `:3000`. Same-origin serving means they all just work.
- The SSE stream (`web/src/lib/sse.ts:17`, `new EventSource('/api/sessions/:id/stream')`) keeps working — it would break under `file://`.
- Routing is already hash-based (`#/c/<id>`), so `express.static` alone is enough. No history-fallback catch-all needed.
- CORS becomes a non-issue: same origin.

---

## 3. Constraints found while exploring (the non-obvious ones)

| # | Finding | Consequence |
|---|---|---|
| 1 | `server/node_modules` is **585 MB**. `@anthropic-ai/claude-agent-sdk-linux-x64` is a **253 MB** native `claude` binary, plus a 248 MB musl twin. | Dominates app size. Drop the musl copy. The binary **must not** go inside `app.asar` — it has to be executable on disk. |
| 2 | Auth is your **Claude subscription** via `~/.claude/.credentials.json`. `.env.example` explicitly says *do not* set `ANTHROPIC_API_KEY`. | Nothing to bundle, but the app depends on your host Claude login. Fine for "just me". |
| 3 | `config.ts` derives `serverRoot` as "two dirs up from `config.ts`", and defaults `VAULT_DIR=../vault`, `GUIDANCE_PATH=../head_academic_v3.md` — i.e. the **repo root**, outside `server/`. | Any relocation breaks both. Missing guidance fails *silently* (empty house style). Solved by passing absolute paths from Electron. |
| 4 | **Verified:** `process.loadEnvFile()` does *not* overwrite already-set env vars. | Electron can inject `VAULT_DIR` / `GUIDANCE_PATH` / `PORT` and they win over `server/.env`. **No change to `config.ts`'s path logic needed.** |
| 5 | An AppImage is mounted **read-only**. | The vault can never live inside the bundle. It stays in the repo — which is also what you want, since `vault/memory/` and `head_academic_v3.md` are git-tracked and you edit the corpus by hand. |
| 6 | `app.listen(config.port)` binds **all interfaces**, and the agent runs with `permissionMode: 'bypassPermissions'` (`server/src/agent/runner.ts`). | Anyone on your LAN can drive a filesystem-writing agent. Bind `127.0.0.1` as part of this work. |
| 7 | Background work (course fan-out, lesson writes, Gamma polling up to 180 s) is **in-memory and non-durable** — a restart loses it. `stopLesson()` is the documented recovery path for lessons stranded in `generating`. | Quitting the window mid-generation loses that work. Needs a confirm-on-quit guard. |
| 8 | External Gamma deck links use `target="_blank"` (`MaterialViewer.tsx:69`, `CourseCard.tsx:121`, `MaterialsCourse.tsx:187`). | Without `setWindowOpenHandler`, these open in a chromeless Electron popup. Route them to the system browser. |
| 9 | **Verified:** `cd web && npx tsc --noEmit` exits clean. | `npm run build` (which is `tsc && vite build`) should pass today. Note `noUnusedLocals` is on, so it's strict. |
| 10 | No frontend `localStorage` / `sessionStorage` / IndexedDB anywhere — all state is server-side in the vault. | Nothing to migrate. |
| 11 | Stray untracked `package-lock.json` at repo root (93 B, no matching `package.json`). | Delete it; we're adding a real root `package.json`. |

---

## 4. Step-by-step plan

### Phase 0 — De-risk before writing the app (do this first)

The one genuine unknown is whether `tsx` runs under Electron's bundled Node.

1. `cd web && npm run build` → confirm `web/dist/` is produced.
2. Install Electron at the repo root, then spawn the server the way the real app will:
   `ELECTRON_RUN_AS_NODE=1 <electron> --import tsx server/src/index.ts`
   and confirm it boots and `curl localhost:3000/api/health` returns ok.

**If step 2 fails**, fall back to compiling the server instead of running TS live: emit to `server/dist/` (flip `noEmit`, switch `moduleResolution` to `NodeNext`). This is layout-safe — `dirname(dirname(server/dist/index.js))` is still `server/`, so `serverRoot` resolves identically. Source already uses `.js` import specifiers, so it's close to emit-ready. *Decide this at the end of Phase 0, before building anything on top.*

### Phase 1 — Make the server able to serve the SPA

**`server/src/index.ts`**
- Mount `express.static(config.webDist)` **after** the `/api/*` routers.
- Change `app.listen(config.port, ...)` → `app.listen(config.port, '127.0.0.1', ...)`.

**`server/src/config.ts`**
- Add `webDist: process.env.WEB_DIST ?? resolveFromServer('../web/dist')`.
- Make CORS env-driven: `webOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:5173'` (currently a hardcoded literal at line ~31). Keeps `dev.sh` working unchanged.

**`server/package.json`**
- Move `tsx` from `devDependencies` → `dependencies` (it becomes the production runtime).

**Checkpoint:** `cd web && npm run build`, then `cd server && npm start`, open `http://localhost:3000` in a normal browser. The whole app — chat, SSE streaming, materials, Gamma links — must work with the Vite dev server *not running*. **If this doesn't work, Electron won't fix it.** Don't proceed until it does.

### Phase 2 — Electron shell

New root `package.json` (there is none today; the two sub-projects stay independent):

```jsonc
{
  "name": "head-academic-desktop",
  "private": true,
  "type": "module",
  "main": "desktop/main.mjs",
  "scripts": {
    "build:web": "npm --prefix web run build",
    "start":     "npm run build:web && electron .",
    "dist":      "npm run build:web && electron-builder"
  },
  "devDependencies": { "electron": "^33", "electron-builder": "^25" }
}
```

New `desktop/main.mjs`:

1. **Single-instance lock** — `app.requestSingleInstanceLock()`; second launch focuses the existing window instead of spawning a second server.
2. **Free port** — bind `net.createServer()` to port 0, read the assigned port, close. Kills the "port 3000/5173 already in use" class of failure permanently.
3. **Resolve paths** — `app.isPackaged ? process.resourcesPath : repoRoot`, for `server/`, `web/dist`, `vault/`, `head_academic_v3.md`.
4. **Spawn the server** — `child_process.spawn(process.execPath, [...], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', PORT, VAULT_DIR, GUIDANCE_PATH, WEB_DIST } })`. Pipe stdout/stderr into the main process log so failures are visible.
5. **Health gate** — poll `http://127.0.0.1:PORT/api/health` every 150 ms, ~20 s timeout. Show a small splash window while waiting; on timeout show a `dialog.showErrorBox` with the captured stderr rather than a blank window.
6. **Main window** — `loadURL('http://127.0.0.1:PORT')`, 1400×900, `nodeIntegration: false`, `contextIsolation: true`. No preload needed — the renderer is a plain web app talking HTTP.
7. **External links** — `setWindowOpenHandler` → `shell.openExternal(url)` for `http(s)` origins other than the local server, `{ action: 'deny' }` otherwise. Covers the Gamma deck links.
8. **Clean shutdown** — on `before-quit`: `SIGTERM` the child, `SIGKILL` after ~3 s. Also handle the main process dying so no orphan server survives.
9. **Quit guard (constraint #7)** — before quitting, ask the server whether any generation is in flight; if so, confirm with a dialog ("Lessons are still generating; quitting will lose them"). *Needs a tiny read-only endpoint, e.g. `GET /api/health` extended with an `inFlight` count — cheap to add in Phase 1.*

### Phase 3 — Package it

`electron-builder` config in the root `package.json`. The critical detail is **keeping the server and web build out of `app.asar`** — the server child process is plain Node and cannot read inside an asar archive, and the 253 MB `claude` binary must be a real executable file:

```jsonc
"build": {
  "appId": "io.wildcats.head-academic",
  "productName": "head_academic",
  "files": ["desktop/**", "package.json"],
  "extraResources": [
    { "from": "server",   "to": "server",
      "filter": ["**/*",
                 "!node_modules/@anthropic-ai/claude-agent-sdk-linux-x64-musl/**",
                 "!**/*.check.ts", "!.env.example"] },
    { "from": "web/dist", "to": "web/dist" }
  ],
  "linux": { "target": ["AppImage"], "category": "Education", "icon": "desktop/icon.png" }
}
```

Also needed:
- **An icon** — `desktop/icon.png`, 512×512. You'll need to supply or pick one.
- **`.gitignore`** — `dist/` already covers `web/dist`; add `release/` (electron-builder output). Delete the stray root `package-lock.json`.
- **`server/.env`** ships inside `extraResources` and carries your real `GAMMA_API_KEY`. That's fine for a personal build, but *do not* hand the AppImage to anyone else without stripping it.

Expected size: ~400–450 MB (Electron ~150 MB + the SDK's Claude binary ~253 MB).

> **Optional size cut:** the SDK exposes `pathToClaudeCodeExecutable`. Pointing it at your already-installed Claude CLI lets you exclude *both* bundled binaries and drops the app to ~150 MB. Adds a dependency on the host CLI. Worth doing only after everything else works.

### Phase 4 — Desktop integration

- `npm run dist` → `release/head_academic-3.0.0.AppImage`.
- `chmod +x` it, then a `~/.local/share/applications/head_academic.desktop` entry so it appears in the app launcher and can be pinned to the dock. That's the actual "one click".

---

## 5. Files touched

**Modified (small, surgical):**
- `server/src/index.ts` — static serving, `127.0.0.1` bind, `inFlight` in `/api/health`
- `server/src/config.ts` — add `webDist`, make `webOrigin` env-driven
- `server/package.json` — `tsx` → `dependencies`
- `.gitignore` — add `release/`

**New:**
- `package.json` (root) — Electron + electron-builder + scripts
- `desktop/main.mjs` — the whole shell (~150 lines)
- `desktop/icon.png`

**Unchanged:** all of `web/src/` (this is the payoff of same-origin serving), every `/api` router, `server/src/vault/`, `server/src/agent/`, `dev.sh` (two-terminal dev flow keeps working).

---

## 6. Verification

Run in order — each gate catches a different failure class:

1. **Web build** — `cd web && npm run build` → `web/dist/index.html` exists.
2. **Same-origin server (the big one)** — `cd server && npm start`, open `http://localhost:3000` with Vite **stopped**. Verify: chat streams token-by-token (proves SSE), the Materials panel loads and its 4 s polling refreshes, a course markdown file opens (proves the raw-`fetch` path in `courses.ts:52`), and a Gamma link is present.
3. **Electron dev** — `npm start` at the repo root. Window opens with no terminal; app works identically to step 2.
4. **Lifecycle** — close the window, then `ss -ltnp | grep <port>` → nothing listening (no orphan server). Launch twice → only one window, one server process.
5. **External links** — click a Gamma deck link → opens in Firefox/Chrome, *not* an Electron popup.
6. **Vault integrity** — after a chat turn, confirm new files under `vault/.sessions/` and a new line in `vault/.logs/<date>/*.jsonl`, i.e. the app is writing to the **repo** vault, not somewhere in `/tmp` or the AppImage mount.
7. **Packaged app** — `npm run dist`, run the AppImage **from a different working directory** (`cd / && ~/…/head_academic.AppImage`). This is the test that catches every remaining relative-path bug.
8. **Cold-start realism** — quit, relaunch, confirm previous sessions and courses are all still listed.
9. **Regression** — `bash dev.sh` still works for development.

---

## 7. Things I'd flag before we start

1. **Phase 0 is a real gate.** If `tsx` won't run under Electron's Node, we switch the server to a compiled `server/dist/`. That's a bigger diff (tsconfig changes, verifying every `.js` specifier emits correctly). Better to learn it in 15 minutes than after building the shell.
2. **Phase 1's checkpoint is the honest test.** Once `http://localhost:3000` serves the whole working app with Vite stopped, Electron is a thin wrapper. Almost all the risk lives before that line.
3. **The vault stays in the repo.** The app bundle is read-only, and `vault/memory/`, `vault/templates/`, and `head_academic_v3.md` are git-tracked and hand-edited. The packaged app will therefore have `/home/tony/Documents/GitHub/head_academic2` baked in as a default — acceptable for "just this machine," but it means **moving or renaming the repo folder breaks the app** until you rebuild. If that bothers you, say so and I'll add a `~/.config/head_academic/config.json` override.
4. **`vault/.settings.json` and `.materials.json` are git-tracked but mutate at runtime**, so they'll show up as dirty in `git status` constantly. Pre-existing, not caused by this work — worth cleaning up separately.
5. **In-flight generation is still lost on quit** (constraint #7). The Phase 2 quit guard warns you, but doesn't make jobs durable. Making them resumable is a separate, larger piece of work — flagging it, not proposing it here.
6. **Not in scope:** Windows/macOS builds, auto-update, code signing, bundling Node for machines without it, onboarding UI for the Claude login or Gamma key. Say the word if you want any of these and I'll re-scope.
