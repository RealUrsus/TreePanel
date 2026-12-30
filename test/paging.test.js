const assert = require('assert');
const { readTable, readLinked, forEachLimited } = require('../.test-build/paging.js');

// A fake list endpoint with pages of 100.
function endpoint(count, refuse = () => false) {
	const calls = [];
	let running = 0;
	const t = { calls, most: 0 };
	t.get = async (page, orderBy) => {
		calls.push(`${orderBy}:${page}`);
		t.most = Math.max(t.most, ++running);
		await new Promise(resolve => setTimeout(resolve, page % 3)); // replies come out of order
		running--;
		if (refuse(page, orderBy)) throw new Error('refused');
		const items = Array.from({ length: Math.max(0, Math.min(100, count - (page - 1) * 100)) }, (_x, i) => (page - 1) * 100 + i);
		return { items, has_more: items.length >= 100 };
	};
	return t;
}
const upTo = n => Array.from({ length: n }, (_x, i) => i);

(async () => {
	// every item once and in order, whatever the number of pages
	for (const n of [0, 1, 99, 100, 101, 400, 500, 501, 1234]) {
		assert.deepStrictEqual(await readTable(endpoint(n).get), upTo(n), `table of ${n}`);
		assert.deepStrictEqual(await readLinked(endpoint(n).get), upTo(n), `linked ${n}`);
	}

	// a short list is one request; a long one asks for several pages at once
	let t = endpoint(99);
	await readTable(t.get);
	assert.deepStrictEqual(t.calls, ['rowid:1']);
	t = endpoint(1000);
	await readTable(t.get);
	assert.strictEqual(t.most, 4);

	// linked items: one page after the other, none past the end
	t = endpoint(250);
	await readLinked(t.get);
	assert.deepStrictEqual(t.calls, ['id:1', 'id:2', 'id:3']);
	assert.strictEqual(t.most, 1);

	// rowid refused, or failing half way: the whole list by id
	t = endpoint(250, (_page, orderBy) => orderBy === 'rowid');
	assert.deepStrictEqual(await readTable(t.get), upTo(250));
	t = endpoint(700, (page, orderBy) => orderBy === 'rowid' && page === 3);
	assert.deepStrictEqual(await readTable(t.get), upTo(700));
	// a request that keeps failing is an error, never a short list
	await assert.rejects(readTable(endpoint(700, page => page === 3).get), /refused/);

	// forEachLimited: everything once, never more than the limit at a time
	const done = [];
	let running = 0, most = 0;
	await forEachLimited(upTo(20), 4, async i => { most = Math.max(most, ++running); await new Promise(r => setTimeout(r, i % 4)); running--; done.push(i); });
	assert.deepStrictEqual(done.sort((a, b) => a - b), upTo(20));
	assert.strictEqual(most, 4);
	await forEachLimited([], 4, async () => assert.fail());
	let started = 0;
	await assert.rejects(forEachLimited(upTo(50), 2, async i => { started++; if (i === 1) throw new Error('stop'); await new Promise(r => setTimeout(r, 1)); }), /stop/);
	assert(started < 10, 'no more are started after a failure');

	console.log('paging tests passed');
})().catch(e => { console.error(e); process.exit(1); });
