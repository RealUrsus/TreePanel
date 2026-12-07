// Pure tree logic, shared by the panel and the tests. No DOM access here.
(function(root) {
	const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
	const byTitle = (a, b) => collator.compare(a.title || '', b.title || '');

	// sort = { field: 'name' | 'updated' | 'created', desc: boolean }.
	// Folders carry no meaningful dates for this purpose (Joplin only updates
	// them when the folder itself is edited), so they always sort by name,
	// following the direction only in name mode.
	function comparators(sort) {
		const field = (sort && sort.field) || 'name';
		const desc = !!(sort && sort.desc);
		const sign = desc ? -1 : 1;
		const timeKey = field === 'created' ? 'user_created_time' : 'user_updated_time';
		const noteCmp = field === 'name'
			? (a, b) => sign * byTitle(a, b)
			: (a, b) => sign * ((a[timeKey] || 0) - (b[timeKey] || 0)) || byTitle(a, b);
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

	const api = { buildTree, filterTree, filterByIds, ancestorIds };
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	else root.TreePanelLogic = api;
})(typeof self !== 'undefined' ? self : this);
