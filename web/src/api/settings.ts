import { api } from './client';
import type { GammaSettings } from '../lib/types';

export const getGammaSetting = () => api<GammaSettings>('/api/settings/gamma');

// null clears the key. The server verifies it against Gamma before saving.
export const setGammaSetting = (apiKey: string | null) =>
  api<GammaSettings>('/api/settings/gamma', { method: 'PUT', body: JSON.stringify({ apiKey }) });
