// Model listing + the persisted model choice. HTTP wiring only.
import { Router } from 'express';
import { listModels } from '../agent/models.js';
import { getSettings, setModel } from '../vault/settings.js';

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
