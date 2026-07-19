import { api } from './client';
import type { CoursePlan } from '../lib/types';

export const getCourse = (slug: string) => api<CoursePlan>(`/api/courses/${slug}`);

export const approveCourse = (slug: string, sessionId: string) =>
  api<{ accepted: boolean }>(`/api/courses/${slug}/approve`, {
    method: 'POST',
    body: JSON.stringify({ sessionId }),
  });

// URL for the raw markdown of a course/lesson file (preview + Gamma-fallback download).
export const courseFileUrl = (slug: string, name: string) => `/api/courses/${slug}/files/${name}`;
