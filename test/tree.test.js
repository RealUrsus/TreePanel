const assert = require('assert');
const { archivedIds, splitArchive, visibleNotes, buildTree, notesInOrder, filterTree, filterNotes, ancestorIds, normalizeDrag, canDrop, markdownLinks, recentNotes, tagList, filterTags, combineTags } = require('../src/panel/tree.js');

const folders = [
	{ id: 'b', title: 'Work', parent_id: '' },
	{ id: 'a', title: 'Archive', parent_id: '' },
	{ id: 'c', title: 'Projects', parent_id: 'b' },
	{ id: 'd', title: 'Alpha', parent_id: 'c' },
];
const notes = [
	{ id: 'n1', title: 'note 10', parent_id: 'b' },
	{ id: 'n2', title: 'note 2', parent_id: 'b' },
	{ id: 'n3', title: 'Roadmap', parent_id: 'd' },
	{ id: 'n4', title: 'Old stuff', parent_id: 'a' },
	{ id: 'n5', title: 'Orphan', parent_id: 'missing' },
];

const t = buildTree(folders, notes);
assert.deepStrictEqual(t.roots.map(r => r.folder.title), ['Archive', 'Work'], 'roots sorted');
const work = t.roots[1];
assert.deepStrictEqual(work.notes.map(n => n.title), ['note 2', 'note 10'], 'numeric-aware sort');
assert.strictEqual(work.folders[0].folders[0].notes[0].title, 'Roadmap', 'nesting');
assert.deepStrictEqual(t.rootNotes.map(n => n.title), ['Orphan'], 'orphans at root');

assert.strictEqual(filterTree(t, '  '), t, 'empty query returns same tree');
const f = filterTree(t, 'road');
assert.deepStrictEqual(f.roots.map(r => r.folder.title), ['Work']);
assert.strictEqual(f.roots[0].notes.length, 0, 'non-matching sibling notes hidden');
assert.strictEqual(f.roots[0].folders[0].folders[0].notes[0].title, 'Roadmap');
const g = filterTree(t, 'projects');
assert.strictEqual(g.roots[0].folders[0].folders[0].notes.length, 1, 'folder-name match keeps contents');
assert.strictEqual(filterTree(t, 'zzz').roots.length, 0);

// filterNotes: the search results the filter text keeps, the same notes as filterTree
const kept = q => filterNotes(notes, folders, q).map(n => n.id);
assert.strictEqual(filterNotes(notes, folders, '  '), notes, 'empty filter keeps all');
assert.deepStrictEqual(kept('ROAD'), ['n3'], 'by note title, any case');
assert.deepStrictEqual(kept('alpha'), ['n3'], 'by notebook name');
assert.deepStrictEqual(kept('work'), ['n1', 'n2', 'n3'], 'by a notebook further up');
assert.deepStrictEqual(kept('orphan'), ['n5'], 'note without a known notebook: by its title');
assert.deepStrictEqual(kept('zzz'), []);
assert.deepStrictEqual(filterNotes([notes[2], notes[0]], folders, 'work').map(n => n.id), ['n3', 'n1'], 'order kept');
assert.deepStrictEqual(filterNotes([{ id: 'x', title: 'x', parent_id: 'p' }], [{ id: 'p', title: 'P', parent_id: 'q' }, { id: 'q', title: 'Q', parent_id: 'p' }], 'zzz'), [], 'loop of parents ends');
for (const q of ['note', 'work', 'projects', 'o', 'a']) {
	const ft = filterTree(t, q);
	const ids = ft.rootNotes.map(n => n.id);
	(function walk(nodes) { nodes.forEach(x => { ids.push(...x.notes.map(n => n.id)); walk(x.folders); }); })(ft.roots);
	assert.deepStrictEqual(kept(q).sort(), ids.sort(), `same notes as the filtered tree: ${q}`);
}

const byId = new Map(notes.map(n => [n.id, n]));
assert.deepStrictEqual(ancestorIds(t, 'n3', byId), ['d', 'c', 'b'], 'ancestors nearest first');
assert.deepStrictEqual(ancestorIds(t, 'n5', byId), []);

