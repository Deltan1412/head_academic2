// Gamma Generate API client (v1.0). POST slide markdown -> poll -> shareable deck URL.
// Behind a small interface so a Gamma failure degrades to markdown, never blocks a course.
import { config } from '../config.js';
import { log } from '../log.js';

const BASE = 'https://public-api.gamma.app/v1.0/generations';
const POLL_INTERVAL_MS = 4000;
const POLL_TIMEOUT_MS = 180_000;

export interface GammaResult {
  ok: boolean;
  gammaUrl: string | null;
  error: string | null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function gammaConfigured(): boolean {
  return Boolean(config.gammaApiKey);
}

// Create a presentation from lesson markdown and wait for the shareable URL.
export async function createDeck(opts: {
  inputText: string;
  title: string;
  numCards?: number;
}): Promise<GammaResult> {
  if (config.gammaDryRun) {
    // Exercise the whole path without spending a credit: log what WOULD be sent.
    log('gamma-dry-run', {
      title: opts.title,
      numCards: opts.numCards,
      chars: opts.inputText.length,
      preview: opts.inputText.slice(0, 200),
    });
    return { ok: true, gammaUrl: 'https://gamma.app/docs/DRY-RUN-no-credit-spent', error: null };
  }
  if (!config.gammaApiKey) {
    return { ok: false, gammaUrl: null, error: 'Gamma API key not configured' };
  }
  try {
    const created = await fetch(BASE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-KEY': config.gammaApiKey },
      body: JSON.stringify({
        inputText: opts.inputText,
        format: 'presentation',
        textMode: 'generate',
        title: opts.title,
        ...(opts.numCards ? { numCards: opts.numCards } : {}),
      }),
    });
    if (!created.ok) {
      return { ok: false, gammaUrl: null, error: `create failed: ${created.status} ${await created.text()}` };
    }
    const { generationId } = (await created.json()) as { generationId?: string };
    if (!generationId) return { ok: false, gammaUrl: null, error: 'no generationId returned' };
    const result = await poll(generationId);
    log('gamma', { title: opts.title, generationId, ok: result.ok, gammaUrl: result.gammaUrl, error: result.error });
    return result;
  } catch (err: any) {
    const error = err?.message ?? String(err);
    log('gamma', { title: opts.title, ok: false, error });
    return { ok: false, gammaUrl: null, error };
  }
}

async function poll(generationId: string): Promise<GammaResult> {
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);
    const res = await fetch(`${BASE}/${generationId}`, {
      headers: { 'X-API-KEY': config.gammaApiKey! },
    });
    // Retry only what can actually recover. A 4xx (bad key, unknown generation) never will,
    // and retrying it just burns the full 180s deadline before reporting the same failure.
    if (!res.ok) {
      if (res.status === 429 || res.status >= 500) continue;
      return { ok: false, gammaUrl: null, error: `poll failed: ${res.status} ${await res.text()}` };
    }
    const body = (await res.json()) as {
      status?: 'pending' | 'completed' | 'failed';
      gammaUrl?: string;
      error?: unknown;
    };
    if (body.status === 'completed') {
      return { ok: true, gammaUrl: body.gammaUrl ?? null, error: null };
    }
    if (body.status === 'failed') {
      return { ok: false, gammaUrl: null, error: `generation failed: ${JSON.stringify(body.error)}` };
    }
  }
  return { ok: false, gammaUrl: null, error: 'timed out waiting for Gamma' };
}
