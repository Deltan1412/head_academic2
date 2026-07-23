// One resource, two types: `content` (what the course is built to) and `design` (how the
// deck looks). Both are markdown notes; the type is just which folder they live in.
import { api } from './client';
import type { Session, Template, TemplateSummary, TemplateType } from '../lib/types';

export const listTemplates = (type: TemplateType) => api<TemplateSummary[]>(`/api/templates/${type}`);

export const getTemplate = (type: TemplateType, slug: string) =>
  api<Template>(`/api/templates/${type}/${slug}`);

export const saveTemplate = (type: TemplateType, name: string, body: string) =>
  api<TemplateSummary>(`/api/templates/${type}`, { method: 'POST', body: JSON.stringify({ name, body }) });

// Set (or clear, with null) one of the chat's two active templates.
export const setSessionTemplate = (sessionId: string, type: TemplateType, slug: string | null) =>
  api<Session>(`/api/sessions/${sessionId}/templates/${type}`, {
    method: 'PUT',
    body: JSON.stringify({ slug }),
  });
