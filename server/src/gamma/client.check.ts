// Self-check for the Gamma doc-id parser — the one branchy bit in the client.
// Run: cd server && npx tsx src/gamma/client.check.ts
import assert from 'node:assert/strict';
import { gammaDocId } from './client.js';

// A pasted share URL: the id is the trailing token of the slug.
assert.equal(gammaDocId('https://gamma.app/docs/Cream-and-Rose-Lesson-abc123xyz'), 'abc123xyz');
// Query strings, fragments and trailing slashes are noise.
assert.equal(gammaDocId('https://gamma.app/docs/My-Deck-k9f2j?mode=doc'), 'k9f2j');
assert.equal(gammaDocId('https://gamma.app/docs/My-Deck-k9f2j#card-3'), 'k9f2j');
assert.equal(gammaDocId('https://gamma.app/docs/My-Deck-k9f2j/'), 'k9f2j');
// A bare id — what GET /gammas/{id} actually wants — passes straight through.
assert.equal(gammaDocId('k9f2j'), 'k9f2j');
assert.equal(gammaDocId('  k9f2j  '), 'k9f2j');
// Nothing usable is nothing, not a bogus request.
assert.equal(gammaDocId(''), '');

console.log('gamma doc ids ok');
