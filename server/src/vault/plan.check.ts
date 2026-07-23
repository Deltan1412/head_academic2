// Self-check for the three course shapes: flat, leveled, and mixed.
// Run: cd server && npx tsx src/vault/plan.check.ts
import assert from 'node:assert/strict';
import { allLessons, normalizePlan } from './store.js';

const lesson = (index: number) => ({ index, wordType: 'noun', title: `L${index}`, objective: '', status: 'pending', deckStatus: 'pending', gammaUrl: null });

// A pre-nesting plan with a level label keeps the label, as a level.
const migrated = normalizePlan({ slug: 'a', title: 'A', status: 'draft', level: 'Level 4', band: 'A2', lessons: [lesson(1)] });
assert.equal(migrated.lessons.length, 0);
assert.equal(migrated.levels[0].label, 'Level 4');
assert.equal(allLessons(migrated).length, 1);

// A flat plan with no level stays flat — lessons hang straight off the course.
const flat = normalizePlan({ slug: 'b', title: 'B', status: 'draft', lessons: [lesson(1), lesson(2)] });
assert.equal(flat.levels.length, 0);
assert.deepEqual(allLessons(flat).map((l) => l.index), [1, 2]);

// Mixed: lessons at the root AND inside levels, all visible to the fan-out.
const mixed = normalizePlan({ slug: 'c', title: 'C', status: 'draft', lessons: [lesson(1)], levels: [{ index: 1, label: 'Level 2', band: '', objective: '', lessons: [lesson(2), lesson(3)] }] });
assert.deepEqual(allLessons(mixed).map((l) => l.index), [1, 2, 3]);

// An empty plan is still a valid plan.
assert.deepEqual(allLessons(normalizePlan({ slug: 'd', title: 'D', status: 'draft' })), []);

console.log('plan shapes ok');
