// The course proposal + generation progress, rendered inline in the chat flow (not a
// side panel). Appears when the agent proposes a course; the approve button and the
// per-lesson generation progress update in place, right in the conversation.
import { useState } from 'react';
import type { CoursePlan, LessonPlan, LevelPlan, TemplateSummary } from '../lib/types';
import { allLessons } from '../lib/types';
import { courseFileUrl } from '../api/courses';

interface Props {
  course: CoursePlan | null;
  progress: { done: number; total: number } | null;
  notices: string[];
  templates: TemplateSummary[];
  onApprove: (lessons?: number[]) => void;
}

// Only lessons that haven't been written yet (or failed) are worth generating.
const isPending = (l: LessonPlan) => l.status === 'pending' || l.status === 'failed';

// One render list for both shapes: the course's own lessons (no heading) then its levels.
const groups = (course: CoursePlan): LevelPlan[] => [
  ...(course.lessons.length ? [{ index: 0, label: '', band: '', objective: '', lessons: course.lessons }] : []),
  ...course.levels,
];

// The human name of the profile a course was made with, or null if none/deleted.
export function templateLabel(slug: string | null, templates: TemplateSummary[]): string | null {
  if (!slug) return null;
  return templates.find((t) => t.slug === slug)?.name ?? `${slug} (deleted)`;
}

export function CourseCard({ course, progress, notices, templates, onApprove }: Props) {
  // null = "everything still pending"; set once she unticks something.
  const [picked, setPicked] = useState<number[] | null>(null);
  if (!course) return null;

  const gateOpen = course.status === 'awaiting_approval';
  const pendingIndexes = allLessons(course).filter(isPending).map((l) => l.index);
  const chosen = picked ?? pendingIndexes;
  const toggle = (index: number) =>
    setPicked(chosen.includes(index) ? chosen.filter((i) => i !== index) : [...chosen, index]);
  const toggleLevel = (indexes: number[], on: boolean) =>
    setPicked(on ? [...new Set([...chosen, ...indexes])] : chosen.filter((i) => !indexes.includes(i)));

  const madeWith = templateLabel(course.template, templates);

  return (
    <div className="course-card">
      <header className="course-card__head">
        <h2>{course.title}</h2>
        <span className={`badge badge--${course.status}`}>{course.status.replace('_', ' ')}</span>
      </header>
      {madeWith && <p className="muted">Made with profile: {madeWith}</p>}
      <a className="link" href={courseFileUrl(course.slug, 'course.md')} target="_blank" rel="noreferrer">
        View course.md ↗
      </a>

      {gateOpen && (
        <button className="btn btn--approve" disabled={chosen.length === 0} onClick={() => onApprove(chosen)}>
          Approve & generate {chosen.length} lesson{chosen.length === 1 ? '' : 's'}
        </button>
      )}

      {progress && (
        <div className="progress">
          <div className="progress__bar" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
          <span className="progress__label">
            {progress.done}/{progress.total} lessons
          </span>
        </div>
      )}

      {/* Lessons sitting directly under the course come first, then any levels. */}
      {groups(course).map((lv) => {
        const levelPending = lv.lessons.filter(isPending).map((l) => l.index);
        const allOn = levelPending.length > 0 && levelPending.every((i) => chosen.includes(i));
        return (
        <div key={lv.index} className="level">
          {lv.label && (
          <div className="level__head">
            {gateOpen && levelPending.length > 0 && (
              <input
                type="checkbox"
                aria-label={`Select all lessons in ${lv.label}`}
                checked={allOn}
                onChange={(e) => toggleLevel(levelPending, e.target.checked)}
              />
            )}
            <span className="level__label">{lv.label}</span>
            {lv.band && <span className="muted">{lv.band}</span>}
          </div>
          )}
          <ol className="lessons">
            {lv.lessons.map((l) => (
              <li key={l.index} className="lesson">
                {gateOpen &&
                  (isPending(l) ? (
                    <input
                      type="checkbox"
                      aria-label={`Generate lesson ${l.index}`}
                      checked={chosen.includes(l.index)}
                      onChange={() => toggle(l.index)}
                    />
                  ) : (
                    <span className="lesson__nocheck" />
                  ))}
                <span className={`chip chip--${l.wordType}`}>{l.wordType}</span>
                <div className="lesson__body">
                  <div className="lesson__title">
                    Lesson {l.index}: {l.title}
                  </div>
                  <div className="lesson__obj muted">{l.objective}</div>
                  <div className="lesson__links">
                    <span className={`status status--${l.status}`}>
                      {l.status === 'generating' && <span className="spinner" />}
                      {l.status}
                    </span>
                    {l.status === 'done' && (
                      <a
                        className="link"
                        href={courseFileUrl(course.slug, `lesson-${l.index}.md`)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        markdown ↗
                      </a>
                    )}
                    {l.gammaUrl && (
                      <a className="link link--gamma" href={l.gammaUrl} target="_blank" rel="noreferrer">
                        Gamma deck ↗
                      </a>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </div>
        );
      })}

      {notices.length > 0 && (
        <div className="notices">
          {notices.map((n, i) => (
            <div key={i} className="notice">
              {n}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
