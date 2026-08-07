// Model listing + the persisted model choice + the Gamma API key. HTTP wiring only.
import { Router } from 'express';
import { listModels, checkAuth } from '../agent/models.js';
import { getSettings, setModel } from '../vault/settings.js';
import { config } from '../config.js';
import { upsertEnv } from '../env-file.js';
import { verifyKey } from '../gamma/client.js';

export const settingsRouter = Router();

// Concrete models this account can use (includes the 'default' row).
settingsRouter.get('/models', async (_req, res) => {
  res.json(await listModels());
});

settingsRouter.get('/settings/model', async (_req, res) => {
  res.json(await getSettings());
});

settingsRouter.put('/settings/model', async (req, res) => {
  const model = req.body?.model ?? null;
  if (model !== null && typeof model !== 'string') {
    return res.status(400).json({ message: 'model must be a string or null' });
  }
  res.json(await setModel(model));
});

// Claude login state, re-checked at most once per calendar day (the SDK call is a real
// network round-trip). `?force=1` re-checks now — the UI uses it after coming back online.
let authCache: { day: string; ok: boolean } | null = null;
settingsRouter.get('/settings/claude', async (req, res) => {
  const day = new Date().toDateString();
  if (req.query.force === '1' || authCache?.day !== day) {
    authCache = { day, ok: await checkAuth() };
  }
  res.json({ ok: authCache.ok, checkedAt: authCache.day });
});

// Never send the key back to the browser — only whether one is set, and enough of a
// tail to recognise which one it is.
const gammaState = () => {
  const key = config.gammaApiKey;
  return { configured: Boolean(key), hint: key ? key.slice(-4) : null };
};

settingsRouter.get('/settings/gamma', (_req, res) => res.json(gammaState()));

// Save (or clear, with null) the Gamma key. Verified against Gamma before it is written,
// so a typo fails here rather than silently at the first deck push.
settingsRouter.put('/settings/gamma', async (req, res) => {
  const raw = req.body?.apiKey;
  if (raw !== null && typeof raw !== 'string') {
    return res.status(400).json({ message: 'apiKey must be a string or null' });
  }
  const apiKey = raw?.trim() || null;
  if (apiKey) {
    const check = await verifyKey(apiKey);
    if (!check.ok) return res.status(400).json({ message: check.error ?? 'key rejected' });
  }
  await upsertEnv('GAMMA_API_KEY', apiKey);
  res.json(gammaState());
});
