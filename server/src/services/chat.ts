// Chat service: one user message -> a streamed agent turn -> optional course proposal.
// Fire-and-forget from the route; all output reaches the client over the SSE bus.
import { runChatTurn, runLessonWriter } from '../agent/runner.js';
import { appendMessage, findLesson, getPlan, getSession, linkCourse, savePlan } from '../vault/store.js';
import { renderTemplate } from '../vault/templates.js';
import { createDeck } from '../gamma/client.js';
import { config } from '../config.js';
import { bus } from '../stream/bus.js';
import { log } from '../log.js';

// Gamma polls for up to 180s, which must not freeze the chat turn (it used to: the turn hung
// mid-tool-call and nothing persisted, so a reload lost the reply entirely). Run it detached and
// deliver the link as its own assistant message, which streams live AND survives a reload.
async function pushDeck(
  sessionId: string,
  deck: { title: string; content: string; numCards?: number },
): Promise<void> {
  const startedAt = Date.now();
  try {
    const result = await createDeck({
      inputText: deck.content,
      title: deck.title,
      numCards: deck.numCards ?? config.gammaNumCards,
    });
    const text =
      result.ok && result.gammaUrl
        ? `Deck ready: **${deck.title}**\n\n${result.gammaUrl}`
        : `Gamma could not build "${deck.title}" (${result.error ?? 'unknown error'}). ` +
          'The slide markdown is safe, so we can retry or use it as-is.';
    const msg = await appendMessage(sessionId, 'assistant', text);
    bus.publish(sessionId, { type: 'message', message: msg });
    log('deck_push', {
      sessionId,
      title: deck.title,
      ok: result.ok,
      gammaUrl: result.gammaUrl,
      ms: Date.now() - startedAt,
    });
  } catch (err: any) {
    // Detached work has no caller to catch for it; swallowing here keeps one bad push
    // from taking the process down with an unhandled rejection.
    log('deck_push_error', { sessionId, title: deck.title, message: err?.message ?? String(err) });
    bus.publish(sessionId, { type: 'error', message: `Deck push failed: ${err?.message ?? err}`, fatal: false });
  }
}

// Same trick as pushDeck, for lesson files: emitting an 11k-char write_file call inline costs
// the turn ~75s of dead air before a single reply token reaches her. Detached, the reply lands
// in seconds and the lesson posts itself when it is done.
async function writeLesson(
  sessionId: string,
  job: { slug: string; index: number; notes?: string },
  profile: string | undefined,
): Promise<void> {
  const startedAt = Date.now();
  try {
    const plan = await getPlan(job.slug);
    const lesson = plan && findLesson(plan, job.index);
    if (!plan || !lesson) throw new Error(`lesson ${job.index} of ${job.slug} is not in the plan`);

    lesson.status = 'generating';
    await savePlan(plan);
    await runLessonWriter({
      plan,
      lessonIndex: job.index,
      profile,
      notes: job.notes,
      onActivity: (t) => bus.publish(sessionId, { type: 'activity', text: t }),
    });
    lesson.status = 'done';
    await savePlan(plan);

    const msg = await appendMessage(
      sessionId,
      'assistant',
      `Lesson ${job.index} is written: **${lesson.title}**\n\n\`courses/${job.slug}/lesson-${job.index}.md\``,
    );
    bus.publish(sessionId, { type: 'message', message: msg });
    log('lesson_write', { sessionId, slug: job.slug, index: job.index, ms: Date.now() - startedAt });
  } catch (err: any) {
    log('lesson_write_error', { sessionId, ...job, message: err?.message ?? String(err) });
    bus.publish(sessionId, {
      type: 'error',
      message: `Lesson ${job.index} could not be written: ${err?.message ?? err}`,
      fatal: false,
    });
  }
}

export async function handleUserMessage(sessionId: string, content: string): Promise<void> {
  const session = await getSession(sessionId);
  if (!session) return;

  // Persist + echo the user's turn so the client gets its canonical id/timestamp.
  const userMsg = await appendMessage(sessionId, 'user', content);
  bus.publish(sessionId, { type: 'message', message: userMsg });
  bus.publish(sessionId, { type: 'stage', status: 'thinking' });
  log('chat', { sessionId, role: 'user', content });

  try {
    const profile = session.activeTemplate ? await renderTemplate(session.activeTemplate) : undefined;
    const { text, proposed } = await runChatTurn({
      history: session.messages, // history BEFORE this turn
      userMessage: content,
      profile,
      onToken: (t) => bus.publish(sessionId, { type: 'token', text: t }),
      onActivity: (t) => bus.publish(sessionId, { type: 'activity', text: t }),
      // Deliberately not awaited: the turn finishes now, the link lands later.
      onDeckRequested: (deck) => void pushDeck(sessionId, deck),
      onLessonWriteRequested: (job) => void writeLesson(sessionId, job, profile),
    });

    const reply = text || '(no reply)';
    const assistantMsg = await appendMessage(sessionId, 'assistant', reply);
    bus.publish(sessionId, { type: 'message', message: assistantMsg });
    log('chat', { sessionId, role: 'assistant', content: reply });

    if (proposed) {
      proposed.template = session.activeTemplate ?? null; // record the profile it was made with
      await savePlan(proposed);
      await linkCourse(sessionId, proposed.slug);
      bus.publish(sessionId, { type: 'proposal', course: proposed });
      bus.publish(sessionId, { type: 'gate', courseSlug: proposed.slug });
      const lessonCount = proposed.levels.reduce((n, lv) => n + lv.lessons.length, 0);
      log('proposal', { sessionId, slug: proposed.slug, title: proposed.title, lessons: lessonCount });
    }
  } catch (err: any) {
    log('chat_error', { sessionId, message: err?.message ?? String(err) });
    bus.publish(sessionId, { type: 'error', message: err?.message ?? String(err), fatal: true });
  } finally {
    bus.publish(sessionId, { type: 'stage', status: 'idle' });
  }
}
