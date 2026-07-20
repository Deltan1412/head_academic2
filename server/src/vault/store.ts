// The ONLY module that reads/writes vault state on disk. Everything is plain files:
// sessions as JSON, courses as a folder of markdown + plan.json. No database.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { slugify } from './templates.js';
import type { CoursePlan, LessonPlan, LevelPlan, Message, Session, SessionSummary } from '../types.js';

const SESSIONS_DIR = path.join(config.vaultDir, '.sessions');
const COURSES_DIR = path.join(config.vaultDir, 'courses');

async function ensureDirs(): Promise<void> {
  await fs.mkdir(SESSIONS_DIR, { recursive: true });
  await fs.mkdir(COURSES_DIR, { recursive: true });
  await fs.mkdir(path.join(config.vaultDir, 'memory'), { recursive: true });
}

function id(): string {
  return crypto.randomUUID();
}

function now(): string {
  return new Date().toISOString();
}

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8')) as T;
  } catch (err: any) {
    if (err?.code === 'ENOENT') return null;
    throw err;
  }
}

async function writeJson(file: string, data: unknown): Promise<void> {
  await fs.writeFile(file, JSON.stringify(data, null, 2), 'utf8');
}

// ---- Sessions -----------------------------------------------------------

function sessionFile(sessionId: string): string {
  return path.join(SESSIONS_DIR, `${sessionId}.json`);
}

export async function createSession(title?: string): Promise<Session> {
  await ensureDirs();
  const t = now();
  const session: Session = {
    id: id(),
    title: title?.trim() || 'New chat',
    courseSlug: null,
    activeTemplate: null,
    createdAt: t,
    updatedAt: t,
    messages: [],
  };
  await writeJson(sessionFile(session.id), session);
  return session;
}

export async function getSession(sessionId: string): Promise<Session | null> {
  return readJson<Session>(sessionFile(sessionId));
}

export async function listSessions(): Promise<SessionSummary[]> {
  await ensureDirs();
  const files = await fs.readdir(SESSIONS_DIR).catch(() => [] as string[]);
  const sessions: Session[] = [];
  for (const f of files) {
    if (!f.endsWith('.json')) continue;
    const s = await readJson<Session>(path.join(SESSIONS_DIR, f));
    if (s) sessions.push(s);
  }
  sessions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return sessions.map(({ messages, ...summary }) => summary);
}

export async function deleteSession(sessionId: string): Promise<void> {
  await fs.rm(sessionFile(sessionId), { force: true });
}

export async function appendMessage(
  sessionId: string,
  role: Message['role'],
  content: string,
): Promise<Message> {
  const session = await getSession(sessionId);
  if (!session) throw new Error(`session ${sessionId} not found`);
  const message: Message = { id: id(), role, content, createdAt: now() };
  session.messages.push(message);
  session.updatedAt = message.createdAt;
  // Title a fresh session from its first user line.
  if (session.title === 'New chat' && role === 'user') {
    session.title = content.slice(0, 60).trim() || 'New chat';
  }
  await writeJson(sessionFile(sessionId), session);
  return message;
}

export async function renameSession(sessionId: string, title: string): Promise<Session | null> {
  const session = await getSession(sessionId);
  if (!session) return null;
  const clean = title.trim();
  if (!clean) return session; // ignore blank renames, keep the existing title
  session.title = clean.slice(0, 120);
  session.updatedAt = now();
  await writeJson(sessionFile(sessionId), session);
  return session;
}

export async function setActiveTemplate(sessionId: string, slug: string | null): Promise<Session | null> {
  const session = await getSession(sessionId);
  if (!session) return null;
  session.activeTemplate = slug;
  session.updatedAt = now();
  await writeJson(sessionFile(sessionId), session);
  return session;
}

export async function linkCourse(sessionId: string, courseSlug: string): Promise<void> {
  const session = await getSession(sessionId);
  if (!session) return;
  session.courseSlug = courseSlug;
  session.updatedAt = now();
  await writeJson(sessionFile(sessionId), session);
}

// ---- Courses ------------------------------------------------------------

export function courseDir(slug: string): string {
  return path.join(COURSES_DIR, slug);
}

function planFile(slug: string): string {
  return path.join(courseDir(slug), 'plan.json');
}

// Migrate an old flat plan (top-level level/band + lessons[]) into the nested
// pathway -> level -> lesson shape, so courses written before the refactor still load.
function normalizePlan(raw: any): CoursePlan {
  if (raw && !raw.levels && Array.isArray(raw.lessons)) {
    raw.levels = [
      { index: 1, label: raw.level ?? 'Level 1', band: raw.band ?? '', objective: '', lessons: raw.lessons },
    ];
  }
  delete raw.lessons;
  delete raw.level;
  delete raw.band;
  raw.levels ??= [];
  raw.template ??= null;
  return raw as CoursePlan;
}

export async function getPlan(slug: string): Promise<CoursePlan | null> {
  const raw = await readJson<any>(planFile(slug));
  return raw ? normalizePlan(raw) : null;
}

// ---- Plan helpers (lessons live nested under levels) --------------------

export function allLessons(plan: CoursePlan): LessonPlan[] {
  return plan.levels.flatMap((lv) => lv.lessons);
}

export function findLesson(plan: CoursePlan, index: number): LessonPlan | undefined {
  return allLessons(plan).find((l) => l.index === index);
}

function nextLessonIndex(plan: CoursePlan): number {
  return allLessons(plan).reduce((m, l) => Math.max(m, l.index), 0) + 1;
}

