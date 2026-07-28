// Session + message endpoints. HTTP wiring only — logic lives in the store and chat service.
import { Router } from 'express';
import {
  createSession,
  decoratedThread,
  deleteSession,
  getSession,
  listSessions,
  popLastUserMessage,
  renameSession,
  setActiveTemplate,
  setHead,
} from '../vault/store.js';
import { isTemplateType } from '../vault/templates.js';
import { cancelTurn, handleEditMessage, handleUserMessage } from '../services/chat.js';
import type { Session } from '../types.js';

export const sessionsRouter = Router();

// The pool of every branch stays server-side: the client only ever sees the active
// conversation, each message tagged with its versions for the "< 1/2 >" pager.
const wire = (session: Session) => ({ ...session, messages: decoratedThread(session) });

sessionsRouter.get('/', async (_req, res) => {
  res.json(await listSessions());
});

sessionsRouter.post('/', async (req, res) => {
  const courseSlug = typeof req.body?.courseSlug === 'string' ? req.body.courseSlug : undefined;
  res.status(201).json(await createSession(req.body?.title, courseSlug));
});

sessionsRouter.get('/:id', async (req, res) => {
  const session = await getSession(req.params.id);
  if (!session) return res.status(404).json({ message: 'session not found' });
  res.json(wire(session));
});

sessionsRouter.patch('/:id', async (req, res) => {
  const title = req.body?.title;
  if (typeof title !== 'string' || !title.trim()) {
    return res.status(400).json({ message: 'title is required' });
  }
  const session = await renameSession(req.params.id, title);
  if (!session) return res.status(404).json({ message: 'session not found' });
  res.json(session);
});

// Set (or clear, with slug: null) this chat's content or design template.
sessionsRouter.put('/:id/templates/:type', async (req, res) => {
  const { type } = req.params;
  if (!isTemplateType(type)) return res.status(404).json({ message: 'unknown template type' });
  const slug = req.body?.slug;
  if (slug !== null && typeof slug !== 'string') {
    return res.status(400).json({ message: 'slug must be a string or null' });
  }
  const session = await setActiveTemplate(req.params.id, type, slug || null);
  if (!session) return res.status(404).json({ message: 'session not found' });
  res.json(session);
});

sessionsRouter.delete('/:id', async (req, res) => {
  await deleteSession(req.params.id);
  res.status(204).end();
});

sessionsRouter.get('/:id/messages', async (req, res) => {
  const session = await getSession(req.params.id);
  if (!session) return res.status(404).json({ message: 'session not found' });
  res.json(decoratedThread(session));
});

// Re-word a past user message: the conversation reverts to it and the turn runs again.
// The old wording and its replies survive as a sibling branch, reachable via PUT /head.
sessionsRouter.patch('/:id/messages/:messageId', async (req, res) => {
  const content = String(req.body?.content ?? '').trim();
  if (!content) return res.status(400).json({ message: 'content is required' });
  const ok = await handleEditMessage(req.params.id, req.params.messageId, content);
  if (!ok) return res.status(404).json({ message: 'no editable user message with that id' });
  const session = await getSession(req.params.id);
  res.json(wire(session!));
});

// Switch the conversation to the branch running through this message ("< 1/2 >").
sessionsRouter.put('/:id/head', async (req, res) => {
  const messageId = req.body?.messageId;
  if (typeof messageId !== 'string') return res.status(400).json({ message: 'messageId is required' });
  const session = await setHead(req.params.id, messageId);
  if (!session) return res.status(404).json({ message: 'message not found in this session' });
  res.json(wire(session));
});

// Fire-and-forget: persist happens inside the service; output streams over SSE.
sessionsRouter.post('/:id/messages', async (req, res) => {
  const content = String(req.body?.content ?? '').trim();
  if (!content) return res.status(400).json({ message: 'content is required' });
  const session = await getSession(req.params.id);
  if (!session) return res.status(404).json({ message: 'session not found' });
  void handleUserMessage(req.params.id, content);
  res.status(202).json({ accepted: true });
});

// Stop the in-flight turn and hand the prompt back, so she can edit and re-send it.
sessionsRouter.post('/:id/cancel', async (req, res) => {
  const cancelled = cancelTurn(req.params.id);
  const message = await popLastUserMessage(req.params.id);
  // Send the resulting thread back too: cancelling an EDIT drops her onto the branch she
  // edited away from, which the client cannot work out by removing one id locally.
  const session = await getSession(req.params.id);
  if (!session) return res.status(404).json({ message: 'session not found' });
  res.json({ cancelled, message, session: wire(session) });
});
