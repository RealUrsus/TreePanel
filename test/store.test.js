const assert = require('assert');
const { ServiceStore } = require('../.test-build/store.js');

// A fake Joplin: notes by id. The store's content is a list of words.
function setup(rows, folder = 'F') {
	const db = new Map(rows.map(n => [n.id, { title: 'x.json', parent_id: 'F', created_time: 1, updated_time: 1, encryption_applied: 0, is_conflict: 0, deleted_time: 0, ...n }]));
	const log = [];
	const io = {
		notes: new Map(Array.from(db, ([id, n]) => [id, n])),
		folderId: () => folder,
		read: async id => { if (io.fail) throw new Error('offline'); return db.has(id) ? { ...db.get(id) } : null; },
		write: async (id, body) => { log.push(`write ${id} ${body}`); db.get(id).body = body; },
		deleteForever: async id => { log.push(`delete ${id}`); db.delete(id); },
	};
	const store = new ServiceStore({
		title: 'x.json',
		parse: b => (typeof b === 'string' && b.startsWith('[') ? JSON.parse(b) : null),
		body: v => JSON.stringify(v),
		same: (a, b) => JSON.stringify(a) === JSON.stringify(b),
		merge: (a, b, newer) => (newer ? [...b, ...a] : [...a, ...b]),
	}, io);
	return { db, log, io, store };
}

(async () => {
	// the oldest live note of the folder is used
	let t = setup([{ id: 'n2', created_time: 5, body: '["new"]' }, { id: 'n1', created_time: 2, body: '["old"]' }, { id: 'n0', created_time: 1, deleted_time: 1, body: '["gone"]' }, { id: 'na', created_time: 0, parent_id: 'G', body: '["other"]' }]);
	assert.deepStrictEqual(await t.store.refresh(), { changed: true, failed: null });
	assert.deepStrictEqual([t.store.id, t.store.value], ['n1', ['old']]);
	assert.strictEqual((await t.store.refresh()).changed, false);

	// a write changes what is stored now, not what was read before
	t.db.get('n1').body = '["old","arrived"]';
	assert.strictEqual(await t.store.write(v => [...v, 'mine']), true);
	assert.deepStrictEqual(t.log, ['write n1 ["old","arrived","mine"]']);
	assert.strictEqual(await t.store.write(v => v), true);
	assert.strictEqual(t.log.length, 1, 'no change: nothing written');

	// unreadable: never written over
	for (const n of [{ body: 'edited' }, { body: '["a"]', encryption_applied: 1 }]) {
		t = setup([{ id: 'n1', ...n }]);
		await t.store.refresh();
		assert.deepStrictEqual([t.store.id, t.store.value], ['n1', null]);
		assert.strictEqual(await t.store.write(() => ['x']), false);
		assert.deepStrictEqual(t.log, []);
	}

	// no note, no folder
	t = setup([]);
	await t.store.refresh();
	assert.strictEqual(t.store.id, '');
	assert.strictEqual(await t.store.write(() => ['x']), false);
	t = setup([{ id: 'n1', parent_id: '', body: '["a"]' }], '');
	await t.store.refresh();
	assert.strictEqual(t.store.id, '', 'without a folder nothing at the top level is taken');

	// conflict copies: merged, then deleted; the time says which is newer
	t = setup([{ id: 'n1', body: '["a"]', user_updated_time: 10 }, { id: 'c1', is_conflict: 1, body: '["b"]', user_updated_time: 5 }, { id: 'c2', is_conflict: 1, created_time: 2, body: 'unreadable' }]);
	await t.store.refresh();
	assert.deepStrictEqual(t.log, ['write n1 ["a","b"]', 'delete c1'], 'the unreadable copy is left alone');
	assert(!t.io.notes.has('c1') && t.io.notes.has('c2'));
	t = setup([{ id: 'n1', body: '["a"]', user_updated_time: 10 }, { id: 'c1', is_conflict: 1, body: '["b"]', user_updated_time: 50 }]);
	await t.store.refresh();
	assert.deepStrictEqual(t.store.value, ['b', 'a'], 'newer copy');
	// the note can't be read: its copies stay
	t = setup([{ id: 'n1', body: 'edited' }, { id: 'c1', is_conflict: 1, body: '["b"]' }]);
	await t.store.refresh();
	assert.deepStrictEqual(t.log, []);

	// a failed request says so and keeps what was known
	t = setup([{ id: 'n1', body: '["a"]' }]);
	await t.store.refresh();
	t.io.fail = true;
	const r = await t.store.refresh();
	assert(r.failed && !r.changed);
	assert.deepStrictEqual(t.store.value, ['a']);

	console.log('store tests passed');
})().catch(e => { console.error(e); process.exit(1); });
