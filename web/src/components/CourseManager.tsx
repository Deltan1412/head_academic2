// Management view: browse every course and edit its nested pathway -> level -> lesson
// structure, plus the raw lesson markdown. Structural changes (add/delete) use the
// CoursePlan the server returns; plain field edits save on blur and keep local state.
import { useCallback, useEffect, useState } from 'react';
import type { CoursePlan, TemplateSummary, WordType } from '../lib/types';
import * as api from '../api/courses';
import { listTemplates } from '../api/templates';
import { templateLabel } from './CourseCard';

const WORD_TYPES: WordType[] = ['noun', 'verb', 'adjective'];

interface FileEdit {
  name: string;
  title: string;
  content: string;
  saving: boolean;
}

interface Props {
  onClose: () => void;
  sessionForCourse: (slug: string) => string | undefined; // the chat that created a course, if any
  onOpenChat: (sessionId: string) => void;
}

export function CourseManager({ onClose, sessionForCourse, onOpenChat }: Props) {
  const [courses, setCourses] = useState<CoursePlan[]>([]);
  const [slug, setSlug] = useState<string | null>(null);
  const [course, setCourse] = useState<CoursePlan | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [fileEdit, setFileEdit] = useState<FileEdit | null>(null);
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);

  useEffect(() => {
    listTemplates().then(setTemplates).catch(() => setTemplates([]));
  }, []);

  const refreshList = useCallback(async () => {
    const list = await api.listCourses().catch(() => []);
    setCourses(list);
    return list;
  }, []);

  useEffect(() => {
    void refreshList();
  }, [refreshList]);

  // Load the selected course's full plan.
  useEffect(() => {
    if (!slug) return setCourse(null);
    let live = true;
    api.getCourse(slug).then((c) => live && setCourse(c)).catch(() => live && setCourse(null));
    return () => {
      live = false;
    };
  }, [slug]);

  const createCourse = async () => {
    const title = newTitle.trim();
    if (!title) return;
    try {
      const c = await api.createCourse(title);
      setNewTitle('');
      await refreshList();
      setSlug(c.slug);
    } catch (e: any) {
      alert(e?.message ?? 'could not create course');
    }
  };

  const removeCourse = async (s: string) => {
    if (!confirm('Delete this course and all its files?')) return;
    await api.deleteCourse(s);
    if (slug === s) setSlug(null);
    await refreshList();
  };

  // Field edits: keep local state as source of truth, persist on blur.
  const patchLocal = (fn: (c: CoursePlan) => CoursePlan) => setCourse((c) => (c ? fn(c) : c));

  const openFile = async (name: string, title: string) => {
    const content = await api.getFile(slug!, name);
    setFileEdit({ name, title, content, saving: false });
  };
  const saveFile = async () => {
    if (!fileEdit || !slug) return;
    setFileEdit({ ...fileEdit, saving: true });
    await api.putFile(slug, fileEdit.name, fileEdit.content);
    setFileEdit(null);
  };

  return (
    <div className="manager">
      <header className="manager__head">
        <h2>Manage courses</h2>
        <button className="btn btn--ghost" onClick={onClose}>
          Close
        </button>
      </header>

      <div className="manager__body">
        <aside className="manager__list">
          <div className="manager__new">
            <input
              className="composer__field"
              placeholder="New course title…"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void createCourse()}
            />
            <button className="btn btn--small" onClick={() => void createCourse()} disabled={!newTitle.trim()}>
              Add
            </button>
          </div>
          {courses.map((c) => (
            <button
              key={c.slug}
              className={`manager__course${c.slug === slug ? ' is-active' : ''}`}
              onClick={() => setSlug(c.slug)}
            >
              <span className="manager__course-title">{c.title}</span>
              <span className={`badge badge--${c.status}`}>{c.status.replace('_', ' ')}</span>
            </button>
          ))}
          {!courses.length && <p className="muted">No courses yet.</p>}
        </aside>

        <main className="manager__detail">
          {!course ? (
            <p className="muted">Select a course, or create one.</p>
          ) : (
            <>
              <div className="manager__row">
                <input
                  className="composer__field manager__title"
                  value={course.title}
                  onChange={(e) => patchLocal((c) => ({ ...c, title: e.target.value }))}
                  onBlur={(e) => void api.updateCourse(course.slug, { title: e.target.value }).then(refreshList)}
                />
                {(() => {
                  const chatId = sessionForCourse(course.slug);
                  if (!chatId) return null;
                  const awaiting = course.status === 'awaiting_approval';
                  return (
                    <button
                      className={awaiting ? 'btn' : 'btn btn--ghost'}
                      onClick={() => onOpenChat(chatId)}
                    >
                      {awaiting ? 'Approve in chat →' : 'Open chat ↗'}
                    </button>
                  );
                })()}
                <button className="btn btn--ghost" onClick={() => void removeCourse(course.slug)}>
                  Delete course
                </button>
              </div>

              <p className="muted manager__provenance">
                Made with profile: {templateLabel(course.template, templates) ?? '—'}
              </p>

              {course.levels.map((lv) => (
                <section key={lv.index} className="manager__level">
                  <div className="manager__level-head">
                    <input
                      className="composer__field"
                      value={lv.label}
                      onChange={(e) =>
                        patchLocal((c) => ({
                          ...c,
                          levels: c.levels.map((x) => (x.index === lv.index ? { ...x, label: e.target.value } : x)),
                        }))
                      }
                      onBlur={(e) => void api.updateLevel(course.slug, lv.index, { label: e.target.value })}
                    />
                    <input
                      className="composer__field manager__band"
                      placeholder="CEFR band"
                      value={lv.band}
                      onChange={(e) =>
                        patchLocal((c) => ({
                          ...c,
                          levels: c.levels.map((x) => (x.index === lv.index ? { ...x, band: e.target.value } : x)),
                        }))
                      }
                      onBlur={(e) => void api.updateLevel(course.slug, lv.index, { band: e.target.value })}
                    />
                    <button
                      className="btn btn--ghost btn--small"
                      onClick={() => void api.deleteLevel(course.slug, lv.index).then(setCourse)}
                    >
                      Delete level
                    </button>
                  </div>

                  <ul className="manager__lessons">
                    {lv.lessons.map((l) => (
                      <li key={l.index} className="manager__lesson">
                        <span className="manager__lesson-idx">#{l.index}</span>
                        <select
                          className="composer__field manager__wordtype"
                          value={l.wordType}
                          onChange={(e) => {
                            const wordType = e.target.value as WordType;
                            patchLocal((c) => ({
                              ...c,
                              levels: c.levels.map((x) => ({
                                ...x,
                                lessons: x.lessons.map((y) => (y.index === l.index ? { ...y, wordType } : y)),
                              })),
                            }));
                            void api.updateLesson(course.slug, l.index, { wordType });
                          }}
                        >
                          {WORD_TYPES.map((w) => (
                            <option key={w} value={w}>
                              {w}
                            </option>
                          ))}
                        </select>
                        <input
                          className="composer__field"
                          placeholder="Title"
                          value={l.title}
                          onChange={(e) =>
                            patchLocal((c) => ({
                              ...c,
                              levels: c.levels.map((x) => ({
                                ...x,
                                lessons: x.lessons.map((y) => (y.index === l.index ? { ...y, title: e.target.value } : y)),
                              })),
                            }))
                          }
                          onBlur={(e) => void api.updateLesson(course.slug, l.index, { title: e.target.value })}
                        />
                        <button className="btn btn--ghost btn--small" onClick={() => void openFile(`lesson-${l.index}.md`, `Lesson ${l.index}: ${l.title}`)}>
                          Markdown
                        </button>
                        {l.gammaUrl && (
                          <a className="link link--gamma manager__gamma" href={l.gammaUrl} target="_blank" rel="noreferrer">
                            Gamma ↗
                          </a>
                        )}
                        <button
                          className="btn btn--ghost btn--small"
                          onClick={() => void api.deleteLesson(course.slug, l.index).then(setCourse)}
                        >
                          ✕
                        </button>
                      </li>
                    ))}
                  </ul>
                  <button
                    className="btn btn--small"
                    onClick={() =>
                      void api
                        .addLesson(course.slug, lv.index, { wordType: 'noun', title: 'New lesson' })
                        .then(setCourse)
                    }
                  >
                    + Add lesson
                  </button>
                </section>
              ))}

              <button
                className="btn"
                onClick={() =>
                  void api.addLevel(course.slug, { label: `Level ${course.levels.length + 1}`, band: '' }).then(setCourse)
                }
              >
                + Add level
              </button>
            </>
          )}
        </main>
      </div>

      {fileEdit && (
        <div className="modal" onClick={() => setFileEdit(null)}>
          <div className="modal__box" onClick={(e) => e.stopPropagation()}>
            <header className="modal__head">
              <h3>{fileEdit.title}</h3>
              <button className="btn btn--ghost btn--small" onClick={() => setFileEdit(null)}>
                Cancel
              </button>
            </header>
            <textarea
              className="modal__area"
              value={fileEdit.content}
              onChange={(e) => setFileEdit({ ...fileEdit, content: e.target.value })}
              placeholder="(no file yet — type to create it)"
            />
            <div className="modal__actions">
              <button className="btn" onClick={() => void saveFile()} disabled={fileEdit.saving}>
                {fileEdit.saving ? 'Saving…' : 'Save markdown'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
