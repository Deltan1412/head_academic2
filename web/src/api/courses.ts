import { api } from './client';
import type { CoursePlan, WordType } from '../lib/types';

export const getCourse = (slug: string) => api<CoursePlan>(`/api/courses/${slug}`);

// ---- Course + lesson CRUD (Materials panel). Every mutation returns the fresh plan. ----

export const listCourses = () => api<CoursePlan[]>('/api/courses');

export const createCourse = (title: string) =>
  api<CoursePlan>('/api/courses', { method: 'POST', body: JSON.stringify({ title }) });

// Title only — the folder slug is fixed once created.
export const renameCourse = (slug: string, title: string) =>
  api<CoursePlan>(`/api/courses/${slug}`, { method: 'PATCH', body: JSON.stringify({ title }) });

export const deleteCourse = (slug: string) => api<void>(`/api/courses/${slug}`, { method: 'DELETE' });

export const addLesson = (slug: string, title: string, wordType: WordType) =>
  api<CoursePlan>(`/api/courses/${slug}/lessons`, { method: 'POST', body: JSON.stringify({ title, wordType }) });

export const updateLesson = (slug: string, index: number, patch: { title?: string; wordType?: WordType }) =>
  api<CoursePlan>(`/api/courses/${slug}/lessons/${index}`, { method: 'PATCH', body: JSON.stringify(patch) });

// Drops the plan entry and lesson-<index>.md together.
export const deleteLesson = (slug: string, index: number) =>
  api<CoursePlan>(`/api/courses/${slug}/lessons/${index}`, { method: 'DELETE' });

// Write (or rewrite) one lesson's markdown. Returns as soon as the write starts — poll the
// plan for `status` to follow it. `sessionId` lends the chat's content template to the writer.
export const generateLesson = (slug: string, index: number, sessionId?: string) =>
  api<{ started: boolean }>(`/api/courses/${slug}/lessons/${index}/generate`, {
    method: 'POST',
    body: JSON.stringify({ sessionId }),
  });

// Stops a running write; also clears a lesson stuck at 'generating' after a server restart.
export const stopLesson = (slug: string, index: number) =>
  api<{ stopped: boolean }>(`/api/courses/${slug}/lessons/${index}/stop`, { method: 'POST' });

// `lessons` picks a subset of lesson indexes; omit it to generate the whole course.
export const approveCourse = (slug: string, sessionId: string, lessons?: number[]) =>
  api<{ accepted: boolean }>(`/api/courses/${slug}/approve`, {
    method: 'POST',
    body: JSON.stringify({ sessionId, lessons }),
  });

// URL for the raw markdown of a course/lesson file (preview + Gamma-fallback download).
export const courseFileUrl = (slug: string, name: string) => `/api/courses/${slug}/files/${name}`;

// The file route serves text/markdown, so it can't go through `api()` (JSON-only).
export const readCourseFile = async (slug: string, name: string) => {
  const res = await fetch(courseFileUrl(slug, name), { cache: 'no-store' });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.text();
};

export const saveCourseFile = (slug: string, name: string, content: string) =>
  api<void>(courseFileUrl(slug, name), { method: 'PUT', body: JSON.stringify({ content }) });

