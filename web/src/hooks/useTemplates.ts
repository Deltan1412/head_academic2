// Template list + save. The list is small, so we just refetch on demand (e.g. when the
// + menu opens, or after the agent saves one mid-chat).
import { useCallback, useEffect, useState } from 'react';
import type { TemplateSummary } from '../lib/types';
import * as templatesApi from '../api/templates';

export function useTemplates() {
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);

  const refresh = useCallback(async () => {
    setTemplates(await templatesApi.listTemplates().catch(() => []));
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const save = useCallback(
    async (name: string, body: string) => {
      const t = await templatesApi.saveTemplate(name, body);
      await refresh();
      return t;
    },
    [refresh],
  );

  return { templates, refresh, save };
}
