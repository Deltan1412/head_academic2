// Session list state + CRUD. Every mutation updates local state OPTIMISTICALLY
// (in the same render as the click) and then persists; on failure it re-syncs from
// the server. Components read this and hold no logic.
import { useCallback, useEffect, useState } from 'react';
import type { Session, SessionSummary, TemplateType } from '../lib/types';
import * as sessionsApi from '../api/sessions';
import * as templatesApi from '../api/templates';

const toSummary = (s: Session): SessionSummary => ({
  id: s.id,
  title: s.title,
  courseSlug: s.courseSlug,
  templates: s.templates,
  createdAt: s.createdAt,
  updatedAt: s.updatedAt,
});

export function useSessions() {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const list = await sessionsApi.listSessions();
    setSessions(list);
    return list;
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Keep the selection valid: if the active chat disappears (deleted), fall back to
  // the first remaining one. Runs whenever the list changes — no per-handler juggling.
  useEffect(() => {
    if (currentId && !sessions.some((s) => s.id === currentId)) {
      setCurrentId(sessions[0]?.id ?? null);
    }
  }, [sessions, currentId]);

  const create = useCallback(async () => {
    const session = await sessionsApi.createSession();
    setSessions((list) => [toSummary(session), ...list]); // show it immediately
    setCurrentId(session.id);
    return session;
  }, []);

  const remove = useCallback(
    async (id: string) => {
      setSessions((list) => list.filter((s) => s.id !== id)); // vanish now
      try {
        await sessionsApi.deleteSession(id);
      } catch {
        await refresh(); // put it back if the server rejected
      }
    },
    [refresh],
  );

  const rename = useCallback(
    async (id: string, title: string) => {
      setSessions((list) => list.map((s) => (s.id === id ? { ...s, title } : s))); // instant
      try {
        await sessionsApi.renameSession(id, title);
      } catch {
        await refresh();
      }
    },
    [refresh],
  );

  const setTemplate = useCallback(
    async (id: string, type: TemplateType, slug: string | null) => {
      setSessions((list) =>
        list.map((s) => (s.id === id ? { ...s, templates: { ...s.templates, [type]: slug } } : s)),
      ); // instant
      try {
        await templatesApi.setSessionTemplate(id, type, slug);
      } catch {
        await refresh();
      }
    },
    [refresh],
  );

  return { sessions, currentId, setCurrentId, refresh, create, remove, rename, setTemplate };
}
