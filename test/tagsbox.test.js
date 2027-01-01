const assert = require('assert');
const { choices } = require('../src/panel/tagsbox.js');

const answer = { tags: [{ id: '1', title: 'zoo' }, { id: '2', title: 'Blue' }, { id: '3', title: 'apple' }, { id: '4', title: 'tag10' }, { id: '5', title: 'tag9' }], counts: { 1: 2, 2: 1 }, notes: 2 };
const titles = list => list.map(s => (s.divider ? '|' : '') + (s.create ? `+${s.create}` : s.item.title)).join(' ');

let m = choices(answer);
assert.strictEqual(titles(m.shown('')), 'Blue zoo |apple tag9 tag10', "the notes' tags first, then the rest");
assert.strictEqual(titles(m.shown('TAG')), '+TAG tag9 tag10', 'no divider without tags above it');
assert.strictEqual(titles(m.shown('blue')), 'Blue', 'an existing name can not be created');
assert.deepStrictEqual(m.summary(), { total: 5, ticked: 1, some: 1 });
assert.deepStrictEqual(m.changes(), { add: [], remove: [] }, 'nothing touched');

const blue = m.find('BLUE');
const states = [0, 1, 2].map(() => { m.toggle(blue); return blue.state; });
assert.deepStrictEqual(states, ['all', 'none', 'some'], 'half-ticked comes back');
m.toggle(blue);
m.toggle(m.find('zoo'));
m.toggle(m.find('apple'));
m.create('New');
m.create('new');
assert.strictEqual(titles(m.shown('ne')), '+ne New');
assert.deepStrictEqual(m.changes(), { add: [{ id: '2' }, { id: '3' }, { title: 'New' }], remove: ['1'] });
m.toggle(m.find('new'));
assert.deepStrictEqual(m.changes().add, [{ id: '2' }, { id: '3' }], 'an unticked new tag is not made');

m = choices({ tags: [], counts: {}, notes: 1 });
assert.deepStrictEqual(m.shown(''), []);

console.log('tagsbox tests passed');
