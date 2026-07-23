// The ONLY module that reads/writes vault state on disk. Everything is plain files:
// sessions as JSON, courses as a folder of markdown + plan.json. No database.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import type { CoursePlan, LessonPlan, Message, Session, SessionSummary, TemplateType } from '../types.js';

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
    templates: { content: null, design: null },
    createdAt: t,
    updatedAt: t,
    messages: [],
  };
  await writeJson(sessionFile(session.id), session);
  return session;
}

// Sessions written before templates were split into content/design carry a flat
// `activeTemplate` slug. Fold it into the map on read so nothing downstream branches.
function normalizeSession<T extends Session | SessionSummary>(s: T): T {
  const legacy = (s as { activeTemplate?: string | null }).activeTemplate ?? null;
  s.templates = { content: s.templates?.content ?? legacy, design: s.templates?.design ?? null };
  delete (s as { activeTemplate?: unknown }).activeTemplate;
  return s;
}

export async function getSession(sessionId: string): Promise<Session | null> {
  const session = await readJson<Session>(sessionFile(sessionId));
  return session && normalizeSession(session);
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
  return sessions.map(({ messages, ...summary }) => normalizeSession(summary));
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

export async function setActiveTemplate(
  sessionId: string,
  type: TemplateType,
  slug: string | null,
): Promise<Session | null> {
  const session = await getSession(sessionId);
  if (!session) return null;
  session.templates[type] = slug;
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

// Fill in the shape old plans predate. A pre-nesting plan kept its lessons flat next to a
// top-level level/band: keep that label by wrapping them in a level. Label-less flat plans
// just stay flat — lessons directly under the course is a valid shape now.
export function normalizePlan(raw: any): CoursePlan {
  if (raw && !raw.levels && Array.isArray(raw.lessons) && raw.level) {
    raw.levels = [{ index: 1, label: raw.level, band: raw.band ?? '', objective: '', lessons: raw.lessons }];
    raw.lessons = [];
  }
  delete raw.level;
  delete raw.band;
  raw.lessons ??= [];
  raw.levels ??= [];
  raw.template ??= null;
  return raw as CoursePlan;
}

export async function getPlan(slug: string): Promise<CoursePlan | null> {
  const raw = await readJson<any>(planFile(slug));
  return raw ? normalizePlan(raw) : null;
}

// ---- Plan helpers (lessons sit under the course, under a level, or both) ----

export function allLessons(plan: CoursePlan): LessonPlan[] {
  return [...plan.lessons, ...plan.levels.flatMap((lv) => lv.lessons)];
}

export function findLesson(plan: CoursePlan, index: number): LessonPlan | undefined {
  return allLessons(plan).find((l) => l.index === index);
}

export async function savePlan(plan: CoursePlan): Promise<void> {
  await fs.mkdir(courseDir(plan.slug), { recursive: true });
  plan.updatedAt = now();
  await writeJson(planFile(plan.slug), plan);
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

export { now, id };
