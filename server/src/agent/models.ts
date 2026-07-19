// Lists the Claude models this account can use, via the SDK's supportedModels().
// Cached for the process lifetime; falls back to a curated list if the call fails.
import { query } from '@anthropic-ai/claude-agent-sdk';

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
