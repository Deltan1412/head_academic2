// Electron shell for head_academic. Spawns the Express server as a child process
// (Electron-as-Node running the TypeScript sources via tsx), health-gates behind a
// splash, then loads the same-origin SPA from http://127.0.0.1:<free port>.
//
// Lifecycle: quit-on-close (deliberately un-Mac-like — the backend lives and dies
// with the window). before-quit warns when the server reports in-flight generation,
// because background work is in-memory and non-durable.
import { app, BrowserWindow, Menu, dialog, shell } from 'electron';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const resRoot = app.isPackaged ? process.resourcesPath : repoRoot;
const serverDir = join(resRoot, 'server');
const webDist = join(resRoot, 'web', 'dist');

let mainWindow = null;
let splash = null;
let serverChild = null;
let serverPort = 0;
let quitConfirmed = false;
const stderrTail = []; // last lines of child output, for the startup-failure dialog

const logFile = join(app.getPath('logs'), 'server.log');
try {
  mkdirSync(dirname(logFile), { recursive: true });
} catch {
  /* fall back to logging into the void */
}

function logLine(line) {
  stderrTail.push(line);
  if (stderrTail.length > 60) stderrTail.shift();
  try {
    appendFileSync(logFile, line + '\n');
  } catch {
    /* logging must never take the app down */
  }
}

// ---------------------------------------------------------------------------
// Config: where the vault and the guidance corpus live.
//   1. ~/Library/Application Support/head_academic/config.json
//      { "vaultDir": "...", "guidancePath": "...", "gammaApiKey": "...", "env": {...} }
//   2. repo-relative paths in dev (matches the server's own defaults)
//   3. ~/head_academic/, seeded on first run from the app's bundled vault-seed
function resolvePaths() {
  const configPath = join(app.getPath('appData'), 'head_academic', 'config.json');
  let user = {};
  try {
    user = JSON.parse(readFileSync(configPath, 'utf8'));
  } catch {
    /* no config file — fall through the chain */
  }

  let vaultDir = user.vaultDir;
  let guidancePath = user.guidancePath;

  if (!vaultDir || !guidancePath) {
    if (!app.isPackaged) {
      vaultDir ??= join(repoRoot, 'vault');
      guidancePath ??= join(repoRoot, 'head_academic_v3.md');
    } else {
      const home = join(os.homedir(), 'head_academic');
      vaultDir ??= join(home, 'vault');
      guidancePath ??= join(home, 'head_academic_v3.md');
      seedVault(home, vaultDir, guidancePath);
    }
  }
  return { vaultDir, guidancePath, user, configPath };
}

// First-run seed for the no-config case: copy memory/, templates/ and the corpus out
// of the read-only .app bundle so the agent has something to work from.
function seedVault(home, vaultDir, guidancePath) {
  const seed = join(resRoot, 'vault-seed');
  try {
    if (!existsSync(vaultDir)) {
      mkdirSync(vaultDir, { recursive: true });
      for (const part of ['memory', 'templates']) {
        const from = join(seed, part);
        if (existsSync(from)) cpSync(from, join(vaultDir, part), { recursive: true });
      }
    }
    if (!existsSync(guidancePath) && existsSync(join(seed, 'head_academic_v3.md'))) {
      cpSync(join(seed, 'head_academic_v3.md'), guidancePath);
    }
    mkdirSync(home, { recursive: true });
  } catch (err) {
    logLine(`[shell] vault seed failed: ${err?.message ?? err}`);
  }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

function startServer(port, paths) {
  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    PORT: String(port),
    VAULT_DIR: paths.vaultDir,
    GUIDANCE_PATH: paths.guidancePath,
    WEB_DIST: webDist,
    WEB_ORIGIN: `http://127.0.0.1:${port}`,
    ...(paths.user.gammaApiKey ? { GAMMA_API_KEY: paths.user.gammaApiKey } : {}),
    ...(paths.user.env ?? {}),
  };
  // cwd = server/ so `--import tsx` resolves from server/node_modules.
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: serverDir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (const stream of [child.stdout, child.stderr]) {
    let buf = '';
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => {
      buf += chunk;
      let nl;
      while ((nl = buf.indexOf('\n')) !== -1) {
        logLine(buf.slice(0, nl));
        buf = buf.slice(nl + 1);
      }
    });
  }
  child.on('exit', (code, signal) => {
    logLine(`[shell] server exited code=${code} signal=${signal}`);
    serverChild = null;
  });
  return child;
}

