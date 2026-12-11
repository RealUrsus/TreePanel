// Pure tree logic, shared by the panel and the tests. No DOM access here.
(function(root) {
	const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
	const byTitle = (a, b) => collator.compare(a.title || '', b.title || '');

	// sort = { field: 'name' | 'updated' | 'created', desc: boolean, todosOnTop: boolean }.
	// Folders carry no meaningful dates for this purpose (Joplin only updates
	// them when the folder itself is edited), so they always sort by name,
	// following the direction only in name mode.
	function comparators(sort) {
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
		const folderCmp = field === 'name' ? (a, b) => sign * byTitle(a, b) : byTitle;
		return { noteCmp, folderCmp };
	}

	// Builds { roots: [folderNode], rootNotes: [] } where
	// folderNode = { folder, folders: [folderNode], notes: [note] }.
	// Folders sort before notes, both alphabetically (like Obsidian).
	function buildTree(folders, notes, sort) {
		const { noteCmp, folderCmp } = comparators(sort);
		const nodes = new Map();
		for (const f of folders) nodes.set(f.id, { folder: f, folders: [], notes: [] });

		const roots = [];
		for (const node of nodes.values()) {
			const parent = node.folder.parent_id && nodes.get(node.folder.parent_id);
			(parent ? parent.folders : roots).push(node);
		}

		const orphanNotes = [];
		for (const n of notes) {
			const parent = nodes.get(n.parent_id);
			(parent ? parent.notes : orphanNotes).push(n);
		}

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

	// Returns a filtered copy of the tree for a search query, or the tree itself
	// when the query is empty. A folder stays if its name matches (with all its
	// contents) or if anything below it matches.
	function filterTree(tree, query) {
		const q = (query || '').trim().toLowerCase();
		if (!q) return tree;

		const matches = s => (s || '').toLowerCase().includes(q);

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

	// Keeps only the notes whose id is in `ids` (a Set), plus the folders above them.
	function filterByIds(tree, ids) {
		const filterNode = node => {
			const folders = node.folders.map(filterNode).filter(Boolean);
			const notes = node.notes.filter(n => ids.has(n.id));
			if (!folders.length && !notes.length) return null;
			return { folder: node.folder, folders, notes };
		};
		return {
			roots: tree.roots.map(filterNode).filter(Boolean),
			rootNotes: tree.rootNotes.filter(n => ids.has(n.id)),
			nodes: tree.nodes,
		};
	}

	// Ids of the folders that contain the given note, nearest first.
	function ancestorIds(tree, noteId, notes) {
		const note = notes.find(n => n.id === noteId);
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
		const sorted = notes.slice().sort((a, b) => ((b.user_updated_time || 0) - (a.user_updated_time || 0)) || byTitle(a, b));
		return limit < 0 ? sorted : sorted.slice(0, limit);
	}

	// The notes to show: all of them, or without completed to-dos when
	// "Show completed to-dos" is off (Joplin's showCompletedTodos).
	function visibleNotes(notes, showCompleted) {
		if (!notes) return [];
		return showCompleted ? notes : notes.filter(n => !(n.is_todo && n.todo_completed));
	}

	const api = { visibleNotes, buildTree, filterTree, filterByIds, ancestorIds, normalizeDrag, canDrop, markdownLinks, recentNotes };
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	else root.TreePanelLogic = api;
})(typeof self !== 'undefined' ? self : this);
