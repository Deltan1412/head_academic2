// Generation service: the post-approval fan-out. Runs in the background so the teacher
// keeps chatting. Each lesson: write the markdown, then push it to Gamma. Failures are
// per-lesson — one bad lesson never kills the course. State lives in plan.json.
import { runLessonWriter } from '../agent/runner.js';
import { allLessons, getPlan, getSession, savePlan, readCourseFile } from '../vault/store.js';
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
      lesson.status = 'failed';
      await savePlan(plan);
      bus.publish(sessionId, {
        type: 'error',
        message: `Lesson ${lesson.index} (${lesson.title}) failed: ${err?.message ?? err}`,
        fatal: false,
      });
    }
  });

  // Lessons left untouched by a partial run reopen the gate so she can generate them later.
  const anyDone = lessons.some((l) => l.status === 'done');
  plan.status = allLessons(plan).some((l) => l.status === 'pending')
    ? 'awaiting_approval'
    : anyDone
      ? 'done'
      : 'failed';
  await savePlan(plan);
  bus.publish(sessionId, { type: 'done', courseSlug: slug, status: plan.status });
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
  lesson.status = 'generating';
  await savePlan(plan);

  // 1. Write the lesson markdown into the vault.
  await runLessonWriter({ plan, lessonIndex: lesson.index, profile });

  // 2. Push it to Gamma (or skip cleanly if unconfigured / empty).
  const markdown = await readCourseFile(plan.slug, `lesson-${lesson.index}.md`);
  if (!markdown) throw new Error('lesson file was not written');

  if (gammaConfigured()) {
    lesson.deckStatus = 'sent';
    await savePlan(plan);
    const result = await pushToGamma({
      markdown,
      title: `${plan.title} — Lesson ${lesson.index}: ${lesson.title}`,
      designSlug,
    });
    lesson.deckStatus = result.ok ? 'ready' : 'failed';
    lesson.gammaUrl = result.gammaUrl;
    if (!result.ok) {
      bus.publish(sessionId, {
        type: 'error',
        message: `Gamma push for lesson ${lesson.index} failed (${result.error}); markdown deck still available.`,
        fatal: false,
      });
    }
  } else {
    lesson.deckStatus = 'skipped';
  }

  lesson.status = 'done';
  markDone();
  await savePlan(plan);

  bus.publish(sessionId, { type: 'progress', courseSlug: plan.slug, done: _readDone(), total, lesson });
  bus.publish(sessionId, { type: 'deck', courseSlug: plan.slug, index: lesson.index, gammaUrl: lesson.gammaUrl });
}
