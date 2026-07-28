// Self-check for the message tree. Editing a message must never destroy the replies the old
// wording produced: the new text is a sibling, the old branch stays in the pool, and the
// "< 1/2 >" pager can switch between them.
// Run: cd server && npx tsx src/vault/branch.check.ts
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'vault-check-'));
process.env.VAULT_DIR = tmp;
const { createSession, getSession, appendMessage, editMessage, setHead, thread, decoratedThread, popLastUserMessage } =
  await import('./store.js');

const text = (ms: { content: string }[]) => ms.map((m) => m.content);

// ---- append chains the tree ----------------------------------------------
const s = await createSession('check');
const a = await appendMessage(s.id, 'user', 'food course');
const b = await appendMessage(s.id, 'assistant', 'here is a plan');
const c = await appendMessage(s.id, 'user', 'add level 2');
const d = await appendMessage(s.id, 'assistant', 'done');

assert.equal(a.parentId, null); // the first message roots the tree
assert.equal(c.parentId, b.id);
assert.equal((await getSession(s.id))!.headId, d.id);
assert.deepEqual(text(thread((await getSession(s.id))!)), ['food course', 'here is a plan', 'add level 2', 'done']);

// ---- editing adds a sibling, it does not overwrite ------------------------
const edit = (await editMessage(s.id, c.id, 'add levels 2 and 3'))!;
assert.equal(edit.original.id, c.id);
assert.equal(edit.message.parentId, c.parentId); // same parent => a sibling, i.e. a version
assert.notEqual(edit.message.id, c.id);

const edited = (await getSession(s.id))!;
assert.equal(edited.headId, edit.message.id);
// The conversation reverted: "add level 2" and the reply it earned are off the thread...
assert.deepEqual(text(thread(edited)), ['food course', 'here is a plan', 'add levels 2 and 3']);
// ...but nothing was destroyed — both wordings and the old reply are still in the pool.
assert.equal(edited.messages.length, 5);
assert.ok(edited.messages.some((m) => m.id === d.id));

// ---- the version pager ----------------------------------------------------
const shown = decoratedThread(edited);
assert.equal(shown[0].versions, undefined); // one wording => no pager
const pager = shown.at(-1)!;
assert.deepEqual(pager.versions, [c.id, edit.message.id]); // oldest first
assert.equal(pager.versionIndex, 1); // "2 of 2"
// Decorating must not leak the wire-only fields back into the stored pool.
assert.equal(edited.messages.find((m) => m.id === edit.message.id)!.versions, undefined);

// ---- switching back lands on the END of the old branch --------------------
const back = (await setHead(s.id, c.id))!;
assert.equal(back.headId, d.id, 'switching to a version must follow through to its last reply');
assert.deepEqual(text(thread(back)), ['food course', 'here is a plan', 'add level 2', 'done']);
assert.equal(decoratedThread(back).at(-2)!.versionIndex, 0); // now showing "1 of 2"

// ---- an edit INSIDE an already-branched thread ----------------------------
await setHead(s.id, edit.message.id);
const reply2 = await appendMessage(s.id, 'assistant', 'plan with 3 levels');
const edit2 = (await editMessage(s.id, edit.message.id, 'add levels 2, 3 and 4'))!;
const three = (await getSession(s.id))!;
assert.deepEqual(decoratedThread(three).at(-1)!.versions, [c.id, edit.message.id, edit2.message.id]);
assert.deepEqual(text(thread(three)), ['food course', 'here is a plan', 'add levels 2, 3 and 4']);
assert.ok(three.messages.some((m) => m.id === reply2.id)); // the middle branch survived too

// ---- cancelling an edit returns her to the branch she left ----------------
const popped = await popLastUserMessage(s.id);
assert.equal(popped!.id, edit2.message.id);
const cancelled = (await getSession(s.id))!;
assert.ok(!cancelled.messages.some((m) => m.id === edit2.message.id), 'a cancelled prompt leaves no empty version');
assert.deepEqual(text(thread(cancelled)), ['food course', 'here is a plan', 'add levels 2 and 3', 'plan with 3 levels']);

// Only user messages are editable — the log of what the agent said stays honest.
assert.equal(await editMessage(s.id, b.id, 'something it never said'), null);
assert.equal(await editMessage(s.id, 'nope', 'x'), null);
assert.equal(await setHead(s.id, 'nope'), null);

// ---- a session written before the tree existed ----------------------------
const legacyId = 'legacy-flat';
await fs.writeFile(
  path.join(tmp, '.sessions', `${legacyId}.json`),
  JSON.stringify({
    id: legacyId,
    title: 'old',
    courseSlug: null,
    templates: { content: null, design: null },
    createdAt: 'a',
    updatedAt: 'a',
    messages: [
      { id: 'm1', role: 'user', content: 'one', createdAt: 'a' },
      { id: 'm2', role: 'assistant', content: 'two', createdAt: 'b' },
      { id: 'm3', role: 'user', content: 'three', createdAt: 'c' },
    ],
  }),
);
const legacy = (await getSession(legacyId))!;
assert.equal(legacy.headId, 'm3');
assert.deepEqual(
  legacy.messages.map((m) => m.parentId),
  [null, 'm1', 'm2'],
  'a flat history is just a straight line through the tree',
);
assert.deepEqual(text(thread(legacy)), ['one', 'two', 'three']);

// A corrupt head must yield a short thread, never spin.
legacy.headId = 'ghost';
assert.deepEqual(thread(legacy), []);

await fs.rm(tmp, { recursive: true, force: true });
console.log('message branching ok');
