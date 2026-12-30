// Pure tree logic, shared by the panel and the tests. No DOM access here.
(function(root) {
	const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
	// Equal titles ("Untitled", or "Work" and "work") are ordered by id, so
	// they keep their places whatever order the lists come in.
	const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
	const byTitle = (a, b) => collator.compare(a.title || '', b.title || '') || byId(a, b);

	// sort = { field: 'name' | 'updated' | 'created', desc: boolean, todosOnTop: boolean,
	//         folders: 'name-asc' | 'name-desc' | 'active-desc' }.
	// `field`/`desc` order the notes, `folders` the notebooks (their own sort).
	function comparators(sort, activity) {
		const field = (sort && sort.field) || 'name';
		const desc = !!(sort && sort.desc);
		const sign = desc ? -1 : 1;
		const timeKey = field === 'created' ? 'user_created_time' : 'user_updated_time';
		const baseCmp = field === 'name'
			? (a, b) => sign * byTitle(a, b)
			: (a, b) => sign * ((a[timeKey] || 0) - (b[timeKey] || 0)) || byTitle(a, b);
		// "Uncompleted to-dos on top", as in Joplin's note list: open to-dos
		// first (in the chosen order), then notes and completed to-dos together.
		const open = n => (n.is_todo && !n.todo_completed ? 0 : 1);
		const noteCmp = sort && sort.todosOnTop ? (a, b) => open(a) - open(b) || baseCmp(a, b) : baseCmp;
		const folderMode = (sort && sort.folders) || 'name-asc';
		let folderCmp = byTitle;
		if (folderMode === 'name-desc') folderCmp = (a, b) => -byTitle(a, b);
		else if (folderMode === 'active-desc' && activity) {
			// Newest note activity first; notebooks without notes last, by title.
			folderCmp = (a, b) => (activity.get(b.id) || 0) - (activity.get(a.id) || 0) || byTitle(a, b);
		}
		return { noteCmp, folderCmp };
	}

	// "Recently active": per notebook, the newest user_updated_time of any note
	// inside it, sub-notebooks included (Joplin's last_note_user_updated_time).
	// Notebooks with no notes are left out (0).
	function folderActivity(nodes, roots, notes) {
		const out = new Map();
		for (const n of notes) {
			const t = n.user_updated_time || 0;
			if (t > (out.get(n.parent_id) || 0)) out.set(n.parent_id, t);
		}
		const up = node => {
			let t = out.get(node.folder.id) || 0;
			for (const ch of node.folders) t = Math.max(t, up(ch));
			if (t) out.set(node.folder.id, t);
			return t;
		};
		roots.forEach(up); // buildTree has cut parent cycles: no loop
		for (const id of Array.from(out.keys())) if (!nodes.has(id)) out.delete(id);
		return out;
	}

	// Builds { roots: [folderNode], rootNotes: [] } where
	// folderNode = { folder, folders: [folderNode], notes: [note] }.
	// Folders sort before notes. `activityNotes`: the notes that count for
	// "Recently active" (all live notes, also completed to-dos that are hidden);
	// `notes` when left out.
	function buildTree(folders, notes, sort, activityNotes) {
		const nodes = new Map();
		for (const f of folders) nodes.set(f.id, { folder: f, folders: [], notes: [] });

		const roots = [];
		for (const node of nodes.values()) {
			const parent = node.folder.parent_id && nodes.get(node.folder.parent_id);
			(parent ? parent.folders : roots).push(node);
		}
		// Notebooks in a parent cycle (moves on two devices) or their own
		// parent have no root: they and everything in them would be missing.
		// Each such group has one cycle (a notebook has one parent): cut it at
		// one notebook, shown at the top level.
		const reached = new Set();
		const mark = node => {
			if (reached.has(node.folder.id)) return;
			reached.add(node.folder.id);
			node.folders.forEach(mark);
		};
		roots.forEach(mark);
		for (const node of nodes.values()) {
			if (reached.has(node.folder.id)) continue;
			const seen = new Set();
			let n = node;
			while (!seen.has(n.folder.id)) { seen.add(n.folder.id); n = nodes.get(n.folder.parent_id); }
			const parent = nodes.get(n.folder.parent_id);
			parent.folders.splice(parent.folders.indexOf(n), 1);
			roots.push(n);
			mark(n);
		}

		const orphanNotes = [];
		for (const n of notes) {
			const parent = nodes.get(n.parent_id);
			(parent ? parent.notes : orphanNotes).push(n);
		}

		const activity = sort && sort.folders === 'active-desc' ? folderActivity(nodes, roots, activityNotes || notes) : null;
		const { noteCmp, folderCmp } = comparators(sort, activity);
		const sortNode = node => {
			node.folders.sort((a, b) => folderCmp(a.folder, b.folder));
			node.notes.sort(noteCmp);
			node.folders.forEach(sortNode);
		};
		roots.sort((a, b) => folderCmp(a.folder, b.folder));
		roots.forEach(sortNode);
		orphanNotes.sort(noteCmp);

		return { roots, rootNotes: orphanNotes, nodes };
	}

	// All notes of a tree, in the order it shows them.
	function notesInOrder(tree) {
		const out = [];
		const add = node => {
			for (const n of node.notes) out.push(n);
			node.folders.forEach(add);
		};
		tree.roots.forEach(add);
		for (const n of tree.rootNotes) out.push(n);
		return out;
	}

	// ---- Archive ----
	// The ids of the archived notebooks. `values`: { id: true | false }, the
	// stored values: a notebook uses its own, without one it follows its parent,
	// and at the top level (or in a parent cycle) it is live.
	function archivedIds(folders, values) {
		const byId = new Map(folders.map(f => [f.id, f]));
		const state = new Map();
		for (const f of folders) {
			const chain = [];
			let id = f.id;
			let value = false;
			while (id && byId.has(id) && !chain.includes(id)) {
				if (state.has(id)) { value = state.get(id); break; }
				chain.push(id);
				if (values && typeof values[id] === 'boolean') { value = values[id]; break; }
				id = byId.get(id).parent_id;
			}
			chain.forEach(c => state.set(c, value));
		}
		return new Set(folders.filter(f => state.get(f.id)).map(f => f.id));
	}

	// Splits the notebooks and notes between the main tree and the Archive.
	// Returns { main, archive }, each { folders, notes, activity, paths }, ready
	// for buildTree. `paths`: ids of notebooks that belong to the other side and
	// are only there to show where one below them sits; they bring no notes.
	// `activityNotes`: as for buildTree.
	function splitArchive(folders, notes, activityNotes, archived) {
		const byId = new Map(folders.map(f => [f.id, f]));
		const side = isArchive => {
			const own = folders.filter(f => archived.has(f.id) === isArchive);
			const ids = new Set(own.map(f => f.id));
			const paths = new Set();
			for (const f of own) {
				let id = f.parent_id;
				while (id && byId.has(id) && !ids.has(id) && !paths.has(id)) { paths.add(id); id = byId.get(id).parent_id; }
			}
			const mine = n => archived.has(n.parent_id) === isArchive;
			return {
				folders: folders.filter(f => ids.has(f.id) || paths.has(f.id)),
				notes: notes.filter(mine),
				activity: (activityNotes || notes).filter(mine),
				paths,
			};
		};
		return { main: side(false), archive: side(true) };
	}

	// The filter boxes' test for one title: contains the text, in any case.
	function titleMatcher(query) {
		const q = (query || '').trim().toLowerCase();
		return q ? s => (s || '').toLowerCase().includes(q) : null;
	}

	// The notes the filter text matches, in the order given: by their own title or
	// by the name of a notebook they are in, at any level (as in filterTree). All
	// of them when the text is empty.
	function filterNotes(notes, folders, query) {
		const matches = titleMatcher(query);
		if (!matches) return notes;
		const byId = new Map(folders.map(f => [f.id, f]));
		const known = new Map(); // folder id -> it or one above it matches
		const inside = id => {
			if (known.has(id)) return known.get(id);
			const folder = byId.get(id);
			if (!folder) return false;
			known.set(id, false); // ends a loop of parents
			const yes = matches(folder.title) || inside(folder.parent_id);
			known.set(id, yes);
			return yes;
		};
		return notes.filter(n => matches(n.title) || inside(n.parent_id));
	}

	// Returns a filtered copy of the tree for a search query, or the tree itself
	// when the query is empty. A folder stays if its name matches (with all its
	// contents) or if anything below it matches.
	function filterTree(tree, query) {
		const matches = titleMatcher(query);
		if (!matches) return tree;

		const filterNode = (node, forceAll) => {
			const all = forceAll || matches(node.folder.title);
			const folders = node.folders.map(c => filterNode(c, all)).filter(Boolean);
			const notes = all ? node.notes : node.notes.filter(n => matches(n.title));
			if (!all && !folders.length && !notes.length) return null;
			return { folder: node.folder, folders, notes };
		};

		return {
			roots: tree.roots.map(r => filterNode(r, false)).filter(Boolean),
			rootNotes: tree.rootNotes.filter(n => matches(n.title)),
			nodes: tree.nodes,
		};
	}

	// Ids of the folders that contain the given note, nearest first.
	function ancestorIds(tree, noteId, noteById) {
		const note = noteById.get(noteId);
		const out = [];
		let id = note && note.parent_id;
		while (id && tree.nodes.has(id) && !out.includes(id)) {
			out.push(id);
			id = tree.nodes.get(id).folder.parent_id;
		}
		return out;
	}

	// True if folder `id` is `ancestorId` or somewhere below it.
	function isInside(tree, id, ancestorId) {
		const seen = new Set();
		while (id && !seen.has(id)) {
			if (id === ancestorId) return true;
			seen.add(id);
			const node = tree.nodes.get(id);
			id = node ? node.folder.parent_id : '';
		}
		return false;
	}

	// Cleans up a list of dragged items ({ kind: 'note' | 'folder', id }):
	// drops unknown and duplicate items, and items inside a dragged notebook
	// (they move with it). Each returned item carries its current `parent`.
	function normalizeDrag(tree, items, notes) {
		const noteParent = new Map();
		for (const n of notes || []) noteParent.set(n.id, n.parent_id || '');
		const seen = new Set();
		const valid = [];
		for (const it of items || []) {
			if (!it || (it.kind !== 'note' && it.kind !== 'folder') || typeof it.id !== 'string') continue;
			const key = it.kind + ':' + it.id;
			if (seen.has(key)) continue;
			let parent;
			if (it.kind === 'folder') {
				const node = tree.nodes.get(it.id);
				if (!node) continue;
				parent = node.folder.parent_id || '';
			} else {
				if (!noteParent.has(it.id)) continue;
				parent = noteParent.get(it.id);
			}
			seen.add(key);
			valid.push({ kind: it.kind, id: it.id, parent });
		}
		const draggedFolders = valid.filter(it => it.kind === 'folder').map(it => it.id);
		return valid.filter(it => !draggedFolders.some(f => isInside(tree, it.parent, f)));
	}

	// Whether normalized items can be dropped into a notebook ('' = top level):
	// notes need a notebook, a notebook can't go into itself or below itself,
	// and at least one item must actually change place.
	function canDrop(tree, items, targetId) {
		const target = targetId || '';
		if (!items || !items.length) return false;
		if (target && !tree.nodes.has(target)) return false;
		let moves = false;
		for (const it of items) {
			if (it.kind === 'note' && !target) return false;
			if (it.kind === 'folder' && target && isInside(tree, target, it.id)) return false;
			if ((it.parent || '') !== target) moves = true;
		}
		return moves;
	}

	// Markdown links to notes, one per line, the way Joplin writes them:
	// [title](:/id) with brackets in the title escaped.
	function markdownLinks(notes) {
		return (notes || []).filter(Boolean)
			.map(n => '[' + (n.title || 'Untitled').replace(/([[\]])/g, '\\$1') + '](:/' + n.id + ')')
			.join('\n');
	}

	// The Recent list: like Joplin's "All notes" sorted by modified time, newest
	// first, cut to `limit` notes (a negative limit means all, 0 none). Uses
	// user_updated_time, Joplin's "Modified" date: updated_time also changes
	// on non-edits (for example plugin user data).
	function recentNotes(notes, limit) {
		if (!limit || !notes) return [];
		const cmp = (a, b) => ((b.user_updated_time || 0) - (a.user_updated_time || 0)) || byTitle(a, b);
		if (limit < 0 || limit >= notes.length) return notes.slice().sort(cmp);
		// Keeps only the newest `limit` in order, instead of sorting every note to
		// show a few. Ties keep their input order, as the stable sort above does.
		const top = [];
		for (const n of notes) {
			if (top.length === limit && cmp(n, top[limit - 1]) >= 0) continue;
			let i = top.length;
			while (i > 0 && cmp(n, top[i - 1]) < 0) i--;
			top.splice(i, 0, n);
			if (top.length > limit) top.pop();
		}
		return top;
	}

	// The notes to show: all of them, or without completed to-dos when
	// "Show completed to-dos" is off (Joplin's showCompletedTodos).
	function visibleNotes(notes, showCompleted) {
		if (!notes) return [];
		return showCompleted ? notes : notes.filter(n => !(n.is_todo && n.todo_completed));
	}

	// Notes in the sort menu's order, for a saved search.
	const sortNotes = (notes, sort) => notes.slice().sort(comparators(sort).noteCmp);

	// ---- Tags view ----
	// The tag list: [{ tag, notes }] sorted by title like Joplin's sidebar
	// (case-insensitive, the locale's collation), each tag's notes in the sort
	// menu's order. `tags`: [{ id, title, notes: [note ids] }]; `noteById`: the
	// notes that may be shown (live, known, completed to-dos already left out
	// when hidden), so trashed notes, conflict copies and unknown ids drop out.
	// Tags with no note left are kept only with `showEmpty`.
	function tagList(tags, noteById, sort, showEmpty) {
		const { noteCmp } = comparators(sort);
		const out = [];
		for (const tag of tags || []) {
			const seen = new Set();
			const notes = [];
			for (const id of tag.notes || []) {
				const n = noteById.get(id);
				if (n && !seen.has(id)) { seen.add(id); notes.push(n); }
			}
			if (!notes.length && !showEmpty) continue;
			notes.sort(noteCmp);
			out.push({ tag, notes });
		}
		out.sort((a, b) => byTitle(a.tag, b.tag)); // ties by id (byTitle)
		return out;
	}

	// "Filter tags…": the tags whose title contains the text (any case).
	function filterTags(entries, query) {
		const matches = titleMatcher(query);
		return matches ? entries.filter(e => matches(e.tag.title)) : entries;
	}

	// Combined search over the chosen tags (`ids`, in the order chosen; unknown
	// ones are skipped). AND: one group with the notes that have all of them.
	// OR: one group per tag with all its notes. `count`: distinct notes.
	// Returns { tags, groups: [{ tags, notes }], count }.
	function combineTags(entries, ids, mode) {
		const byId = new Map(entries.map(e => [e.tag.id, e]));
		const picked = [];
		for (const id of ids || []) { const e = byId.get(id); if (e && !picked.includes(e)) picked.push(e); }
		const chosen = picked.map(e => e.tag);
		if (!picked.length) return { tags: chosen, groups: [], count: 0 };
		if (mode === 'or') {
			const all = new Set();
			picked.forEach(e => e.notes.forEach(n => all.add(n.id)));
			return { tags: chosen, groups: picked.map(e => ({ tags: [e.tag], notes: e.notes })), count: all.size };
		}
		const sets = picked.slice(1).map(e => new Set(e.notes.map(n => n.id)));
		const notes = picked[0].notes.filter(n => sets.every(set => set.has(n.id)));
		return { tags: chosen, groups: [{ tags: chosen, notes }], count: notes.length };
	}

	const api = { visibleNotes, buildTree, notesInOrder, archivedIds, splitArchive, filterTree, filterNotes, ancestorIds, normalizeDrag, canDrop, markdownLinks, recentNotes, sortNotes, tagList, filterTags, combineTags };
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	else root.TreePanelLogic = api;
})(typeof self !== 'undefined' ? self : this);
