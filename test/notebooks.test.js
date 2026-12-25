const assert = require('assert');
const N = require('../.test-build/notebooks.js');

const id = c => c.repeat(32);
const [B, S1, S2, S3, D, W] = ['b', '1', '2', '3', 'd', 'e'].map(id);
// book1 (b) > sub 1, sub 2 > deep (d), sub 3; work (e)
const folders = new Map([[B, ''], [S1, B], [S2, B], [S3, B], [D, S2], [W, '']].map(([k, parent_id]) => [k, { parent_id }]));
const data = notebooks => ({ format: 1, notebooks });
const flags = d => N.archivedValues(d);
const state = d => [B, S1, S2, S3, D, W].filter(x => N.isArchived(d, x, folders)).map(x => x[0]).join('');
const archive = (d, ...ids) => N.setArchived(d, ids, true, folders);
const recover = (d, ...ids) => N.setArchived(d, ids, false, folders);
const empty = N.emptyNotebooks();

// body round trip, unreadable bodies
const full = data({ [B]: { archived: true, order: [S2, S1] }, '': { order: [W, B] } });
assert.deepStrictEqual(N.parseNotebooks(N.notebooksBody(full)), full, 'round trip, unknown fields kept');
assert.deepStrictEqual(N.parseNotebooks(N.notebooksBody(empty)), empty, 'empty');
for (const bad of [undefined, '', 'hello', '{', '{"format": 2, "notebooks": {}}', '{"notebooks": {}}', '{"format": 1}', '{"format": 1, "notebooks": []}',
	'{"format": 1, "notebooks": {"x": {}}}', `{"format": 1, "notebooks": {"${B}": true}}`, `{"format": 1, "notebooks": {"${B}": {"archived": 1}}}`, '{"format": 1, "notebooks": {"__proto__": {}}}']) {
	assert.strictEqual(N.parseNotebooks(bad), null, String(bad));
}

// one sub-notebook, then the whole book: one flag, no history
const one = archive(empty, S1);
assert.deepStrictEqual([flags(one), state(one)], [{ [S1]: true }, '1']);
assert.deepStrictEqual(flags(empty), {}, 'the original is not changed');
const whole = archive(one, B);
assert.deepStrictEqual([flags(whole), state(whole)], [{ [B]: true }, 'b123d'], 'only the book is flagged');
assert.deepStrictEqual(recover(whole, B), empty, 'recovering it brings everything back, and leaves nothing');

// recover one sub-notebook out of an archived book
const part = recover(whole, S2);
assert.deepStrictEqual([flags(part), state(part)], [{ [B]: true, [S2]: false }, 'b13'], 'with its own sub-notebooks');
assert.deepStrictEqual(flags(archive(part, S2)), { [B]: true }, 'archived again: follows the book');
assert.deepStrictEqual(flags(archive(part, B)), { [B]: true }, 'the book archived again: one view');
assert.deepStrictEqual(recover(part, B), empty);
assert.deepStrictEqual(flags(recover(whole, D)), { [B]: true, [D]: false }, 'a deep one alone');
assert.strictEqual(state(recover(whole, D)), 'b123');

// several at once, in any order; unknown ids and no-ops
assert.deepStrictEqual(flags(archive(empty, S1, B)), { [B]: true });
assert.deepStrictEqual(flags(archive(empty, B, S1)), { [B]: true });
assert.deepStrictEqual(flags(archive(empty, S1, W)), { [S1]: true, [W]: true });
assert.deepStrictEqual(archive(empty, id('9')), empty);
assert(N.sameNotebooks(recover(empty, B), empty), 'recovering a live one changes nothing');

// other fields stay
const ordered = data({ [B]: { order: [S2, S1] }, [S1]: { color: 'red', archived: true } });
assert.deepStrictEqual(recover(ordered, S1).notebooks, { [B]: { order: [S2, S1] }, [S1]: { color: 'red' } });
assert.deepStrictEqual(archive(ordered, B).notebooks, { [B]: { order: [S2, S1], archived: true }, [S1]: { color: 'red' } });
assert.strictEqual(archive({ ...empty, later: 1 }, B).later, 1, 'unknown top-level fields too');

// moved in Joplin: an own value goes along, without one it follows the new parent
const moved = new Map(folders);
moved.set(S1, { parent_id: W });
assert.strictEqual(N.isArchived(whole, S1, moved), false);
assert.strictEqual(N.isArchived(one, S1, moved), true);
// parent cycles end
const cycle = new Map([[B, { parent_id: S1 }], [S1, { parent_id: B }]]);
assert.strictEqual(N.isArchived(empty, B, cycle), false);
assert.deepStrictEqual(flags(N.setArchived(empty, [B], true, cycle)), { [B]: true });

// deleted for good
assert.deepStrictEqual(N.removeNotebooks(part, [S2, id('9')]).notebooks, { [B]: { archived: true } });

// conflict copies: field by field, the newer side wins
const mine = data({ [B]: { archived: true }, [S1]: { color: 'red' } });
const theirs = data({ [B]: { archived: false, order: [S1] }, [W]: { archived: true } });
assert.deepStrictEqual(N.mergeNotebooks(mine, theirs, false).notebooks, { [B]: { order: [S1], archived: true }, [S1]: { color: 'red' }, [W]: { archived: true } });
assert.strictEqual(N.mergeNotebooks(mine, theirs, true).notebooks[B].archived, false);

// the panel works out the same state (tree.js)
const T = require('../src/panel/tree.js');
const list = Array.from(folders, ([k, f]) => ({ id: k, parent_id: f.parent_id }));
for (const d of [empty, one, whole, part, recover(whole, D)]) {
	assert.deepStrictEqual(Array.from(T.archivedIds(list, flags(d))).sort(), list.map(f => f.id).filter(x => N.isArchived(d, x, folders)).sort());
}

console.log('notebooks tests passed');
