const assert = require('assert');
const NoteHistory = require('../.test-build/history.js').default;
(async () => {
	const all = async () => true;
	const h = new NoteHistory(3);
	assert.strictEqual(h.record('a'), true);
	h.record('b'); h.record('c');
	assert.strictEqual(h.record('c'), false, 'same note ignored');
	assert.deepStrictEqual(h.state(), { back: true, forward: false });
	assert.strictEqual(await h.step(-1, all), 'b');
	assert.strictEqual(h.record('b'), false, 'selection from navigation is not re-recorded');
	assert.deepStrictEqual(h.state(), { back: true, forward: true });
	assert.strictEqual(await h.step(1, all), 'c');
	await h.step(-1, all); await h.step(-1, all);
	assert.strictEqual(await h.step(-1, all), null, 'cannot go before start');
	h.record('x');
	assert.deepStrictEqual(h.ids, ['a', 'x'], 'new selection drops forward entries');
	h.record('y'); h.record('z'); h.record('w');
	assert.strictEqual(h.ids.length, 3, 'capped');
	assert.strictEqual(h.ids[0], 'y');

	// deleted notes are skipped
	const g = new NoteHistory();
	['a', 'b', 'c', 'd'].forEach(i => g.record(i));
	assert.strictEqual(await g.step(-1, async id => id !== 'c' && id !== 'b'), 'a', 'skips deleted going back');
	assert.deepStrictEqual(g.ids, ['a', 'd']); assert.strictEqual(g.index, 0);
	assert.strictEqual(await g.step(1, all), 'd');
	const f = new NoteHistory();
	['a', 'b', 'c', 'd'].forEach(i => f.record(i)); await f.step(-1, all); await f.step(-1, all); await f.step(-1, all);
	assert.strictEqual(await f.step(1, async id => id !== 'b' && id !== 'c'), 'd', 'skips deleted going forward');
	assert.strictEqual(await f.step(1, all), null);
	// persistence round trip + bad data
	const r = new NoteHistory(); r.load(JSON.parse(h.serialize()).ids, JSON.parse(h.serialize()).index);
	assert.deepStrictEqual(r.ids, h.ids); assert.strictEqual(r.index, h.index);
	r.load('junk', 'nope'); assert.deepStrictEqual(r.state(), { back: false, forward: false });
	const c = new NoteHistory(); assert.strictEqual(c.current(), '');
	c.record('a'); c.record('b'); assert.strictEqual(c.current(), 'b'); await c.step(-1, all); assert.strictEqual(c.current(), 'a');
	// restart simulation: loading keeps the position, nothing is truncated until a different note is recorded
	const d = new NoteHistory(); d.load(['a', 'b', 'c'], 1);
	assert.strictEqual(d.current(), 'b'); assert.deepStrictEqual(d.state(), { back: true, forward: true });
	assert.strictEqual(d.record('b'), false); assert.deepStrictEqual(d.ids, ['a', 'b', 'c'], 'restoring the current note keeps forward history');
	console.log('history tests passed');
})().catch(e => { console.error(e); process.exit(1); });
