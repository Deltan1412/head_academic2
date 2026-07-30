// Wire types — mirror server/src/types.ts. Keep the two in sync by hand.
export type Role = 'user' | 'assistant';
export type WordType = 'noun' | 'verb' | 'adjective';
export type CourseStatus = 'draft' | 'awaiting_approval' | 'generating' | 'done' | 'failed';
export type LessonStatus = 'pending' | 'generating' | 'done' | 'failed';
export type DeckStatus = 'pending' | 'sent' | 'ready' | 'failed' | 'skipped';

// Messages form a tree on the server (editing a message adds a sibling rather than
// overwriting). The wire only ever carries the active conversation, flat; `versions` is
// present when a message has other wordings, and drives the "‹ 1/2 ›" pager.
export interface Message {
  id: string;
  role: Role;
  content: string;
  createdAt: string;
  parentId: string | null;
  versions?: string[]; // ids of every wording of this message, oldest first
  versionIndex?: number; // which one is on screen
}

// `content` steers WHAT the agent builds, `design` steers how the deck LOOKS.
export type TemplateType = 'content' | 'design';

export interface SessionSummary {
  id: string;
  title: string;
  courseSlug: string | null;
  // Slugs of the templates steering this chat — at most one of each type.
  templates: { content: string | null; design: string | null };
  createdAt: string;
  updatedAt: string;
}

export interface TemplateSummary {
  slug: string;
  name: string;
}
export interface Template extends TemplateSummary {
  body: string;
  theme?: string; // design only: a Gamma theme name
  gamma?: string; // design only: URL/id of a Gamma deck to remix as the template
}

export interface Session extends SessionSummary {
  messages: Message[]; // the active branch only — the full tree stays server-side
  headId: string | null;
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

// The key itself never leaves the server — only whether one is set and its last 4 chars.
export interface GammaSettings {
  configured: boolean;
  hint: string | null;
}

export interface CoursePlan {
  slug: string;
  title: string;
  status: CourseStatus;
  template: string | null; // slug of the output profile it was created with (provenance)
  lessons: LessonPlan[]; // lessons directly under the course (no level)
  levels: LevelPlan[];
  createdAt: string;
  updatedAt: string;
}

// Lessons hang off the course, off a level, or both; flatten when you need the whole set.
export const allLessons = (course: CoursePlan): LessonPlan[] => [
  ...course.lessons,
  ...course.levels.flatMap((lv) => lv.lessons),
];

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
