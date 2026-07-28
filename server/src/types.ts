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

// Messages form a tree, not a list: editing a past message adds a SIBLING (same parentId)
// rather than overwriting, so the replies the old wording produced stay reachable.
// `versions`/`versionIndex` are added on the way out to the client, never stored.
export interface Message {
  id: string;
  role: Role;
  content: string;
  createdAt: string;
  parentId: string | null; // the message this one replies to; null for the first
  versions?: string[]; // wire only: ids of this message's siblings, oldest first
  versionIndex?: number; // wire only: where this one sits in `versions`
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

// `messages` is the append-only POOL of every message across every branch — nothing is ever
// deleted by an edit. The conversation on screen is the parent chain walked back from `headId`.
export interface Session extends SessionSummary {
  messages: Message[];
  headId: string | null; // last message of the active branch; null when the chat is empty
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
