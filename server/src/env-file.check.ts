// Self-check for the .env line editor: add, replace (never duplicate), delete.
// Run: cd server && npx tsx src/env-file.check.ts
import assert from 'node:assert/strict';
import { upsertEnvText } from './env-file.js';

const base = '# comment\nPORT=3000\nGAMMA_API_KEY=\nMODEL=\n';

// Replace an existing empty value in place.
const set = upsertEnvText(base, 'GAMMA_API_KEY', 'sk-abc');
assert.match(set, /^GAMMA_API_KEY=sk-abc$/m);
assert.equal(set.match(/GAMMA_API_KEY/g)!.length, 1, 'must not duplicate the key');
assert.match(set, /^PORT=3000$/m); // other lines untouched

// Replace again — still one line.
const again = upsertEnvText(set, 'GAMMA_API_KEY', 'sk-xyz');
assert.match(again, /^GAMMA_API_KEY=sk-xyz$/m);
assert.equal(again.match(/GAMMA_API_KEY/g)!.length, 1);

// Append when absent, including into an empty file with no trailing newline.
assert.match(upsertEnvText('PORT=3000', 'GAMMA_API_KEY', 'sk-new'), /^GAMMA_API_KEY=sk-new$/m);
assert.match(upsertEnvText('', 'GAMMA_API_KEY', 'sk-new'), /^GAMMA_API_KEY=sk-new$/m);

// Delete removes the line entirely (not just its value).
assert.ok(!upsertEnvText(again, 'GAMMA_API_KEY', null).includes('GAMMA_API_KEY'));

console.log('env-file ok');
