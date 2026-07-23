// Self-check for the session template map: a chat holds at most one content template and
// one design template, and older sessions carry a flat `activeTemplate` that must survive.
// Run: cd server && npx tsx src/vault/session.check.ts
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

// Point the store at a throwaway vault BEFORE importing it — config reads env once.
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'vault-check-'));
process.env.VAULT_DIR = tmp;
const { createSession, getSession, listSessions, setActiveTemplate } = await import('./store.js');

const fresh = await createSession('check');
assert.deepEqual(fresh.templates, { content: null, design: null });

// Each type is set independently — picking a design must not clear the content template.
await setActiveTemplate(fresh.id, 'content', 'word-type-days-default');
await setActiveTemplate(fresh.id, 'design', 'cream-and-rose');
const both = await getSession(fresh.id);
assert.deepEqual(both!.templates, { content: 'word-type-days-default', design: 'cream-and-rose' });

// Clearing one leaves the other alone.
await setActiveTemplate(fresh.id, 'content', null);
assert.deepEqual((await getSession(fresh.id))!.templates, { content: null, design: 'cream-and-rose' });

// A pre-split session on disk: the flat slug becomes the content template.
const legacyId = 'legacy-session';
await fs.writeFile(
  path.join(tmp, '.sessions', `${legacyId}.json`),
  JSON.stringify({ id: legacyId, title: 'old', courseSlug: null, activeTemplate: 'scenario-stacked', createdAt: 'a', updatedAt: 'a', messages: [] }),
);
const migrated = await getSession(legacyId);
assert.deepEqual(migrated!.templates, { content: 'scenario-stacked', design: null });
assert.equal((migrated as any).activeTemplate, undefined);
// The summary list migrates too — the sidebar reads that, not the full session.
const summary = (await listSessions()).find((s) => s.id === legacyId);
assert.deepEqual(summary!.templates, { content: 'scenario-stacked', design: null });

await fs.rm(tmp, { recursive: true, force: true });
console.log('session templates ok');
