// Course endpoints: list/fetch, read+write the raw markdown files, and the approval gate
// that releases the lesson fan-out. Structural editing lives in the Materials panel instead.
import { Router } from 'express';
import { allLessons, getPlan, readCourseFile, savePlan, writeCourseFile } from '../vault/store.js';
import { approveAndGenerate } from '../services/generate.js';

export const coursesRouter = Router();

const MD_NAME = /^[a-z0-9._-]+\.md$/i;

coursesRouter.get('/:slug', async (req, res) => {
  const plan = await getPlan(req.params.slug);
  if (!plan) return res.status(404).json({ message: 'course not found' });
  res.json(plan);
});

// ---- Files (course.md / lesson-N.md) ------------------------------------

// Raw markdown for the preview panel and the Gamma-fallback download.
coursesRouter.get('/:slug/files/:name', async (req, res) => {
  const name = req.params.name;
  if (!MD_NAME.test(name)) return res.status(400).json({ message: 'bad filename' });
  const content = await readCourseFile(req.params.slug, name);
  if (content === null) return res.status(404).json({ message: 'file not found' });
  res.type('text/markdown').send(content);
});

coursesRouter.put('/:slug/files/:name', async (req, res) => {
  const name = req.params.name;
  if (!MD_NAME.test(name)) return res.status(400).json({ message: 'bad filename' });
  if (typeof req.body?.content !== 'string') return res.status(400).json({ message: 'content is required' });
  const plan = await getPlan(req.params.slug);
  if (!plan) return res.status(404).json({ message: 'course not found' });
  await writeCourseFile(req.params.slug, name, req.body.content);
  res.status(204).end();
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

  // Optional subset: generate only these lesson indexes. Omit for the whole course.
  let only: number[] | undefined;
  if (req.body?.lessons !== undefined) {
    const known = new Set(allLessons(plan).map((l) => l.index));
    if (!Array.isArray(req.body.lessons) || !req.body.lessons.every((i: unknown) => known.has(i as number))) {
      return res.status(400).json({ message: 'lessons must be an array of lesson indexes in this course' });
    }
    if (req.body.lessons.length === 0) return res.status(400).json({ message: 'pick at least one lesson' });
    only = req.body.lessons as number[];
  }

  plan.status = 'generating';
  await savePlan(plan);
  void approveAndGenerate(sessionId, plan.slug, only);
  res.status(202).json({ accepted: true });
});
