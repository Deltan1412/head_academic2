// The ONLY module that reads/writes vault state on disk. Everything is plain files:
// sessions as JSON, courses as a folder of markdown + plan.json. No database.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import type { CoursePlan, LessonPlan, Message, Session, SessionSummary, TemplateType } from '../types.js';
import { slugify } from './templates.js';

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

// `courseSlug` links the chat to an existing course from the start — the materials page
// reviving a course whose original chat is gone. Normally it's set later, on proposal.
export async function createSession(title?: string, courseSlug?: string): Promise<Session> {
  await ensureDirs();
  const t = now();
  const session: Session = {
    id: id(),
    title: title?.trim() || 'New chat',
    courseSlug: courseSlug?.trim() || null,
    templates: { content: null, design: null },
    createdAt: t,
    updatedAt: t,
    messages: [],
    headId: null,
  };
  await writeJson(sessionFile(session.id), session);
  return session;
}

// Sessions written before templates were split into content/design carry a flat
// `activeTemplate` slug. Fold it into the map on read so nothing downstream branches.
// Same deal for the message tree: sessions written before it are a flat list with no
// parentId, so chain each message to its predecessor — a straight line is a valid tree.
function normalizeSession<T extends Session | SessionSummary>(s: T): T {
  const legacy = (s as { activeTemplate?: string | null }).activeTemplate ?? null;
  s.templates = { content: s.templates?.content ?? legacy, design: s.templates?.design ?? null };
  delete (s as { activeTemplate?: unknown }).activeTemplate;

  const full = s as Partial<Session>;
  if (Array.isArray(full.messages)) {
    full.messages.forEach((m, i) => {
      if (m.parentId === undefined) m.parentId = full.messages![i - 1]?.id ?? null;
    });
    full.headId ??= full.messages.at(-1)?.id ?? null;
  }
  return s;
}

// ---- The message tree ----------------------------------------------------
// The pool is unordered as far as anything here is concerned; `parentId` is the only
// structure. Everything below is pure — it takes a session, it does not touch disk.

// The conversation on screen: walk head -> root, then reverse. The `seen` guard means a
// hand-edited or truncated session file can never spin here, it just yields a short thread.
export function thread(session: Session): Message[] {
  const byId = new Map(session.messages.map((m) => [m.id, m]));
  const out: Message[] = [];
  const seen = new Set<string>();
  let cursor = session.headId;
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    const m = byId.get(cursor);
    if (!m) break;
    out.push(m);
    cursor = m.parentId;
  }
  return out.reverse();
}

