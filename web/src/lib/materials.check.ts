// Self-check for the plan/disk merge behind the materials page. The two halves of a course
// drift by design — a planned lesson with no file, a file with no plan entry — and this is
// what decides which row is which.
// Run: cd web && npx tsx src/lib/materials.check.ts
import assert from 'node:assert/strict';
import { courseSeedMessage, groupByCourse } from './materials';
import type { CoursePlan, LessonPlan, Material } from './types';

const lesson = (index: number, title: string): LessonPlan => ({
  index,
  wordType: 'noun',
  title,
  objective: '',
  status: 'pending',
  deckStatus: 'pending',
  gammaUrl: null,
});

const plan = (slug: string, title: string, lessons: LessonPlan[], levels: CoursePlan['levels'] = []): CoursePlan => ({
  slug,
  title,
  status: 'draft',
  template: null,
  lessons,
  levels,
  createdAt: '',
  updatedAt: '',
});

const file = (slug: string, name: string): Material => ({
  id: `${slug}/${name}`,
  slug,
  course: slug,
  name,
  slides: 0,
  chars: 0,
  updatedAt: '',
  ready: false,
  readyBy: null,
  gammaUrl: null,
});

// Planned lessons come first in index order, each joined to its file by the number in the
// filename; unclaimed files (course.md) trail behind as file-only rows.
const [g] = groupByCourse(
  [file('a1', 'lesson-2.md'), file('a1', 'course.md'), file('a1', 'lesson-1.md')],
  [plan('a1', 'Everyday A1', [lesson(2, 'Verbs'), lesson(1, 'Nouns')])],
);
assert.deepEqual(
  g.rows.map((r) => [r.lesson?.title ?? null, r.material?.name ?? null]),
  [
    ['Nouns', 'lesson-1.md'],
    ['Verbs', 'lesson-2.md'],
    [null, 'course.md'],
  ],
);

// A lesson planned but not yet written still gets a row, with no file.
const [pending] = groupByCourse([], [plan('a1', 'A1', [lesson(1, 'Nouns')])]);
assert.equal(pending.rows.length, 1);
assert.equal(pending.rows[0].material, null);
assert.equal(pending.plan?.slug, 'a1');

// Lessons nested under a level are merged in alongside the course-level ones.
const [nested] = groupByCourse(
  [file('a1', 'lesson-2.md')],
  [plan('a1', 'A1', [lesson(1, 'Flat')], [{ index: 1, label: 'L1', band: '', objective: '', lessons: [lesson(2, 'Nested')] }])],
);
assert.deepEqual(nested.rows.map((r) => r.lesson?.title), ['Flat', 'Nested']);
assert.equal(nested.rows[1].material?.name, 'lesson-2.md');

// A folder with files but no plan.json still shows — read-only, titled by its slug.
const [orphan] = groupByCourse([file('handwritten', 'course.md')], []);
assert.equal(orphan.plan, null);
assert.equal(orphan.title, 'handwritten');

// An empty course (plan.json, no lessons, no files) is a card with no rows, not a missing card.
const [empty] = groupByCourse([], [plan('new', 'New course', [])]);
assert.deepEqual(empty.rows, []);

// Cards are sorted by title, and each slug appears exactly once however it was discovered.
const groups = groupByCourse([file('z', 'course.md'), file('a1', 'lesson-1.md')], [plan('a1', 'Beta', [lesson(1, 'x')])]);
assert.deepEqual(groups.map((c) => c.slug), ['a1', 'z']);

// ---- courseSeedMessage: what a revived course tells the agent ----

const written = { ...lesson(1, 'Family'), status: 'done' as const, deckStatus: 'ready' as const, gammaUrl: 'https://gamma/x' };
const [mid] = groupByCourse(
  [file('a1', 'lesson-1.md')],
  [{ ...plan('a1', 'Everyday A1', [written, lesson(2, 'Chores')]), status: 'generating' }],
);
const seed = courseSeedMessage(mid);
assert.match(seed, /\*\*Everyday A1\*\*/);
assert.match(seed, /courses\/a1\//);
assert.match(seed, /Course status: generating/);
assert.match(seed, /1 of 2 lessons written, 1 decks ready/);
// Every lesson is a table row; a written deck links out, an unwritten one is plain text.
assert.match(seed, /\| 1 \| Family \| noun \| done \| \[ready\]\(https:\/\/gamma\/x\) \|/);
assert.match(seed, /\| 2 \| Chores \| noun \| pending \| pending \|/);
assert.match(seed, /plan\.json/);

// A folder-only course still gets a usable opener — no invented status, no plan.json.
const [bare] = groupByCourse([file('handwritten', 'course.md')], []);
const bareSeed = courseSeedMessage(bare);
assert.match(bareSeed, /No lessons planned yet/);
assert.match(bareSeed, /No `plan\.json` yet/);
assert.doesNotMatch(bareSeed, /Course status/);
assert.doesNotMatch(bareSeed, /and `courses\/handwritten\/plan\.json`/);

console.log('groupByCourse + courseSeedMessage ok');
