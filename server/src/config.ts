// Central config. Reads env once, resolves all paths to absolutes.
import { fileURLToPath } from 'node:url';
import path from 'node:path';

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

export const config = {
  port: Number(process.env.PORT ?? 3000),
  vaultDir: resolveFromServer(process.env.VAULT_DIR ?? '../vault'),
  guidancePath: resolveFromServer(process.env.GUIDANCE_PATH ?? '../head_academic_v3.md'),
  // Built SPA. Present only after `npm run build` in web/ (i.e. the packaged .app).
  webDist: resolveFromServer('../web/dist'),
  // A getter, not a snapshot: the Settings panel writes GAMMA_API_KEY into process.env
  // (and .env) at runtime, and every reader below picks it up without a restart.
  get gammaApiKey(): string | null {
    return process.env.GAMMA_API_KEY?.trim() || null;
  },
  // Test mode: log the payload and return a fake deck URL instead of spending a Gamma credit.
  gammaDryRun: process.env.GAMMA_DRY_RUN === '1',
  // Gamma slide count, capped at 30 (the plan's per-request ceiling).
  gammaNumCards: Math.min(30, Math.max(1, Number(process.env.GAMMA_NUM_CARDS ?? 30))),
  model: process.env.MODEL?.trim() || undefined,
  lessonConcurrency: Math.max(1, Number(process.env.LESSON_CONCURRENCY ?? 2)),
  webOrigin: 'http://localhost:5173',
} as const;

// Guardrail: the subscription-auth story breaks silently if a key is set.
if (process.env.ANTHROPIC_API_KEY) {
  console.warn(
    '[config] ANTHROPIC_API_KEY is set — this bills an API account instead of your ' +
      'Claude subscription. Unset it unless that is what you want.',
  );
}
