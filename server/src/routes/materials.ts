// Course-material endpoints: the flat list behind the Materials panel, the ready toggle,
// and the manual "send this one to Gamma" push.
import { Router } from 'express';
import { listMaterials, setReady } from '../vault/materials.js';
import { findLesson, getPlan, readCourseFile, savePlan } from '../vault/store.js';
import { gammaConfigured } from '../gamma/client.js';
import { pushToGamma } from '../services/deck.js';

export const materialsRouter = Router();

const MD_NAME = /^[a-z0-9._-]+\.md$/i;

materialsRouter.get('/', async (_req, res) => {
  res.json(await listMaterials());
});

materialsRouter.put('/:slug/:name/ready', async (req, res) => {
  if (!MD_NAME.test(req.params.name)) return res.status(400).json({ message: 'bad filename' });
  if (typeof req.body?.ready !== 'boolean') return res.status(400).json({ message: 'ready must be a boolean' });
  await setReady(req.params.slug, req.params.name, req.body.ready);
  res.status(204).end();
});

// Manual push. Only ready material goes out — that is the whole point of the flag.
// An optional `design` slug restyles the markdown to that slide-design template first.
// Gamma polls for up to 180s and the restyle adds a model turn, so this request is a long one.
materialsRouter.post('/:slug/:name/gamma', async (req, res) => {
  const { slug, name } = req.params;
  if (!MD_NAME.test(name)) return res.status(400).json({ message: 'bad filename' });
  if (!gammaConfigured()) return res.status(400).json({ message: 'Gamma API key not configured' });
  const designSlug = req.body?.design ? String(req.body.design) : null;

  const material = (await listMaterials()).find((m) => m.slug === slug && m.name === name);
  if (!material) return res.status(404).json({ message: 'material not found' });
  if (!material.ready) return res.status(409).json({ message: 'mark it ready before sending to Gamma' });

  const markdown = await readCourseFile(slug, name);
  if (!markdown) return res.status(404).json({ message: 'file not found' });

  const title = `${material.course} — ${name.replace(/\.md$/, '')}`;
  const result = await pushToGamma({ markdown, title, designSlug });
  if (!result.ok) return res.status(502).json({ message: result.error ?? 'Gamma push failed' });

  // Keep plan.json in step so the chat view shows the same link.
  const index = Number(name.match(/^lesson-(\d+)\.md$/)?.[1]);
  const plan = await getPlan(slug);
  const lesson = plan && findLesson(plan, index);
  if (plan && lesson) {
    lesson.gammaUrl = result.gammaUrl;
    lesson.deckStatus = 'ready';
    await savePlan(plan);
  }
  res.json({ gammaUrl: result.gammaUrl });
});
