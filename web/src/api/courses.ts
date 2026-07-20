import { api } from './client';
import type { CoursePlan, WordType } from '../lib/types';

export const listCourses = () => api<CoursePlan[]>('/api/courses');

export const getCourse = (slug: string) => api<CoursePlan>(`/api/courses/${slug}`);

export const approveCourse = (slug: string, sessionId: string) =>
  api<{ accepted: boolean }>(`/api/courses/${slug}/approve`, {
    method: 'POST',
    body: JSON.stringify({ sessionId }),
  });

// ---- CRUD (management view) ----

export const createCourse = (title: string) =>
  api<CoursePlan>('/api/courses', { method: 'POST', body: JSON.stringify({ title }) });

export const updateCourse = (slug: string, patch: { title?: string }) =>
  api<CoursePlan>(`/api/courses/${slug}`, { method: 'PATCH', body: JSON.stringify(patch) });

export const deleteCourse = (slug: string) => api<void>(`/api/courses/${slug}`, { method: 'DELETE' });

export const addLevel = (slug: string, data: { label: string; band?: string; objective?: string }) =>
  api<CoursePlan>(`/api/courses/${slug}/levels`, { method: 'POST', body: JSON.stringify(data) });

export const updateLevel = (
  slug: string,
  lindex: number,
  patch: { label?: string; band?: string; objective?: string },
) => api<CoursePlan>(`/api/courses/${slug}/levels/${lindex}`, { method: 'PATCH', body: JSON.stringify(patch) });

export const deleteLevel = (slug: string, lindex: number) =>
  api<CoursePlan>(`/api/courses/${slug}/levels/${lindex}`, { method: 'DELETE' });

export const addLesson = (
  slug: string,
  lindex: number,
  data: { wordType: WordType; title: string; objective?: string },
) => api<CoursePlan>(`/api/courses/${slug}/levels/${lindex}/lessons`, { method: 'POST', body: JSON.stringify(data) });

export const updateLesson = (
  slug: string,
  index: number,
  patch: { wordType?: WordType; title?: string; objective?: string },
) => api<CoursePlan>(`/api/courses/${slug}/lessons/${index}`, { method: 'PATCH', body: JSON.stringify(patch) });

export const deleteLesson = (slug: string, index: number) =>
  api<CoursePlan>(`/api/courses/${slug}/lessons/${index}`, { method: 'DELETE' });

// URL for the raw markdown of a course/lesson file (preview + Gamma-fallback download).
export const courseFileUrl = (slug: string, name: string) => `/api/courses/${slug}/files/${name}`;

export const getFile = (slug: string, name: string) =>
  fetch(courseFileUrl(slug, name), { cache: 'no-store' }).then((r) => (r.ok ? r.text() : ''));

export const putFile = (slug: string, name: string, content: string) =>
  api<void>(`/api/courses/${slug}/files/${name}`, { method: 'PUT', body: JSON.stringify({ content }) });
