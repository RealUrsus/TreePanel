const assert = require('assert');
const S = require('../.test-build/searches.js');
const eq = assert.deepStrictEqual;
const A = 'a'.repeat(32), B = 'b'.repeat(32), C = 'c'.repeat(32);
const search = (id, more) => ({ id, alias: '', query: 'q' + id[0], queryMode: 'all', type: 'note', ...more });
const data = (...searches) => ({ format: 1, searches });
const ids = d => d.searches.map(s => s.id[0]).join('');

// a note body and back; unknown fields are kept
const full = { format: 1, later: { x: 1 }, searches: [search(A, { alias: 'Braces } {', query: 'tag:"a}b"', color: 'red' }), search(B)] };
eq(S.parseSearches(S.searchesBody(full)), full);
eq(S.parseSearches(S.searchesBody(S.emptySearches())), S.emptySearches());
eq(ids(S.parseSearches(S.searchesBody(data(search(A), search(A), search(B))))), 'ab');

// anything else can't be read, so it is never written over
for (const body of [undefined, '', 'text', '{', '{"format":2,"searches":[]}', '{"format":1}', JSON.stringify(data(search('short'))), JSON.stringify(data(search(A, { query: ' ' }))), JSON.stringify(data(search(A, { queryMode: 'none' }))), JSON.stringify(data(search(A, { type: 'x' }))), JSON.stringify(data(null))]) {
	assert.strictEqual(S.parseSearches(body), null, String(body));
}

// from the dialog
eq(S.toSearch(A, { alias: ' Work ', query: ' foo ', queryMode: 'any', type: 'both', other: 1 }), { id: A, alias: 'Work', query: 'foo', queryMode: 'any', type: 'both' });
eq(S.toSearch(A, { alias: 'foo', query: 'foo', queryMode: 'all', type: 'note' }).alias, '');
for (const raw of [null, {}, { query: '', queryMode: 'all', type: 'note' }, { query: 'x', queryMode: 'x', type: 'note' }, { query: 'x', queryMode: 'all' }]) assert.strictEqual(S.toSearch(A, raw), null);

// changes
const three = data(search(A), search(B, { color: 'red' }), search(C));
eq(ids(S.putSearch(data(search(A)), search(B))), 'ab');
const changed = S.putSearch(three, search(B, { query: 'new' }));
eq([ids(changed), changed.searches[1].query, changed.searches[1].color], ['abc', 'new', 'red']);
eq(S.renameSearch(three, B, ' Name ').searches[1], search(B, { alias: 'Name', color: 'red' }));
eq(S.renameSearch(three, 'x', 'Name'), three);
eq([S.moveSearch(three, C, A), S.moveSearch(three, A, null), S.moveSearch(three, A, C), S.moveSearch(three, B, B), S.moveSearch(three, 'x', A)].map(ids), ['cab', 'bca', 'bac', 'abc', 'abc']);
eq(ids(S.removeSearch(three, B)), 'ac');

// conflict copies
const mine = data(search(A, { alias: 'mine' }), search(B)), theirs = data(search(C), search(A, { alias: 'theirs' }));
eq([S.mergeSearches(mine, theirs, false), S.mergeSearches(mine, theirs, true)].map(d => [ids(d), d.searches[0].alias]), [['abc', 'mine'], ['abc', 'theirs']]);

assert(S.sameSearches(null, null) && S.sameSearches(three, JSON.parse(JSON.stringify(three))) && !S.sameSearches(three, null) && !S.sameSearches(three, mine));
console.log('searches tests passed');
