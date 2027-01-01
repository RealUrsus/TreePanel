const assert = require('assert');
const { noteBody, parseNoteBody } = require('../.test-build/notebody.js');

const body = noteBody('What this is.', { format: 1, list: ['a'] });
assert(body.startsWith('What this is.\n\n```json\n{'));
assert.deepStrictEqual(parseNoteBody(body, 1), { format: 1, list: ['a'] }, 'round trip');
assert.deepStrictEqual(parseNoteBody(`more text\n${body}\nafter`, 1), { format: 1, list: ['a'] }, 'text around it');
assert.strictEqual(parseNoteBody(body, 2), null, 'another format');
for (const bad of [undefined, null, '', 'text', '{', '} {', '{"format": 1', '{"format": 1,}', '[1]']) assert.strictEqual(parseNoteBody(bad, 1), null, String(bad));

console.log('notebody tests passed');
