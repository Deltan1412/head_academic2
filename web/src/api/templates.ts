import { api } from './client';
import type { Session, Template, TemplateSummary } from '../lib/types';

export const listTemplates = () => api<TemplateSummary[]>('/api/templates');

export const getTemplate = (slug: string) => api<Template>(`/api/templates/${slug}`);

export const saveTemplate = (name: string, body: string) =>
  api<TemplateSummary>('/api/templates', { method: 'POST', body: JSON.stringify({ name, body }) });

// Set (or clear, with null) the active output profile for a chat.
export const setSessionTemplate = (sessionId: string, slug: string | null) =>
  api<Session>(`/api/sessions/${sessionId}/template`, {
    method: 'PUT',
    body: JSON.stringify({ slug }),
  });