// sort modes
const dated = [
	{ id: 'a', title: 'B note', parent_id: 'b', user_updated_time: 300, user_created_time: 1 },
	{ id: 'b', title: 'A note', parent_id: 'b', user_updated_time: 100, user_created_time: 3 },
	{ id: 'c', title: 'C note', parent_id: 'b', user_updated_time: 200, user_created_time: 2 },
];
const titles = (sort) => buildTree(folders, dated, sort).roots.find(r => r.folder.id === 'b').notes.map(n => n.title);
assert.deepStrictEqual(titles({ field: 'name', desc: false }), ['A note', 'B note', 'C note']);
assert.deepStrictEqual(titles({ field: 'name', desc: true }), ['C note', 'B note', 'A note']);
assert.deepStrictEqual(titles({ field: 'updated', desc: true }), ['B note', 'C note', 'A note']);
assert.deepStrictEqual(titles({ field: 'updated', desc: false }), ['A note', 'C note', 'B note']);
assert.deepStrictEqual(titles({ field: 'created', desc: true }), ['A note', 'C note', 'B note']);
assert.deepStrictEqual(buildTree(folders, dated, { field: 'name', desc: true }).roots.map(r => r.folder.title), ['Archive', 'Work'], 'the note sort leaves notebooks alone');
assert.deepStrictEqual(buildTree(folders, dated, { field: 'updated', desc: true }).roots.map(r => r.folder.title), ['Archive', 'Work'], 'folders stay by name in date modes');

// notebook sorts
{
	const fs = [
		{ id: 'w', title: 'Work', parent_id: '' },
		{ id: 'h', title: 'Home', parent_id: '' },
		{ id: 'e', title: 'Empty', parent_id: '' },
		{ id: 'a', title: 'Attic', parent_id: '' },
		{ id: 'p', title: 'Projects', parent_id: 'w' },
		{ id: 'c', title: 'Clients', parent_id: 'w' },
		{ id: 'x', title: 'Zed empty', parent_id: '' },
	];
	const ns = [
		{ id: 'n1', title: 'n1', parent_id: 'h', user_updated_time: 50 },
		{ id: 'n2', title: 'n2', parent_id: 'p', user_updated_time: 90 }, // deep: lifts Work
		{ id: 'n3', title: 'n3', parent_id: 'w', user_updated_time: 10 },
		{ id: 'n4', title: 'n4', parent_id: 'c', user_updated_time: 20 },
		{ id: 'n5', title: 'n5', parent_id: 'a', user_updated_time: 50 }, // ties with Home: by title
		{ id: 'n6', title: 'n6', parent_id: 'missing', user_updated_time: 999 }, // orphan: no notebook
	];
	const roots = (sort, extra) => buildTree(fs, ns, sort, extra).roots.map(r => r.folder.id);
	assert.deepStrictEqual(roots({ folders: 'name-asc' }), ['a', 'e', 'h', 'w', 'x'], 'title A to Z');
	assert.deepStrictEqual(roots(undefined), ['a', 'e', 'h', 'w', 'x'], 'A to Z by default');
	assert.deepStrictEqual(roots({ folders: 'name-desc' }), ['x', 'w', 'h', 'e', 'a'], 'title Z to A');
	assert.deepStrictEqual(roots({ folders: 'active-desc' }), ['w', 'a', 'h', 'e', 'x'], 'recently active: sub-notebooks count, ties and empty ones by title');
	const work = buildTree(fs, ns, { folders: 'active-desc' }).nodes.get('w');
	assert.deepStrictEqual(work.folders.map(n => n.folder.id), ['p', 'c'], 'sub-notebooks sorted too');
	assert.deepStrictEqual(work.notes.map(n => n.id), ['n3'], 'notes keep their own sort');
	// A completed to-do hidden from the tree still counts as activity.
	const hidden = ns.concat([{ id: 'n7', title: 'n7', parent_id: 'x', user_updated_time: 500, is_todo: 1, todo_completed: 1 }]);
	assert.deepStrictEqual(buildTree(fs, ns, { folders: 'active-desc' }, hidden).roots.map(r => r.folder.id), ['x', 'w', 'a', 'h', 'e'], 'activity from all notes');
	assert.deepStrictEqual(buildTree(fs, ns, { folders: 'active-desc', field: 'name', desc: true }).nodes.get('h').notes.map(n => n.id), ['n1']);
	// Parent cycles don't loop: cut once, shown at the top level.
	const cy = buildTree([{ id: 'x', title: 'x', parent_id: 'y' }, { id: 'y', title: 'y', parent_id: 'x' }], [{ id: 'q', title: 'q', parent_id: 'x', user_updated_time: 1 }], { folders: 'active-desc' });
	assert.deepStrictEqual(cy.roots.map(r => r.folder.id), ['x'], 'cycle safe');
	assert.deepStrictEqual(cy.roots[0].folders.map(r => r.folder.id), ['y']);
}

