import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { SessionSummary } from '../lib/types';

interface Props {
  sessions: SessionSummary[];
  currentId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onRename: (id: string, title: string) => void;
  footer?: ReactNode;
}

export function SessionList({ sessions, currentId, onSelect, onNew, onDelete, onRename, footer }: Props) {
  return (
    <aside className="sessions">
      <div className="sessions__head">
        <span className="brand">head_academic</span>
        <button className="btn btn--small" onClick={onNew}>
          + New
        </button>
      </div>
      <ul className="sessions__list">
        {sessions.map((s) => (
          <SessionRow
            key={s.id}
            session={s}
            active={s.id === currentId}
            onSelect={onSelect}
            onDelete={onDelete}
            onRename={onRename}
          />
        ))}
        {sessions.length === 0 && <li className="sessions__empty">No chats yet.</li>}
      </ul>
      {footer && <div className="sessions__footer">{footer}</div>}
    </aside>
  );
}

interface RowProps {
  session: SessionSummary;
  active: boolean;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onRename: (id: string, title: string) => void;
}

function SessionRow({ session, active, onSelect, onDelete, onRename }: RowProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(session.title);
  const [justRenamed, setJustRenamed] = useState(false);
  const prevTitle = useRef(session.title);

  // Server auto-titles a fresh session from its first message; when that title lands
  // (via a session-list refresh, no reload needed) fade it in ChatGPT-style.
  useEffect(() => {
    if (prevTitle.current === session.title) return;
    prevTitle.current = session.title;
    setJustRenamed(true);
    const t = setTimeout(() => setJustRenamed(false), 500);
    return () => clearTimeout(t);
  }, [session.title]);

  const startEdit = () => {
    setDraft(session.title);
    setEditing(true);
  };

  const commit = () => {
    const next = draft.trim();
    if (next && next !== session.title) onRename(session.id, next);
    setEditing(false);
  };

  return (
    <li
      className={`sessions__item ${active ? 'is-active' : ''}`}
      onClick={() => !editing && onSelect(session.id)}
    >
      {editing ? (
        <input
          className="sessions__edit"
          value={draft}
          autoFocus
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            else if (e.key === 'Escape') setEditing(false);
          }}
        />
      ) : (
        <span
          className={`sessions__title ${justRenamed ? 'sessions__title--reveal' : ''}`}
          onDoubleClick={startEdit}
          title="Double-click to rename"
        >
          {session.title}
        </span>
      )}
      {session.courseSlug && !editing && <span className="dot" title="has a course" />}
      {!editing && (
        <>
          <button
            className="sessions__icon"
            title="Rename"
            onClick={(e) => {
              e.stopPropagation();
              startEdit();
            }}
          >
            ✎
          </button>
          <button
            className="sessions__icon"
            title="Delete"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(session.id);
            }}
          >
            ×
          </button>
        </>
      )}
    </li>
  );
}