// The other wordings of this message: every message sharing its parent, oldest first.
// One sibling means no edits have been made, which the wire treats as "no version pager".
function siblings(session: Session, m: Message): Message[] {
  return session.messages
    .filter((x) => x.parentId === m.parentId && x.role === m.role)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

// The thread, tagged with version info for the `< 1/2 >` pager. Copies, so the pool on
// disk never picks up the wire-only fields.
export function decoratedThread(session: Session): Message[] {
  return thread(session).map((m) => {
    const sibs = siblings(session, m);
    if (sibs.length < 2) return { ...m };
    return { ...m, versions: sibs.map((s) => s.id), versionIndex: sibs.findIndex((s) => s.id === m.id) };
  });
}

// The end of the branch that runs through `id`: follow the newest child at each hop.
// Switching to an old version must land on that branch's last reply, not on its first message.
function deepestLeaf(session: Session, from: string): string {
  const seen = new Set<string>();
  let cursor = from;
  for (;;) {
    if (seen.has(cursor)) return cursor;
    seen.add(cursor);
    const children = session.messages
      .filter((m) => m.parentId === cursor)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    const next = children.at(-1);
    if (!next) return cursor;
    cursor = next.id;
  }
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
  const message: Message = { id: id(), role, content, createdAt: now(), parentId: session.headId };
  session.messages.push(message);
  session.headId = message.id;
  session.updatedAt = message.createdAt;
  // Title a fresh session from its first user line.
  if (session.title === 'New chat' && role === 'user') {
    session.title = content.slice(0, 60).trim() || 'New chat';
  }
  await writeJson(sessionFile(sessionId), session);
  return message;
}

// Re-word a past message. Additive: the new text becomes a SIBLING of the original, so the
// branch it replaces (and every reply on it) stays in the pool and can be switched back to.
// Only user messages are editable — re-writing what the agent said would be a lie in the log.
export async function editMessage(
  sessionId: string,
  messageId: string,
  content: string,
): Promise<{ message: Message; original: Message } | null> {
  const session = await getSession(sessionId);
  const original = session?.messages.find((m) => m.id === messageId);
  if (!session || !original || original.role !== 'user') return null;

  const message: Message = { id: id(), role: 'user', content, createdAt: now(), parentId: original.parentId };
  session.messages.push(message);
  session.headId = message.id;
  session.updatedAt = message.createdAt;
  await writeJson(sessionFile(sessionId), session);
  return { message, original };
}

// Switch the conversation to the branch running through `messageId`, landing on its last
// reply rather than on the message itself.
export async function setHead(sessionId: string, messageId: string): Promise<Session | null> {
  const session = await getSession(sessionId);
  if (!session || !session.messages.some((m) => m.id === messageId)) return null;
  session.headId = deepestLeaf(session, messageId);
  session.updatedAt = now();
  await writeJson(sessionFile(sessionId), session);
  return session;
}

// Undo the last user turn (cancel), so her prompt can go straight back in the box.
// Only pops when the branch head IS that user message — a turn that already replied stays put.
// Unlike an edit this really does remove it from the pool: a cancelled prompt was never
// answered, so keeping it would leave a version pager pointing at an empty branch.
export async function popLastUserMessage(sessionId: string): Promise<Message | null> {
  const session = await getSession(sessionId);
  const head = session?.messages.find((m) => m.id === session.headId);
  if (!session || head?.role !== 'user') return null;
  session.messages = session.messages.filter((m) => m.id !== head.id);
  // Cancelling an EDIT should put her back on the branch she edited away from, not strand
  // her at the parent with the old replies still on disk but off screen.
  const previous = siblings(session, head).at(-1);
  session.headId = previous ? deepestLeaf(session, previous.id) : head.parentId;
  session.updatedAt = now();
  await writeJson(sessionFile(sessionId), session);
  return head;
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

// `null` unlinks — used when an edit leaves the proposal on a branch she is no longer on.
export async function linkCourse(sessionId: string, courseSlug: string | null): Promise<void> {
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

// Read-modify-write plan.json under a per-course lock. plan.json is one file holding every
// lesson's state, so two writers each holding their own copy — a course fan-out and a
// per-lesson button, say — would save whole objects over each other and lose one side's
// change. Mutating a FRESHLY read plan, one at a time, is what keeps both.
// ponytail: one queue entry per course, never evicted — bounded by the number of courses.
const planLocks = new Map<string, Promise<unknown>>();

export function updatePlan<T>(slug: string, mutate: (plan: CoursePlan) => T): Promise<T | null> {
  const run = (planLocks.get(slug) ?? Promise.resolve()).then(async () => {
    const plan = await getPlan(slug);
    if (!plan) return null;
    const result = mutate(plan);
    await savePlan(plan);
    return result;
  });
  planLocks.set(slug, run.catch(() => {})); // a failed write must not wedge the queue
  return run;
}

// ---- Course + lesson CRUD (the Materials panel) --------------------------
// Lessons added by hand hang directly off the course; levels stay the agent's business.

export async function listCourses(): Promise<CoursePlan[]> {
  await ensureDirs();
  const slugs = await fs.readdir(COURSES_DIR).catch(() => [] as string[]);
  const plans: CoursePlan[] = [];
  for (const slug of slugs) {
    const p = await getPlan(slug);
    if (p) plans.push(p);
  }
  plans.sort((a, b) => a.title.localeCompare(b.title));
  return plans;
}

export async function createCourse(title: string): Promise<CoursePlan> {
  const clean = title.trim();
  const slug = slugify(clean);
  if (!slug) throw new Error('title must contain letters or numbers');
  if (await getPlan(slug)) throw new Error(`a course "${slug}" already exists`);
  const t = now();
  const plan: CoursePlan = {
    slug,
    title: clean,
    status: 'draft',
    template: null,
    lessons: [],
    levels: [],
    createdAt: t,
    updatedAt: t,
  };
  await savePlan(plan);
  return plan;
}

// Title only — the folder keeps its original slug, which sessions and the agent's own
// writes point at. Renaming that would need a migration, and buys nothing on screen.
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

function nextLessonIndex(plan: CoursePlan): number {
  return allLessons(plan).reduce((m, l) => Math.max(m, l.index), 0) + 1;
}

export async function addLesson(
  slug: string,
  data: { wordType: LessonPlan['wordType']; title: string; objective?: string },
): Promise<CoursePlan | null> {
  const plan = await getPlan(slug);
  if (!plan) return null;
  // No file yet: 'pending' is exactly the state the generation fan-out picks up.
  plan.lessons.push({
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
  if (patch.title !== undefined) lesson.title = patch.title.trim();
  if (patch.objective !== undefined) lesson.objective = patch.objective;
  await savePlan(plan);
  return plan;
}

// The plan entry and lesson-<index>.md are two halves of one lesson: drop both, or the
// leftover half comes back as an orphan file / a lesson that can never be written.
export async function deleteLesson(slug: string, index: number): Promise<CoursePlan | null> {
  const plan = await getPlan(slug);
  if (!plan) return null;
  plan.lessons = plan.lessons.filter((l) => l.index !== index);
  for (const level of plan.levels) level.lessons = level.lessons.filter((l) => l.index !== index);
  await fs.rm(path.join(courseDir(slug), `lesson-${index}.md`), { force: true });
  await savePlan(plan);
  return plan;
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
