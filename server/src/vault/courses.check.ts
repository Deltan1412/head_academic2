// Self-check for course/lesson CRUD. A lesson is a plan.json entry AND a lesson-N.md file;
// the delete path has to take both, and indexes must never be handed out twice — a reused
// index would point a new lesson at the old one's leftover file.
// Run: cd server && npx tsx src/vault/courses.check.ts
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'courses-check-'));
process.env.VAULT_DIR = tmp;
const { createCourse, updateCourse, deleteCourse, addLesson, updateLesson, deleteLesson, getPlan, listCourses, courseDir, writeCourseFile, allLessons, updatePlan, findLesson } =
  await import('./store.js');

const exists = (p: string) => fs.access(p).then(() => true, () => false);

// Create: title slugified into the folder name, empty plan.
const c = await createCourse('Everyday Life A1');
assert.equal(c.slug, 'everyday-life-a1');
assert.deepEqual(allLessons(c), []);
await assert.rejects(() => createCourse('Everyday life A1'), /already exists/); // same slug
await assert.rejects(() => createCourse('   '), /must contain/);

// Rename touches the title only — the folder stays where sessions and the agent point.
const renamed = await updateCourse(c.slug, { title: 'Daily Life A1' });
assert.equal(renamed!.title, 'Daily Life A1');
assert.equal(renamed!.slug, 'everyday-life-a1');
assert.ok(await exists(courseDir(c.slug)));

// Lessons number from 1 up, across levels as well as the course's own list.
await addLesson(c.slug, { wordType: 'noun', title: 'Family' });
const two = await addLesson(c.slug, { wordType: 'verb', title: 'Chores' });
assert.deepEqual(allLessons(two!).map((l) => l.index), [1, 2]);

// A lesson written by the agent has a file; the plan entry and the file share the index.
await writeCourseFile(c.slug, 'lesson-1.md', '## Slide 1\n');
const lessonFile = path.join(courseDir(c.slug), 'lesson-1.md');
assert.ok(await exists(lessonFile));

const patched = await updateLesson(c.slug, 1, { title: 'Family nouns' });
assert.equal(patched!.lessons.find((l) => l.index === 1)!.title, 'Family nouns');

// Delete takes both halves, and the freed index is NOT reused by the next add.
const after = await deleteLesson(c.slug, 1);
assert.deepEqual(allLessons(after!).map((l) => l.index), [2]);
assert.equal(await exists(lessonFile), false);
const three = await addLesson(c.slug, { wordType: 'adjective', title: 'Home' });
assert.deepEqual(allLessons(three!).map((l) => l.index), [2, 3]);

// Deleting a lesson that was never written is fine (no file to remove).
assert.ok(await deleteLesson(c.slug, 3));
// Unknown course / unknown lesson report as null rather than throwing.
assert.equal(await deleteLesson('no-such-course', 1), null);
assert.equal(await updateLesson(c.slug, 99, { title: 'x' }), null);

// Two writers at once — a course fan-out and a per-lesson button — must not save stale copies
// of the whole plan over each other. Fired without awaiting between them, both changes survive.
const added = await addLesson(c.slug, { wordType: 'noun', title: 'Second lesson' });
const other = allLessons(added!).map((l) => l.index).filter((i) => i !== 2)[0];
await Promise.all([
  updatePlan(c.slug, (p) => {
    findLesson(p, 2)!.status = 'generating';
  }),
  updatePlan(c.slug, (p) => {
    findLesson(p, other)!.status = 'failed';
  }),
]);
const raced = await getPlan(c.slug);
assert.equal(findLesson(raced!, 2)!.status, 'generating');
assert.equal(findLesson(raced!, other)!.status, 'failed');
// A course that vanished mid-queue reports null rather than recreating plan.json.
assert.equal(await updatePlan('no-such-course', (p) => p.title), null);

// Delete course: the whole folder goes, and it drops out of the listing.
await createCourse('Second Course');
await deleteCourse(c.slug);
assert.equal(await exists(courseDir(c.slug)), false);
assert.equal(await getPlan(c.slug), null);
assert.deepEqual((await listCourses()).map((p) => p.slug), ['second-course']);

await fs.rm(tmp, { recursive: true, force: true });
console.log('course CRUD ok');
