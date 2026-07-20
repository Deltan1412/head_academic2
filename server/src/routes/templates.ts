// Template ("output profile") endpoints: list, fetch, save. HTTP wiring only.
import { Router } from 'express';
import { listTemplates, readTemplate, saveTemplate } from '../vault/templates.js';

export const templatesRouter = Router();

templatesRouter.get('/', async (_req, res) => {
  res.json(await listTemplates());
});

templatesRouter.get('/:slug', async (req, res) => {
  const t = await readTemplate(req.params.slug);
  if (!t) return res.status(404).json({ message: 'template not found' });
  res.json(t);
});

templatesRouter.post('/', async (req, res) => {
  const name = String(req.body?.name ?? '').trim();
  const body = String(req.body?.body ?? '');
  if (!name) return res.status(400).json({ message: 'name is required' });
  try {
    res.status(201).json(await saveTemplate(name, body));
  } catch (err: any) {
    res.status(400).json({ message: err?.message ?? 'could not save template' });
  }
});
