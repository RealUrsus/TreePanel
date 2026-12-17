const assert = require('assert');
const F = require('../.test-build/favorites.js');

const id = c => c.repeat(32);
const A = { id: id('a'), type: 'note' };
const B = { id: id('b'), type: 'folder' };
const C = { id: id('c'), type: 'note' };
const D = { id: id('d'), type: 'note' };
const ids = list => list.map(f => f.id[0]).join('');

// body round trip
const body = F.mappingBody([A, B]);
assert.ok(body.startsWith('This note is managed by the Tree Panel plugin'), 'header line first');
assert.ok(body.includes('```json'), 'JSON in a code block');
assert.deepStrictEqual(F.parseMapping(body), [A, B], 'round trip');
assert.deepStrictEqual(F.parseMapping(F.mappingBody([])), [], 'empty list');

// unreadable bodies give null (never written over)
assert.strictEqual(F.parseMapping(undefined), null, 'no body');
assert.strictEqual(F.parseMapping(''), null, 'empty body');
assert.strictEqual(F.parseMapping('hello'), null, 'no JSON');
assert.strictEqual(F.parseMapping('{ "format": 1, "favorites": [ }'), null, 'invalid JSON');
assert.strictEqual(F.parseMapping('{"format": 2, "favorites": []}'), null, 'unknown format');
assert.strictEqual(F.parseMapping('{"favorites": []}'), null, 'no format');
assert.strictEqual(F.parseMapping('{"format": 1}'), null, 'no list');
assert.strictEqual(F.parseMapping(`{"format": 1, "favorites": [{"id": "${A.id}", "type": "tag"}]}`), null, 'bad type');
assert.strictEqual(F.parseMapping('{"format": 1, "favorites": [{"id": "x", "type": "note"}]}'), null, 'bad id');
assert.deepStrictEqual(F.parseMapping(`text before {"format": 1, "favorites": [{"id": "${A.id}", "type": "note"}, {"id": "${A.id}", "type": "note"}]} after`), [A], 'duplicates dropped, text around ignored');

// add
assert.strictEqual(ids(F.addFavorites([A], [B, C])), 'abc', 'appended in order');
assert.strictEqual(ids(F.addFavorites([A, B], [C], B.id)), 'acb', 'before a favorite');
assert.strictEqual(ids(F.addFavorites([A, B], [A, C])), 'abc', 'existing ones stay where they are');
const same = [A];
assert.strictEqual(F.addFavorites(same, [A]), same, 'nothing new: same list');
assert.strictEqual(ids(F.addFavorites([A], [C, C])), 'ac', 'duplicates in input');
assert.strictEqual(ids(F.addFavorites([A], [{ id: 'bad', type: 'note' }])), 'a', 'invalid input ignored');

// move
assert.strictEqual(ids(F.moveFavorites([A, B, C, D], [D.id], A.id)), 'dabc', 'to the front');
assert.strictEqual(ids(F.moveFavorites([A, B, C, D], [A.id], null)), 'bcda', 'to the end');
assert.strictEqual(ids(F.moveFavorites([A, B, C, D], [C.id, A.id], D.id)), 'bacd', 'several keep their order');
assert.strictEqual(ids(F.moveFavorites([A, B, C], [B.id], B.id)), 'acb', 'before itself: end');
assert.strictEqual(ids(F.moveFavorites([A, B], [id('z')], A.id)), 'ab', 'unknown id');

// remove, merge, compare
assert.strictEqual(ids(F.removeFavorites([A, B, C], [B.id])), 'ac');
const kept = [A];
assert.strictEqual(F.removeFavorites(kept, [C.id]), kept, 'nothing removed: same list');
assert.strictEqual(ids(F.mergeFavorites([A, B], [C, B, D])), 'abcd', 'merge appends what is missing');
assert.ok(F.sameFavorites([A, B], [A, B]));
assert.ok(!F.sameFavorites([A, B], [B, A]));
assert.ok(F.sameFavorites(null, null));
assert.ok(!F.sameFavorites(null, []));

console.log('all favorites tests passed');
