// Course endpoints: list, fetch a plan, download a course/lesson file, and the approval gate.
import { Router } from 'express';
import { getPlan, listCourses, readCourseFile, savePlan } from '../vault/store.js';
import { approveAndGenerate } from '../services/generate.js';

export const coursesRouter = Router();

coursesRouter.get('/', async (_req, res) => {
  res.json(await listCourses());
});

coursesRouter.get('/:slug', async (req, res) => {
  const plan = await getPlan(req.params.slug);
  if (!plan) return res.status(404).json({ message: 'course not found' });
  res.json(plan);
});

// Raw markdown for the preview panel and the Gamma-fallback download.
coursesRouter.get('/:slug/files/:name', async (req, res) => {
  const name = req.params.name;
  if (!/^[a-z0-9._-]+\.md$/i.test(name)) return res.status(400).json({ message: 'bad filename' });
  const content = await readCourseFile(req.params.slug, name);
  if (content === null) return res.status(404).json({ message: 'file not found' });
  res.type('text/markdown').send(content);
});

// The approval gate. Releases the background lesson fan-out for this course's session.
coursesRouter.post('/:slug/approve', async (req, res) => {
  const sessionId = String(req.body?.sessionId ?? req.query.sessionId ?? '');
  if (!sessionId) return res.status(400).json({ message: 'sessionId is required' });
  const plan = await getPlan(req.params.slug);
  if (!plan) return res.status(404).json({ message: 'course not found' });
  if (plan.status !== 'awaiting_approval') {
    return res.status(409).json({ message: `course is ${plan.status}, not awaiting approval` });
  }
  plan.status = 'generating';
  await savePlan(plan);
  void approveAndGenerate(sessionId, plan.slug);
  res.status(202).json({ accepted: true });
});
