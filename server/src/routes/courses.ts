// Course endpoints: list/fetch, course + lesson CRUD for the Materials panel, read+write
// the raw markdown files, and the approval gate that releases the lesson fan-out.
import { Router } from 'express';
import {
  addLesson,
  allLessons,
  createCourse,
  deleteCourse,
  deleteLesson,
  getPlan,
  listCourses,
  readCourseFile,
  savePlan,
  updateCourse,
  updateLesson,
  writeCourseFile,
} from '../vault/store.js';
import { clearReady } from '../vault/materials.js';
import { approveAndGenerate, startLesson, stopLesson } from '../services/generate.js';
import type { WordType } from '../types.js';

export const coursesRouter = Router();

const MD_NAME = /^[a-z0-9._-]+\.md$/i;
const WORD_TYPES: WordType[] = ['noun', 'verb', 'adjective'];

// A route param as a positive integer, or null if it isn't one.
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

// Takes the whole folder — markdown, plan.json and the ready flags that pointed at them.
coursesRouter.delete('/:slug', async (req, res) => {
  await deleteCourse(req.params.slug);
  await clearReady(req.params.slug);
  res.status(204).end();
});

// ---- Lessons ------------------------------------------------------------

coursesRouter.post('/:slug/lessons', async (req, res) => {
  const wordType = req.body?.wordType;
  if (!WORD_TYPES.includes(wordType)) return res.status(400).json({ message: 'wordType must be noun/verb/adjective' });
  const title = String(req.body?.title ?? '').trim();
  if (!title) return res.status(400).json({ message: 'title is required' });
  const plan = await addLesson(req.params.slug, { wordType, title, objective: req.body?.objective });
  if (!plan) return res.status(404).json({ message: 'course not found' });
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

// Write one lesson's markdown, now — the Create / Re-create buttons. Deliberately NOT the
// approve route: that gate ('awaiting_approval') is the chat's flow, and a course that has
// already generated once would 409 forever. Write-only, no Gamma push.
coursesRouter.post('/:slug/lessons/:index/generate', async (req, res) => {
  const index = toIndex(req.params.index);
  if (index === null) return res.status(400).json({ message: 'bad lesson index' });
  const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined;
  const outcome = await startLesson(req.params.slug, index, sessionId);
  if (outcome === 'notfound') return res.status(404).json({ message: 'course or lesson not found' });
  if (outcome === 'busy') return res.status(409).json({ message: 'that lesson is already being written' });
  res.status(202).json({ started: true });
});

// Stop a running write. Also clears a lesson stranded at 'generating' by a killed server.
coursesRouter.post('/:slug/lessons/:index/stop', async (req, res) => {
  const index = toIndex(req.params.index);
  if (index === null) return res.status(400).json({ message: 'bad lesson index' });
  res.json({ stopped: await stopLesson(req.params.slug, index) });
});

coursesRouter.delete('/:slug/lessons/:index', async (req, res) => {
  const index = toIndex(req.params.index);
  if (index === null) return res.status(400).json({ message: 'bad lesson index' });
  const plan = await deleteLesson(req.params.slug, index);
  if (!plan) return res.status(404).json({ message: 'course not found' });
  await clearReady(req.params.slug, `lesson-${index}.md`);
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