// cycle safety
const cyc = buildTree([{ id: 'x', title: 'x', parent_id: 'y' }, { id: 'y', title: 'y', parent_id: 'x' }], [{ id: 'q', title: 'q', parent_id: 'x' }]);
assert.deepStrictEqual(ancestorIds(cyc, 'q', new Map([['q', { id: 'q', parent_id: 'x' }]])).length, 2);

// drag and drop
const N = items => normalizeDrag(t, items, notes);
assert.deepStrictEqual(N([{ kind: 'note', id: 'n3' }]), [{ kind: 'note', id: 'n3', parent: 'd' }], 'item gets its parent');
assert.deepStrictEqual(N([{ kind: 'note', id: 'n3' }, { kind: 'note', id: 'n3' }, { kind: 'note', id: 'nope' }, { kind: 'x', id: 'a' }, null]).length, 1, 'duplicates and unknown items dropped');
assert.deepStrictEqual(N([{ kind: 'note', id: 'n3' }, { kind: 'folder', id: 'c' }, { kind: 'folder', id: 'd' }, { kind: 'note', id: 'n1' }]).map(i => i.id), ['c', 'n1'], 'items inside a dragged notebook move with it');
assert.deepStrictEqual(N([{ kind: 'folder', id: 'b' }]), [{ kind: 'folder', id: 'b', parent: '' }]);

assert.strictEqual(canDrop(t, N([{ kind: 'note', id: 'n3' }]), 'a'), true, 'note into another notebook');
assert.strictEqual(canDrop(t, N([{ kind: 'note', id: 'n3' }]), 'd'), false, 'note already there');
assert.strictEqual(canDrop(t, N([{ kind: 'note', id: 'n3' }]), ''), false, 'notes need a notebook');
assert.strictEqual(canDrop(t, N([{ kind: 'note', id: 'n3' }]), 'missing'), false, 'unknown target');
assert.strictEqual(canDrop(t, N([{ kind: 'folder', id: 'c' }]), 'a'), true, 'notebook into another');
assert.strictEqual(canDrop(t, N([{ kind: 'folder', id: 'c' }]), ''), true, 'notebook to top level');
assert.strictEqual(canDrop(t, N([{ kind: 'folder', id: 'b' }]), ''), false, 'already top level');
assert.strictEqual(canDrop(t, N([{ kind: 'folder', id: 'c' }]), 'c'), false, 'not into itself');
assert.strictEqual(canDrop(t, N([{ kind: 'folder', id: 'b' }]), 'd'), false, 'not below itself');
assert.strictEqual(canDrop(t, N([{ kind: 'folder', id: 'c' }]), 'b'), false, 'already in parent');
assert.strictEqual(canDrop(t, N([{ kind: 'note', id: 'n1' }, { kind: 'note', id: 'n3' }]), 'b'), true, 'one of several moves');
assert.strictEqual(canDrop(t, N([{ kind: 'note', id: 'n1' }, { kind: 'folder', id: 'c' }]), 'a'), true, 'mixed');
assert.strictEqual(canDrop(t, N([{ kind: 'note', id: 'n1' }, { kind: 'folder', id: 'c' }]), ''), false, 'mixed with a note: no top level');
assert.strictEqual(canDrop(t, N([{ kind: 'folder', id: 'a' }, { kind: 'folder', id: 'c' }]), 'd'), false, 'one invalid item blocks the drop');
assert.strictEqual(canDrop(t, [], 'a'), false, 'nothing to drop');
assert.strictEqual(canDrop(cyc, normalizeDrag(cyc, [{ kind: 'folder', id: 'x' }], []), 'y'), false, 'cycle safe');

// markdown links
assert.strictEqual(markdownLinks([{ id: 'n1', title: 'Plan [v2]' }]), '[Plan \\[v2\\]](:/n1)', 'brackets escaped');
assert.strictEqual(markdownLinks([{ id: 'a', title: '' }, undefined, { id: 'b', title: 'B' }]), '[Untitled](:/a)\n[B](:/b)', 'one per line, unknown skipped');
assert.strictEqual(markdownLinks([]), '');

