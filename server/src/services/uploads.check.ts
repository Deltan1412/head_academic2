// npx tsx src/services/uploads.check.ts
// The upload path has three branches that must not blur into each other: what the model can
// read natively, what is plain text, and what needs converting first. A .pptx silently
// classified as text would reach the agent as unzipped garbage.
import assert from 'node:assert/strict';
import { attachmentLine, kindOf, safeName, stripOfficeXml } from './uploads.js';

assert.equal(kindOf('Unit 3.pptx'), 'office');
assert.equal(kindOf('handout.DOCX'), 'office'); // extension case must not decide the branch
assert.equal(kindOf('scan.pdf'), 'visual');
assert.equal(kindOf('board.JPG'), 'visual');
assert.equal(kindOf('notes.md'), 'text');
assert.equal(kindOf('archive.zip'), null); // rejected, not stored

// The extension survives (both converters dispatch on it) and nothing else can escape a path.
const stored = safeName('../../etc/My Deck (final).pptx', 1700000000000);
assert.equal(stored, '1700000000000-My-Deck-final-.pptx');
assert.ok(!stored.includes('/') && !stored.includes('..'));

// Paragraph tags become line breaks; everything else is dropped, entities decoded.
const slide = '<a:p><a:r><a:t>Family &amp; Friends</a:t></a:r></a:p><a:p><a:t>2 &lt; 3</a:t></a:p>';
assert.equal(stripOfficeXml(slide), 'Family & Friends\n2 < 3');

// The line the agent reads names the tool, so a text-only fallback cannot be mistaken for a PDF.
const line = attachmentLine({ path: 'uploads/1-x.md', name: 'x.pptx', note: 'read it with read_file' });
assert.match(line, /^\[attached: x\.pptx → uploads\/1-x\.md — read it with read_file\]$/);

console.log('uploads.check ok');
