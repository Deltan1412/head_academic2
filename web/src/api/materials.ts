import { api } from './client';
import type { Material } from '../lib/types';

export const listMaterials = () => api<Material[]>('/api/materials');

export const setReady = (slug: string, name: string, ready: boolean) =>
  api<void>(`/api/materials/${slug}/${name}/ready`, { method: 'PUT', body: JSON.stringify({ ready }) });

// Gamma polls for up to 3 minutes, so this one call can take that long.
export const sendToGamma = (slug: string, name: string) =>
  api<{ gammaUrl: string | null }>(`/api/materials/${slug}/${name}/gamma`, { method: 'POST' });
