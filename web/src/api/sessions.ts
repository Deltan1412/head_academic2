import { api } from './client';
import type { Message, Session, SessionSummary } from '../lib/types';

export const listSessions = () => api<SessionSummary[]>('/api/sessions');

export const createSession = () => api<Session>('/api/sessions', { method: 'POST', body: '{}' });

export const getSession = (id: string) => api<Session>(`/api/sessions/${id}`);

export const getMessages = (id: string) => api<Message[]>(`/api/sessions/${id}/messages`);

export const deleteSession = (id: string) => api<void>(`/api/sessions/${id}`, { method: 'DELETE' });

export const renameSession = (id: string, title: string) =>
  api<Session>(`/api/sessions/${id}`, { method: 'PATCH', body: JSON.stringify({ title }) });

export const sendMessage = (id: string, content: string) =>
  api<{ accepted: boolean }>(`/api/sessions/${id}/messages`, {
    method: 'POST',
    body: JSON.stringify({ content }),
  });
