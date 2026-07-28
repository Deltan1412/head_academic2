// Chat service: one user message -> a streamed agent turn -> optional course proposal.
// Fire-and-forget from the route; all output reaches the client over the SSE bus.
import { runChatTurn, runLessonWriter } from '../agent/runner.js';
import {
  allLessons,
  appendMessage,
  editMessage,
  findLesson,
  getPlan,
  getSession,
  linkCourse,
  savePlan,
  thread,
} from '../vault/store.js';
import { renderTemplate } from '../vault/templates.js';
import { pushToGamma } from './deck.js';
import { bus } from '../stream/bus.js';
import { log } from '../log.js';

// Gamma polls for up to 180s, which must not freeze the chat turn (it used to: the turn hung
// mid-tool-call and nothing persisted, so a reload lost the reply entirely). Run it detached and
// deliver the link as its own assistant message, which streams live AND survives a reload.
async function pushDeck(
  sessionId: string,
  deck: { title: string; content: string; numCards?: number },
  designSlug: string | null,
): Promise<void> {
  const startedAt = Date.now();
  try {
    const result = await pushToGamma({
      markdown: deck.content,
      title: deck.title,
      designSlug,
      numCards: deck.numCards,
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

// One in-flight chat turn per session, so /cancel has something to pull the plug on.
const inflight = new Map<string, AbortController>();

export function cancelTurn(sessionId: string): boolean {
  const controller = inflight.get(sessionId);
  if (!controller) return false;
  inflight.delete(sessionId);
  controller.abort();
  return true;
}

// A new user turn: persist it at the head of the active branch, then answer it.
export async function handleUserMessage(sessionId: string, content: string): Promise<void> {
  if (!(await getSession(sessionId))) return;
  cancelTurn(sessionId); // a new message supersedes whatever is still running
  // Persist + echo the user's turn so the client gets its canonical id/timestamp.
  const userMsg = await appendMessage(sessionId, 'user', content);
  bus.publish(sessionId, { type: 'message', message: userMsg });
  await runTurn(sessionId);
}

// Re-word a past message and answer it again. The old wording and its replies stay in the
// pool as a sibling branch, so nothing she has already been given is destroyed.
export async function handleEditMessage(sessionId: string, messageId: string, content: string): Promise<boolean> {
  if (!(await getSession(sessionId))) return false;
  cancelTurn(sessionId); // editing supersedes whatever the old wording was still doing
  const edit = await editMessage(sessionId, messageId, content);
  if (!edit) return false;

  // The conversation no longer contains the turn that proposed this course, so the card
  // in the chat would be showing a plan from a branch she just left.
  // ponytail: timestamp heuristic; switching BACK to that branch does not re-link. Upgrade
  // path is to stamp the slug on the proposing message and read it off the thread.
  const session = (await getSession(sessionId))!;
  if (session.courseSlug) {
    const plan = await getPlan(session.courseSlug);
    if (plan && plan.createdAt > edit.original.createdAt) await linkCourse(sessionId, null);
  }

  log('chat_edit', { sessionId, messageId, content });
  // Detached like the send path: the route answers with the reverted thread right away and
  // the reply streams in over SSE. Awaiting here would hold the response open for the turn.
  void runTurn(sessionId);
  return true;
}

// Answer whatever user message currently sits at the head of the branch. Both entry points
// funnel here, so send and edit cannot drift apart.
async function runTurn(sessionId: string): Promise<void> {
  const session = (await getSession(sessionId))!;
  const history = thread(session);
  const userMsg = history.pop(); // the turn being answered; the rest is context
  if (userMsg?.role !== 'user') return;

  const abortController = new AbortController();
  inflight.set(sessionId, abortController);
  bus.publish(sessionId, { type: 'stage', status: 'thinking' });
  log('chat', { sessionId, role: 'user', content: userMsg.content });

  try {
    const profile = session.templates.content ? await renderTemplate(session.templates.content) : undefined;
    const { text, proposed } = await runChatTurn({
      history, // the active branch BEFORE this turn
      userMessage: userMsg.content,
      profile,
      abortController,
      onToken: (t) => bus.publish(sessionId, { type: 'token', text: t }),
      onActivity: (t) => bus.publish(sessionId, { type: 'activity', text: t }),
      // Deliberately not awaited: the turn finishes now, the link lands later.
      onDeckRequested: (deck) => void pushDeck(sessionId, deck, session.templates.design),
      onLessonWriteRequested: (job) => void writeLesson(sessionId, job, profile),
    });

    const reply = text || '(no reply)';
    const assistantMsg = await appendMessage(sessionId, 'assistant', reply);
    bus.publish(sessionId, { type: 'message', message: assistantMsg });
    log('chat', { sessionId, role: 'assistant', content: reply });

    if (proposed) {
      proposed.template = session.templates.content ?? null; // record the profile it was made with
      await savePlan(proposed);
      await linkCourse(sessionId, proposed.slug);
      bus.publish(sessionId, { type: 'proposal', course: proposed });
      bus.publish(sessionId, { type: 'gate', courseSlug: proposed.slug });
      const lessonCount = allLessons(proposed).length;
      log('proposal', { sessionId, slug: proposed.slug, title: proposed.title, lessons: lessonCount });
    }
  } catch (err: any) {
    // A cancelled turn aborts mid-stream: that is the teacher's own doing, not an error,
    // and nothing gets persisted so her prompt can go back in the box untouched.
    if (abortController.signal.aborted) {
      log('chat_cancelled', { sessionId });
    } else {
      log('chat_error', { sessionId, message: err?.message ?? String(err) });
      bus.publish(sessionId, { type: 'error', message: err?.message ?? String(err), fatal: true });
    }
  } finally {
    // If a newer turn already took over, its "thinking" stage must stand — don't idle it out.
    const current = inflight.get(sessionId);
    if (current === abortController) inflight.delete(sessionId);
    if (!current || current === abortController) bus.publish(sessionId, { type: 'stage', status: 'idle' });
  }
}