// recent notes
const ids = list => list.map(n => n.id);
assert.deepStrictEqual(ids(recentNotes(dated, -1)), ['a', 'c', 'b'], 'all, newest first');
assert.deepStrictEqual(ids(recentNotes(dated, 2)), ['a', 'c'], 'cut to the limit');
assert.deepStrictEqual(recentNotes(dated, 0), [], 'zero: none');
assert.deepStrictEqual(ids(recentNotes(dated, 25)), ['a', 'c', 'b'], 'limit above the count');
assert.deepStrictEqual(ids(dated), ['a', 'b', 'c'], 'input left unsorted');
assert.deepStrictEqual(ids(recentNotes([{ id: 'y', title: 'B', user_updated_time: 5 }, { id: 'x', title: 'A', user_updated_time: 5 }, { id: 'z', title: 'C' }], -1)), ['x', 'y', 'z'], 'ties by title, no date last');
// The bounded selection gives the same notes in the same order as sorting all
// of them, ties (same time and title) included.
{
	const many = [];
	for (let i = 0; i < 500; i++) many.push({ id: 'm' + i, title: 'T' + (i % 7), user_updated_time: (i * 7919) % 40 });
	const full = ids(recentNotes(many, -1));
	for (const k of [1, 10, 25, 100, 499]) assert.deepStrictEqual(ids(recentNotes(many, k)), full.slice(0, k), 'top ' + k);
}

// to-do options
const todos = [
	{ id: 't1', title: 'B open', parent_id: 'b', is_todo: 1, todo_completed: 0, user_updated_time: 1 },
	{ id: 't2', title: 'A done', parent_id: 'b', is_todo: 1, todo_completed: 5, user_updated_time: 3 },
	{ id: 't3', title: 'A note', parent_id: 'b', is_todo: 0, todo_completed: 0, user_updated_time: 2 },
	{ id: 't4', title: 'C open', parent_id: 'b', is_todo: 1, todo_completed: 0, user_updated_time: 4 },
];
const inB = (list, sort) => buildTree(folders, list, sort).roots.find(r => r.folder.id === 'b').notes.map(n => n.id);
assert.deepStrictEqual(inB(todos, { field: 'name' }), ['t2', 't3', 't1', 't4'], 'mixed by default');
assert.deepStrictEqual(inB(todos, { field: 'name', todosOnTop: true }), ['t1', 't4', 't2', 't3'], 'open to-dos first, then the rest by title');
assert.deepStrictEqual(inB(todos, { field: 'updated', desc: true, todosOnTop: true }), ['t4', 't1', 't2', 't3'], 'on top keeps the date order');
assert.strictEqual(visibleNotes(todos, true), todos, 'all shown: same list');
assert.deepStrictEqual(ids(visibleNotes(todos, false)), ['t1', 't3', 't4'], 'completed to-dos hidden');
assert.deepStrictEqual(visibleNotes(null, false), []);

