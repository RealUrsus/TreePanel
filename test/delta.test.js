const assert = require('assert');
const { listDelta, unchanged, resend } = require('../.test-build/delta.js');

const note = (id, title, x = {}) => ({ id, title, parent_id: 'f', todo_completed: 0, ...x });
const sent = new Map();
const items = [note('a', 'A'), note('b', 'B'), note('c', 'C')];

// whole: the list itself, and not "unchanged" even when empty
assert.strictEqual(listDelta(sent, items, true), items);
assert.strictEqual(unchanged(listDelta(new Map(), [], true)), false);

// nothing changed, also with new objects of the same content
assert.ok(unchanged(listDelta(sent, items, false)));
assert.ok(unchanged(listDelta(sent, items.map(x => ({ ...x })), false)));

// changed in place (a move), added and removed; sent once only
items[1].parent_id = 'g';
let now = [items[0], items[1], note('d', 'D')];
assert.deepStrictEqual(listDelta(sent, now, false), { upsert: [items[1], now[2]], remove: ['c'] });
assert.ok(unchanged(listDelta(sent, now, false)));

// each kind of value
for (const change of [{ title: 'x' }, { todo_completed: 5 }, { title: undefined }]) {
	assert.strictEqual(listDelta(sent, [{ ...now[0], ...change }, now[1], now[2]], false).upsert.length, 1);
	assert.strictEqual(listDelta(sent, now, false).upsert.length, 1);
}

// asked for again: sent though unchanged, and removed when gone meanwhile
resend(sent, 'a');
assert.deepStrictEqual(listDelta(sent, now, false), { upsert: [now[0]], remove: [] });
assert.ok(unchanged(listDelta(sent, now, false)));
resend(sent, 'a');
now = now.slice(1);
assert.deepStrictEqual(listDelta(sent, now, false), { upsert: [], remove: ['a'] });

// lists of ids (a tag's notes) are compared by content
const tags = new Map();
listDelta(tags, [{ id: 't', title: 'T', notes: ['a', 'b'] }], true);
assert.ok(unchanged(listDelta(tags, [{ id: 't', title: 'T', notes: ['a', 'b'] }], false)));
for (const notes of [['a'], ['a', 'c'], ['a', 'c', 'd'], []]) assert.strictEqual(listDelta(tags, [{ id: 't', title: 'T', notes }], false).upsert.length, 1);

console.log('delta tests passed');
