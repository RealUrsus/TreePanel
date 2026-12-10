(function() {
	const T = window.TreePanelLogic;
	const app = document.getElementById('app');

	let state = { folders: [], notes: [], expanded: [], selected: '', nav: { back: false, forward: false }, sort: { mode: 'name-asc', field: 'name', desc: false } };
	const SORT_OPTIONS = [
		['name-asc', 'File name (A to Z)'],
		['name-desc', 'File name (Z to A)'],
		['updated-desc', 'Modified time (new to old)'],
		['updated-asc', 'Modified time (old to new)'],
		['created-desc', 'Created time (new to old)'],
		['created-asc', 'Created time (old to new)'],
	];
	let query = '';
	let results = null; // ordered note ids from the search box, or null when search is off
	let searchSeq = 0;
	let showIcons = true;
	let showCounts = false;
	let editing = ''; // id of the item being renamed
	let needsRender = false;
	let pendingReveal = ''; // selected note the tree did not know yet
	let tree = null;
	let counts = null; // note counts per notebook, rebuilt whenever the tree changes
	let expanded = new Set();
	const icons = new Map(); // folder id -> Joplin's icon JSON; the plugin sends only changes
	const iconNodes = new Map(); // folder id -> { raw, node }: each icon is built once
	let iconsOn = false; // worked out once per render
	// Highlighted notebook, as in Joplin's sidebar: the one the user clicked, or
	// the notebook of the selected note.
	let selectedFolder = '';
	// Multiselection (Ctrl/Cmd+click, Shift+click): 'kind:id' -> { kind, id }.
	// Kept by the panel only (plugins can't set Joplin's selection). While it
	// is not empty it replaces the normal highlight, and the context menu,
	// drag and drop, Move and Delete act on all of it.
	const multi = new Map();
	let anchor = null; // { kind, id } a Shift range starts from
	const keyOf = it => it.kind + ':' + it.id;
	function followNoteFolder(noteId) {
		const note = noteId && state.notes.find(n => n.id === noteId);
		if (note && note.parent_id) selectedFolder = note.parent_id;
	}

	const ICON = {
		newSub: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M2 4a1 1 0 0 1 1-1h3l1.5 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1zM8 7v4M6 9h4" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		chevron: '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		back: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M13 8H3M7 4L3 8l4 4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		forward: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		newNote: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M7 3H4a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V9" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M12.2 2.8a1.2 1.2 0 0 1 1.7 1.7L8 10.4l-2.2.5.5-2.2z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		newFolder: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M2 4a1 1 0 0 1 1-1h3l1.5 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1zM8 7v4M6 9h4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		collapse: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M4 3l4 3 4-3M4 13l4-3 4 3" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		expand: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M4 6l4-3 4 3M4 10l4 3 4-3" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		sort: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M5 13V3M2.5 5.5L5 3l2.5 2.5M11 3v10M8.5 10.5L11 13l2.5-2.5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		search: '<svg viewBox="0 0 16 16" width="16" height="16"><circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M10.5 10.5L14 14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
		close: '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
		rename: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M10.8 2.7a1.3 1.3 0 0 1 1.9 1.9L5.4 11.9l-2.9.8.8-2.9zM9.7 3.8l2.5 2.5" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 14h6" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>',
		move: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M2 4.5a1 1 0 0 1 1-1h3l1.2 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1zM6.5 9h4M9 7.2L10.8 9 9 10.8" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		link: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.1-2.1a2.6 2.6 0 0 0-3.7-3.7l-.9.9M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.4 8.9a2.6 2.6 0 0 0 3.7 3.7l.9-.9" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		tag: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M2.5 3.5v3.6a1 1 0 0 0 .3.7l5.4 5.4a1 1 0 0 0 1.4 0l3.6-3.6a1 1 0 0 0 0-1.4L7.8 2.8a1 1 0 0 0-.7-.3H3.5a1 1 0 0 0-1 1z" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/><circle cx="5.3" cy="5.3" r="1" fill="currentColor"/></svg>',
		syncSynced: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M4.5 12.5a3 3 0 0 1-.4-6 4 4 0 0 1 7.6-.6 3.3 3.3 0 0 1 .3 6.6z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M6.2 9.3l1.4 1.4 2.4-2.6" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		syncPending: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M4.5 12.5a3 3 0 0 1-.4-6 4 4 0 0 1 7.6-.6 3.3 3.3 0 0 1 .3 6.6z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M8 11V7.6M6.6 9L8 7.6 9.4 9" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		syncError: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M4.5 12.5a3 3 0 0 1-.4-6 4 4 0 0 1 7.6-.6 3.3 3.3 0 0 1 .3 6.6z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M8 7.2v2.2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="8" cy="11" r=".7" fill="currentColor"/></svg>',
		syncing: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M13 8a5 5 0 0 1-8.9 3.1M3 8a5 5 0 0 1 8.9-3.1" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><path d="M12.2 2.4v2.8H9.4M3.8 13.6v-2.8h2.8" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		trash: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M2.5 4h11M6 4V2.5h4V4M4 4l.6 9a1 1 0 0 0 1 .9h4.8a1 1 0 0 0 1-.9L12 4M6.6 6.5v5M9.4 6.5v5" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>',
	};

	let fontSize = 13;
	function applyFontSize(n) {
		fontSize = n;
		document.documentElement.style.setProperty('--ot-font-size', n + 'px');
	}
	applyFontSize(fontSize);

	// Ctrl/Cmd + wheel over the panel changes the font size.
	let wheelTimer;
	document.addEventListener('wheel', e => {
		if (!(e.ctrlKey || e.metaKey)) return;
		e.preventDefault();
		const next = Math.min(28, Math.max(9, fontSize + (e.deltaY < 0 ? 1 : -1)));
		if (next === fontSize) return;
		applyFontSize(next);
		clearTimeout(wheelTimer);
		wheelTimer = setTimeout(() => send({ name: 'setFontSize', value: fontSize }), 250);
	}, { passive: false });

	// Applies the color variables the plugin sends for the chosen theme.
	let appliedThemeKeys = [];
	function applyTheme(vars) {
		const root = document.documentElement.style;
		appliedThemeKeys.forEach(k => root.removeProperty(k));
		appliedThemeKeys = Object.keys(vars || {});
		appliedThemeKeys.forEach(k => root.setProperty(k, vars[k]));
	}

	function applyFontFamily(css) {
		const root = document.documentElement.style;
		if (css) root.setProperty('--ot-font-family', css); else root.removeProperty('--ot-font-family');
	}

	const send = msg => webviewApi.postMessage(msg);
	const persistExpanded = () => send({ name: 'setExpanded', expanded: Array.from(expanded) });

	function el(tag, cls, html) {
		const e = document.createElement(tag);
		if (cls) e.className = cls;
		if (html !== undefined) e.innerHTML = html;
		return e;
	}

	function iconButton(title, html, onClick) {
		const b = el('button', 'ot-iconbtn', html);
		b.title = title;
		b.addEventListener('click', onClick);
		return b;
	}

	// ---- skeleton -------------------------------------------------------
	const header = el('div', 'ot-header');
	const list = el('div', 'ot-list');
	list.addEventListener('scroll', () => list.classList.toggle('ot-hscrolled', list.scrollLeft > 0));

	// Filter box: narrows the tree by title, always visible.
	const filter = el('input', 'ot-search');
	filter.type = 'search';
	filter.placeholder = 'Filter notes…';
	filter.addEventListener('input', () => { query = filter.value; render(); });
	filter.addEventListener('keydown', e => {
		if (e.key === 'Escape') { filter.value = ''; query = ''; render(); }
	});

	// Search box: like the one above Joplin's note list. Searches note titles and
	// text in all notebooks, as you type, and lists the results.
	const search = el('input', 'ot-search ot-searchinput');
	search.type = 'text';
	search.placeholder = 'Search in all notes';
	search.spellcheck = false;
	let searchTimer;

	function runSearch() {
		clearTimeout(searchTimer);
		const q = search.value.trim();
		const seq = ++searchSeq;
		if (!q) { results = null; render(); return; }
		send({ name: 'search', query: q }).then(ids => {
			if (seq !== searchSeq) return; // superseded by newer typing
			results = Array.isArray(ids) ? ids : [];
			render();
		}).catch(() => {
			if (seq === searchSeq) { results = []; render(); }
		});
	}

	function updateClear() {
		clearBtn.style.display = search.value ? '' : 'none';
	}

	// Focuses the search box (Ctrl/Cmd+F).
	function openSearch() {
		search.focus();
		search.select();
	}

	// Empties the search box and goes back to the tree.
	function clearSearch() {
		clearTimeout(searchTimer);
		searchSeq++;
		search.value = '';
		results = null;
		updateClear();
		render();
	}

	search.addEventListener('input', () => {
		updateClear();
		clearTimeout(searchTimer);
		if (!search.value.trim()) { runSearch(); return; }
		searchTimer = setTimeout(runSearch, 500); // same delay as Joplin's own search box
	});
	search.addEventListener('keydown', e => {
		if (e.key === 'Enter') runSearch();
		else if (e.key === 'Escape') clearSearch();
	});
	document.addEventListener('keydown', e => {
		if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
			e.preventDefault();
			openSearch();
		}
	});

	const backBtn = iconButton('Back', ICON.back, () => send({ name: 'navBack' }));
	const fwdBtn = iconButton('Forward', ICON.forward, () => send({ name: 'navForward' }));
	header.appendChild(backBtn);
	header.appendChild(fwdBtn);
	function renderNav() {
		backBtn.disabled = !state.nav.back;
		fwdBtn.disabled = !state.nav.forward;
	}
	header.appendChild(iconButton('New note', ICON.newNote, () => send({ name: 'newNote' })));
	header.appendChild(iconButton('New notebook', ICON.newFolder, () => send({ name: 'newFolder' })));
	const sortBtn = iconButton('Change sort order', ICON.sort, e => {
		e.stopPropagation();
		toggleSortMenu();
	});
	header.appendChild(sortBtn);
	header.appendChild(iconButton('Collapse all', ICON.collapse, () => {
		expanded.clear();
		persistExpanded();
		render();
	}));
	header.appendChild(iconButton('Expand all', ICON.expand, () => {
		state.folders.forEach(f => expanded.add(f.id));
		persistExpanded();
		render();
	}));
	// Sync button, last on the toolbar: Joplin's own Synchronise command. The
	// plugin decides the state; a running sync shows a spinning icon.
	const SYNC_ICONS = { synced: ICON.syncSynced, pending: ICON.syncPending, error: ICON.syncError, syncing: ICON.syncing };
	const syncBtn = iconButton('Synchronise', ICON.syncPending, () => send({ name: 'synchronize' }));
	syncBtn.classList.add('ot-sync');
	header.appendChild(syncBtn);
	let syncIconShown = '';
	function renderSync(s) {
		syncBtn.style.display = s && s.visible ? '' : 'none';
		if (!s || !s.visible) return;
		const status = s.syncing ? 'syncing' : (SYNC_ICONS[s.status] ? s.status : 'pending');
		if (status !== syncIconShown) { syncBtn.innerHTML = SYNC_ICONS[status]; syncIconShown = status; }
		syncBtn.classList.toggle('ot-sync-error', status === 'error');
		syncBtn.classList.toggle('ot-sync-pending', status === 'pending');
		syncBtn.classList.toggle('ot-sync-running', status === 'syncing');
		const label = s.syncing ? 'Synchronising…'
			: status === 'synced' ? 'Everything is synchronised'
				: status === 'error' ? 'The last synchronisation failed'
					: 'Not synchronised';
		const last = s.last ? new Date(s.last).toLocaleString() : 'unknown';
		syncBtn.title = label + '\nLast successful sync: ' + last + (s.syncing ? '' : '\nClick to synchronise');
	}
	renderSync(null);
	const searchBar = el('div', 'ot-searchwrap ot-searchbar');
	const searchRow = el('div', 'ot-searchrow');
	const searchIcon = el('span', 'ot-searchicon', ICON.search);
	const clearBtn = iconButton('Clear search', ICON.close, () => {
		clearSearch();
		search.focus();
	});
	clearBtn.classList.add('ot-clear');
	searchRow.appendChild(searchIcon);
	searchRow.appendChild(search);
	searchRow.appendChild(clearBtn);
	searchBar.appendChild(searchRow);
	updateClear();

	const filterWrap = el('div', 'ot-searchwrap');
	filterWrap.appendChild(filter);

	app.appendChild(header);
	app.appendChild(searchBar);
	app.appendChild(filterWrap);
	app.appendChild(list);

	// ---- sort menu ------------------------------------------------------
	const menu = el('div', 'ot-menu');
	menu.style.display = 'none';
	document.body.appendChild(menu);
	function toggleSortMenu() {
		if (menu.style.display !== 'none') { menu.style.display = 'none'; return; }
		menu.textContent = '';
		for (const [mode, label] of SORT_OPTIONS) {
			const item = el('div', 'ot-menuitem' + (mode === state.sort.mode ? ' ot-checked' : ''));
			item.textContent = label;
			item.addEventListener('click', () => {
				menu.style.display = 'none';
				send({ name: 'setSort', mode });
			});
			menu.appendChild(item);
		}
		menu.style.display = 'block';
	}
	document.addEventListener('click', () => { menu.style.display = 'none'; });

	// ---- right-click menu, rename and delete -----------------------------
	const ctx = el('div', 'ot-menu ot-ctxmenu');
	ctx.style.display = 'none';
	document.body.appendChild(ctx);

	function closeContextMenu() {
		ctx.style.display = 'none';
		list.querySelectorAll('.ot-ctxtarget').forEach(r => r.classList.remove('ot-ctxtarget'));
	}

	function menuAdder() {
		ctx.textContent = '';
		return (icon, label, cls, onClick) => {
			const entry = el('div', 'ot-menuitem ot-ctxitem ' + cls);
			entry.appendChild(el('span', 'ot-ctxicon', icon));
			entry.appendChild(el('span', '', label));
			entry.addEventListener('click', e => { e.stopPropagation(); closeContextMenu(); onClick(); });
			ctx.appendChild(entry);
		};
	}

	function placeMenu(x, y) {
		ctx.style.display = 'block';
		ctx.style.left = '0px';
		ctx.style.top = '0px';
		const w = ctx.offsetWidth, h = ctx.offsetHeight;
		ctx.style.left = Math.max(4, Math.min(x, window.innerWidth - w - 4)) + 'px';
		ctx.style.top = Math.max(4, Math.min(y, window.innerHeight - h - 4)) + 'px';
	}

	function showContextMenu(x, y, item, row) {
		closeContextMenu();
		if (row) row.classList.add('ot-ctxtarget'); // shows which item the menu acts on
		const add = menuAdder();
		if (item.kind === 'folder') {
			add(ICON.newNote, 'New note', '', () => {
				expanded.add(item.id);
				persistExpanded();
				send({ name: 'newNoteIn', id: item.id });
			});
			add(ICON.newSub, 'New sub-notebook…', '', () => {
				expanded.add(item.id);
				persistExpanded();
				send({ name: 'newSubFolder', id: item.id });
			});
			ctx.appendChild(el('div', 'ot-ctxsep'));
		}
		const one = [{ kind: item.kind, id: item.id }];
		add(ICON.rename, 'Rename…', '', () => startRename(item));
		add(ICON.move, 'Move to notebook…', '', () => openMovePicker(one));
		if (item.kind === 'note') {
			add(ICON.tag, 'Edit tags…', '', () => send({ name: 'setTags', ids: [item.id] }));
			// Written by the plugin: the webview's own clipboard access is not reliable.
			add(ICON.link, 'Copy Markdown link', '', () => {
				const text = linksTo([item.id]);
				if (text) send({ name: 'copyText', text });
			});
		}
		add(ICON.trash, 'Delete', 'ot-danger', () => send({ name: 'delete', items: one }));
		placeMenu(x, y);
	}

	// The menu for a multiselection: only what makes sense for many items.
	function showMultiMenu(x, y) {
		closeContextMenu();
		const items = Array.from(multi.values());
		const noteIds = items.filter(it => it.kind === 'note').map(it => it.id);
		const add = menuAdder();
		const n = items.length;
		ctx.appendChild(el('div', 'ot-ctxtitle', n + ' selected'));
		if (noteIds.length) {
			add(ICON.tag, noteIds.length === 1 ? 'Edit tags…' : 'Edit tags of ' + noteIds.length + ' notes…', '', () => send({ name: 'setTags', ids: noteIds }));
			add(ICON.link, noteIds.length === 1 ? 'Copy Markdown link' : 'Copy ' + noteIds.length + ' Markdown links', '', () => {
				const text = linksTo(noteIds);
				if (text) send({ name: 'copyText', text });
			});
		}
		add(ICON.move, 'Move ' + n + ' items to notebook…', '', () => openMovePicker(items));
		add(ICON.trash, 'Delete ' + n + ' items', 'ot-danger', () => send({ name: 'delete', items }));
		placeMenu(x, y);
	}

	// ---- "Move to notebook" picker ----------------------------------------
	// `picked` is a list of { kind, id }: one item, or a multiselection.
	function openMovePicker(picked) {
		// Same rules as drag and drop: not where it already is, and a notebook
		// can't go into itself or anything below it.
		const items = T.normalizeDrag(tree, picked, state.notes);
		if (!items.length) return;
		// "Top level" only makes sense when only notebooks move.
		const isFolder = items.every(it => it.kind === 'folder');
		const order = []; // notebooks in tree order, with their depth
		if (isFolder) order.push({ folder: { id: '', title: 'Top level' }, depth: 0 });
		const walk = (nodes, depth) => nodes.forEach(n => { order.push({ folder: n.folder, depth }); walk(n.folders, depth + 1); });
		walk(tree.roots, isFolder ? 1 : 0);
		const disabled = e => !T.canDrop(tree, items, e.folder.id);

		const modal = el('div', 'ot-modal');
		const dialog = el('div', 'ot-dialog');
		dialog.appendChild(el('div', 'ot-dialog-title', picked.length > 1 ? 'Move ' + picked.length + ' items to…' : isFolder ? 'Move notebook to…' : 'Move to notebook'));
		const input = el('input', 'ot-dialog-input');
		input.type = 'text';
		input.placeholder = 'Type to filter notebooks…';
		const list = el('div', 'ot-dialog-list');
		dialog.appendChild(input);
		dialog.appendChild(list);
		modal.appendChild(dialog);
		document.body.appendChild(modal);

		let shown = [];
		let active = 0;
		const close = () => { document.removeEventListener('keydown', onKey, true); modal.remove(); };
		const choose = entry => {
			if (!entry || disabled(entry)) return;
			close();
			send({ name: 'move', items: items.map(it => ({ kind: it.kind, id: it.id })), targetId: entry.folder.id });
		};
		const draw = () => {
			const q = input.value.trim().toLowerCase();
			shown = order.filter(e => !q || (e.folder.title || '').toLowerCase().includes(q));
			active = Math.max(0, shown.findIndex(e => !disabled(e)));
			list.textContent = '';
			if (!shown.length) list.appendChild(el('div', 'ot-empty', 'No matching notebooks'));
			shown.forEach((entry, i) => {
				const row = el('div', 'ot-pick' + (disabled(entry) ? ' ot-disabled' : '') + (i === active ? ' ot-active' : ''));
				row.style.paddingLeft = (0.5 + (q ? 0 : entry.depth) * 1.1) + 'em';
				row.textContent = entry.folder.title || 'Untitled';
				row.addEventListener('click', () => choose(entry));
				list.appendChild(row);
			});
		};
		const highlight = () => {
			[...list.children].forEach((c, i) => c.classList.toggle('ot-active', i === active));
			const a = list.children[active];
			if (a && a.scrollIntoView) a.scrollIntoView({ block: 'nearest' });
		};
		function onKey(e) {
			if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
			else if (e.key === 'Enter') { e.preventDefault(); choose(shown[active]); }
			else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
				e.preventDefault();
				const step = e.key === 'ArrowDown' ? 1 : -1;
				let i = active;
				do { i += step; } while (i >= 0 && i < shown.length && disabled(shown[i]));
				if (i >= 0 && i < shown.length) { active = i; highlight(); }
			}
		}
		document.addEventListener('keydown', onKey, true);
		modal.addEventListener('mousedown', e => { if (e.target === modal) close(); });
		input.addEventListener('input', draw);
		draw();
		input.focus({ preventScroll: true });
	}

	document.addEventListener('click', closeContextMenu);
	document.addEventListener('contextmenu', e => { if (!e.target.closest || !e.target.closest('[data-kind]')) closeContextMenu(); });
	document.addEventListener('keydown', e => {
		if (e.key !== 'Escape') return;
		if (ctx.style.display !== 'none') closeContextMenu();
		else if (!(e.target && e.target.tagName === 'INPUT')) clearMulti();
	});
	window.addEventListener('blur', closeContextMenu);
	window.addEventListener('resize', closeContextMenu);

	function attachContextMenu(row, item) {
		row.dataset.kind = item.kind;
		row.draggable = true; // see "drag and drop"
		row.addEventListener('contextmenu', e => {
			e.preventDefault();
			e.stopPropagation();
			if (multi.size > 1 && multi.has(keyOf(item))) { showMultiMenu(e.clientX, e.clientY); return; }
			clearMulti(); // right-click outside the selection acts on that item alone
			showContextMenu(e.clientX, e.clientY, item, row);
		});
	}

	// Replaces the item's label with a text box. Enter or leaving the box saves,
	// Escape cancels.
	function startRename(item) {
		const row = list.querySelector('[data-id="' + item.id + '"]');
		const label = row && row.querySelector('.ot-label, .ot-resulttitle');
		if (!label) return;
		editing = item.id;
		row.draggable = false; // lets the mouse select text in the box; render() restores it
		const input = document.createElement('input');
		input.type = 'text';
		input.className = 'ot-rename';
		input.value = item.title || '';
		label.textContent = '';
		label.appendChild(input);
		input.focus({ preventScroll: true });
		input.select();

		let finished = false;
		const finish = save => {
			if (finished) return;
			finished = true;
			const title = input.value.trim();
			editing = '';
			if (save && title && title !== item.title) {
				// Show the new name at once; the plugin confirms it right after.
				const target = (item.kind === 'folder' ? state.folders : state.notes).find(x => x.id === item.id);
				if (target) target.title = title;
				tree = T.buildTree(state.folders, state.notes, state.sort); counts = null;
				send({ name: 'rename', kind: item.kind, id: item.id, title });
			}
			needsRender = false;
			render();
		};
		input.addEventListener('keydown', e => {
			e.stopPropagation();
			if (e.key === 'Enter') finish(true);
			else if (e.key === 'Escape') finish(false);
		});
		input.addEventListener('blur', () => finish(true));
		['click', 'mousedown', 'dblclick', 'contextmenu'].forEach(t => input.addEventListener(t, e => e.stopPropagation()));
	}

	// ---- drag and drop ----------------------------------------------------
	// Like Joplin: drop notes or notebooks on a notebook to move them there;
	// drop notebooks on the toolbar or empty space to make them top level.
	// Dropping on a note means its notebook. Notes dragged into the editor
	// become links, as from Joplin's note list. A drag always carries a list of
	// items, so multiselect only has to change dragItemsFor().
	let drag = null; // { items } while a drag from this panel is in progress
	let hoverExpand = { id: '', timer: 0 };
	const EXPAND_DELAY = 600;
	const SCROLL_EDGE = 28;

	// Markdown links to the notes with these ids (unknown ids are skipped).
	function linksTo(ids) {
		const byId = new Map(state.notes.map(n => [n.id, n]));
		return T.markdownLinks(ids.map(id => byId.get(id)));
	}

	// The items a drag starting on this row carries.
	// A selected row drags the whole multiselection; any other row only itself.
	function dragItemsFor(row) {
		const item = { kind: row.dataset.kind, id: row.dataset.id };
		return multi.has(keyOf(item)) ? Array.from(multi.values()) : [item];
	}

	function markDragged() {
		if (!drag) return;
		for (const it of drag.items) {
			const sel = it.kind === 'folder' ? '.ot-folder' : '.ot-note, .ot-result';
			list.querySelectorAll('[data-id="' + it.id + '"]').forEach(r => { if (r.matches(sel)) r.classList.add('ot-dragging'); });
		}
	}

	function paintDropTarget(target) {
		list.querySelectorAll('.ot-droptarget').forEach(r => r.classList.remove('ot-droptarget'));
		list.classList.toggle('ot-droproot', !!target && !target.id);
		if (target && target.id) {
			const row = list.querySelector('.ot-folder[data-id="' + target.id + '"]');
			if (row) row.classList.add('ot-droptarget');
		}
	}

	// Expands a collapsed notebook the pointer rests on, as Joplin's sidebar does.
	function scheduleExpand(id) {
		if (hoverExpand.id === id) return;
		clearTimeout(hoverExpand.timer);
		hoverExpand = { id, timer: 0 };
		if (!id) return;
		hoverExpand.timer = setTimeout(() => {
			hoverExpand = { id: '', timer: 0 };
			if (!drag || expanded.has(id)) return;
			expanded.add(id);
			persistExpanded();
			render();
		}, EXPAND_DELAY);
	}

	// Where a drop at this event would go: { id } with '' for the top level,
	// or null. Search results only start drags.
	function dropTargetFor(e) {
		const t = e.target;
		if (!t || !t.closest) return null;
		if (t.closest('.ot-header')) return { id: '' };
		if (!list.contains(t) || results) return null;
		const row = t.closest('.ot-row');
		if (row && row.classList.contains('ot-folder')) return { id: row.dataset.id, row };
		if (row) {
			const note = state.notes.find(n => n.id === row.dataset.id);
			return note && tree.nodes.has(note.parent_id) ? { id: note.parent_id } : null;
		}
		// Empty space: below the tree, not the indent area of a notebook.
		return t === list || t.classList.contains('ot-tree') ? { id: '' } : null;
	}

	// Only drags that started here carry this type. Checking it (types are
	// readable during dragover, data is not) keeps a stale `drag` from acting
	// on a file or text dragged in from outside.
	const DRAG_TYPE = 'text/x-ot-items';
	const ours = e => !!drag && !!e.dataTransfer && Array.from(e.dataTransfer.types || []).includes(DRAG_TYPE);

	function endDrag() {
		drag = null;
		list.querySelectorAll('.ot-dragging').forEach(r => r.classList.remove('ot-dragging'));
		paintDropTarget(null);
		scheduleExpand('');
	}

	list.addEventListener('dragstart', e => {
		const row = e.target.closest && e.target.closest('[data-kind]');
		if (!row || editing) { e.preventDefault(); return; }
		closeContextMenu();
		const items = T.normalizeDrag(tree, dragItemsFor(row), state.notes);
		if (!items.length) { e.preventDefault(); return; }
		drag = { items };
		const dt = e.dataTransfer;
		dt.setData(DRAG_TYPE, JSON.stringify(items.map(it => ({ kind: it.kind, id: it.id }))));
		// Notes: the format Joplin's note list uses, which its editor turns into
		// links, plus the links as plain text for anything else.
		const noteIds = items.filter(it => it.kind === 'note').map(it => it.id);
		if (noteIds.length) {
			dt.setData('text/x-jop-note-ids', JSON.stringify(noteIds));
			dt.setData('text/plain', linksTo(noteIds));
		}
		// The source row can be re-rendered away mid-drag; dragend still
		// reaches the element itself, so listen there rather than on the list.
		row.addEventListener('dragend', endDrag, { once: true });
		requestAnimationFrame(markDragged); // after the browser took the drag image
	});

	document.addEventListener('dragover', e => {
		if (!ours(e)) return; // not ours: no drop allowed
		const target = dropTargetFor(e);
		const ok = !!target && T.canDrop(tree, drag.items, target.id);
		if (ok) {
			e.preventDefault();
			e.dataTransfer.dropEffect = 'move';
		}
		paintDropTarget(ok ? target : null);
		const row = ok && target.row;
		scheduleExpand(row && !query.trim() && !expanded.has(target.id) ? target.id : '');
		// Scroll when the pointer is near the top or bottom of the tree.
		const r = list.getBoundingClientRect();
		if (e.clientX >= r.left && e.clientX <= r.right) {
			if (e.clientY < r.top + SCROLL_EDGE && e.clientY >= r.top) list.scrollTop -= 12;
			else if (e.clientY > r.bottom - SCROLL_EDGE && e.clientY <= r.bottom) list.scrollTop += 12;
		}
	});

	document.addEventListener('dragleave', e => {
		if (drag && !e.relatedTarget) { paintDropTarget(null); scheduleExpand(''); } // left the panel
	});

	// Mouse events stop during a drag, so one arriving means the drag is over
	// (covers a dragend lost because its row was re-rendered away).
	document.addEventListener('mousemove', () => { if (drag) endDrag(); });

	document.addEventListener('drop', e => {
		if (!ours(e)) return;
		e.preventDefault();
		const target = dropTargetFor(e);
		const items = drag.items;
		endDrag();
		if (!target || !T.canDrop(tree, items, target.id)) return;
		send({ name: 'move', items: items.map(it => ({ kind: it.kind, id: it.id })), targetId: target.id });
	});

	// ---- rendering ------------------------------------------------------
	// Fills a label, highlighting the part that matches the title filter.
	function fillLabel(span, text) {
		const q = query.trim().toLowerCase();
		const i = q ? text.toLowerCase().indexOf(q) : -1;
		if (i < 0) { span.textContent = text; return; }
		span.appendChild(document.createTextNode(text.slice(0, i)));
		const m = el('mark');
		m.textContent = text.slice(i, i + q.length);
		span.appendChild(m);
		span.appendChild(document.createTextNode(text.slice(i + q.length)));
	}

	function noteRow(note) {
		const row = el('div', 'ot-row ot-note' + (note.id === state.selected ? ' ot-selected' : ''));
		row.dataset.id = note.id;
		let label = note.title || 'Untitled';
		if (note.is_todo) label = (note.todo_completed ? '☑ ' : '☐ ') + label;
		const text = el('span', 'ot-label');
		fillLabel(text, label);
		if (note.is_todo && note.todo_completed) text.classList.add('ot-done');
		row.appendChild(el('span', 'ot-chevron ot-spacer'));
		row.appendChild(text);
		row.addEventListener('click', () => {
			if (selectedFolder !== note.parent_id) { selectedFolder = note.parent_id; paintSelection(); }
			send({ name: 'openNote', id: note.id });
		});
		attachContextMenu(row, { kind: 'note', id: note.id, title: note.title });
		return row;
	}

	// Notebook icons, shown as Joplin stores them: an emoji or an image file.
	// Joplin shows icons on every notebook as soon as one has an icon, so the
	// others get a default icon to keep the names aligned.
	const DEFAULT_ICON = '<svg viewBox="0 0 16 16"><path d="M4 2.5h7a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4zM4 2.5v11M6.5 5.5h3.5M6.5 8h3.5" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>';

	function parseIcon(raw) {
		if (!raw) return null;
		try { return JSON.parse(raw); } catch (e) { return null; }
	}

	function computeIconsOn() {
		if (!showIcons) return false;
		for (const v of icons.values()) if (v) return true;
		return false;
	}

	// Copies a cached icon (cloning an <img> reuses the decoded image) instead of
	// parsing the JSON and decoding the data URL again on every render.
	function folderIcon(folder) {
		const raw = icons.get(folder.id) || '';
		const cached = iconNodes.get(folder.id);
		if (!cached || cached.raw !== raw) iconNodes.set(folder.id, { raw, node: buildFolderIcon(raw) });
		const node = iconNodes.get(folder.id).node.cloneNode(true);
		const img = node.querySelector('img');
		if (img) img.addEventListener('error', () => useDefaultIcon(node));
		return node;
	}

	function useDefaultIcon(box) {
		box.textContent = '';
		box.classList.add('ot-defaulticon');
		box.innerHTML = DEFAULT_ICON;
	}

	function buildFolderIcon(raw) {
		const box = el('span', 'ot-foldericon');
		const icon = parseIcon(raw);
		const useDefault = () => useDefaultIcon(box);
		if (icon && icon.type === 1 && icon.emoji) {
			box.textContent = icon.emoji; // emoji, plain text
		} else if (icon && icon.type === 2 && typeof icon.dataUrl === 'string' && /^data:image\//i.test(icon.dataUrl)) {
			const img = document.createElement('img');
			img.alt = '';
			img.draggable = false;
			img.addEventListener('error', useDefault);
			img.src = icon.dataUrl;
			box.appendChild(img);
		} else {
			useDefault(); // no icon, or a built-in Font Awesome icon the panel cannot draw
		}
		return box;
	}

	// Notes in a notebook, including its sub-notebooks (like Joplin's own counts).
	function noteCount(folderId) {
		if (!counts) {
			counts = new Map();
			const direct = new Map();
			for (const n of state.notes) direct.set(n.parent_id, (direct.get(n.parent_id) || 0) + 1);
			const total = id => {
				const node = tree.nodes.get(id);
				let c = direct.get(id) || 0;
				if (node) node.folders.forEach(ch => { c += total(ch.folder.id); });
				counts.set(id, c);
				return c;
			};
			tree.roots.forEach(r => total(r.folder.id));
		}
		return counts.get(folderId) || 0;
	}

	function folderItem(node, searching) {
		const id = node.folder.id;
		const isOpen = searching || expanded.has(id);
		const item = el('div', 'ot-item');
		const row = el('div', 'ot-row ot-folder' + (isOpen ? ' ot-open' : '') + (id === selectedFolder ? ' ot-selected' : ''));
		row.dataset.id = id;
		const chevron = el('span', 'ot-chevron', ICON.chevron);
		chevron.addEventListener('click', e => {
			e.stopPropagation();
			if (searching) return;
			if (expanded.has(id)) expanded.delete(id); else expanded.add(id);
			persistExpanded();
			render();
		});
		row.appendChild(chevron);
		if (iconsOn) row.appendChild(folderIcon(node.folder));
		const text = el('span', 'ot-label');
		fillLabel(text, node.folder.title || 'Untitled');
		row.appendChild(text);

		// Right-aligned like Joplin's sidebar; empty notebooks show no number.
		const n = showCounts ? noteCount(id) : 0;
		if (n) row.appendChild(el('span', 'ot-count', String(n)));

		// Click selects the notebook (opens it in Joplin, like the sidebar) and
		// expands it. The arrow collapses and expands.
		row.addEventListener('click', () => {
			selectedFolder = id;
			if (!searching && !expanded.has(id)) {
				expanded.add(id);
				persistExpanded();
				render();
			} else {
				paintSelection();
			}
			send({ name: 'openFolder', id });
		});
		attachContextMenu(row, { kind: 'folder', id, title: node.folder.title });
		item.appendChild(row);

		if (isOpen) {
			const children = el('div', 'ot-children');
			node.folders.forEach(c => children.appendChild(folderItem(c, searching)));
			node.notes.forEach(n => children.appendChild(noteRow(n)));
			item.appendChild(children);
		}
		return item;
	}

	function folderPath(folderId) {
		const names = [];
		let id = folderId;
		while (id && tree.nodes.has(id) && names.length < 20) {
			const f = tree.nodes.get(id).folder;
			names.unshift(f.title || 'Untitled');
			id = f.parent_id;
		}
		return names.join(' / ');
	}

	// Flat list of search results in Joplin's relevance order, each with its notebook.
	function renderResults() {
		const byId = new Map(state.notes.map(n => [n.id, n]));
		const hits = results.map(id => byId.get(id)).filter(Boolean);
		const wrap = el('div', 'ot-tree');
		const count = el('div', 'ot-resultcount');
		count.textContent = hits.length + (hits.length === 1 ? ' result' : ' results');
		wrap.appendChild(count);
		for (const note of hits) {
			const row = el('div', 'ot-result' + (note.id === state.selected ? ' ot-selected' : ''));
			row.dataset.id = note.id;
			const title = el('div', 'ot-resulttitle');
			title.textContent = (note.is_todo ? (note.todo_completed ? '☑ ' : '☐ ') : '') + (note.title || 'Untitled');
			const where = el('div', 'ot-resultpath');
			where.textContent = folderPath(note.parent_id);
			row.appendChild(title);
			row.appendChild(where);
			row.title = (note.title || 'Untitled') + '\n' + where.textContent;
			row.addEventListener('click', () => send({ name: 'openNote', id: note.id }));
			attachContextMenu(row, { kind: 'note', id: note.id, title: note.title });
			wrap.appendChild(row);
		}
		if (!hits.length) wrap.appendChild(el('div', 'ot-empty', 'No results'));
		return wrap;
	}

	// ---- multiselection --------------------------------------------------
	function clearMulti() {
		if (!multi.size) return;
		multi.clear();
		paintSelection();
	}

	// Ctrl/Cmd+click: adds or removes one item without opening it. The first
	// one also takes the open note, as in Joplin's note list.
	function toggleMulti(item) {
		if (!multi.size && state.selected && !(item.kind === 'note' && item.id === state.selected)
			&& list.querySelector('.ot-note[data-id="' + state.selected + '"], .ot-result[data-id="' + state.selected + '"]')) {
			multi.set(keyOf({ kind: 'note', id: state.selected }), { kind: 'note', id: state.selected });
		}
		const k = keyOf(item);
		if (multi.has(k)) multi.delete(k); else multi.set(k, item);
		anchor = item;
		paintSelection();
	}

	// Shift+click: the visible rows from the anchor to this one. Only rows of
	// the clicked kind, so a range of notes doesn't pick up the notebooks
	// between them (add those with Ctrl+click).
	function selectRange(item) {
		const rows = Array.from(list.querySelectorAll('[data-kind="' + item.kind + '"]'));
		const ids = rows.map(r => r.dataset.id);
		const from = anchor && anchor.kind === item.kind ? anchor.id : (item.kind === 'note' ? state.selected : selectedFolder);
		let a = ids.indexOf(from);
		const b = ids.indexOf(item.id);
		if (b < 0) return;
		if (a < 0) a = b;
		if (!anchor || anchor.kind !== item.kind) anchor = { kind: item.kind, id: ids[a] };
		multi.clear();
		for (let i = Math.min(a, b); i <= Math.max(a, b); i++) multi.set(keyOf({ kind: item.kind, id: ids[i] }), { kind: item.kind, id: ids[i] });
		paintSelection();
	}

	// Runs before the rows' own click handlers (capture), so a modified click
	// never opens anything. A plain click ends the multiselection.
	list.addEventListener('click', e => {
		const row = e.target.closest && e.target.closest('[data-kind]');
		if (!row || editing || e.target.closest('.ot-chevron')) return;
		const item = { kind: row.dataset.kind, id: row.dataset.id };
		if (e.ctrlKey || e.metaKey || e.shiftKey) {
			e.stopPropagation();
			e.preventDefault();
			if (e.shiftKey) selectRange(item); else toggleMulti(item);
			return;
		}
		clearMulti();
		anchor = item;
	}, true);

	// Drops items that no longer exist (deleted, trashed, moved away by sync).
	function pruneMulti() {
		const folderIds = new Set(state.folders.map(f => f.id));
		const noteIds = new Set(state.notes.map(n => n.id));
		for (const [k, it] of Array.from(multi)) {
			if (!(it.kind === 'folder' ? folderIds : noteIds).has(it.id)) multi.delete(k);
		}
	}

	// Moves the highlight without rebuilding the tree (selection changes are
	// frequent; a full render rebuilds every row).
	function paintSelection() {
		list.querySelectorAll('.ot-selected, .ot-multi').forEach(r => r.classList.remove('ot-selected', 'ot-multi'));
		if (multi.size) {
			list.querySelectorAll('[data-kind]').forEach(r => {
				if (multi.has(keyOf({ kind: r.dataset.kind, id: r.dataset.id }))) r.classList.add('ot-multi');
			});
			return;
		}
		if (state.selected) {
			list.querySelectorAll('.ot-note[data-id="' + state.selected + '"], .ot-result[data-id="' + state.selected + '"]')
				.forEach(r => r.classList.add('ot-selected'));
		}
		const folderRow = selectedFolder && list.querySelector('.ot-folder[data-id="' + selectedFolder + '"]');
		if (folderRow) folderRow.classList.add('ot-selected');
	}

	function render() {
		if (editing) { needsRender = true; return; } // redrawn when the rename ends
		iconsOn = computeIconsOn();
		const scrollTop = list.scrollTop;
		const scrollLeft = list.scrollLeft;
		if (results) {
			list.textContent = '';
			list.appendChild(renderResults());
			list.scrollTop = scrollTop;
			list.scrollLeft = scrollLeft;
			if (multi.size) paintSelection();
			markDragged();
			return;
		}
		const view = T.filterTree(tree, query);
		const searching = !!query.trim();
		list.textContent = '';
		// The wrapper is as wide as the longest row, so long names scroll sideways.
		const wrap = el('div', 'ot-tree');
		view.roots.forEach(r => wrap.appendChild(folderItem(r, searching)));
		view.rootNotes.forEach(n => wrap.appendChild(noteRow(n)));
		if (!wrap.childNodes.length) {
			wrap.appendChild(el('div', 'ot-empty', searching ? 'No matches' : 'No notes yet'));
		}
		list.appendChild(wrap);
		list.scrollTop = scrollTop;
		list.scrollLeft = scrollLeft;
		if (multi.size) paintSelection();
		markDragged();
	}

	// Scrolls only vertically. Scrolling sideways to a long row would push the
	// expand arrows of shallower rows out of view.
	function scrollRowIntoView(row) {
		if (!row) return;
		const l = list.getBoundingClientRect();
		const r = row.getBoundingClientRect();
		if (r.top < l.top) list.scrollTop -= l.top - r.top;
		else if (r.bottom > l.bottom) list.scrollTop += r.bottom - l.bottom;
	}

	function setState(data, revealSelected) {
		state = data;
		if (data.fontSize) applyFontSize(data.fontSize);
		showIcons = data.showIcons !== false;
		showCounts = !!data.showCounts;
		applyFontFamily(data.fontFamily || '');
		applyTheme(data.themeVars);
		if (!state.nav) state.nav = { back: false, forward: false };
		renderNav();
		renderSync(data.sync);
		expanded = new Set(data.expanded || []);
		const sent = data.icons || {};
		Object.keys(sent).forEach(id => icons.set(id, sent[id]));
		const known = new Set(state.folders.map(f => f.id));
		for (const id of Array.from(icons.keys())) if (!known.has(id)) { icons.delete(id); iconNodes.delete(id); }
		tree = T.buildTree(state.folders, state.notes, state.sort); counts = null;
		pruneMulti();
		followNoteFolder(state.selected); // also picks up a note moved to another notebook
		if (selectedFolder && !tree.nodes.has(selectedFolder)) selectedFolder = '';
		if (pendingReveal && state.notes.some(n => n.id === pendingReveal)) {
			revealSelected = true; // the note we could not show earlier has arrived
			pendingReveal = '';
		}
		// revealNote redraws the tree itself, then scrolls to the row.
		if (revealSelected && state.selected) revealNote(state.selected, true);
		else render();
	}

	// Expands the folders above a note so it is visible, then scrolls to it.
	function revealNote(noteId, doRender) {
		let added = false;
		for (const id of T.ancestorIds(tree, noteId, state.notes)) {
			if (!expanded.has(id)) { expanded.add(id); added = true; }
		}
		if (added) persistExpanded();
		if (doRender || added) render(); else paintSelection();
		const row = list.querySelector('.ot-note[data-id="' + noteId + '"]');
		scrollRowIntoView(row);
	}

	webviewApi.onMessage(message => {
		const msg = message.message || message;
		if (msg.name === 'tree') {
			setState(msg.data, false);
		} else if (msg.name === 'focusSearch') {
			openSearch();
		} else if (msg.name === 'showCounts') {
			showCounts = !!msg.value;
			render();
		} else if (msg.name === 'showIcons') {
			showIcons = msg.value;
			render();
		} else if (msg.name === 'theme') {
			applyTheme(msg.vars);
		} else if (msg.name === 'fontFamily') {
			applyFontFamily(msg.value);
		} else if (msg.name === 'fontSize') {
			applyFontSize(msg.value);
		} else if (msg.name === 'sync') {
			renderSync(msg.sync);
		} else if (msg.name === 'nav') {
			state.nav = msg.nav;
			renderNav();
		} else if (msg.name === 'selected') {
			// A note opened some other way (history, a link) ends the multiselection.
			if (msg.id !== state.selected) { multi.clear(); anchor = null; }
			state.selected = msg.id;
			followNoteFolder(msg.id); // an empty notebook selects no note: keep the clicked one
			pendingReveal = msg.id && tree && !state.notes.some(n => n.id === msg.id) ? msg.id : '';
			if (msg.id && tree) revealNote(msg.id, false); else paintSelection();
			// Notebook rows can carry ot-selected too and come first: target the note.
			scrollRowIntoView(list.querySelector('.ot-note.ot-selected, .ot-result.ot-selected'));
		}
	});

	tree = T.buildTree([], [], state.sort);
	renderNav();
	render();
	send({ name: 'getTree' }).then(data => setState(data, true));
})();