// Tags view
{
	const ns = [
		{ id: 'n1', title: 'b note', parent_id: 'f', user_updated_time: 3 },
		{ id: 'n2', title: 'a note', parent_id: 'f', user_updated_time: 1 },
		{ id: 'n3', title: 'c done', parent_id: 'f', is_todo: 1, todo_completed: 9, user_updated_time: 2 },
	];
	const byId = list => new Map(list.map(n => [n.id, n]));
	const tags = [
		{ id: 't1', title: 'work', notes: ['n1', 'n2', 'n3', 'gone', 'n1'] }, // unknown id and a repeat
		{ id: 't2', title: 'Alpha', notes: ['n1'] },
		{ id: 't3', title: 'empty', notes: [] },
		{ id: 't4', title: 'done only', notes: ['n3'] },
		{ id: 't5', title: 'Ölberg', notes: ['n2'] },
	];
	const titlesOf = list => list.map(e => e.tag.title);
	const all = tagList(tags, byId(ns), { field: 'name' }, true);
	assert.deepStrictEqual(titlesOf(all), ['Alpha', 'done only', 'empty', 'Ölberg', 'work'], 'by title, any case, locale collation');
	assert.deepStrictEqual(all.find(e => e.tag.id === 't1').notes.map(n => n.id), ['n2', 'n1', 'n3'], 'notes in the note sort, unknown and repeated ids dropped');
	assert.deepStrictEqual(tagList(tags, byId(ns), { field: 'updated', desc: true }, true).find(e => e.tag.id === 't1').notes.map(n => n.id), ['n1', 'n3', 'n2'], 'date sort');
	// Completed to-dos hidden: the tag holding only one becomes empty.
	const shown = byId(visibleNotes(ns, false));
	assert.deepStrictEqual(titlesOf(tagList(tags, shown, { field: 'name' }, false)), ['Alpha', 'Ölberg', 'work'], 'empty tags hidden');
	assert.deepStrictEqual(titlesOf(tagList(tags, shown, { field: 'name' }, true)), ['Alpha', 'done only', 'empty', 'Ölberg', 'work'], 'empty tags shown');
	// Filter: tag names only.
	assert.deepStrictEqual(titlesOf(filterTags(all, 'O')), ['done only', 'work'], 'matches tag titles, any case');
	assert.deepStrictEqual(titlesOf(filterTags(all, 'note')), [], 'note titles do not match');
	assert.strictEqual(filterTags(all, '  '), all, 'empty query: the same list');
	// Combined search.
	const and = combineTags(all, ['t1', 't2'], 'and');
	assert.deepStrictEqual(and.groups.length, 1, 'AND: one group');
	assert.deepStrictEqual(and.groups[0].tags.map(t => t.id), ['t1', 't2'], 'AND: named after the chosen tags');
	assert.deepStrictEqual(and.groups[0].notes.map(n => n.id), ['n1'], 'AND: notes with all the tags');
	assert.strictEqual(and.count, 1);
	const or = combineTags(all, ['t2', 't5', 'missing', 't2'], 'or');
	assert.deepStrictEqual(or.groups.map(g => g.tags[0].id), ['t2', 't5'], 'OR: one group per tag, in the order chosen');
	assert.deepStrictEqual(or.groups.map(g => g.notes.map(n => n.id)), [['n1'], ['n2']]);
	assert.strictEqual(or.count, 2, 'OR: distinct notes');
	const overlap = combineTags(all, ['t1', 't2'], 'or');
	assert.strictEqual(overlap.count, 3, 'a note under two tags counts once');
	assert.deepStrictEqual(combineTags(all, ['t1', 't3'], 'and').groups[0].notes, [], 'AND with an empty tag: nothing');
	assert.deepStrictEqual(combineTags(all, [], 'and'), { tags: [], groups: [], count: 0 });
}

// Equal titles keep one order (by id), whatever order the lists come in.
{
	const fs = [{ id: 'f2', title: 'Same', parent_id: '' }, { id: 'f1', title: 'same', parent_id: '' }];
	const ns = [{ id: 'm2', title: 'Untitled', parent_id: '' }, { id: 'm1', title: 'Untitled', parent_id: '' }];
	for (const [a, b] of [[fs, ns], [fs.slice().reverse(), ns.slice().reverse()]]) {
		const tt = buildTree(a, b);
		assert.deepStrictEqual(tt.roots.map(r => r.folder.id), ['f1', 'f2'], 'equal notebook titles by id');
		assert.deepStrictEqual(tt.rootNotes.map(n => n.id), ['m1', 'm2'], 'equal note titles by id');
	}
}

// Parent cycles (moves on two devices) and a notebook that is its own parent:
// shown at the top level with their contents, not lost.
{
	const fs = [
		{ id: 's', title: 'Self', parent_id: 's' },
		{ id: 'x', title: 'X', parent_id: 'y' },
		{ id: 'y', title: 'Y', parent_id: 'x' },
		{ id: 'z', title: 'Z', parent_id: 'y' },
		{ id: 'r', title: 'Root', parent_id: '' },
	];
	const ns = [{ id: 'q1', title: 'in self', parent_id: 's' }, { id: 'q2', title: 'in z', parent_id: 'z' }];
	const tt = buildTree(fs, ns, { folders: 'active-desc' });
	const all = [];
	const walk = n => { all.push(n.folder.id); n.folders.forEach(walk); };
	tt.roots.forEach(walk);
	assert.deepStrictEqual(all.slice().sort(), ['r', 's', 'x', 'y', 'z'], 'every notebook shown once');
	assert.ok(tt.roots.some(r => r.folder.id === 's'), 'own parent: at the top level');
	assert.strictEqual(tt.nodes.get('s').folders.length, 0, 'no longer its own child');
	assert.strictEqual(tt.nodes.get('s').notes[0].id, 'q1', 'its notes stay');
	assert.strictEqual(tt.roots.filter(r => r.folder.id === 'x' || r.folder.id === 'y').length, 1, 'a cycle is cut once');
}

