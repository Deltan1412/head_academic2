// The ONLY module that reads/writes vault state on disk. Everything is plain files:
// sessions as JSON, courses as a folder of markdown + plan.json. No database.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import type { CoursePlan, Message, Session, SessionSummary } from '../types.js';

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

export async function getPlan(slug: string): Promise<CoursePlan | null> {
  return readJson<CoursePlan>(planFile(slug));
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

export { now, id };
