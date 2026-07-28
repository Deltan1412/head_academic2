// Self-check for appendQuote: quoting a passage out of the transcript has to stack under
// whatever is already typed, without eating her draft or gluing lines together.
// Run: cd web && npx tsx src/components/Composer/helpers.check.ts
import assert from 'node:assert/strict';
import { appendQuote } from './helpers';

// Empty box: just the quote and a blank line to start typing on.
assert.equal(appendQuote('', 'day 3 is listening'), '> day 3 is listening\n\n');

// Existing draft is kept, separated by one blank line however it was left.
assert.equal(appendQuote('make this shorter', 'day 3'), 'make this shorter\n\n> day 3\n\n');
assert.equal(appendQuote('typed then quoted\n\n', 'day 3'), 'typed then quoted\n\n> day 3\n\n');

// Every line of a multi-line selection gets its own marker.
assert.equal(appendQuote('', 'line one\nline two'), '> line one\n> line two\n\n');

// Two quotes in a row stack instead of merging into one block.
assert.equal(appendQuote(appendQuote('', 'first'), 'second'), '> first\n\n> second\n\n');

// Whitespace-only draft counts as empty — no leading blank lines.
assert.equal(appendQuote('   \n', 'first'), '> first\n\n');

console.log('appendQuote ok');
