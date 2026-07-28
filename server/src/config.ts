// Central config. Reads env once, resolves all paths to absolutes.
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const serverRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url))); // server/

// Load server/.env into process.env BEFORE reading any variable below.
// Node 22 native — no dotenv dependency. Missing file is fine (use the real env).
try {
  process.loadEnvFile(path.join(serverRoot, '.env'));
} catch {
  /* no .env present — rely on the ambient environment */
}

function resolveFromServer(p: string): string {
  return path.isAbsolute(p) ? p : path.resolve(serverRoot, p);
}

// Prefer the user's installed Claude CLI over the SDK's bundled binary. On macOS the
// OAuth credentials live in the Keychain, granted to the installed CLI — a different
// binary (the bundled one, inside a packaged app) triggers a Keychain prompt or a
// silent auth failure. null falls back to the SDK default.
function resolveClaudeCli(): string | null {
  const fromEnv = process.env.CLAUDE_CLI_PATH?.trim();
  if (fromEnv) return fromEnv;
  const installed = path.join(os.homedir(), '.local', 'bin', 'claude');
  return fs.existsSync(installed) ? installed : null;
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  vaultDir: resolveFromServer(process.env.VAULT_DIR ?? '../vault'),
  guidancePath: resolveFromServer(process.env.GUIDANCE_PATH ?? '../head_academic_v3.md'),
  gammaApiKey: process.env.GAMMA_API_KEY?.trim() || null,
  // Test mode: log the payload and return a fake deck URL instead of spending a Gamma credit.
  gammaDryRun: process.env.GAMMA_DRY_RUN === '1',
  // Gamma slide count, capped at 30 (the plan's per-request ceiling).
  gammaNumCards: Math.min(30, Math.max(1, Number(process.env.GAMMA_NUM_CARDS ?? 30))),
  model: process.env.MODEL?.trim() || undefined,
  lessonConcurrency: Math.max(1, Number(process.env.LESSON_CONCURRENCY ?? 2)),
  webOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:5173',
  // Built SPA served same-origin by Express — the desktop app loads this directly.
  webDist: resolveFromServer(process.env.WEB_DIST ?? '../web/dist'),
  claudeExecutable: resolveClaudeCli(),
} as const;

// Guardrail: the subscription-auth story breaks silently if a key is set.
if (process.env.ANTHROPIC_API_KEY) {
  console.warn(
    '[config] ANTHROPIC_API_KEY is set — this bills an API account instead of your ' +
      'Claude subscription. Unset it unless that is what you want.',
  );
}
