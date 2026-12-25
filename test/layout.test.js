const assert = require('assert');
const { treeFirstChildren, isTreeFirst, findItem } = require('../.test-build/layout.js');
const P = 'plugin-view-x-treePanel';
const keys = items => items.map(i => i.children ? keys(i.children) : i.key);
const base = () => ({ key: 'root', children: [
	{ key: 'sideBar', width: 250, visible: true },
	{ key: 'noteList', width: 250, visible: true },
	{ key: 'editor', flexible: true, visible: true },
	{ key: 'chatPanel', width: 340, visible: false },
	{ key: P, visible: false, context: { pluginId: 'x' } },
] });

const layout = base();
let children = treeFirstChildren(layout, P);
assert.deepStrictEqual(layout, base(), 'input not changed');
assert.deepStrictEqual(keys(children), [P, 'sideBar', 'noteList', 'editor', 'chatPanel']);
assert.deepStrictEqual(children[0], { key: P, visible: true, width: 300, context: { pluginId: 'x' } });
assert.deepStrictEqual(children.map(c => c.visible), [true, false, false, true, false]);
assert.strictEqual(isTreeFirst(layout, P), false);
assert.strictEqual(isTreeFirst({ key: 'root', children }, P), true);
assert.deepStrictEqual(treeFirstChildren({ key: 'root', children }, P), children, 'running it again changes nothing');

// Stacked columns: the panel leaves its container, a stacked note list is hidden.
const stacked = { key: 'root', children: [
	{ key: 'c1', width: 220, children: [{ key: 'sideBar', height: 300 }, { key: P, height: 200 }] },
	{ key: 'c2', width: 260, children: [{ key: 'noteList', height: 300 }, { key: 'other' }] },
	{ key: 'editor' },
] };
children = treeFirstChildren(stacked, P);
assert.deepStrictEqual(keys(children), [P, 'sideBar', ['noteList', 'other'], 'editor']);
assert.strictEqual(children[0].height, undefined);
assert.strictEqual(children[1].width, 220, 'the item left alone takes the column width');
assert.strictEqual(children[1].height, undefined);
assert.strictEqual(findItem({ key: 'root', children }, 'noteList').visible, false);
assert.strictEqual(findItem({ key: 'root', children }, 'other').visible, undefined);

// Layouts we don't understand are left alone.
for (const bad of [null, undefined, {}, { key: 'root' }, { key: 'root', children: [{ key: 'editor' }] }, { key: 'root', children: [{ key: P }] }]) {
	assert.strictEqual(treeFirstChildren(bad, P), null);
	if (!bad || !bad.children || bad.children[0].key !== P) assert.strictEqual(isTreeFirst(bad, P), false);
}
console.log('layout tests passed');
