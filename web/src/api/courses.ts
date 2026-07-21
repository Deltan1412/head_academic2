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

