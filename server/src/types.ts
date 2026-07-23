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

// Two kinds of template: `content` steers WHAT the agent builds, `design` steers how
// the deck LOOKS. Both live under vault/templates/<type>/.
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

// A level (her difficulty tier) inside a course. Purely a folder for lessons; carries
// the CEFR band. Optional — a course can hold lessons directly instead.
export interface LevelPlan {
  index: number; // 1-based, order within the course
  label: string; // her label, e.g. "Level 4"
  band: string; // CEFR band, e.g. "A2+ to B1-"
  objective: string;
  lessons: LessonPlan[];
}

// plan.json — the machine-readable spine of a course. course.md is the human copy.
// A course is just a folder of lessons: they can hang off it directly (`lessons`),
// sit inside levels (`levels`), or both. Levels are optional and decided in the chat.
export interface CoursePlan {
  slug: string;
  title: string;
  status: CourseStatus;
  template: string | null; // slug of the output profile it was created with (provenance)
  lessons: LessonPlan[]; // lessons directly under the course, no level
  levels: LevelPlan[];
  createdAt: string;
  updatedAt: string;
}
