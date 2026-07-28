// Self-check for cancel's rollback: the in-flight user turn comes back out of the transcript
// so it can go straight back in her composer, but a turn that already got a reply stays put.
// Run: cd server && npx tsx src/vault/cancel.check.ts
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'vault-check-'));
process.env.VAULT_DIR = tmp;
const { createSession, getSession, appendMessage, popLastUserMessage } = await import('./store.js');

const s = await createSession('check');
await appendMessage(s.id, 'user', 'first prompt');
await appendMessage(s.id, 'assistant', 'first reply');
const pending = await appendMessage(s.id, 'user', 'second prompt, cancelled');

// Cancelling mid-turn hands the exact text back and leaves the finished turn alone.
const popped = await popLastUserMessage(s.id);
assert.equal(popped!.id, pending.id);
assert.equal(popped!.content, 'second prompt, cancelled');
assert.deepEqual((await getSession(s.id))!.messages.map((m) => m.content), ['first prompt', 'first reply']);

// Nothing pending: a cancel that races a landed reply must not eat the reply.
assert.equal(await popLastUserMessage(s.id), null);
assert.equal((await getSession(s.id))!.messages.length, 2);

// No user turn at all, and an unknown session, are both no-ops rather than throws.
const empty = await createSession('empty');
assert.equal(await popLastUserMessage(empty.id), null);
assert.equal(await popLastUserMessage('nope'), null);

await fs.rm(tmp, { recursive: true, force: true });
console.log('cancel rollback ok');
