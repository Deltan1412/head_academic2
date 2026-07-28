import { api } from './client';
import type { Message, Session, SessionSummary } from '../lib/types';

export const listSessions = () => api<SessionSummary[]>('/api/sessions');

// `courseSlug` starts the chat already attached to a course, so its card and Approve gate
// work from the first turn — used when reviving a course whose original chat is gone.
export const createSession = (opts?: { title?: string; courseSlug?: string }) =>
  api<Session>('/api/sessions', { method: 'POST', body: JSON.stringify(opts ?? {}) });

export const getSession = (id: string) => api<Session>(`/api/sessions/${id}`);

export const getMessages = (id: string) => api<Message[]>(`/api/sessions/${id}/messages`);

export const deleteSession = (id: string) => api<void>(`/api/sessions/${id}`, { method: 'DELETE' });

export const renameSession = (id: string, title: string) =>
  api<Session>(`/api/sessions/${id}`, { method: 'PATCH', body: JSON.stringify({ title }) });

// Re-word a past user message: the conversation reverts to it and the turn re-runs.
// Returns the reverted session; the reply itself arrives over SSE.
export const editMessage = (id: string, messageId: string, content: string) =>
  api<Session>(`/api/sessions/${id}/messages/${messageId}`, {
    method: 'PATCH',
    body: JSON.stringify({ content }),
  });

// Switch to the branch running through `messageId` — the "‹ 1/2 ›" pager.
export const switchBranch = (id: string, messageId: string) =>
  api<Session>(`/api/sessions/${id}/head`, { method: 'PUT', body: JSON.stringify({ messageId }) });

// Stops the running turn; `message` is the user turn that was rolled back, if any.
export const cancelTurn = (id: string) =>
  api<{ cancelled: boolean; message: Message | null; session: Session }>(`/api/sessions/${id}/cancel`, {
    method: 'POST',
  });

export const sendMessage = (id: string, content: string) =>
  api<{ accepted: boolean }>(`/api/sessions/${id}/messages`, {
    method: 'POST',
    body: JSON.stringify({ content }),
  });
