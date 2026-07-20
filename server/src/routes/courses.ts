// Course endpoints: list/fetch, download+edit files, the approval gate, and full
// CRUD over the nested pathway -> level -> lesson structure (the management API).
import { Router } from 'express';
import {
  addLesson,
  addLevel,
  createCourse,
  deleteCourse,
  deleteLesson,
  deleteLevel,
  getPlan,
  listCourses,
  readCourseFile,
  savePlan,
  updateCourse,
  updateLesson,
  updateLevel,
  writeCourseFile,
} from '../vault/store.js';
import { approveAndGenerate } from '../services/generate.js';
import type { WordType } from '../types.js';

export const coursesRouter = Router();

const WORD_TYPES: WordType[] = ['noun', 'verb', 'adjective'];
const MD_NAME = /^[a-z0-9._-]+\.md$/i;

// Parse a route param as a positive integer, or null if it isn't one.
function toIndex(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

coursesRouter.get('/', async (_req, res) => {
  res.json(await listCourses());
});

coursesRouter.post('/', async (req, res) => {
  const title = String(req.body?.title ?? '').trim();
  if (!title) return res.status(400).json({ message: 'title is required' });
  try {
    res.status(201).json(await createCourse(title));
  } catch (err: any) {
    res.status(409).json({ message: err?.message ?? 'could not create course' });
  }
});

coursesRouter.get('/:slug', async (req, res) => {
  const plan = await getPlan(req.params.slug);
  if (!plan) return res.status(404).json({ message: 'course not found' });
  res.json(plan);
});

coursesRouter.patch('/:slug', async (req, res) => {
  const plan = await updateCourse(req.params.slug, { title: req.body?.title });
  if (!plan) return res.status(404).json({ message: 'course not found' });
  res.json(plan);
});

coursesRouter.delete('/:slug', async (req, res) => {
  await deleteCourse(req.params.slug);
  res.status(204).end();
});

// ---- Levels -------------------------------------------------------------

coursesRouter.post('/:slug/levels', async (req, res) => {
  const label = String(req.body?.label ?? '').trim();
  if (!label) return res.status(400).json({ message: 'label is required' });
  const plan = await addLevel(req.params.slug, { label, band: req.body?.band, objective: req.body?.objective });
  if (!plan) return res.status(404).json({ message: 'course not found' });
  res.status(201).json(plan);
});

coursesRouter.patch('/:slug/levels/:lindex', async (req, res) => {
  const lindex = toIndex(req.params.lindex);
  if (lindex === null) return res.status(400).json({ message: 'bad level index' });
  const plan = await updateLevel(req.params.slug, lindex, req.body ?? {});
  if (!plan) return res.status(404).json({ message: 'course or level not found' });
  res.json(plan);
});

coursesRouter.delete('/:slug/levels/:lindex', async (req, res) => {
  const lindex = toIndex(req.params.lindex);
  if (lindex === null) return res.status(400).json({ message: 'bad level index' });
  const plan = await deleteLevel(req.params.slug, lindex);
  if (!plan) return res.status(404).json({ message: 'course not found' });
  res.json(plan);
});

// ---- Lessons ------------------------------------------------------------

coursesRouter.post('/:slug/levels/:lindex/lessons', async (req, res) => {
  const lindex = toIndex(req.params.lindex);
  if (lindex === null) return res.status(400).json({ message: 'bad level index' });
  const wordType = req.body?.wordType;
  if (!WORD_TYPES.includes(wordType)) return res.status(400).json({ message: 'wordType must be noun/verb/adjective' });
  const title = String(req.body?.title ?? '').trim();
  if (!title) return res.status(400).json({ message: 'title is required' });
  const plan = await addLesson(req.params.slug, lindex, { wordType, title, objective: req.body?.objective });
  if (!plan) return res.status(404).json({ message: 'course or level not found' });
  res.status(201).json(plan);
});

coursesRouter.patch('/:slug/lessons/:index', async (req, res) => {
  const index = toIndex(req.params.index);
  if (index === null) return res.status(400).json({ message: 'bad lesson index' });
  if (req.body?.wordType !== undefined && !WORD_TYPES.includes(req.body.wordType)) {
    return res.status(400).json({ message: 'wordType must be noun/verb/adjective' });
  }
  const plan = await updateLesson(req.params.slug, index, req.body ?? {});
  if (!plan) return res.status(404).json({ message: 'course or lesson not found' });
  res.json(plan);
});

coursesRouter.delete('/:slug/lessons/:index', async (req, res) => {
  const index = toIndex(req.params.index);
  if (index === null) return res.status(400).json({ message: 'bad lesson index' });
  const plan = await deleteLesson(req.params.slug, index);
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
  plan.status = 'generating';
  await savePlan(plan);
  void approveAndGenerate(sessionId, plan.slug);
  res.status(202).json({ accepted: true });
});
