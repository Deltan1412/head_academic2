// Chat service: one user message -> a streamed agent turn -> optional course proposal.
// Fire-and-forget from the route; all output reaches the client over the SSE bus.
import { runChatTurn } from '../agent/runner.js';
import { appendMessage, getSession, linkCourse, savePlan } from '../vault/store.js';
import { renderTemplate } from '../vault/templates.js';
import { bus } from '../stream/bus.js';
import { log } from '../log.js';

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
