// Template list + save, for one type. The lists are small, so we just refetch on demand
// (e.g. when the + menu opens, or after the agent saves one mid-chat).
import { useCallback, useEffect, useState } from 'react';
import type { TemplateSummary, TemplateType } from '../lib/types';
import * as templatesApi from '../api/templates';

export function useTemplates(type: TemplateType) {
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);

  const refresh = useCallback(async () => {
    setTemplates(await templatesApi.listTemplates(type).catch(() => []));
  }, [type]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const save = useCallback(
    async (name: string, body: string) => {
      const t = await templatesApi.saveTemplate(type, name, body);
      await refresh();
      return t;
    },
    [type, refresh],
  );

  return { templates, refresh, save };
}
