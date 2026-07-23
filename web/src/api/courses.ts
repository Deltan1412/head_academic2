import { api } from './client';
import type { CoursePlan } from '../lib/types';

export const getCourse = (slug: string) => api<CoursePlan>(`/api/courses/${slug}`);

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

