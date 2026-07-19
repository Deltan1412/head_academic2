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
  createdAt: string;
  updatedAt: string;
}

export interface Session extends SessionSummary {
  messages: Message[];
}

export interface LessonPlan {
  index: number;
  wordType: WordType;
  title: string;
  objective: string;
  status: LessonStatus;
  deckStatus: DeckStatus;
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
  level: string;
  band: string;
  status: CourseStatus;
  lessons: LessonPlan[];
  createdAt: string;
  updatedAt: string;
}

// SSE events, matching server/src/stream/bus.ts.
export type StreamEvent =
  | { type: 'token'; text: string }
  | { type: 'message'; message: Message }
  | { type: 'stage'; status: 'thinking' | 'idle' }
  | { type: 'proposal'; course: CoursePlan }
  | { type: 'gate'; courseSlug: string }
  | { type: 'progress'; courseSlug: string; done: number; total: number; lesson: LessonPlan }
  | { type: 'deck'; courseSlug: string; index: number; gammaUrl: string | null }
  | { type: 'done'; courseSlug: string }
  | { type: 'error'; message: string; fatal: boolean };
