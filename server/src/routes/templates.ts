// Template endpoints. One resource, two types in the path:
//   /api/templates/content  — what the course is built to
//   /api/templates/design   — how the deck looks
import { Router } from 'express';
import { isTemplateType, listTemplates, readTemplate, saveTemplate } from '../vault/templates.js';

export const templatesRouter = Router({ mergeParams: true });

// Reject an unknown type once, here, so the handlers below can trust req.params.type.
templatesRouter.param('type', (req, res, next, type) =>
  isTemplateType(type) ? next() : res.status(404).json({ message: 'unknown template type' }),
);

templatesRouter.get('/:type', async (req, res) => {
  res.json(await listTemplates(req.params.type as any));
});

templatesRouter.get('/:type/:slug', async (req, res) => {
  const t = await readTemplate(req.params.type as any, req.params.slug);
  if (!t) return res.status(404).json({ message: 'not found' });
  res.json(t);
});

templatesRouter.post('/:type', async (req, res) => {
  const name = String(req.body?.name ?? '').trim();
  const body = String(req.body?.body ?? '');
  if (!name) return res.status(400).json({ message: 'name is required' });
  try {
    res.status(201).json(await saveTemplate(req.params.type as any, name, body));
  } catch (err: any) {
    res.status(400).json({ message: err?.message ?? 'could not save' });
  }
});