// ---- Archive: splitting the tree
{
	const F = (id, parent_id = '') => ({ id, title: id, parent_id });
	const fs = [F('book'), F('s1', 'book'), F('s2', 'book'), F('s3', 'book'), F('deep', 's1'), F('work')];
	const N = (id, parent_id, t = 0) => ({ id, title: id, parent_id, user_updated_time: t });
	const ns = [N('nb', 'book', 1), N('n1', 's1', 9), N('n2', 's2', 2), N('nd', 'deep', 3), N('nw', 'work', 5), N('lost', 'nowhere')];
	const draw = (t, paths) => {
		const row = n => (paths.has(n.folder.id) ? '~' : '') + n.folder.id + '(' + n.folders.map(row).concat(n.notes.map(x => x.id)).join(' ') + ')';
		return t.roots.map(row).concat(t.rootNotes.map(x => x.id)).join(' ');
	};
	const split = (values, sort) => {
		const s = splitArchive(fs, ns, ns, archivedIds(fs, values));
		return ['main', 'archive'].map(k => draw(buildTree(s[k].folders, s[k].notes, sort, s[k].activity), s[k].paths));
	};
	assert.deepStrictEqual(split({}), ['book(s1(deep(nd) n1) s2(n2) s3() nb) work(nw) lost', '']);
	// one sub-notebook: the book is the path in the Archive, with none of its own notes
	assert.deepStrictEqual(split({ s1: true }), ['book(s2(n2) s3() nb) work(nw) lost', '~book(s1(deep(nd) n1))']);
	// the whole book
	assert.deepStrictEqual(split({ book: true }), ['work(nw) lost', 'book(s1(deep(nd) n1) s2(n2) s3() nb)']);
	// one recovered out of it: the book is the path in the main tree, its notes stay
	assert.deepStrictEqual(split({ book: true, s2: false }), ['~book(s2(n2)) work(nw) lost', 'book(s1(deep(nd) n1) s3() nb)']);
	assert.deepStrictEqual(split({ book: true, deep: false }), ['~book(~s1(deep(nd))) work(nw) lost', 'book(s1(n1) s2(n2) s3() nb)']);
	// Recently active counts only what is shown on that side
	const active = { field: 'name', folders: 'active-desc' };
	assert.strictEqual(split({}, active)[0].indexOf('book'), 0);
	assert.strictEqual(split({ s1: true }, active)[0].indexOf('work'), 0);
	// ids Joplin doesn't have, and parent cycles, are harmless
	assert.strictEqual(archivedIds(fs, { gone: true }).size, 0);
	assert.deepStrictEqual(Array.from(archivedIds([F('x', 'y'), F('y', 'x')], { y: true })).sort(), ['x', 'y']);
	assert.strictEqual(archivedIds([F('x', 'y'), F('y', 'x')], {}).size, 0);
}

// notesInOrder: every note once, as shown; building from it gives the same tree
{
	const many = Array.from({ length: 60 }, (_x, i) => ({ id: 'm' + i, title: 'Note ' + (i * 7) % 10, parent_id: ['a', 'b', 'gone'][i % 3], user_updated_time: (i * 13) % 20, is_todo: i % 4 ? 0 : 1, todo_completed: i % 8 ? 0 : 1 }));
	const nested = [{ id: 'a', title: 'A', parent_id: '' }, { id: 'b', title: 'B', parent_id: 'a' }];
	for (const sort of [{ field: 'name' }, { field: 'name', desc: true, todosOnTop: true }, { field: 'updated', desc: true, folders: 'active-desc' }]) {
		const built = buildTree(nested, many, sort);
		const ordered = notesInOrder(built);
		assert.deepStrictEqual(ordered.map(n => n.id).sort(), many.map(n => n.id).sort());
		assert.deepStrictEqual(ordered.slice(0, 20), built.nodes.get('a').notes);
		assert.deepStrictEqual(ordered.slice(40), built.rootNotes);
		assert.deepStrictEqual(buildTree(nested, ordered, sort), built);
	}
}

console.log('all tree tests passed');
