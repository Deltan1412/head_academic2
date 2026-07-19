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
  createdAt: string;
  updatedAt: string;
}

export interface Session extends SessionSummary {
  messages: Message[];
}

// One lesson inside a course plan. The unit of the post-approval fan-out.
export interface LessonPlan {
  index: number; // 1-based
  wordType: WordType;
  title: string;
  objective: string;
  status: LessonStatus;
  deckStatus: DeckStatus;
  gammaUrl: string | null;
}

// plan.json — the machine-readable spine of a course. course.md is the human copy.
export interface CoursePlan {
  slug: string;
  title: string;
  level: string; // her label, e.g. "Level 4"
  band: string; // CEFR band, e.g. "A2+ to B1-"
  status: CourseStatus;
  lessons: LessonPlan[];
  createdAt: string;
  updatedAt: string;
}
