// One course card in the materials grid: its lessons, and the CRUD over them.
// A lesson is two halves — the plan.json entry and lesson-<index>.md — so a row can be
// either, or both: planned but not written yet, written by the agent, or a loose file
// (course.md) that no plan entry claims. Only planned lessons can be renamed or deleted;
// a loose file has no index to rename by.
import { useState } from 'react';
import type { Material, WordType } from '../lib/types';
import type { Row } from '../lib/materials';
import * as api from '../api/courses';

const WORD_TYPES: WordType[] = ['noun', 'verb', 'adjective'];

interface Props {
  slug: string;
  title: string;
  hasPlan: boolean; // a course with no plan.json is folder-only: nothing to edit
  chatId: string | null; // the chat this course came from, if it still exists
  onStartChat: () => void; // no chat left: start one seeded with the course's state
  rows: Row[];
  selected: string[];
  busy: string | null; // material id mid-Gamma-push
  onToggleSelected: (id: string) => void;
  onToggleReady: (m: Material) => void;
  onView: (m: Material) => void;
  onChanged: () => void; // re-list after any write
  onError: (message: string) => void;
}

export function MaterialsCourse({
  slug,
  title,
  hasPlan,
  chatId,
  onStartChat,
  rows,
  selected,
  busy,
  onToggleSelected,
  onToggleReady,
  onView,
  onChanged,
  onError,
}: Props) {
  // What's being renamed ('course' or a lesson index), what's one click from deletion,
  // and whether the add-lesson form is open. One card only ever does one of these.
  const [editing, setEditing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [wordType, setWordType] = useState<WordType>('noun');

  // Every mutation is the same shape: call, re-list, surface the failure in the header.
  const run = async (fn: () => Promise<unknown>) => {
    setEditing(null);
    setConfirming(null);
    try {
      await fn();
      onChanged();
    } catch (e: any) {
      onError(e?.message ?? 'that did not save');
    }
  };

  const rename = (what: string, current: string, save: (name: string) => Promise<unknown>) =>
    editing === what ? (
      <input
        className="course-card__rename"
        autoFocus
        defaultValue={current}
        onBlur={(e) => {
          const name = e.target.value.trim();
          if (!name || name === current) return setEditing(null);
          void run(() => save(name));
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') setEditing(null);
        }}
      />
    ) : null;

  // A full-size button that asks once before doing something destructive.
  const confirmBtn = (what: string, label: string, ask: string, title: string, go: () => Promise<unknown>) => (
    <button
      className={`btn btn--ghost btn--small${confirming === what ? ' is-confirming' : ''}`}
      title={title}
      onClick={() => {
        if (confirming !== what) return setConfirming(what);
        void run(go);
      }}
      onBlur={() => setConfirming((c) => (c === what ? null : c))}
    >
      {confirming === what ? ask : label}
    </button>
  );

  // Delete asks once, in place: the button becomes "Sure?" until it's clicked again.
  const deleteBtn = (what: string, label: string, go: () => Promise<unknown>) => (
    <button
      className={`icon-btn${confirming === what ? ' is-confirming' : ''}`}
      title={label}
      aria-label={label}
      onClick={() => (confirming === what ? void run(go) : setConfirming(what))}
      onBlur={() => setConfirming((c) => (c === what ? null : c))}
    >
      {confirming === what ? 'Sure?' : '×'}
    </button>
  );

  const addLesson = () => {
    const t = draft.trim();
    if (!t) return setAdding(false);
    setDraft('');
    setAdding(false);
    void run(() => api.addLesson(slug, t, wordType));
  };

  return (
    <section className="materials__course">
      <header className="course-card__head">
        {rename('course', title, (name) => api.renameCourse(slug, name)) ?? <h3>{title}</h3>}
        {hasPlan && editing !== 'course' && (
          <>
            <button className="icon-btn" title="Rename course" onClick={() => setEditing('course')}>
              ✎
            </button>
            {deleteBtn('course', 'Delete course and all its files', () => api.deleteCourse(slug))}
          </>
        )}
      </header>

      <ul className="materials__files">
        {rows.map(({ key, lesson, material }) => {
          const name = lesson ? `${lesson.index}. ${lesson.title}` : material!.name;
          return (
            <li key={key} className={`material${material?.ready ? ' is-ready' : ''}`}>
              <input
                type="checkbox"
                aria-label={`Select ${name}`}
                disabled={!material?.ready}
                checked={material ? selected.includes(material.id) : false}
                onChange={() => material && onToggleSelected(material.id)}
              />
              {rename(key, lesson?.title ?? '', (t) => api.updateLesson(slug, lesson!.index, { title: t })) ??
                (material ? (
                  <button className="material__name" onClick={() => onView(material)}>
                    {name}
                  </button>
                ) : (
                  <span className="material__name">{name}</span>
                ))}
              {lesson && editing !== key && (
                <>
                  <button className="icon-btn" title="Rename lesson" onClick={() => setEditing(key)}>
                    ✎
                  </button>
                  {deleteBtn(key, 'Delete lesson and its file', () => api.deleteLesson(slug, lesson.index))}
                </>
              )}

              <span className="material__meta">
                {lesson && `${lesson.wordType} · `}
                {material
                  ? `${material.slides ? `${material.slides} slides` : 'no slide format'} · ${(
                      material.chars / 1000
                    ).toFixed(1)}k chars`
                  : 'not written yet'}
              </span>

              {/* Two different states, both worth showing: how the writing is going, and whether
                  the file that came out of it is Gamma-ready. A rewrite has a file AND a status. */}
              {lesson && lesson.status !== 'done' && (
                <span className={`badge badge--${lesson.status === 'pending' ? 'draft' : lesson.status}`}>
                  {lesson.status === 'generating' ? 'writing…' : lesson.status}
                </span>
              )}
              {material && (
                <>
                  <span className={`badge badge--${material.ready ? 'done' : 'draft'}`}>
                    {material.ready ? (material.readyBy === 'user' ? 'ready (approved)' : 'ready (auto)') : 'not ready'}
                  </span>
                  <button className="btn btn--ghost btn--small" onClick={() => onToggleReady(material)}>
                    {material.ready ? 'Unmark' : 'Mark ready'}
                  </button>
                  {busy === material.id && <span className="muted">sending…</span>}
                  {material.gammaUrl && (
                    <a className="link link--gamma" href={material.gammaUrl} target="_blank" rel="noreferrer">
                      Gamma ↗
                    </a>
                  )}
                </>
              )}

              {/* Write control: one button, whichever of the three this lesson currently needs.
                  Markdown only — the deck stays on the explicit Send to Gamma flow. */}
              {lesson &&
                (lesson.status === 'generating' ? (
                  <button
                    className="btn btn--ghost btn--small"
                    title="Stop writing this lesson"
                    onClick={() => void run(() => api.stopLesson(slug, lesson.index))}
                  >
                    Stop
                  </button>
                ) : material ? (
                  confirmBtn(
                    `gen:${key}`,
                    'Re-create',
                    'Overwrite?',
                    'Rewrite this lesson, replacing the file',
                    () => api.generateLesson(slug, lesson.index, chatId ?? undefined),
                  )
                ) : (
                  <button
                    className="btn btn--ghost btn--small"
                    title="Write this lesson now"
                    onClick={() => void run(() => api.generateLesson(slug, lesson.index, chatId ?? undefined))}
                  >
                    Create
                  </button>
                ))}
            </li>
          );
        })}
      </ul>

      {adding ? (
        <div className="course-card__add">
          <input
            autoFocus
            placeholder="Lesson title"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') addLesson();
              if (e.key === 'Escape') setAdding(false);
            }}
          />
          <select value={wordType} onChange={(e) => setWordType(e.target.value as WordType)}>
            {WORD_TYPES.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
          <button className="btn btn--small" onClick={addLesson}>
            Add
          </button>
        </div>
      ) : (
        <div className="course-card__foot">
          {hasPlan && (
            <button className="btn btn--ghost btn--small" onClick={() => setAdding(true)}>
              + Add lesson
            </button>
          )}
          {/* The way back to where this course came from. A plain hash link both selects the
              chat and closes this panel; with the chat gone, one is started from the course. */}
          {chatId ? (
            <a className="btn btn--ghost btn--small" href={`#/c/${encodeURIComponent(chatId)}`}>
              Open chat
            </a>
          ) : (
            confirmBtn('chat', 'New chat', 'Start one?', 'Start a new chat about this course', async () =>
              onStartChat(),
            )
          )}
        </div>
      )}
    </section>
  );
}
