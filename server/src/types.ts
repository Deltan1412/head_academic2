// Shared wire types. The frontend re-declares the same shapes in web/src/lib/types.ts.

export type Role = 'user' | 'assistant';
export type WordType = 'noun' | 'verb' | 'adjective';

export type CourseStatus =
  | 'draft' // agent is still writing it
  | 'awaiting_approval' // plan proposed, waiting on the human
  | 'generating' // fan-out running
  | 'done'
  | 'failed';

export type LessonStatus = 'pending' | 'generating' | 'done' | 'failed';
export type DeckStatus = 'pending' | 'sent' | 'ready' | 'failed' | 'skipped';

export interface Message {
  id: string;
  role: Role;
  content: string;
  createdAt: string;
}

export interface SessionSummary {
  id: string;
  title: string;
  courseSlug: string | null;
  activeTemplate: string | null; // slug of the output profile steering this chat, if any
  createdAt: string;
  updatedAt: string;
}

export interface Session extends SessionSummary {
  messages: Message[];
}

// One lesson inside a level. The unit of the post-approval fan-out. `index` is unique
// across the whole course (it names the lesson-<index>.md file), not per-level.
export interface LessonPlan {
  index: number; // 1-based, unique within the course
  wordType: WordType;
  title: string;
  objective: string;
  status: LessonStatus;
  deckStatus: DeckStatus;
  gammaUrl: string | null;
}

// A level (her difficulty tier) inside a course. Groups lessons; carries the CEFR band.
export interface LevelPlan {
  index: number; // 1-based, order within the course
  label: string; // her label, e.g. "Level 4"
  band: string; // CEFR band, e.g. "A2+ to B1-"
  objective: string;
  lessons: LessonPlan[];
}

// plan.json — the machine-readable spine of a course (pathway). course.md is the human copy.
// Structure is pathway -> level -> lesson.
export interface CoursePlan {
  slug: string;
  title: string;
  status: CourseStatus;
  template: string | null; // slug of the output profile it was created with (provenance)
  levels: LevelPlan[];
  createdAt: string;
  updatedAt: string;
}
