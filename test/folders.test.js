const assert = require('assert');
const { withDescendants, isInside } = require('../.test-build/folders.js');

const list = [['a', ''], ['b', 'a'], ['c', 'b'], ['d', 'a'], ['e', ''], ['x', 'y'], ['y', 'x']].map(([id, parent_id]) => ({ id, parent_id }));
const map = new Map(list.map(f => [f.id, f]));

assert.deepStrictEqual(withDescendants(list, ['a']), ['a', 'b', 'd', 'c'], 'parents first');
assert.deepStrictEqual(withDescendants(map.values(), ['b', 'e']), ['b', 'e', 'c'], 'several');
assert.deepStrictEqual(withDescendants(list, []), []);
assert.deepStrictEqual(withDescendants(list, ['x']), ['x', 'y'], 'a loop ends');

assert(isInside(map, 'c', new Set(['a'])) && isInside(map, 'a', new Set(['a'])));
assert(!isInside(map, 'a', new Set(['b'])) && !isInside(map, '', new Set(['a'])) && !isInside(map, 'gone', new Set(['a'])));
assert(!isInside(map, 'x', new Set(['a'])), 'a loop ends');

console.log('folders tests passed');