async function waitForHealth(port, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!serverChild) return false; // child died — no point polling on
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1000) });
      if (res.ok) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

async function inFlightCount() {
  try {
    const res = await fetch(`http://127.0.0.1:${serverPort}/api/health`, { signal: AbortSignal.timeout(1500) });
    const body = await res.json();
    return Number(body.inFlight ?? 0);
  } catch {
    return 0; // server unreachable — nothing to lose by quitting
  }
}

function stopServer() {
  const child = serverChild;
  if (!child) return Promise.resolve();
  return new Promise((resolve) => {
    const hardKill = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        /* already gone */
      }
    }, 3000);
    child.once('exit', () => {
      clearTimeout(hardKill);
      resolve();
    });
    child.kill('SIGTERM');
  });
}

// No app menu on macOS means no Cmd+C/V/A anywhere — chat and the markdown editor
// would be unusable. Standard roles restore all of it.
function installMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { role: 'appMenu' },
      { role: 'fileMenu' },
      { role: 'editMenu' },
      { role: 'viewMenu' },
      { role: 'windowMenu' },
    ]),
  );
}

function showSplash() {
  splash = new BrowserWindow({
    width: 380,
    height: 200,
    frame: false,
    resizable: false,
    show: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  const html = `<!doctype html><meta charset="utf-8"><body style="margin:0;display:flex;align-items:center;
    justify-content:center;height:100vh;background:#111418;color:#e8eaed;
    font:15px -apple-system,system-ui"><div style="text-align:center">
    <div style="font-size:22px;margin-bottom:10px">Head Academic</div>
    <div style="opacity:.6">starting the server…</div></div></body>`;
  splash.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      // App Nap must not throttle the 4 s materials polling / 1 s thinking tick /
      // SSE while a long generation runs behind another window.
      backgroundThrottling: false,
    },
  });
  // target="_blank" (Gamma deck links) → system browser; everything else denied.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url) && !url.startsWith(`http://127.0.0.1:${serverPort}`)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  mainWindow.once('ready-to-show', () => {
    splash?.destroy();
    splash = null;
    mainWindow.show();
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  mainWindow.loadURL(`http://127.0.0.1:${serverPort}`);
}

async function boot() {
  installMenu();
  showSplash();

  const paths = resolvePaths();
  logLine(`[shell] boot vault=${paths.vaultDir} guidance=${paths.guidancePath}`);
  serverPort = await freePort();
  serverChild = startServer(serverPort, paths);

  const healthy = await waitForHealth(serverPort);
  if (!healthy) {
    splash?.destroy();
    dialog.showErrorBox(
      'Head Academic failed to start',
      `The local server did not come up.\n\nLast output:\n${stderrTail.slice(-15).join('\n')}\n\nFull log: ${logFile}`,
    );
    app.exit(1);
    return;
  }
  createMainWindow();
}

// ---------------------------------------------------------------------------
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  // Quit-on-close, on purpose: single-window tool, backend dies with it.
  app.on('window-all-closed', () => app.quit());

  app.on('before-quit', (event) => {
    if (quitConfirmed) return;
    event.preventDefault();
    (async () => {
      const inFlight = await inFlightCount();
      if (inFlight > 0) {
        const choice = dialog.showMessageBoxSync({
          type: 'warning',
          buttons: ['Quit Anyway', 'Cancel'],
          defaultId: 1,
          cancelId: 1,
          message: 'Generation in progress',
          detail: `${inFlight} task${inFlight === 1 ? ' is' : 's are'} still running (lesson writing or a Gamma push). Quitting loses that work.`,
        });
        if (choice !== 0) return;
      }
      await stopServer();
      quitConfirmed = true;
      app.quit();
    })();
  });

  // Belt-and-braces: never leave an orphan server if the main process goes down hard.
  process.on('exit', () => {
    try {
      serverChild?.kill('SIGKILL');
    } catch {
      /* already gone */
    }
  });

  app.whenReady().then(boot);
}
