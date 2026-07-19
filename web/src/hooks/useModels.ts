// Loads the account's models + the persisted choice, and persists changes.
// The picker component just renders what this returns.
import { useCallback, useEffect, useState } from 'react';
import type { ModelInfo } from '../lib/types';
import * as modelsApi from '../api/models';

export function useModels() {
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [current, setCurrent] = useState<string>('default'); // 'default' <-> null
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const [list, setting] = await Promise.all([modelsApi.listModels(), modelsApi.getModelSetting()]);
      setModels(list);
      setCurrent(setting.model ?? 'default');
    })().catch(() => {
      /* leave the picker hidden if models can't load */
    });
  }, []);

  const change = useCallback(async (value: string) => {
    setCurrent(value); // optimistic
    setSaving(true);
    try {
      const setting = await modelsApi.setModelSetting(value === 'default' ? null : value);
      setCurrent(setting.model ?? 'default');
    } finally {
      setSaving(false);
    }
  }, []);

  return { models, current, change, saving };
}
