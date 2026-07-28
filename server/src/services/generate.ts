// Generation service: the post-approval fan-out. Runs in the background so the teacher
// keeps chatting. Each lesson: write the markdown, then push it to Gamma. Failures are
// per-lesson — one bad lesson never kills the course. State lives in plan.json.
import { runLessonWriter } from '../agent/runner.js';
import { allLessons, findLesson, getPlan, getSession, readCourseFile, savePlan, updatePlan } from '../vault/store.js';
import { renderTemplate } from '../vault/templates.js';
import { gammaConfigured } from '../gamma/client.js';
import { pushToGamma } from './deck.js';
import { bus } from '../stream/bus.js';
import type { CoursePlan, LessonPlan } from '../types.js';
import { config } from '../config.js';

// Run tasks with a fixed concurrency cap, preserving completion side effects.
async function mapPool<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  const runners = Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) {
      const item = queue.shift()!;
      await worker(item);
    }
  });
  await Promise.all(runners);
}

// Every lesson state change goes through this: a fresh read of plan.json, one write, under the
// per-course lock. A course run and a per-lesson button can then be in flight at the same time
// without saving stale copies of the whole plan over each other.
function patchLesson(slug: string, index: number, patch: Partial<LessonPlan>): Promise<LessonPlan | null> {
  return updatePlan(slug, (plan) => {
    const lesson = findLesson(plan, index);
    if (!lesson) return null;
    Object.assign(lesson, patch);
    return { ...lesson };
  }).then((l) => l ?? null);
}

// `only` picks a subset of lesson indexes; undefined means every lesson in the course.
export async function approveAndGenerate(sessionId: string, slug: string, only?: number[]): Promise<void> {
  const plan = await getPlan(slug);
  if (!plan) {
    bus.publish(sessionId, { type: 'error', message: `course ${slug} not found`, fatal: true });
    return;
  }

  plan.status = 'generating';
  await savePlan(plan);

  // Same output profile the chat used, so generated lessons match the proposed course.
  const session = await getSession(sessionId);
  const profile = session?.templates.content ? await renderTemplate(session.templates.content) : undefined;
  const design = session?.templates.design ?? null; // same look for every deck in the run

  const picked = only ? new Set(only) : null;
  const lessons = allLessons(plan).filter((l) => !picked || picked.has(l.index));
  const total = lessons.length;
  let done = 0;

  await mapPool(lessons, config.lessonConcurrency, async (lesson) => {
    try {
      await generateOneLesson(sessionId, plan, lesson, () => done, () => (done += 1), total, profile, design);
    } catch (err: any) {
      await patchLesson(slug, lesson.index, { status: 'failed' });
      bus.publish(sessionId, {
        type: 'error',
        message: `Lesson ${lesson.index} (${lesson.title}) failed: ${err?.message ?? err}`,
        fatal: false,
      });
    }
  });

  // Lessons left untouched by a partial run reopen the gate so she can generate them later.
  // Recomputed from a fresh read: a per-lesson button may have moved things meanwhile.
  const status = await updatePlan(slug, (p) => {
    const all = allLessons(p);
    p.status = all.some((l) => l.status === 'pending')
      ? 'awaiting_approval'
      : all.some((l) => l.status === 'done')
        ? 'done'
        : 'failed';
    return p.status;
  });
  if (status) bus.publish(sessionId, { type: 'done', courseSlug: slug, status });
}

// ---- One lesson at a time (the materials page buttons) -------------------
// Write-only: the markdown, nothing else. Decks stay on the explicit "Send to Gamma" flow, so
// rewriting a lesson can never spend Gamma credits or replace a deck she was happy with.

// One in-flight write per lesson, so Stop has something to pull the plug on.
const running = new Map<string, AbortController>();
const key = (slug: string, index: number) => `${slug}:${index}`;

