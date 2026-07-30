// Gamma Generate API client (v1.0). POST slide markdown -> poll -> shareable deck URL.
// Behind a small interface so a Gamma failure degrades to markdown, never blocks a course.
import { config } from '../config.js';
import { log } from '../log.js';

const API = 'https://public-api.gamma.app/v1.0';
const POLL_INTERVAL_MS = 4000;
const POLL_TIMEOUT_MS = 180_000;

export interface GammaResult {
  ok: boolean;
  gammaUrl: string | null;
  error: string | null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const headers = () => ({ 'Content-Type': 'application/json', 'X-API-KEY': config.gammaApiKey! });

export function gammaConfigured(): boolean {
  return Boolean(config.gammaApiKey);
}

// Does Gamma accept this key? The cheapest authenticated call there is — used before
// saving a key from the UI, so a typo fails here instead of at the first deck push.
export async function verifyKey(apiKey: string): Promise<{ ok: boolean; error: string | null }> {
  try {
    const res = await fetch(`${API}/themes?limit=1`, { headers: { 'X-API-KEY': apiKey } });
    if (res.ok) return { ok: true, error: null };
    if (res.status === 401 || res.status === 403) return { ok: false, error: 'Gamma rejected this key' };
    return { ok: false, error: `Gamma returned ${res.status}` };
  } catch (err: any) {
    return { ok: false, error: `could not reach Gamma: ${err?.message ?? err}` };
  }
}

// Create a presentation from lesson markdown and wait for the shareable URL.
export async function createDeck(opts: {
  inputText: string;
  title: string;
  numCards?: number;
  themeName?: string; // Gamma theme named by a slide-design template, if any
}): Promise<GammaResult> {
  if (config.gammaDryRun) return dryRun({ title: opts.title, numCards: opts.numCards, text: opts.inputText });
  if (!config.gammaApiKey) return { ok: false, gammaUrl: null, error: 'Gamma API key not configured' };
  // v1.0 addresses themes by id, not name, so resolve what the design note calls it.
  const themeId = opts.themeName ? await resolveThemeId(opts.themeName) : null;
  return generate('/generations', opts.title, {
    inputText: opts.inputText,
    format: 'presentation',
    textMode: 'generate',
    title: opts.title,
    cardOptions: { dimensions: '16x9' }, // classic 16:9, not Gamma's default fluid
    ...(opts.numCards ? { numCards: opts.numCards } : {}),
    ...(themeId ? { themeId } : {}),
  });
}

// Reuse a deck the teacher built by hand in Gamma: keep its design (theme, card layout,
// image source), swap in new content. `templateRef` is that deck's URL or id.
// Gamma requires the source file to hold exactly one page — a normal presentation does.
export async function createDeckFromTemplate(opts: {
  templateRef: string;
  inputText: string;
  title: string;
}): Promise<GammaResult> {
  const gammaId = gammaDocId(opts.templateRef);
  if (!gammaId) return { ok: false, gammaUrl: null, error: `no Gamma id in "${opts.templateRef}"` };
  if (config.gammaDryRun) return dryRun({ title: opts.title, gammaId, text: opts.inputText });
  if (!config.gammaApiKey) return { ok: false, gammaUrl: null, error: 'Gamma API key not configured' };
  // from-template inherits structure and image source but falls back to the workspace
  // default theme, so carry the source deck's theme across explicitly.
  const themeId = await readGammaThemeId(gammaId);
  return generate('/generations/from-template', opts.title, {
    gammaId,
    title: opts.title,
    prompt:
      'Keep this template gamma\'s design, layout and slide structure exactly. Replace all ' +
      `text content with the material below, adding or removing cards only as it requires.\n\n${opts.inputText}`,
    ...(themeId ? { themeId } : {}),
  });
}

// `https://gamma.app/docs/Some-Title-abc123xyz?mode=doc` -> `abc123xyz`. A bare id passes through.
export function gammaDocId(urlOrId: string): string {
  const last = urlOrId.trim().replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').pop() ?? '';
  // ponytail: the doc id is the trailing hyphen-delimited token of the slug. If Gamma ever
  // issues ids containing hyphens, take the whole last segment instead.
  return last.includes('-') ? last.slice(last.lastIndexOf('-') + 1) : last;
}

// Shared tail: submit, poll, log. Both create paths return the same generationId envelope.
async function generate(path: string, title: string, body: unknown): Promise<GammaResult> {
  try {
    const created = await fetch(`${API}${path}`, { method: 'POST', headers: headers(), body: JSON.stringify(body) });
    if (!created.ok) {
      return { ok: false, gammaUrl: null, error: `create failed: ${created.status} ${await created.text()}` };
    }
    const { generationId } = (await created.json()) as { generationId?: string };
    if (!generationId) return { ok: false, gammaUrl: null, error: 'no generationId returned' };
    const result = await poll(generationId);
    log('gamma', { title, path, generationId, ok: result.ok, gammaUrl: result.gammaUrl, error: result.error });
    return result;
  } catch (err: any) {
    const error = err?.message ?? String(err);
    log('gamma', { title, path, ok: false, error });
    return { ok: false, gammaUrl: null, error };
  }
}

// Theme of an existing gamma. Best-effort — a miss just means the workspace default.
async function readGammaThemeId(gammaId: string): Promise<string | null> {
  const res = await fetch(`${API}/gammas/${gammaId}`, { headers: headers() }).catch(() => null);
  if (!res?.ok) return null;
  const body = (await res.json().catch(() => ({}))) as { themeId?: string | null };
  return body.themeId ?? null;
}

// Design notes name their theme in plain English; v1.0 wants the id.
async function resolveThemeId(name: string): Promise<string | null> {
  const url = `${API}/themes?limit=50&query=${encodeURIComponent(name)}`;
  const res = await fetch(url, { headers: headers() }).catch(() => null);
  if (!res?.ok) return null;
  const { data } = (await res.json().catch(() => ({}))) as { data?: { id: string; name: string }[] };
  return (data?.find((t) => t.name.toLowerCase() === name.toLowerCase()) ?? data?.[0])?.id ?? null;
}

// Exercise the whole path without spending a credit: log what WOULD be sent.
function dryRun(what: Record<string, unknown> & { text: string }): GammaResult {
  const { text, ...rest } = what;
  log('gamma-dry-run', { ...rest, chars: text.length, preview: text.slice(0, 200) });
  return { ok: true, gammaUrl: 'https://gamma.app/docs/DRY-RUN-no-credit-spent', error: null };
}

async function poll(generationId: string): Promise<GammaResult> {
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);
    const res = await fetch(`${API}/generations/${generationId}`, {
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
