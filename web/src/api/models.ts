import { api } from './client';
import type { ModelInfo, ModelSettings } from '../lib/types';

export const listModels = () => api<ModelInfo[]>('/api/models');

export const getModelSetting = () => api<ModelSettings>('/api/settings/model');

export const setModelSetting = (model: string | null) =>
  api<ModelSettings>('/api/settings/model', { method: 'PUT', body: JSON.stringify({ model }) });