export async function startLesson(
  slug: string,
  index: number,
  sessionId?: string,
): Promise<'started' | 'busy' | 'notfound'> {
  if (running.has(key(slug, index))) return 'busy';
  const plan = await getPlan(slug);
  if (!plan || !findLesson(plan, index)) return 'notfound';

  const abortController = new AbortController();
  running.set(key(slug, index), abortController);
  await patchLesson(slug, index, { status: 'generating' });

  // Same content profile the chat would have used, when the caller names a chat.
  const session = sessionId ? await getSession(sessionId) : null;
  const profile = session?.templates.content ? await renderTemplate(session.templates.content) : undefined;

  // Background, like the course fan-out: the request returns as soon as the write starts.
  void (async () => {
    try {
      await runLessonWriter({ plan, lessonIndex: index, profile, abortController });
      const markdown = await readCourseFile(slug, `lesson-${index}.md`);
      if (!markdown) throw new Error('lesson file was not written');
      await patchLesson(slug, index, { status: 'done' });
    } catch (err: any) {
      // A stop is not a failure — 'pending' is exactly the state Create works from again.
      const stopped = abortController.signal.aborted;
      await patchLesson(slug, index, { status: stopped ? 'pending' : 'failed' });
      if (!stopped) console.error(`[lesson ${slug}/${index}] ${err?.message ?? err}`);
    } finally {
      if (running.get(key(slug, index)) === abortController) running.delete(key(slug, index));
    }
  })();

  return 'started';
}

// Stops a live write, and — either way — clears a lesson left at 'generating'. That stale state
// is what a killed server leaves behind, and nothing else in the app can undo it.
export async function stopLesson(slug: string, index: number): Promise<boolean> {
  const controller = running.get(key(slug, index));
  if (controller) {
    running.delete(key(slug, index));
    controller.abort();
  }
  await updatePlan(slug, (plan) => {
    const lesson = findLesson(plan, index);
    if (lesson?.status === 'generating') lesson.status = 'pending';
  });
  return !!controller;
}

async function generateOneLesson(
  sessionId: string,
  plan: CoursePlan,
  lesson: LessonPlan,
  _readDone: () => number,
  markDone: () => void,
  total: number,
  profile: string | undefined,
  designSlug: string | null,
): Promise<void> {
  await patchLesson(plan.slug, lesson.index, { status: 'generating' });

  // 1. Write the lesson markdown into the vault.
  await runLessonWriter({ plan, lessonIndex: lesson.index, profile });

  // 2. Push it to Gamma (or skip cleanly if unconfigured / empty).
  const markdown = await readCourseFile(plan.slug, `lesson-${lesson.index}.md`);
  if (!markdown) throw new Error('lesson file was not written');

  if (gammaConfigured()) {
    await patchLesson(plan.slug, lesson.index, { deckStatus: 'sent' });
    const result = await pushToGamma({
      markdown,
      title: `${plan.title} — Lesson ${lesson.index}: ${lesson.title}`,
      designSlug,
    });
    // A failed push keeps whatever link was there: losing a working deck to a bad retry is worse
    // than a stale one, and `deckStatus: 'failed'` already says the current markdown isn't up there.
    await patchLesson(plan.slug, lesson.index, {
      deckStatus: result.ok ? 'ready' : 'failed',
      ...(result.gammaUrl ? { gammaUrl: result.gammaUrl } : {}),
    });
    if (!result.ok) {
      bus.publish(sessionId, {
        type: 'error',
        message: `Gamma push for lesson ${lesson.index} failed (${result.error}); markdown deck still available.`,
        fatal: false,
      });
    }
  } else {
    await patchLesson(plan.slug, lesson.index, { deckStatus: 'skipped' });
  }

  const written = (await patchLesson(plan.slug, lesson.index, { status: 'done' })) ?? lesson;
  markDone();

  bus.publish(sessionId, { type: 'progress', courseSlug: plan.slug, done: _readDone(), total, lesson: written });
  bus.publish(sessionId, { type: 'deck', courseSlug: plan.slug, index: lesson.index, gammaUrl: written.gammaUrl });
}
