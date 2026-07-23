// Session + message endpoints. HTTP wiring only — logic lives in the store and chat service.
import { Router } from 'express';
import {
  createSession,
  deleteSession,
  getSession,
  listSessions,
  renameSession,
  setActiveTemplate,
} from '../vault/store.js';
import { isTemplateType } from '../vault/templates.js';
import { handleUserMessage } from '../services/chat.js';

export const sessionsRouter = Router();

sessionsRouter.get('/', async (_req, res) => {
  res.json(await listSessions());
});

sessionsRouter.post('/', async (req, res) => {
  res.status(201).json(await createSession(req.body?.title));
});

sessionsRouter.get('/:id', async (req, res) => {
  const session = await getSession(req.params.id);
  if (!session) return res.status(404).json({ message: 'session not found' });
  res.json(session);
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
  res.json(session.messages);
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
