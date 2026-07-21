// Self-check for the "is this slide-by-slide?" rule behind the ready flag.
// Run: npx tsx test-materials.mts
import assert from 'node:assert/strict';
import { countSlides } from './src/vault/materials.js';

const lesson = ['# Lesson 1', '## Slide 1 - Title', '## Slide 2 - Warm-Up', '### Slide 3 — Vocabulary'].join('\n');
assert.equal(countSlides(lesson), 3, 'counts ## and ### slide headings');
assert.equal(countSlides('# My Course\n\n## Lesson Map\n\n| Lesson | Word Type |'), 0, 'a course plan has no slides');
assert.equal(countSlides('Talk about slide design and slides in general.'), 0, 'prose mentioning slides is not a deck');

console.log('ok — countSlides');
