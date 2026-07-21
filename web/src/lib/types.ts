// Wire types — mirror server/src/types.ts. Keep the two in sync by hand.
export type Role = 'user' | 'assistant';
export type WordType = 'noun' | 'verb' | 'adjective';
export type CourseStatus = 'draft' | 'awaiting_approval' | 'generating' | 'done' | 'failed';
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
  activeTemplate: string | null; // slug of the active output profile, if any
  createdAt: string;
  updatedAt: string;
}

export interface TemplateSummary {
  slug: string;
  name: string;
}
export interface Template extends TemplateSummary {
  body: string;
}

export interface Session extends SessionSummary {
  messages: Message[];
}

export interface LessonPlan {
  index: number; // unique within the course
  wordType: WordType;
  title: string;
  objective: string;
  status: LessonStatus;
  deckStatus: DeckStatus;
  gammaUrl: string | null;
}

export interface LevelPlan {
  index: number;
  label: string;
  band: string;
  objective: string;
  lessons: LessonPlan[];
}

// One markdown file under vault/courses/, with its Gamma-readiness state.
export interface Material {
  id: string; // "<slug>/<name>"
  slug: string;
  course: string;
  name: string;
  slides: number;
  chars: number;
  updatedAt: string;
  ready: boolean;
  readyBy: 'auto' | 'user' | null;
  gammaUrl: string | null;
}

export interface ModelInfo {
  value: string; // 'default' means "let the SDK choose"
  displayName: string;
  description?: string;
  supportsEffort?: boolean;
}

export interface ModelSettings {
  model: string | null; // null = default
}

export interface CoursePlan {
  slug: string;
  title: string;
  status: CourseStatus;
  template: string | null; // slug of the output profile it was created with (provenance)
  levels: LevelPlan[];
  createdAt: string;
  updatedAt: string;
}

// Lessons live nested under levels; flatten when you need the whole set.
export const allLessons = (course: CoursePlan): LessonPlan[] => course.levels.flatMap((lv) => lv.lessons);

// SSE events, matching server/src/stream/bus.ts.
export type StreamEvent =
  | { type: 'token'; text: string }
  | { type: 'message'; message: Message }
  | { type: 'stage'; status: 'thinking' | 'idle' }
  | { type: 'activity'; text: string }
  | { type: 'proposal'; course: CoursePlan }
  | { type: 'gate'; courseSlug: string }
  | { type: 'progress'; courseSlug: string; done: number; total: number; lesson: LessonPlan }
  | { type: 'deck'; courseSlug: string; index: number; gammaUrl: string | null }
  | { type: 'done'; courseSlug: string; status: CourseStatus }
  | { type: 'error'; message: string; fatal: boolean };
