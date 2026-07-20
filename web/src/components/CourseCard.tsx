// The course proposal + generation progress, rendered inline in the chat flow (not a
// side panel). Appears when the agent proposes a course; the approve button and the
// per-lesson generation progress update in place, right in the conversation.
import type { CoursePlan, TemplateSummary } from '../lib/types';
import { allLessons } from '../lib/types';
import { courseFileUrl } from '../api/courses';

interface Props {
  course: CoursePlan | null;
  progress: { done: number; total: number } | null;
  notices: string[];
  templates: TemplateSummary[];
  onApprove: () => void;
}

// The human name of the profile a course was made with, or null if none/deleted.
export function templateLabel(slug: string | null, templates: TemplateSummary[]): string | null {
  if (!slug) return null;
  return templates.find((t) => t.slug === slug)?.name ?? `${slug} (deleted)`;
}

export function CourseCard({ course, progress, notices, templates, onApprove }: Props) {
  if (!course) return null;

  const lessonCount = allLessons(course).length;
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

      {course.status === 'awaiting_approval' && (
        <button className="btn btn--approve" onClick={onApprove}>
          Approve & generate {lessonCount} lesson{lessonCount > 1 ? 's' : ''}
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

      {course.levels.map((lv) => (
        <div key={lv.index} className="level">
          <div className="level__head">
            <span className="level__label">{lv.label}</span>
            {lv.band && <span className="muted">{lv.band}</span>}
          </div>
          <ol className="lessons">
            {lv.lessons.map((l) => (
              <li key={l.index} className="lesson">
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
      ))}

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
