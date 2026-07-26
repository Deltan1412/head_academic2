// Self-check for the paste-a-Gamma-URL path: the Composer saves a design template whose
// body carries `gamma:` frontmatter, and pushToGamma must be able to read that URL back
// so it remixes the deck (from-template) instead of generating a fresh look.
// Run: cd server && npx tsx src/vault/templates.check.ts
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'tpl-check-'));
process.env.VAULT_DIR = tmp;
const { saveTemplate, readTemplate } = await import('./templates.js');

// Exactly the markdown the Composer's saveGammaDeck() builds from a pasted URL.
const url = 'https://gamma.app/docs/My-Survival-Deck-abc123';
const body = `---\ngamma: ${url}\n---\n\nReuses the Gamma deck at ${url} — its design, layout and structure, with fresh content.`;

const saved = await saveTemplate('design', 'My Survival Deck', body);
const read = await readTemplate('design', saved.slug);
assert.equal(read!.gamma, url); // the URL survives the frontmatter round-trip
assert.ok(!read!.body.includes('---'), 'stored body must not keep the raw frontmatter block');
assert.equal(read!.name, 'My Survival Deck');

await fs.rm(tmp, { recursive: true, force: true });
console.log('gamma-url template ok');