function nextLevelIndex(plan: CoursePlan): number {
  return plan.levels.reduce((m, lv) => Math.max(m, lv.index), 0) + 1;
}

export async function savePlan(plan: CoursePlan): Promise<void> {
  await fs.mkdir(courseDir(plan.slug), { recursive: true });
  plan.updatedAt = now();
  await writeJson(planFile(plan.slug), plan);
}

export async function listCourses(): Promise<CoursePlan[]> {
  await ensureDirs();
  const slugs = await fs.readdir(COURSES_DIR).catch(() => [] as string[]);
  const plans: CoursePlan[] = [];
  for (const slug of slugs) {
    const p = await getPlan(slug);
    if (p) plans.push(p);
  }
  plans.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return plans;
}

export async function readCourseFile(slug: string, name: string): Promise<string | null> {
  try {
    return await fs.readFile(path.join(courseDir(slug), name), 'utf8');
  } catch (err: any) {
    if (err?.code === 'ENOENT') return null;
    throw err;
  }
}

export async function writeCourseFile(slug: string, name: string, content: string): Promise<void> {
  await fs.mkdir(courseDir(slug), { recursive: true });
  await fs.writeFile(path.join(courseDir(slug), name), content, 'utf8');
}

async function deleteLessonFile(slug: string, index: number): Promise<void> {
  await fs.rm(path.join(courseDir(slug), `lesson-${index}.md`), { force: true });
}

// ---- Course / level / lesson CRUD (management API) ----------------------

export async function courseExists(slug: string): Promise<boolean> {
  return (await getPlan(slug)) !== null;
}

export async function createCourse(title: string): Promise<CoursePlan> {
  const clean = title.trim();
  const slug = slugify(clean);
  if (!slug) throw new Error('title must contain letters or numbers');
  if (await courseExists(slug)) throw new Error(`a course "${slug}" already exists`);
  const t = now();
  const plan: CoursePlan = { slug, title: clean, status: 'draft', template: null, levels: [], createdAt: t, updatedAt: t };
  await savePlan(plan);
  return plan;
}

export async function updateCourse(slug: string, patch: { title?: string }): Promise<CoursePlan | null> {
  const plan = await getPlan(slug);
  if (!plan) return null;
  if (patch.title?.trim()) plan.title = patch.title.trim();
  await savePlan(plan);
  return plan;
}

export async function deleteCourse(slug: string): Promise<void> {
  await fs.rm(courseDir(slug), { recursive: true, force: true });
}

export async function addLevel(
  slug: string,
  data: { label: string; band?: string; objective?: string },
): Promise<CoursePlan | null> {
  const plan = await getPlan(slug);
  if (!plan) return null;
  const level: LevelPlan = {
    index: nextLevelIndex(plan),
    label: data.label.trim() || `Level ${nextLevelIndex(plan)}`,
    band: data.band?.trim() ?? '',
    objective: data.objective?.trim() ?? '',
    lessons: [],
  };
  plan.levels.push(level);
  await savePlan(plan);
  return plan;
}

export async function updateLevel(
  slug: string,
  levelIndex: number,
  patch: { label?: string; band?: string; objective?: string },
): Promise<CoursePlan | null> {
  const plan = await getPlan(slug);
  if (!plan) return null;
  const level = plan.levels.find((lv) => lv.index === levelIndex);
  if (!level) return null;
  if (patch.label !== undefined) level.label = patch.label;
  if (patch.band !== undefined) level.band = patch.band;
  if (patch.objective !== undefined) level.objective = patch.objective;
  await savePlan(plan);
  return plan;
}

export async function deleteLevel(slug: string, levelIndex: number): Promise<CoursePlan | null> {
  const plan = await getPlan(slug);
  if (!plan) return null;
  const level = plan.levels.find((lv) => lv.index === levelIndex);
  if (level) await Promise.all(level.lessons.map((l) => deleteLessonFile(slug, l.index)));
  plan.levels = plan.levels.filter((lv) => lv.index !== levelIndex);
  await savePlan(plan);
  return plan;
}

export async function addLesson(
  slug: string,
  levelIndex: number,
  data: { wordType: LessonPlan['wordType']; title: string; objective?: string },
): Promise<CoursePlan | null> {
  const plan = await getPlan(slug);
  if (!plan) return null;
  const level = plan.levels.find((lv) => lv.index === levelIndex);
  if (!level) return null;
  level.lessons.push({
    index: nextLessonIndex(plan),
    wordType: data.wordType,
    title: data.title.trim(),
    objective: data.objective?.trim() ?? '',
    status: 'pending',
    deckStatus: 'pending',
    gammaUrl: null,
  });
  await savePlan(plan);
  return plan;
}

export async function updateLesson(
  slug: string,
  index: number,
  patch: { wordType?: LessonPlan['wordType']; title?: string; objective?: string },
): Promise<CoursePlan | null> {
  const plan = await getPlan(slug);
  if (!plan) return null;
  const lesson = findLesson(plan, index);
  if (!lesson) return null;
  if (patch.wordType !== undefined) lesson.wordType = patch.wordType;
  if (patch.title !== undefined) lesson.title = patch.title;
  if (patch.objective !== undefined) lesson.objective = patch.objective;
  await savePlan(plan);
  return plan;
}

export async function deleteLesson(slug: string, index: number): Promise<CoursePlan | null> {
  const plan = await getPlan(slug);
  if (!plan) return null;
  for (const level of plan.levels) level.lessons = level.lessons.filter((l) => l.index !== index);
  await deleteLessonFile(slug, index);
  await savePlan(plan);
  return plan;
}

export { now, id };
