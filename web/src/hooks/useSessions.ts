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

// The selected chat lives in the URL hash so it survives reload, back-button, and copy.
// Grammar: `#/c/<id>` is a chat; `#/c/<id>/materials` keeps that chat under the overlay.
const CHAT_HASH = /^#\/c\/([^/]+)/;
const readChatId = (): string | null => decodeURIComponent(window.location.hash.match(CHAT_HASH)?.[1] ?? '') || null;
const chatHash = (id: string | null): string => (id ? `#/c/${encodeURIComponent(id)}` : '');

export function useSessions() {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [currentId, setCurrentIdState] = useState<string | null>(readChatId);
  // Selecting = navigating: write the hash and let the listener sync state back.
  const setCurrentId = useCallback((id: string | null) => {
    window.location.hash = chatHash(id);
  }, []);

  useEffect(() => {
    const onHash = () => setCurrentIdState(readChatId());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const refresh = useCallback(async () => {
    const list = await sessionsApi.listSessions();
    setSessions(list);
    setLoaded(true);
    return list;
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Keep the selection valid: if the active chat disappears (deleted, or a stale deep
  // link), fall back to the first remaining one. Waits for the list to load first so a
  // deep-linked id isn't wiped by the empty initial state.
  useEffect(() => {
    if (loaded && currentId && !sessions.some((s) => s.id === currentId)) {
      setCurrentId(sessions[0]?.id ?? null);
    }
  }, [loaded, sessions, currentId, setCurrentId]);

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
