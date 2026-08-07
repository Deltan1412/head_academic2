// Lists the Claude models this account can use, via the SDK's supportedModels().
// Cached for the process lifetime; falls back to a curated list if the call fails.
import { query } from '@anthropic-ai/claude-agent-sdk';
import { readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import path from 'node:path';

export interface ModelInfo {
  value: string; // what goes into query({ options: { model } }); 'default' = SDK chooses
  displayName: string;
  description?: string;
  supportsEffort?: boolean;
}

const FALLBACK: ModelInfo[] = [
  { value: 'default', displayName: 'Default (recommended)', description: 'Let the SDK choose.' },
  { value: 'opus', displayName: 'Opus', description: 'Most capable; best writing quality.' },
  { value: 'sonnet', displayName: 'Sonnet', description: 'Balanced quality and speed.' },
  { value: 'haiku', displayName: 'Haiku', description: 'Fastest, lightest.' },
];

let cache: ModelInfo[] | null = null;

export async function listModels(): Promise<ModelInfo[]> {
  if (cache) return cache;
  try {
    cache = await withTimeout(fetchFromSdk(), 15_000);
    return cache;
  } catch {
    return FALLBACK;
  }
}

// Is the Claude subscription login still good? Read the same credential store the CLI
// writes at `claude login`: ~/.claude/.credentials.json, or the macOS Keychain when the
// app runs there. The access token auto-refreshes, so the refresh token's expiry is the
// real logout horizon. No network call — the SDK has no authenticated probe cheap enough
// (supportedModels() answers even when logged out).
export async function checkAuth(): Promise<boolean> {
  if (process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_CODE_OAUTH_TOKEN) return true;
  const raw = await readCredentials();
  if (!raw) return false;
  try {
    const oauth = JSON.parse(raw)?.claudeAiOauth;
    return Boolean(oauth?.refreshToken) && Number(oauth.refreshTokenExpiresAt ?? 0) > Date.now();
  } catch {
    return false;
  }
}

async function readCredentials(): Promise<string | null> {
  try {
    return await readFile(path.join(homedir(), '.claude', '.credentials.json'), 'utf8');
  } catch {
    /* absent — on macOS the CLI keeps it in the Keychain instead */
  }
  if (process.platform !== 'darwin') return null;
  return new Promise((resolve) =>
    execFile(
      'security',
      ['find-generic-password', '-s', 'Claude Code-credentials', '-w'],
      (err, stdout) => resolve(err ? null : stdout.trim() || null),
    ),
  );
}

async function fetchFromSdk(): Promise<ModelInfo[]> {
  // supportedModels() is a control-plane request answered before any turn runs; we
  // never iterate the generator, so no model turn (and no rate-limit spend) happens.
  const q = query({
    prompt: 'noop',
    options: { settingSources: [], permissionMode: 'bypassPermissions', maxTurns: 1 },
  }) as any;
  try {
    const models = (await q.supportedModels()) as ModelInfo[];
    if (!Array.isArray(models) || models.length === 0) throw new Error('empty model list');
    return models;
  } finally {
    await q.interrupt?.().catch(() => {});
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error('supportedModels timed out')), ms)),
  ]);
}
