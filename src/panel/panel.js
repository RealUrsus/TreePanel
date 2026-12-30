(function() {
	const T = window.TreePanelLogic;
	const Q = window.TreePanelQuery;
	const app = document.getElementById('app');

	// ---- language ---------------------------------------------------------
	// The texts for Joplin's language: in the page when the panel is made, again
	// with each whole tree (getTree), and in a `strings` message when the
	// language is changed. Never write UI text here: use tr(key).
	let i18n = null;
	const tr = (key, vars) => i18n.tr(key, vars);
	function useStrings(data) {
		i18n = window.TreePanelI18n.translator(data);
		document.documentElement.lang = i18n.langTag || 'en';
	}
	let shownStrings = app.dataset.strings || '';
	try { useStrings(JSON.parse(shownStrings)); } catch (_e) { useStrings({}); } // the first getTree brings them

	let state = { folders: [], notes: [], expanded: [], selected: '', nav: { back: false, forward: false }, sort: { mode: 'name-asc', field: 'name', desc: false, folders: 'name-asc' }, todos: { showCompleted: true, onTop: true } };
	// [mode, label key]
	const SORT_OPTIONS = [
		['name-asc', 'sort.titleAsc'],
		['name-desc', 'sort.titleDesc'],
		['updated-desc', 'sort.modifiedDesc'],
		['updated-asc', 'sort.modifiedAsc'],
		['created-desc', 'sort.createdDesc'],
		['created-asc', 'sort.createdAsc'],
	];
	// Notebooks have their own sort: [mode, label key, tooltip key].
	const FOLDER_SORT_OPTIONS = [
		['name-asc', 'sort.titleAsc', ''],
		['name-desc', 'sort.titleDesc', ''],
		['active-desc', 'sort.active', 'sort.activeHelp'],
	];
	let query = '';
	let results = null; // ordered note ids from the search box, or null when search is off
	let searchSeq = 0;
	let showIcons = true;
	let showCounts = false;
	let editing = ''; // id of the item being renamed
	let pendingReveal = ''; // selected note the tree did not know yet
	let tree = null;
	// The notes the tree, Recent and the counts show: state.notes without the
	// completed to-dos when "Show completed to-dos" is off. Everything else
	// (search results, links, drag rules) uses state.notes.
	let shownNotes = [];
	let noteById = new Map(); // state.notes by id, rebuilt with the tree
	let trashNoteById = new Map(); // state.trash.notes by id, rebuilt with the tree
	let trashFolderById = new Map();
	let counts = null; // note counts per notebook, rebuilt whenever the tree changes
	// Joplin's Trash, shown as a node at the bottom of the tree (as in Joplin's
	// sidebar). TRASH_ID is the id Joplin itself gives its virtual Trash folder;
	// here it keys the node's open state and highlight.
	const TRASH_ID = 'de1e7ede1e7ede1e7ede1e7ede1e7ede';
	let trashTree = null; // buildTree() of the trashed items, or null when hidden
	// The Recent node at the top of the tree: Joplin's "All notes" sorted by
	// modified time and cut to the count set in the options (state.recent: 0
	// hides it, -1 means all). Its rows are the notes themselves (data-recent),
	// so the same note can have two rows: code that looks a row up by id must
	// say which one (rowFor, noteRowSelector).
	const RECENT_ID = 'ot-recent'; // its key in `expanded`; same id as in index.ts
	let recentList = [];
	// The Favorites node, above Recent: the notes and notebooks listed in the
	// plugin's map (state.favorites; null hides the node). Each favorite row
	// (data-favroot) stands for its target: every action acts on the target,
	// except Delete / "Remove from Favorites", which only removes the favorite.
	// The rows inside an expanded favorite notebook are ordinary rows (Delete
	// sends to the Trash). Every row in the section carries data-fav, so code
	// that looks a row up must say which section it wants (rowFor, sectionSel).
	const FAV_ID = 'ot-favorites'; // its key in `expanded`; same id as in index.ts
	// A favorite notebook's open state is its own, apart from the tree's.
	const favKey = id => 'fav:' + id;
	let favList = []; // [{ data, node }] (node: null for a note) for targets that exist now
	let favSet = new Set(); // ids of all favorites, shown or not
	let trashCounts = null;
	// The Searches node, below Recent: the saved searches (state.searches; null
	// hides the node). An open search lists its notes: the notes themselves, as in
	// Recent, with data-tag 'search:<id>' (also its open state in `expanded`).
	// See "saved searches" for how they run.
	const SEARCHES_ID = 'ot-searches'; // its key in `expanded`; same id as in index.ts
	const searchKey = id => 'search:' + id;
	const inSearch = it => !!it && !!it.tag && it.tag.startsWith('search:');
	const searchById = id => (state.searches || []).find(s => s.id === id);
	const searchTitle = s => s.alias || s.query;
	const searchRuns = new Map(); // search id -> what it found (runSearches)
	let pendingSearchReveal = ''; // a search just saved, to scroll to once it is drawn
	// The Archive node, above the Trash (state.archive; null: turned off). Its
	// notebooks are real, live ones drawn apart from the main tree: `tree` holds
	// the live side, `archiveTree` the archived one, `fullTree` all of them (for
	// looking notebooks up, for Favorites and for the drag rules). Rows inside the
	// Archive carry data-archive and are frozen: notes only open, notebooks only
	// recover. A notebook shown only because one below it is on this side is a
	// path row (data-path, in either tree): it expands and collapses, no more.
	// The same notes in Recent, Favorites, search and Tags view are not frozen.
	const ARCHIVE_ID = 'ot-archive'; // its key in `expanded`
	const archKey = id => 'arch:' + id; // open state inside the Archive, apart from the tree's
	let fullTree = null;
	let archiveTree = null; // null: no Archive node
	let archived = new Set(); // ids of all archived notebooks
	// Sharing (state.sharing), as sets: see rebuild().
	let shareRoots = new Set(); // shared notebooks: an icon, and they can't be moved
	let publishedIds = new Set();
	let readOnlyIds = new Set(); // notebooks someone shared with the user to read only
	let mainPaths = new Set(); // path rows of the main tree
	let archivePaths = new Set();
	let archiveNotes = []; // the shown notes inside, for the counts
	let archiveCounts = null;
	let mainNotes = [];
	let fullCounts = null;
	const inArchive = note => !!note && archived.has(note.parent_id);
	// The item for a note's own row: in the tree, or in the Archive.
	const noteItem = id => (inArchive(noteById.get(id)) ? { kind: 'note', id, archive: true } : { kind: 'note', id });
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
	// The row the keyboard acts on ({ kind, id }): the last row clicked, moved
	// to with the arrows, or the note opened. See "keyboard".
	let cursor = null;
	// A favorite row is kept apart from its target's other rows: different actions.
	const keyOf = it => (it.favRoot ? 'fav:' : it.archive ? 'arch:' : '') + it.kind + ':' + it.id;
	// ---- Tags view state. The panel shows notebooks (the tree) or tags, when
	// Tags view is enabled (state.tagsView). The view is the panel's own after
	// its first load; the plugin saves it. Each view keeps its own filter text.
	let viewMode = 'notebooks';
	let tagsEnabledBefore = false;
	let savedQuery = ''; // the filter text of the view not shown
	let tagEntries = []; // T.tagList(): [{ tag, notes }] in title order
	let tagEntryById = new Map();
	let tagById = new Map(); // every tag from the plugin, shown or not
	let selectedTag = ''; // highlighted tag (plain click or arrows)
	// Combined search: tags chosen with Ctrl/Cmd+click or Shift+click, in the
	// order chosen. From 2 of them a result list shows at the top.
	let tagPick = [];
	let pickMode = 'and'; // 'and' | 'or'
	let tagAnchor = ''; // where a Shift+click range of tags starts
	let pendingTagReveal = ''; // a new tag to scroll to once it is drawn
	const tagKey = id => 'tag:' + id; // a tag's key in `expanded`
	const tagMode = () => viewMode === 'tags' && !!(state.tagsView && state.tagsView.enabled);
	const showEmptyTags = () => !state.tagsView || state.tagsView.showEmpty !== false;
	// What a multiselection may hold together: never trashed, favorite, archived and other rows mixed.
	const groupOf = it => (it.trash ? 'trash' : it.favRoot ? 'fav' : it.archive ? 'archive' : 'live');
	// Rows with no action of their own are never part of one.
	const selectable = it => !isSectionHeader(it) && it.kind !== 'search' && !it.path && !(it.archive && it.kind === 'note');
	function followNoteFolder(noteId) {
		const note = noteId && noteById.get(noteId);
		if (note && note.parent_id) { selectedFolder = note.parent_id; return; }
		const trashed = noteId && trashNote(noteId);
		if (trashed) selectedFolder = trashTree.nodes.has(trashed.parent_id) ? trashed.parent_id : TRASH_ID;
	}
	const trashNote = id => (trashTree ? trashNoteById.get(id) || null : null);

	const ICON = {
		newSub: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M2 4a1 1 0 0 1 1-1h3l1.5 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1zM8 7v4M6 9h4" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		chevron: '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		back: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M13 8H3M7 4L3 8l4 4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		forward: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		newNote: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M7 3H4a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V9" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M12.2 2.8a1.2 1.2 0 0 1 1.7 1.7L8 10.4l-2.2.5.5-2.2z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		newTodo: '<svg viewBox="0 0 16 16" width="16" height="16"><rect x="3" y="3" width="10" height="10" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M5.5 8.2l1.8 1.8 3.3-3.6" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		bookmark: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M4.5 2.5h7a.8.8 0 0 1 .8.8v10.2L8 10.6l-4.3 2.9V3.3a.8.8 0 0 1 .8-.8z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>',
		notebooks: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M2 4a1 1 0 0 1 1-1h3l1.5 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>',
		newTag: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M2 3v3.2a1 1 0 0 0 .3.7l5 5a1 1 0 0 0 1.4 0l1.3-1.3M2 3a1 1 0 0 1 1-1h3.2a1 1 0 0 1 .7.3l3.3 3.3" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/><circle cx="4.7" cy="4.7" r=".9" fill="currentColor"/><path d="M12.3 8.5v5M9.8 11h5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',
		emptyTags: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M2.5 3.5v3.6a1 1 0 0 0 .3.7l5.4 5.4a1 1 0 0 0 1.4 0l3.6-3.6a1 1 0 0 0 0-1.4L7.8 2.8a1 1 0 0 0-.7-.3H3.5a1 1 0 0 0-1 1z" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round" stroke-dasharray="1.6 1.4"/><circle cx="5.3" cy="5.3" r="1" fill="currentColor"/></svg>',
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
		// Two synchronisation arrows broken apart, with a gap and a "!" between them.
		syncConflict: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M12.9 6.6A5 5 0 0 0 4 4.9M3.1 9.4A5 5 0 0 0 12 11.1" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><path d="M4 2.3v2.6h2.6M12 13.7v-2.6H9.4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 5.8v2.4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="8" cy="10.2" r=".7" fill="currentColor"/></svg>',
		syncing: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M13 8a5 5 0 0 1-8.9 3.1M3 8a5 5 0 0 1 8.9-3.1" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><path d="M12.2 2.4v2.8H9.4M3.8 13.6v-2.8h2.8" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		info: '<svg viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M8 7.3v3.6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="8" cy="5.2" r=".75" fill="currentColor"/></svg>',
		restore: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M3 8a5 5 0 1 0 1.5-3.5M3 2.5V5h2.5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		star: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M8 2.2l1.75 3.6 3.95.55-2.87 2.77.7 3.93L8 11.2l-3.53 1.85.7-3.93L2.3 6.35l3.95-.55z" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/></svg>',
		starOff: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M8 2.2l1.75 3.6 3.95.55-2.87 2.77.7 3.93L8 11.2l-3.53 1.85.7-3.93L2.3 6.35l3.95-.55z" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/><path d="M2.5 13.5l11-11" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>',
		archive: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M2 3h12v3H2zM3 6v6.5a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V6M6.5 8.8h3" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		recent: '<svg viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M8 4.8V8l2.2 1.4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		trash: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M2.5 4h11M6 4V2.5h4V4M4 4l.6 9a1 1 0 0 0 1 .9h4.8a1 1 0 0 0 1-.9L12 4M6.6 6.5v5M9.4 6.5v5" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		lock: '<svg viewBox="0 0 16 16" width="16" height="16"><rect x="3.5" y="7" width="9" height="6.5" rx="1" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',
		duplicate: '<svg viewBox="0 0 16 16" width="16" height="16"><rect x="5.5" y="5.5" width="8" height="8" rx="1" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M10.5 3.5v-.5a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h.5" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>',
		switchType: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M3 5.5h9M9.5 3l2.5 2.5L9.5 8M13 10.5H4M6.5 8L4 10.5 6.5 13" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		newWindow: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M8.5 2.5h5v5M13.5 2.5L8 8M11.5 10v2.5a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1H6" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		external: '<svg viewBox="0 0 16 16" width="16" height="16"><rect x="2" y="3" width="12" height="10" rx="1" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M2 5.5h12M5 8l1.5 1.5L5 11M8 11h3" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		exportIt: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M8 10V2.5M5 5.5l3-3 3 3M3 9.5v3a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-3" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		share: '<svg viewBox="0 0 16 16" width="16" height="16"><circle cx="12" cy="3.8" r="1.8" fill="none" stroke="currentColor" stroke-width="1.1"/><circle cx="4" cy="8" r="1.8" fill="none" stroke="currentColor" stroke-width="1.1"/><circle cx="12" cy="12.2" r="1.8" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M5.6 7.2l4.8-2.6M5.6 8.8l4.8 2.6" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>',
		publish: '<svg viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M2.4 8h11.2M8 2.4c3.2 3.2 3.2 8 0 11.2M8 2.4c-3.2 3.2-3.2 8 0 11.2" fill="none" stroke="currentColor" stroke-width="1.1"/></svg>',
		leave: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M7 2.5H3.5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1H7M6.5 8h7M10.8 5.2L13.5 8l-2.7 2.8" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		markdown: '<svg viewBox="0 0 16 16" width="16" height="16"><rect x="1.5" y="3.5" width="13" height="9" rx="1" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M4 10V6l2 2.2L8 6v4M11 6v4M9.6 8.6L11 10l1.4-1.4" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		editFolder: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M7 13H3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h3l1.5 1.5H13a1 1 0 0 1 1 1V7" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/><path d="M12.6 8.4a1 1 0 0 1 1.4 1.4l-3.6 3.6-1.9.5.5-1.9z" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/></svg>',
		back2: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M10 3L5 8l5 5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
	};

	// Items that came through synchronisation and are not decrypted yet have an
	// empty title. Shown as "Encrypted" with a lock, as Joplin does; they can't
	// be renamed or moved until decryption finishes.
	const isEncrypted = x => !!(x && x.encryption_applied);
	const titleOf = x => (x && x.title) || tr('common.untitled');
	const displayTitle = x => (isEncrypted(x) ? tr('common.encrypted') : titleOf(x));
	// Whether an item ({ kind, id, trash }) is not decrypted yet.
	const encryptedItem = it => isEncrypted(itemData(it));
	// Whether an item is in a notebook someone shared with the user to read only:
	// Joplin refuses to change it. (Items in the Trash have actions of their own.)
	const isReadOnly = it => !it.trash && readOnlyIds.has(it.kind === 'folder' ? it.id : (noteById.get(it.id) || {}).parent_id);
	// Can't be moved: read-only, or the top-level notebook of a share, which
	// Joplin keeps where it is.
	const staysPut = it => isReadOnly(it) || (it.kind === 'folder' && shareRoots.has(it.id));
	// Fills a row label for an encrypted item: lock icon and "Encrypted".
	function fillEncrypted(span) {
		span.classList.add('ot-encrypted');
		span.appendChild(el('span', 'ot-lock', ICON.lock));
		span.appendChild(document.createTextNode(tr('common.encrypted')));
	}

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
		const keep = d => { d.fontSize = next; };
		hold('fontSize', keep);
		clearTimeout(wheelTimer);
		wheelTimer = setTimeout(() => hold('fontSize', keep, send({ name: 'setFontSize', value: next })), 250);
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

	// Settings changed here ahead of the plugin (zoom, to-do options, empty
	// tags): a push built before the plugin saved the change would put the old
	// value back. Each change is laid over the pushes until a moment after the
	// plugin answered it (`sent`); without `sent`, until it is held again.
	const HOLD_GRACE = 1000;
	const held = new Map(); // name -> { apply(data), until }
	function hold(name, apply, sent) {
		const entry = { apply, until: Infinity };
		held.set(name, entry);
		const release = () => { entry.until = Date.now() + HOLD_GRACE; };
		if (sent) Promise.resolve(sent).then(release, release);
	}
	function applyHeld(data) {
		const now = Date.now();
		held.forEach((h, name) => { if (h.until < now) held.delete(name); else h.apply(data); });
	}
	const persistExpanded = () => send({ name: 'setExpanded', expanded: Array.from(expanded) });

	// Each icon is parsed once and then copied: a render makes one per row.
	const svgNodes = new Map(); // the icon's text -> its element
	function svgNode(svg) {
		if (!svgNodes.has(svg)) {
			const box = document.createElement('template');
			box.innerHTML = svg;
			svgNodes.set(svg, box.content.firstChild);
		}
		return document.importNode(svgNodes.get(svg), true);
	}

	// `content`: one of our icons, or a text.
	function el(tag, cls, content) {
		const e = document.createElement(tag);
		if (cls) e.className = cls;
		if (content && content.startsWith('<svg ')) e.appendChild(svgNode(content));
		else if (content) e.textContent = content;
		return e;
	}

	// Buttons with a fixed tooltip, and its key: see relabel().
	const labelled = [];
	// `key`: the tooltip's key; '' when the caller sets the tooltip itself.
	function iconButton(key, icon, onClick) {
		const b = el('button', 'ot-iconbtn', icon);
		if (key) { b.title = tr(key); labelled.push([b, key]); }
		b.addEventListener('click', onClick);
		return b;
	}

	// ---- skeleton -------------------------------------------------------
	const header = el('div', 'ot-header');
	const list = el('div', 'ot-list');
	list.addEventListener('scroll', () => list.classList.toggle('ot-hscrolled', list.scrollLeft > 0));

	// Filter box: narrows the tree by title. Can be turned off (applyShowFilter).
	const filter = el('input', 'ot-search');
	filter.type = 'search';
	filter.placeholder = tr('filter.notes');
	// Short delay: with many notes a one-letter filter matches most of them, and
	// rendering that on every key press makes typing lag.
	const FILTER_DELAY = 150;
	let filterTimer;
	filter.addEventListener('input', () => {
		clearTimeout(filterTimer);
		filterTimer = setTimeout(() => { query = filter.value; render(); }, FILTER_DELAY);
	});
	filter.addEventListener('keydown', e => {
		if (e.key === 'Escape') { clearTimeout(filterTimer); filter.value = ''; query = ''; render(); }
		// ↓ moves into the list (enterList): show the filter typed so far first.
		if (e.key === 'ArrowDown' && query !== filter.value) { clearTimeout(filterTimer); query = filter.value; render(); }
	});

	// Search box: like the one above Joplin's note list. Searches note titles and
	// text in all notebooks, as you type, and lists the results.
	const search = el('input', 'ot-search');
	search.type = 'text';
	search.spellcheck = false;
	let searchTimer;

	// True while the filter text limits the search box (setting searchScope). Not
	// in Tags view: the filter is about tag names there.
	const searchFiltered = () => !!state.filteredSearch && !tagMode() && !!query.trim();
	function renderSearchHint() {
		search.placeholder = tr(searchFiltered() ? 'search.placeholderFiltered' : 'search.placeholder');
	}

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
		// Save search: filled when the box holds a search that is saved already.
		saveBtn.style.display = state.searches && search.value.trim() ? '' : 'none';
		const saved = savedAlready();
		saveBtn.classList.toggle('ot-filled', !!saved);
		saveBtn.title = saved ? tr('searches.showSaved', { title: searchTitle(saved) }) : tr('searches.save');
	}

	// The saved search with the text of the search box, whatever its Type.
	function savedAlready() {
		if (!state.searches || !search.value.trim()) return undefined;
		const typed = Q.normalize(search.value, 'all');
		return state.searches.find(s => s.query === typed.query && s.queryMode === typed.queryMode);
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

	// Notebooks / Tags toggle: one button, first on the toolbar, shown when Tags
	// view is enabled. Like Joplin's Markdown / Rich Text toggle, its icon is the
	// view shown (folder or tag); a click shows the other one.
	const viewSwitch = iconButton('', ICON.notebooks, () => setView(tagMode() ? 'notebooks' : 'tags'));
	viewSwitch.classList.add('ot-viewswitch');
	viewSwitch.style.display = 'none';
	header.appendChild(viewSwitch);
	const backBtn = iconButton('toolbar.back', ICON.back, () => send({ name: 'navBack' }));
	const fwdBtn = iconButton('toolbar.forward', ICON.forward, () => send({ name: 'navForward' }));
	header.appendChild(backBtn);
	header.appendChild(fwdBtn);
	function renderNav() {
		backBtn.disabled = !state.nav.back;
		fwdBtn.disabled = !state.nav.forward;
	}
	const newButtons = [
		iconButton('toolbar.newNote', ICON.newNote, () => send({ name: 'newNote' })),
		iconButton('toolbar.newTodo', ICON.newTodo, () => send({ name: 'newNote', todo: true })),
		iconButton('toolbar.newNotebook', ICON.newFolder, () => send({ name: 'newFolder' })),
	];
	newButtons.forEach(b => header.appendChild(b));
	// New note and New to-do go into the notebook open in Joplin, and an open
	// archived note opens its notebook: off meanwhile, so nothing new lands there.
	function renderNewButtons() {
		const open = state.selected ? noteById.get(state.selected) : null;
		const frozen = inArchive(open);
		// The notebook a new note would go to: the selected one, else the open note's.
		const readOnly = readOnlyIds.has(fullTree && fullTree.nodes.has(selectedFolder) ? selectedFolder : open ? open.parent_id : '');
		['toolbar.newNote', 'toolbar.newTodo'].forEach((key, i) => {
			newButtons[i].disabled = frozen || readOnly;
			newButtons[i].title = frozen ? tr('archive.noNewNote') : readOnly ? tr('sharing.noNewNote') : tr(key);
		});
	}
	// Tags view: New tag (makes "Untitled tag" in the tree and opens its name
	// box) and the empty-tags switch, in place of the three above.
	const newTagBtn = iconButton('toolbar.newTag', ICON.newTag, newTag);
	const emptyTagsBtn = iconButton('', ICON.emptyTags, () => {
		const value = !showEmptyTags();
		state.tagsView = Object.assign({}, state.tagsView, { showEmpty: value });
		hold('showEmptyTags', d => { if (d.tagsView) d.tagsView = Object.assign({}, d.tagsView, { showEmpty: value }); },
			send({ name: 'setShowEmptyTags', value }));
		renderToolbar();
		rebuild();
		render();
	});
	header.appendChild(newTagBtn);
	header.appendChild(emptyTagsBtn);
	const sortBtn = iconButton('', ICON.sort, e => {
		e.stopPropagation();
		toggleSortMenu();
	});
	header.appendChild(sortBtn);
	// "All" means every node: notebooks, Recent, the Trash and its notebooks.
	// In Tags view both act on the tags only; in Notebooks view the tags keep theirs.
	const isTagKey = k => k.startsWith('tag:');
	header.appendChild(iconButton('toolbar.collapseAll', ICON.collapse, () => {
		const tags = tagMode();
		for (const k of Array.from(expanded)) if (isTagKey(k) === tags) expanded.delete(k);
		persistExpanded();
		render();
	}));
	header.appendChild(iconButton('toolbar.expandAll', ICON.expand, () => {
		if (tagMode()) {
			tagEntries.forEach(e => { if (e.notes.length) expanded.add(tagKey(e.tag.id)); });
			persistExpanded();
			render();
			return;
		}
		state.folders.forEach(f => expanded.add(f.id));
		if (state.recent) expanded.add(RECENT_ID);
		if (state.favorites) {
			expanded.add(FAV_ID);
			state.favorites.forEach(f => { if (f.type === 'folder') expanded.add(favKey(f.id)); });
		}
		if (state.searches) expanded.add(SEARCHES_ID); // not the searches in it: each would run
		if (archiveTree) {
			expanded.add(ARCHIVE_ID);
			for (const id of archiveTree.nodes.keys()) expanded.add(archKey(id));
		}
		if (state.trash) {
			expanded.add(TRASH_ID);
			state.trash.folders.forEach(f => expanded.add(f.id));
		}
		persistExpanded();
		render();
	}));
	// Synchronisation button, last on the toolbar: Joplin's own Synchronise command. The
	// plugin decides the state; a running synchronisation shows a spinning icon.
	const SYNC_ICONS = { synced: ICON.syncSynced, pending: ICON.syncPending, error: ICON.syncError, syncing: ICON.syncing };
	// Conflict icon: a separate marker just before the synchronisation button, shown only
	// while there are synchronisation conflicts. The hover lists them; a click
	// opens the first one (Joplin shows a conflict copy like any note).
	let firstConflict = '';
	const conflictBtn = iconButton('', ICON.syncConflict, () => { if (firstConflict) send({ name: 'openNote', id: firstConflict }); });
	conflictBtn.classList.add('ot-sync', 'ot-sync-conflict');
	conflictBtn.style.display = 'none';
	header.appendChild(conflictBtn);
	const syncBtn = iconButton('', ICON.syncPending, () => send({ name: 'synchronize' }));
	syncBtn.classList.add('ot-sync');
	header.appendChild(syncBtn);

	function renderConflicts(c) {
		const total = c ? c.notes + c.attachments : 0;
		conflictBtn.style.display = total ? '' : 'none';
		if (!total) { firstConflict = ''; return; }
		const lines = [tr('conflicts.title')];
		const more = (shown, count) => { if (count > shown) lines.push('  ' + tr('conflicts.more', { n: count - shown })); };
		if (c.notes) {
			lines.push('', tr('conflicts.notes', { n: c.notes }));
			for (const it of c.noteItems) lines.push('  • ' + titleOf(it) + (it.folder ? ' (' + it.folder + ')' : '') + (it.hasOriginal ? '' : ' ' + tr('conflicts.originalGone')));
			more(c.noteItems.length, c.notes);
			lines.push(tr('conflicts.notesHelp'));
		}
		if (c.attachments) {
			lines.push('', tr('conflicts.attachments', { n: c.attachments }));
			for (const it of c.attachmentItems) lines.push('  • ' + titleOf(it));
			more(c.attachmentItems.length, c.attachments);
			lines.push(tr('conflicts.attachmentsHelp', { folder: c.attachmentsFolder }));
		}
		firstConflict = (c.noteItems[0] || c.attachmentItems[0] || {}).id || '';
		lines.push('', tr('conflicts.click'));
		conflictBtn.title = lines.join('\n');
	}
	let syncIconShown = '';
	function renderSync(s) {
		syncBtn.style.display = s && s.visible ? '' : 'none';
		renderConflicts(s && s.visible ? s.conflicts : null);
		if (!s || !s.visible) return;
		const status = s.syncing ? 'syncing' : (SYNC_ICONS[s.status] ? s.status : 'pending');
		if (status !== syncIconShown) { syncBtn.innerHTML = SYNC_ICONS[status]; syncIconShown = status; }
		syncBtn.classList.toggle('ot-sync-error', status === 'error');
		syncBtn.classList.toggle('ot-sync-pending', status === 'pending');
		syncBtn.classList.toggle('ot-sync-running', status === 'syncing');
		const label = tr(s.syncing ? 'sync.running'
			: status === 'synced' ? 'sync.synced'
				: status === 'error' ? 'sync.failed'
					: 'sync.pending');
		const last = s.last ? new Date(s.last).toLocaleString(i18n.localeTag) : tr('sync.lastUnknown');
		syncBtn.title = label + '\n' + tr('sync.last', { time: last }) + (s.syncing ? '' : '\n' + tr('sync.click'));
	}
	renderSync(null);
	const searchBar = el('div', 'ot-searchwrap ot-searchbar');
	const searchRow = el('div', 'ot-searchrow');
	const searchIcon = el('span', 'ot-searchicon', ICON.search);
	const clearBtn = iconButton('search.clear', ICON.close, () => {
		clearSearch();
		search.focus();
	});
	clearBtn.classList.add('ot-clear');
	const saveBtn = iconButton('', ICON.bookmark, () => {
		const saved = savedAlready();
		if (saved) showSearch(saved.id); else newSearch(search.value);
	});
	saveBtn.classList.add('ot-savesearch');
	searchRow.appendChild(searchIcon);
	searchRow.appendChild(search);
	searchRow.appendChild(saveBtn);
	searchRow.appendChild(clearBtn);
	searchBar.appendChild(searchRow);
	updateClear();
	renderSearchHint();

	const filterWrap = el('div', 'ot-searchwrap');
	filterWrap.appendChild(filter);

	app.appendChild(header);
	app.appendChild(searchBar);
	app.appendChild(filterWrap);
	app.appendChild(list);

	// Shows or hides the filter box (setting showFilter). Hidden, both views lose
	// their filter text: the tree must not stay filtered with nothing to show why.
	// The caller draws the tree.
	let showFilter = true;
	function applyShowFilter(show) {
		showFilter = show;
		filterWrap.hidden = !show;
		searchBar.classList.toggle('ot-lastbar', !show);
		if (show) return;
		clearTimeout(filterTimer);
		filter.value = '';
		query = '';
		savedQuery = '';
	}

	// ---- sort menu ------------------------------------------------------
	const menu = el('div', 'ot-menu');
	menu.style.display = 'none';
	document.body.appendChild(menu);
	// Two groups with one choice each (radio marks), NOTEBOOKS and NOTES, then
	// the to-do options (check boxes).
	function toggleSortMenu() {
		if (menu.style.display !== 'none') { menu.style.display = 'none'; return; }
		menu.textContent = '';
		const group = (heading, options, current, message) => {
			menu.appendChild(el('div', 'ot-menuhead', heading));
			for (const [mode, label, tip] of options) {
				const item = el('div', 'ot-menuitem ot-radio' + (mode === current ? ' ot-checked' : ''));
				item.textContent = tr(label);
				if (tip) item.title = tr(tip);
				item.addEventListener('click', () => {
					menu.style.display = 'none';
					if (mode !== current) send({ name: message, mode });
				});
				menu.appendChild(item);
			}
			menu.appendChild(el('div', 'ot-ctxsep'));
		};
		if (!tagMode()) group(tr('sort.notebooks'), FOLDER_SORT_OPTIONS, folderSortMode(), 'setFolderSort');
		group(tr('sort.notes'), SORT_OPTIONS, state.sort.mode, 'setSort');
		// Joplin's two to-do options, as in its View menu. Applied at once here;
		// the plugin saves them and sends the tree again.
		for (const [key, label] of [['showCompleted', 'todos.showCompleted'], ['onTop', 'todos.onTop']]) {
			const item = el('div', 'ot-menuitem ot-check' + (state.todos[key] ? ' ot-checked' : ''));
			item.textContent = tr(label);
			item.addEventListener('click', () => {
				menu.style.display = 'none';
				const value = !state.todos[key];
				state.todos = Object.assign({}, state.todos, { [key]: value });
				rebuild();
				render();
				hold('todos.' + key, d => { d.todos = Object.assign({}, d.todos, { [key]: value }); },
					send({ name: 'setTodoOption', key, value }));
			});
			menu.appendChild(item);
		}
		menu.style.display = 'block';
	}
	document.addEventListener('click', () => { menu.style.display = 'none'; });

	const folderSortMode = () => (state.sort && state.sort.folders) || 'name-asc';
	const optionLabel = (options, mode) => { const o = options.find(x => x[0] === mode); return o ? tr(o[1]) : ''; };
	// The sort button names both choices once notebooks are not on the default.
	function renderSortTitle() {
		const folders = folderSortMode();
		sortBtn.title = folders === 'name-asc' ? tr('toolbar.sort')
			: tr('toolbar.sortBoth', { notebooks: optionLabel(FOLDER_SORT_OPTIONS, folders), notes: optionLabel(SORT_OPTIONS, state.sort.mode) });
	}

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
		if (item.kind === 'tag') {
			// Rename is Joplin's own prompt (a new tag is named in the tree, see
			// newTag); Delete removes the tag from every note (asks first).
			add(ICON.rename, tr('menu.rename'), '', () => send({ name: 'renameTag', id: item.id }));
			addExternalLink(add, 'openTag', [item.id]);
			add(ICON.trash, tr('menu.deleteTag'), 'ot-danger', () => send({ name: 'deleteTag', id: item.id }));
			placeMenu(x, y);
			return;
		}
		if (item.kind === 'searches') {
			add(ICON.bookmark, tr('menu.newSearch'), '', () => newSearch(''));
			placeMenu(x, y);
			return;
		}
		if (item.kind === 'search') {
			const saved = searchById(item.id);
			add(ICON.editFolder, tr('menu.editSearch'), '', () => send({ name: 'editSearch', id: item.id }));
			add(ICON.rename, tr('menu.rename'), '', () => startRename(item, row));
			add(ICON.duplicate, tr('menu.copyQuery'), '', () => copy(saved && queryText(saved)));
			add(ICON.syncing, tr('menu.refreshSearch'), '', () => refreshSearch(item.id));
			ctx.appendChild(el('div', 'ot-ctxsep'));
			add(ICON.trash, tr('menu.deleteTag'), 'ot-danger', () => send({ name: 'deleteSearch', id: item.id }));
			placeMenu(x, y);
			return;
		}
		if (item.kind === 'trash') {
			add(ICON.trash, tr('menu.emptyTrash'), 'ot-danger', () => send({ name: 'emptyTrash' }));
			placeMenu(x, y);
			return;
		}
		if (item.trash) {
			// Trashed items: only what Joplin's Trash offers.
			const one = [{ kind: item.kind, id: item.id }];
			add(ICON.restore, tr('menu.restore'), '', () => send({ name: 'restore', items: one }));
			add(ICON.trash, tr('menu.deleteForever'), 'ot-danger', () => send({ name: 'deletePermanently', items: one }));
			placeMenu(x, y);
			return;
		}
		if (item.archive) {
			// In the Archive only notebooks have a menu, with only Recover in it.
			add(ICON.restore, tr('menu.recover', { n: 1 }), '', () => send({ name: 'recover', ids: [item.id] }));
			placeMenu(x, y);
			return;
		}
		const data = itemData(item);
		const encrypted = isEncrypted(data);
		// Shared with the user to read only: nothing that would change it.
		const writable = !isReadOnly(item);
		if (item.kind === 'folder' && writable) {
			add(ICON.newNote, tr('toolbar.newNote'), '', () => {
				expanded.add(item.id);
				persistExpanded();
				send({ name: 'newNoteIn', id: item.id });
			});
			add(ICON.newTodo, tr('toolbar.newTodo'), '', () => {
				expanded.add(item.id);
				persistExpanded();
				send({ name: 'newNoteIn', id: item.id, todo: true });
			});
			add(ICON.newSub, tr('menu.newSubNotebook'), '', () => {
				expanded.add(item.id);
				persistExpanded();
				send({ name: 'newSubFolder', id: item.id });
			});
			ctx.appendChild(el('div', 'ot-ctxsep'));
			// Joplin's notebook dialog: title, icon and parent.
			if (!encrypted) add(ICON.editFolder, tr('menu.editNotebook'), '', () => send({ name: 'editFolder', id: item.id }));
		}
		const one = [{ kind: item.kind, id: item.id }];
		if (item.kind === 'note') {
			if (!encrypted) add(ICON.newWindow, tr('menu.newWindow'), '', () => send({ name: 'openInNewWindow', id: item.id }));
			// Joplin's toggle: starts external editing, or stops it if it runs.
			if (!encrypted && writable) add(ICON.external, tr('menu.externalEdit'), '', () => send({ name: 'externalEdit', id: item.id }));
			ctx.appendChild(el('div', 'ot-ctxsep'));
		}
		// Not decrypted yet: no title to edit, and Joplin can't save it elsewhere.
		if (!encrypted) {
			if (writable) add(ICON.rename, tr('menu.rename'), '', () => startRename(item, row));
			if (!staysPut(item)) add(ICON.move, tr('menu.move'), '', () => openMovePicker(one));
		}
		if (item.kind === 'note') {
			if (!encrypted && writable) {
				add(ICON.duplicate, tr('menu.duplicate'), '', () => send({ name: 'duplicateNotes', ids: [item.id] }));
				add(ICON.switchType, data && data.is_todo ? tr('menu.toNote') : tr('menu.toTodo'), '', () => send({ name: 'toggleNoteType', ids: [item.id] }));
			}
			if (!encrypted) add(ICON.tag, tr('menu.tags', { n: 1 }), '', () => openTags([item.id]));
			ctx.appendChild(el('div', 'ot-ctxsep'));
			addCopyItems(add, [item.id]);
			if (!encrypted && writable) addConvert(add, [item.id]);
			if (!encrypted) addPublishNotes(add, [item.id]);
			if (!encrypted) add(ICON.exportIt, tr('menu.export'), 'ot-submenu', () => showExportMenu(x, y, 'note', [item.id], () => showContextMenu(x, y, item, row)));
			if (!encrypted) add(ICON.info, tr('menu.noteProperties'), '', () => send({ name: 'noteProperties', id: item.id }));
		} else {
			if (!encrypted) {
				addSharingItems(add, item.id);
				add(ICON.exportIt, tr('menu.export'), 'ot-submenu', () => showExportMenu(x, y, 'folder', [item.id], () => showContextMenu(x, y, item, row)));
			}
			addExternalLink(add, 'openFolder', [item.id]);
		}
		if (state.favorites) ctx.appendChild(el('div', 'ot-ctxsep'));
		addFavoriteItem(add, item);
		if (canArchive([item])) add(ICON.archive, tr('menu.archive', { n: 1 }), '', () => send({ name: 'archive', ids: [item.id] }));
		// A favorite row: Delete would mean the target, so only the favorite goes.
		if (!item.favRoot && writable) add(ICON.trash, tr('menu.delete'), 'ot-danger', () => send({ name: 'delete', items: one }));
		placeMenu(x, y);
	}

	// Archive is offered on notebooks of the main tree only (not in Favorites).
	const canArchive = items => !!state.archive && items.length > 0 && items.every(it => it.kind === 'folder' && groupOf(it) === 'live' && !it.fav && !archived.has(it.id));

	// "Add to Favorites" or "Remove from Favorites", when Favorites are shown.
	function addFavoriteItem(add, item) {
		if (!state.favorites) return;
		if (item.favRoot || favSet.has(item.id)) add(ICON.starOff, tr('menu.removeFavorite'), '', () => send({ name: 'favRemove', ids: [item.id] }));
		else add(ICON.star, tr('menu.addFavorite'), '', () => send({ name: 'favAdd', items: [{ kind: item.kind, id: item.id }] }));
	}

	// Joplin's sharing dialogs, on the notebooks Joplin offers them for
	// (state.sharing, null when the synchronisation target can't share).
	function addSharingItems(add, id) {
		const s = state.sharing;
		if (!s) return;
		const open = !s.blocked.includes(id);
		if (s.share && open) add(ICON.share, tr('menu.shareNotebook'), '', () => send({ name: 'shareFolder', id }));
		if (s.leave.includes(id)) add(ICON.leave, tr('menu.leaveNotebook'), '', () => send({ name: 'leaveFolder', id }));
		if (s.publish && open) add(ICON.publish, tr('menu.publishNotebook'), '', () => send({ name: 'publishFolder', id }));
	}
	function addPublishNotes(add, ids) {
		if (state.sharing) add(ICON.publish, tr('menu.publishNotes', { n: ids.length }), '', () => send({ name: 'publishNotes', ids }));
	}

	// Convert to Markdown, for the HTML notes among these (state.canConvert:
	// Joplin is new enough).
	const MARKUP_HTML = 2;
	function addConvert(add, ids) {
		const html = ids.filter(id => (noteById.get(id) || {}).markup_language === MARKUP_HTML);
		if (state.canConvert && html.length) add(ICON.markdown, tr('menu.convertToMarkdown', { n: html.length }), '', () => send({ name: 'convertNotes', ids: html }));
	}

	// Joplin's external links: they open a note, a notebook or a tag (`command`)
	// from another application. The plugin writes the clipboard: the webview's
	// own clipboard access is not reliable.
	const copy = text => { if (text) send({ name: 'copyText', text }); };
	function addExternalLink(add, command, ids) {
		add(ICON.link, tr('menu.copyExternalLink', { n: ids.length }), '', () => copy(ids.map(id => 'joplin://x-callback-url/' + command + '?id=' + id).join('\n')));
	}

	// Copy Markdown link(s) and Copy external link(s) of notes.
	function addCopyItems(add, noteIds) {
		add(ICON.link, tr('menu.copyMarkdownLink', { n: noteIds.length }), '', () => copy(linksTo(noteIds)));
		addExternalLink(add, 'openNote', noteIds);
	}

	// Export formats ([format, label key]), with Joplin's names. Notes: exportPdf asks for the file
	// itself; the others go to a folder the plugin asks for. JEX is a single
	// file, which Joplin's exportNotes command can't write: notebooks only.
	const EXPORT_FORMATS = {
		note: [['pdf', 'export.pdf'], ['md', 'export.md'], ['md_frontmatter', 'export.mdFrontMatter'], ['html', 'export.html'], ['raw', 'export.raw']],
		folder: [['jex', 'export.jex'], ['md', 'export.md'], ['md_frontmatter', 'export.mdFrontMatter'], ['html', 'export.html'], ['raw', 'export.raw']],
	};

	// The Export submenu, drawn in place of the menu (the panel is usually too
	// narrow for a menu beside it). Back returns to the menu it came from.
	function showExportMenu(x, y, kind, ids, back) {
		closeContextMenu();
		const add = menuAdder();
		ctx.appendChild(el('div', 'ot-ctxtitle', tr(kind === 'note' ? 'menu.exportNotesAs' : 'menu.exportNotebooksAs', { n: ids.length })));
		for (const [format, label] of EXPORT_FORMATS[kind]) {
			add(ICON.exportIt, tr(label), '', () => send({ name: kind === 'note' ? 'exportNotes' : 'exportFolders', ids, format }));
		}
		ctx.appendChild(el('div', 'ot-ctxsep'));
		add(ICON.back2, tr('menu.back'), '', back);
		placeMenu(x, y);
	}

	// The menu for a multiselection: only what makes sense for many items.
	function showMultiMenu(x, y) {
		closeContextMenu();
		const items = Array.from(multi.values());
		const noteIds = items.filter(it => it.kind === 'note').map(it => it.id);
		const add = menuAdder();
		const n = items.length;
		ctx.appendChild(el('div', 'ot-ctxtitle', tr('menu.selected', { n })));
		if (items.some(it => it.trash)) {
			// A multiselection never mixes trashed and other items (see toggleMulti).
			const refs = items.map(it => ({ kind: it.kind, id: it.id }));
			add(ICON.restore, tr('menu.restoreItems', { n }), '', () => send({ name: 'restore', items: refs }));
			add(ICON.trash, tr('menu.deleteItemsForever', { n }), 'ot-danger', () => send({ name: 'deletePermanently', items: refs }));
			placeMenu(x, y);
			return;
		}
		if (items[0].archive) {
			add(ICON.restore, tr('menu.recover', { n }), '', () => send({ name: 'recover', ids: items.map(it => it.id) }));
			placeMenu(x, y);
			return;
		}
		// Items not decrypted yet can't be moved, duplicated, switched or exported.
		const plain = items.filter(it => !encryptedItem(it));
		const plainNotes = plain.filter(it => it.kind === 'note').map(it => it.id);
		const plainFolders = plain.filter(it => it.kind === 'folder').map(it => it.id);
		// Nor can items shared to read only, and those can't be deleted either.
		const ownNotes = plain.filter(it => it.kind === 'note' && !isReadOnly(it)).map(it => it.id);
		const movable = plain.filter(it => !staysPut(it));
		const deletable = items.filter(it => !isReadOnly(it));
		if (noteIds.length) {
			if (ownNotes.length) {
				add(ICON.duplicate, tr('menu.duplicateNotes', { n: ownNotes.length }), '', () => send({ name: 'duplicateNotes', ids: ownNotes }));
				add(ICON.switchType, tr('menu.switchType'), '', () => send({ name: 'toggleNoteType', ids: ownNotes }));
			}
			if (plainNotes.length) add(ICON.tag, tr('menu.tags', { n: plainNotes.length }), '', () => openTags(plainNotes));
			ctx.appendChild(el('div', 'ot-ctxsep'));
			addCopyItems(add, noteIds);
			addConvert(add, ownNotes);
			if (plainNotes.length) addPublishNotes(add, plainNotes);
		}
		// One kind at a time: Joplin exports notes and notebooks with different commands.
		const reopen = () => showMultiMenu(x, y);
		if (plainNotes.length) add(ICON.exportIt, tr('menu.exportNotes', { n: plainNotes.length }), 'ot-submenu', () => showExportMenu(x, y, 'note', plainNotes, reopen));
		if (plainFolders.length) add(ICON.exportIt, tr('menu.exportNotebooks', { n: plainFolders.length }), 'ot-submenu', () => showExportMenu(x, y, 'folder', plainFolders, reopen));
		if (movable.length) add(ICON.move, tr('menu.moveItems', { n: movable.length }), '', () => openMovePicker(movable));
		if (state.favorites) ctx.appendChild(el('div', 'ot-ctxsep'));
		if (items[0].favRoot) {
			// Favorite rows (never mixed with others, see groupOf): only the favorites go.
			add(ICON.starOff, tr('menu.removeFavorites', { n }), '', () => send({ name: 'favRemove', ids: items.map(it => it.id) }));
			placeMenu(x, y);
			return;
		}
		const toAdd = state.favorites ? items.filter(it => !favSet.has(it.id)) : [];
		if (toAdd.length) add(ICON.star, tr('menu.addFavorites', { n: toAdd.length }), '', () => send({ name: 'favAdd', items: toAdd.map(it => ({ kind: it.kind, id: it.id })) }));
		if (canArchive(items)) add(ICON.archive, tr('menu.archive', { n }), '', () => send({ name: 'archive', ids: items.map(it => it.id) }));
		if (deletable.length) add(ICON.trash, tr('menu.deleteItems', { n: deletable.length }), 'ot-danger', () => send({ name: 'delete', items: deletable.map(it => ({ kind: it.kind, id: it.id })) }));
		placeMenu(x, y);
	}

	// ---- "Move to notebook" picker ----------------------------------------
	// `picked` is a list of { kind, id }: one item, or a multiselection.
	function openMovePicker(picked) {
		// Same rules as drag and drop: not where it already is, and a notebook
		// can't go into itself or anything below it.
		const items = T.normalizeDrag(fullTree, picked.filter(it => !encryptedItem(it)), state.notes);
		if (!items.length) return;
		// "Top level" only makes sense when only notebooks move.
		const isFolder = items.every(it => it.kind === 'folder');
		const order = []; // notebooks in tree order, with their depth
		if (isFolder) order.push({ folder: { id: '', title: tr('move.topLevel') }, depth: 0 });
		const walk = (nodes, depth) => nodes.forEach(n => { order.push({ folder: n.folder, depth }); walk(n.folders, depth + 1); });
		walk(tree.roots, isFolder ? 1 : 0);
		const disabled = e => !canMoveTo(items, e.folder.id); // also the archived notebooks shown as a path

		const modal = el('div', 'ot-modal');
		const dialog = el('div', 'ot-dialog');
		dialog.appendChild(el('div', 'ot-dialog-title', picked.length > 1 ? tr('move.items', { n: picked.length }) : isFolder ? tr('move.notebook') : tr('move.note')));
		const input = el('input', 'ot-dialog-input');
		input.type = 'text';
		input.placeholder = tr('move.filter');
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
			shown = order.filter(e => !q || displayTitle(e.folder).toLowerCase().includes(q));
			active = Math.max(0, shown.findIndex(e => !disabled(e)));
			list.textContent = '';
			if (!shown.length) list.appendChild(el('div', 'ot-empty', tr('move.none')));
			shown.forEach((entry, i) => {
				const row = el('div', 'ot-pick' + (disabled(entry) ? ' ot-disabled' : '') + (i === active ? ' ot-active' : ''));
				row.style.paddingLeft = (0.5 + (q ? 0 : entry.depth) * 1.1) + 'em';
				row.textContent = entry.folder.id ? displayTitle(entry.folder) : entry.folder.title;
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

	// ---- Tags box -------------------------------------------------------------
	// Right-click > Tags. While Tags view is enabled it is the panel's own box:
	// a filter field over a scrolling list of every tag with check boxes, empty
	// tags included (Joplin's box only offers tags some note has already, so a
	// tag made with New tag could not be picked there). Ticked = the note has it;
	// with several notes, half-ticked = some of them have it. Tags the notes have
	// are listed first, then the rest, by name (the order is fixed when the box
	// opens, so rows don't jump while ticking). A typed name no tag has offers
	// "Create tag". Enter: the highlighted row (↑/↓), else the tag of that exact
	// name or a new one, else (empty field) saves, like OK. Escape cancels.
	// Otherwise (Tags view off) it is Joplin's own box (setTags), as before.
	// One box at a time: a second Tags while the first is loading or open does
	// nothing (two boxes would both act on every key).
	let tagsBoxOpen = false;
	function openTags(noteIds) {
		if (!(state.tagsView && state.tagsView.enabled)) { send({ name: 'setTags', ids: noteIds }); return; }
		if (tagsBoxOpen) return;
		tagsBoxOpen = true;
		send({ name: 'noteTags', ids: noteIds }).then(res => {
			if (!res || !Array.isArray(res.tags)) { tagsBoxOpen = false; send({ name: 'setTags', ids: noteIds }); return; }
			// The plugin counts only the notes it can tag (live, decrypted).
			const total = typeof res.notes === 'number' ? res.notes : noteIds.length;
			if (!total) { tagsBoxOpen = false; return; } // none left to tag (trashed meanwhile)
			const counts = res.counts || {};
			const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
			const initial = new Map(); // id -> 'all' | 'some' | 'none'
			for (const t of res.tags) {
				const n = counts[t.id] || 0;
				initial.set(t.id, n >= total ? 'all' : n > 0 ? 'some' : 'none');
			}
			const byName = (a, b) => collator.compare(a.title, b.title);
			const rows = res.tags.filter(t => initial.get(t.id) !== 'none').sort(byName)
				.concat(res.tags.filter(t => initial.get(t.id) === 'none').sort(byName))
				.map(t => ({ id: t.id, title: t.title, state: initial.get(t.id), first: initial.get(t.id) }));
			const created = []; // typed new tags: { title, state }

			const modal = el('div', 'ot-modal');
			const dialog = el('div', 'ot-dialog ot-tagsbox');
			dialog.appendChild(el('div', 'ot-dialog-title', tr('menu.tags', { n: total })));
			const input = el('input', 'ot-dialog-input');
			input.type = 'text';
			input.placeholder = tr('tagsBox.filter');
			const summary = el('div', 'ot-boxsummary');
			const list = el('div', 'ot-dialog-list ot-checklist');
			const buttons = el('div', 'ot-dialog-buttons');
			const cancelBtn = el('button', 'ot-dialog-btn', tr('common.cancel'));
			const okBtn = el('button', 'ot-dialog-btn ot-primary', tr('common.ok'));
			buttons.appendChild(cancelBtn);
			buttons.appendChild(okBtn);
			[input, summary, list, buttons].forEach(n => dialog.appendChild(n));
			modal.appendChild(dialog);
			document.body.appendChild(modal);

			let shown = []; // { row } or { create: title }
			let active = -1;
			const close = () => { tagsBoxOpen = false; document.removeEventListener('keydown', onKey, true); modal.remove(); };
			const save = () => {
				close();
				const add = rows.filter(r => r.state === 'all' && r.first !== 'all').map(r => ({ id: r.id }))
					.concat(created.filter(c => c.state === 'all').map(c => ({ title: c.title })));
				const remove = rows.filter(r => r.state === 'none' && r.first !== 'none').map(r => r.id);
				if (add.length || remove.length) send({ name: 'saveNoteTags', ids: noteIds, add, remove });
			};
			// A click cycles: unticked <-> ticked; a half-ticked tag goes ticked,
			// unticked, then back to half-ticked (left as it is).
			const cycle = r => {
				if (r.first === 'some') r.state = r.state === 'some' ? 'all' : r.state === 'all' ? 'none' : 'some';
				else r.state = r.state === 'all' ? 'none' : 'all';
			};
			const exact = title => {
				const q = title.toLowerCase();
				return rows.find(r => r.title.toLowerCase() === q) || created.find(c => c.title.toLowerCase() === q);
			};
			const drawSummary = () => {
				const on = rows.filter(r => r.state === 'all').length + created.filter(c => c.state === 'all').length;
				const some = rows.filter(r => r.state === 'some').length;
				summary.textContent = tr('tagsBox.tags', { n: rows.length + created.length }) + ' · ' + tr('tagsBox.ticked', { n: on }) + (some ? ' · ' + tr('tagsBox.some', { n: some }) : '');
			};
			const checkRow = (item, i) => {
				const row = el('label', 'ot-tagcheck' + (i === active ? ' ot-active' : ''));
				const box = document.createElement('input');
				box.type = 'checkbox';
				box.checked = item.state === 'all';
				box.indeterminate = item.state === 'some';
				box.tabIndex = -1;
				row.appendChild(box);
				const label = el('span', 'ot-checklabel');
				label.textContent = item.title;
				row.appendChild(label);
				if (!item.id) row.appendChild(el('span', 'ot-checknote', tr('tagsBox.new')));
				row.addEventListener('mousedown', e => e.preventDefault()); // keeps the focus in the field
				row.addEventListener('click', e => { e.preventDefault(); toggle(item); });
				return row;
			};
			const draw = () => {
				const typed = input.value.trim();
				const q = typed.toLowerCase();
				shown = [];
				if (typed && !exact(typed)) shown.push({ create: typed });
				for (const c of created) if (!q || c.title.toLowerCase().includes(q)) shown.push({ item: c });
				let split = -1; // the divider between the notes' tags and the rest
				rows.forEach(r => {
					if (q && !r.title.toLowerCase().includes(q)) return;
					if (split < 0 && r.first === 'none' && shown.some(s => s.item && s.item.first && s.item.first !== 'none')) split = shown.length;
					shown.push({ item: r });
				});
				if (active >= shown.length) active = shown.length - 1;
				list.textContent = '';
				if (!shown.length) list.appendChild(el('div', 'ot-empty', rows.length ? tr('tags.noMatches') : tr('tags.none')));
				shown.forEach((s, i) => {
					if (i === split) list.appendChild(el('div', 'ot-checksep'));
					if (s.create) {
						const row = el('div', 'ot-tagcheck ot-create' + (i === active ? ' ot-active' : ''));
						row.appendChild(el('span', 'ot-createplus', '+'));
						const label = el('span', 'ot-checklabel');
						label.textContent = tr('tagsBox.create', { title: s.create });
						row.appendChild(label);
						row.addEventListener('mousedown', e => e.preventDefault());
						row.addEventListener('click', () => create(s.create));
						list.appendChild(row);
					} else list.appendChild(checkRow(s.item, i));
				});
				drawSummary();
			};
			const toggle = item => {
				if (item.id) cycle(item);
				else item.state = item.state === 'all' ? 'none' : 'all';
				draw();
				input.focus();
			};
			const create = title => {
				if (!exact(title)) created.push({ title, state: 'all' });
				input.value = '';
				active = -1;
				draw();
				input.focus();
			};
			const highlight = () => {
				const nodes = [...list.querySelectorAll('.ot-tagcheck')];
				nodes.forEach((c, i) => c.classList.toggle('ot-active', i === active));
				const a = nodes[active];
				if (a && a.scrollIntoView) a.scrollIntoView({ block: 'nearest' });
			};
			function onKey(e) {
				if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
				else if (e.key === 'Enter') {
					e.preventDefault();
					const typed = input.value.trim();
					const s = shown[active];
					if (s) { if (s.create) create(s.create); else toggle(s.item); }
					else if (typed) {
						const same = exact(typed);
						if (same) { toggle(same); input.value = ''; draw(); } else create(typed);
					} else save();
				} else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
					e.preventDefault();
					if (!shown.length) return;
					active = e.key === 'ArrowDown' ? Math.min(shown.length - 1, active + 1) : Math.max(0, active - 1);
					highlight();
				}
			}
			document.addEventListener('keydown', onKey, true);
			modal.addEventListener('mousedown', e => { if (e.target === modal) close(); });
			cancelBtn.addEventListener('click', close);
			okBtn.addEventListener('click', save);
			input.addEventListener('input', () => { active = -1; draw(); });
			draw();
			input.focus({ preventScroll: true });
		}).catch(() => { tagsBoxOpen = false; send({ name: 'setTags', ids: noteIds }); });
	}

	document.addEventListener('click', closeContextMenu);
	document.addEventListener('contextmenu', e => { if (!e.target.closest || !e.target.closest('[data-kind]')) closeContextMenu(); });
	document.addEventListener('keydown', e => {
		if (e.key !== 'Escape') return;
		if (ctx.style.display !== 'none') closeContextMenu();
		else if (!(e.target && e.target.tagName === 'INPUT')) { clearMulti(); clearPick(true); }
	});
	window.addEventListener('blur', closeContextMenu);
	window.addEventListener('resize', closeContextMenu);

	// What a row stands for, in data-* attributes (read back by rowItem()).
	// Rows have no listeners of their own: one handler on the list serves them
	// all (see "row clicks"), so a render only builds elements.
	function markRow(row, item) {
		row.dataset.kind = item.kind;
		if (item.trash) row.dataset.trash = '1';
		if (item.archive) row.dataset.archive = '1';
		if (item.path) row.dataset.path = '1';
		if (item.recent) row.dataset.recent = '1';
		if (item.fav) row.dataset.fav = '1';
		if (item.favRoot) row.dataset.favroot = '1';
		if (item.tag) row.dataset.tag = item.tag; // the tag (or result group) a note row sits under
		row.draggable = !item.trash && !item.archive && !item.path && !isSectionHeader(item) && item.kind !== 'tag'; // see "drag and drop"
	}

	// Replaces the item's label with a text box. Enter or leaving the box saves,
	// Escape cancels.
	// `row`: the row to edit in (a note can also have a row in Recent).
	function startRename(item, row) {
		// A render since the menu opened replaced the row: a detached one can't
		// take the focus, the box would never lose it, and `editing` would stay
		// set (render and the key and click handlers would stop for good).
		if (!row || !row.isConnected) row = rowFor(item);
		const label = row && row.querySelector('.ot-label, .ot-resulttitle');
		if (!label) return;
		editing = item.id;
		row.draggable = false; // lets the mouse select text in the box; render() restores it
		const input = document.createElement('input');
		input.type = 'text';
		input.className = 'ot-rename';
		input.value = item.typed || item.title || ''; // typed: a refused name, shown again to correct
		label.textContent = '';
		label.appendChild(input);
		input.focus({ preventScroll: true });
		input.select();

		let finished = false;
		const finish = (save, blur) => {
			if (finished) return;
			finished = true;
			const title = input.value.trim();
			editing = '';
			if (item.kind === 'search') { finishSearchRename(item, save ? title : item.title); return; }
			if (item.kind === 'tag') { finishTagRename(item, save && !(blur && title === item.typed) ? title : ''); return; }
			if (save && title && title !== item.title) {
				// Show the new name at once; the plugin confirms it right after.
				const target = itemData({ kind: item.kind, id: item.id });
				if (target) target.title = title;
				rebuild();
				send({ name: 'rename', kind: item.kind, id: item.id, title });
			}
			render();
		};
		input.addEventListener('keydown', e => {
			e.stopPropagation();
			if (e.key === 'Enter') finish(true);
			else if (e.key === 'Escape') finish(false);
		});
		input.addEventListener('blur', () => finish(true, true));
		['click', 'mousedown', 'dblclick', 'contextmenu'].forEach(t => input.addEventListener(t, e => e.stopPropagation()));
	}

	// The end of a tag rename in the tree. `title`: the name typed ('' = Escape).
	// The tag New tag made and left with its untitled name (Escape, an empty
	// box, Enter or the focus leaving without a change) is deleted at once, like
	// an abandoned new note. Joplin checks the name (no case-insensitive
	// duplicates): when it refuses a new tag's name, the box opens again with
	// the name typed, so it can be corrected (leaving that box with the refused
	// name still in it gives up: deleted too); an existing tag keeps its old name.
	function finishTagRename(item, title) {
		const isNew = state.newTag === item.id;
		if (!title || title === item.title) {
			if (isNew) leaveNewTag('');
			render();
			return;
		}
		const tag = tagById.get(item.id);
		if (tag) tag.title = title; // shown at once; the plugin confirms it
		rebuild();
		render();
		send({ name: 'renameTag', id: item.id, title }).then(ok => {
			if (ok === true) {
				if (state.newTag === item.id) state.newTag = '';
				return;
			}
			const back = tagById.get(item.id);
			if (back && back.title === title) back.title = item.title;
			rebuild();
			render();
			if (isNew && state.newTag === item.id) startRename({ kind: 'tag', id: item.id, title: item.title, typed: title }, rowFor({ kind: 'tag', id: item.id }));
		}).catch(() => {});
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
		return T.markdownLinks(ids.map(id => noteById.get(id)));
	}

	// The items a drag starting on this row carries.
	// A selected row drags the whole multiselection; any other row only itself.
	function dragItemsFor(row) {
		const item = rowItem(row);
		return multi.has(keyOf(item)) ? Array.from(multi.values()) : [item];
	}

	// Whether items (from T.normalizeDrag) can move into a notebook ('' = top
	// level). Archived notebooks take nothing.
	const canMoveTo = (items, targetId) => !archived.has(targetId) && !readOnlyIds.has(targetId) && !items.some(staysPut) && T.canDrop(fullTree, items, targetId);

	function markDragged() {
		if (!drag) return;
		for (const it of drag.items) {
			const sel = it.kind === 'note' ? '.ot-note, .ot-result' : '.ot-folder';
			list.querySelectorAll('[data-id="' + it.id + '"]').forEach(r => { if (r.matches(sel)) r.classList.add('ot-dragging'); });
		}
	}

	function paintDropTarget(target) {
		list.querySelectorAll('.ot-droptarget, .ot-dropbefore').forEach(r => r.classList.remove('ot-droptarget', 'ot-dropbefore'));
		list.classList.toggle('ot-droproot', !!target && !target.fav && !target.search && !target.id);
		if (target && (target.fav || target.search)) {
			// On a favorite: goes before it. On the Favorites header: at the end.
			target.row.classList.add(target.beforeId ? 'ot-dropbefore' : 'ot-droptarget');
		} else if (target && target.id) {
			const row = target.row || list.querySelector('.ot-folder[data-id="' + target.id + '"]' + sectionSel({}));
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
		if (tagMode()) return null; // Tags view: no drops (notes are never dropped on tags)
		if (t.closest('.ot-header')) return { id: '' };
		if (!list.contains(t) || results) return null;
		const row = t.closest('.ot-row');
		// A saved search only changes its place among the others; nothing goes into one.
		if (drag && drag.search) {
			if (row && row.dataset.kind === 'searches') return { search: true, beforeId: null, row };
			return row && row.dataset.kind === 'search' ? { search: true, beforeId: row.dataset.id, row } : null;
		}
		if (row && (row.dataset.kind === 'searches' || row.dataset.kind === 'search' || row.dataset.tag)) return null;
		// Favorites: the header adds at the end, a favorite row places before it.
		if (row && row.dataset.kind === 'favorites') return { fav: true, beforeId: null, row };
		if (row && row.dataset.favroot) return { fav: true, beforeId: row.dataset.id, row };
		if (row && row.dataset.fav) return null; // inside a favorite notebook: a list, not a place
		if (row && row.dataset.kind === 'trash') return { id: TRASH_ID, row, trash: true }; // drop = delete
		if (row && row.dataset.trash) return null; // nothing goes into trashed notebooks
		if (row && row.dataset.kind === 'archive') return { id: ARCHIVE_ID, row, archive: true }; // drop = archive
		if (row && (row.dataset.archive || row.dataset.path)) return null; // the Archive is frozen, a path is no place
		if (row && (row.dataset.recent || row.dataset.kind === 'recent')) return null; // Recent is a list, not a place
		if (row && row.classList.contains('ot-folder')) return { id: row.dataset.id, row };
		if (row) {
			const note = noteById.get(row.dataset.id);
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
		if (!row || editing || !row.draggable) { e.preventDefault(); return; } // trashed, archived and path rows stay
		closeContextMenu();
		const picked = dragItemsFor(row);
		if (picked[0].kind === 'search') {
			drag = { items: picked, search: true };
			e.dataTransfer.setData(DRAG_TYPE, JSON.stringify([{ kind: 'search', id: picked[0].id }]));
			row.addEventListener('dragend', endDrag, { once: true });
			requestAnimationFrame(markDragged);
			return;
		}
		// Favorite rows only reorder (or become links in the editor); their
		// targets never move from here.
		const fav = !!picked[0].favRoot;
		// Items not decrypted yet stay where they are (as with Move).
		const items = fav ? picked.filter(it => favSet.has(it.id)) : T.normalizeDrag(fullTree, picked.filter(it => !encryptedItem(it)), state.notes);
		if (!items.length) { e.preventDefault(); return; }
		drag = { items, fav };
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
		const ok = canDropOn(target);
		if (ok) {
			e.preventDefault();
			e.dataTransfer.dropEffect = 'move';
		}
		paintDropTarget(ok ? target : null);
		const row = ok && target.row;
		scheduleExpand(row && !target.trash && !target.fav && !target.search && !target.archive && !query.trim() && !expanded.has(target.id) ? target.id : '');
		// Scroll when the pointer is near the top or bottom of the tree.
		const r = list.getBoundingClientRect();
		if (e.clientX >= r.left && e.clientX <= r.right) {
			if (e.clientY < r.top + SCROLL_EDGE && e.clientY >= r.top) list.scrollTop -= 12;
			else if (e.clientY > r.bottom - SCROLL_EDGE && e.clientY <= r.bottom) list.scrollTop += 12;
		}
	});

	// Whether the current drag can be dropped on `target` (from dropTargetFor).
	function canDropOn(target) {
		if (!target || !drag) return false;
		if (target.search) return target.beforeId !== drag.items[0].id;
		if (drag.search) return false;
		// Favorites take favorites (reorder) and items not there yet (add).
		if (target.fav) return drag.fav || drag.items.some(it => !favSet.has(it.id));
		if (drag.fav) return false; // a favorite never moves or deletes its target
		if (target.archive) return drag.items.every(it => it.kind === 'folder' && !archived.has(it.id)); // notebooks only
		return target.trash ? drag.items.length > 0 && !drag.items.some(isReadOnly) : canMoveTo(drag.items, target.id);
	}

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
		const ok = canDropOn(target);
		const items = drag.items;
		const fav = drag.fav;
		endDrag();
		if (!ok) return;
		if (target.search) { send({ name: 'moveSearch', id: items[0].id, beforeId: target.beforeId }); return; }
		if (target.fav) {
			if (fav) send({ name: 'favMove', ids: items.map(it => it.id), beforeId: target.beforeId });
			else send({ name: 'favAdd', items: items.map(it => ({ kind: it.kind, id: it.id })), beforeId: target.beforeId });
			return;
		}
		if (target.trash) {
			// Same as Delete: to Joplin's Trash, after the plugin's confirm.
			send({ name: 'delete', items: items.map(it => ({ kind: it.kind, id: it.id })) });
			return;
		}
		if (target.archive) { send({ name: 'archive', ids: items.map(it => it.id) }); return; }
		send({ name: 'move', items: items.map(it => ({ kind: it.kind, id: it.id })), targetId: target.id });
	});

	// ---- rendering ------------------------------------------------------
	// Fills a label, highlighting the part that matches the title filter.
	function fillLabel(span, text, filterText) {
		const q = (filterText === undefined ? query : filterText).trim().toLowerCase();
		const i = q ? text.toLowerCase().indexOf(q) : -1;
		if (i < 0) { span.textContent = text; return; }
		span.appendChild(document.createTextNode(text.slice(0, i)));
		const m = el('mark');
		m.textContent = text.slice(i, i + q.length);
		span.appendChild(m);
		span.appendChild(document.createTextNode(text.slice(i + q.length)));
	}

	// A to-do's checkbox. `ot-tick`: a click ticks it (see "to-dos").
	function todoBox(note, item) {
		const box = el('span', 'ot-todo' + (canTick(item) ? ' ot-tick' : ''), note.todo_completed ? '☑' : '☐');
		box.setAttribute('role', 'checkbox');
		box.setAttribute('aria-checked', note.todo_completed ? 'true' : 'false');
		return box;
	}

	// Joplin's Published and Shared icons, after a notebook's name.
	function addShareIcons(label, id) {
		const mark = (icon, text) => { const m = el('span', 'ot-shareicon', icon); m.title = text; label.appendChild(m); };
		if (publishedIds.has(id)) mark(ICON.publish, tr('sharing.published'));
		if (shareRoots.has(id)) mark(ICON.share, tr(readOnlyIds.has(id) ? 'sharing.sharedReadOnly' : 'sharing.shared'));
	}

	// `fav`: { root } for a row in the Favorites section (root: the favorite itself).
	// `tag`: what the row sits under: in Tags view a tag (or result group), in
	// the tree a saved search ('search:<id>').
	// `arch`: a row in the Archive.
	function noteRow(note, inTrash, inRecent, fav, tag, arch) {
		const row = el('div', 'ot-row ot-note' + (note.id === state.selected ? ' ot-selected' : ''));
		row.dataset.id = note.id;
		const text = el('span', 'ot-label');
		if (isEncrypted(note)) {
			fillEncrypted(text);
		} else {
			fillLabel(text, titleOf(note), tag ? '' : undefined); // "Filter tags…" matches tag names only
			if (note.is_todo && note.todo_completed) text.classList.add('ot-done');
		}
		const item = { kind: 'note', id: note.id, trash: inTrash, recent: inRecent, fav: !!fav, favRoot: !!(fav && fav.root), tag, archive: arch };
		row.appendChild(el('span', 'ot-chevron ot-spacer'));
		if (note.is_todo && !isEncrypted(note)) row.appendChild(todoBox(note, item));
		row.appendChild(text);
		markRow(row, item);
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
		return iconNodes.get(folder.id).node.cloneNode(true); // a broken image: see the list's error handler
	}

	function useDefaultIcon(box) {
		box.textContent = '';
		box.classList.add('ot-defaulticon');
		box.appendChild(svgNode(DEFAULT_ICON));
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
	function countNotes(t, noteList) {
		const out = new Map();
		const direct = new Map();
		for (const n of noteList) direct.set(n.parent_id, (direct.get(n.parent_id) || 0) + 1);
		const total = id => {
			const node = t.nodes.get(id);
			let c = direct.get(id) || 0;
			if (node) node.folders.forEach(ch => { c += total(ch.folder.id); });
			out.set(id, c);
			return c;
		};
		t.roots.forEach(r => total(r.folder.id));
		return out;
	}

	// `where`: 'trash', 'archive', 'fav' (a favorite notebook shows all it holds,
	// archived or not) or the main tree.
	function noteCount(folderId, where) {
		if (where === 'archive') {
			if (!archiveCounts) archiveCounts = countNotes(archiveTree, archiveNotes);
			return archiveCounts.get(folderId) || 0;
		}
		if (where === 'fav' && archived.size) {
			if (!fullCounts) fullCounts = countNotes(fullTree, shownNotes);
			return fullCounts.get(folderId) || 0;
		}
		if (where === 'trash') {
			if (!trashCounts) trashCounts = countNotes(trashTree, state.trash.notes);
			return trashCounts.get(folderId) || 0;
		}
		if (!counts) counts = countNotes(tree, mainNotes);
		return counts.get(folderId) || 0;
	}

	function folderItem(node, searching, inTrash, fav, arch) {
		const id = node.folder.id;
		const favRoot = !!(fav && fav.root);
		const path = !inTrash && !fav && (arch ? archivePaths : mainPaths).has(id);
		const openKey = favRoot ? favKey(id) : arch ? archKey(id) : id; // a favorite opens on its own, and so does the Archive
		const isOpen = searching || expanded.has(openKey);
		const item = el('div', 'ot-item');
		const row = el('div', 'ot-row ot-folder' + (isOpen ? ' ot-open' : '') + (path ? ' ot-path' : id === selectedFolder ? ' ot-selected' : ''));
		row.dataset.id = id;
		row.appendChild(el('span', 'ot-chevron', ICON.chevron));
		if (iconsOn) row.appendChild(inTrash ? el('span', 'ot-foldericon ot-defaulticon', DEFAULT_ICON) : folderIcon(node.folder));
		const text = el('span', 'ot-label');
		if (isEncrypted(node.folder)) fillEncrypted(text); else fillLabel(text, titleOf(node.folder));
		if (!inTrash) addShareIcons(text, id);
		row.appendChild(text);

		// Right-aligned like Joplin's sidebar; empty notebooks show no number.
		const n = showCounts ? noteCount(id, inTrash ? 'trash' : arch ? 'archive' : fav ? 'fav' : '') : 0;
		if (n) row.appendChild(el('span', 'ot-count', String(n)));

		if (path) row.title = tr(arch ? 'archive.pathInArchive' : 'archive.pathInTree');
		markRow(row, { kind: 'folder', id, trash: inTrash, fav: !!fav, favRoot, archive: arch, path });
		item.appendChild(row);

		if (isOpen) {
			const children = el('div', 'ot-children');
			// Inside a favorite notebook: ordinary rows, but still in the section.
			const inner = fav ? { root: false } : undefined;
			node.folders.forEach(c => children.appendChild(folderItem(c, searching, inTrash, inner, arch)));
			node.notes.forEach(n => children.appendChild(noteRow(n, inTrash, false, inner, undefined, arch)));
			item.appendChild(children);
		}
		return item;
	}

	// The Trash node: always last, always with its trash icon (as in Joplin's
	// sidebar). Holds trashed notebooks as a tree, and trashed notes whose
	// notebook was not trashed, the way Joplin's own Trash lists them.
	function trashItem() {
		const isOpen = expanded.has(TRASH_ID);
		const item = el('div', 'ot-item ot-trashitem');
		const row = el('div', 'ot-row ot-folder ot-trash' + (isOpen ? ' ot-open' : '') + (selectedFolder === TRASH_ID ? ' ot-selected' : ''));
		row.dataset.id = TRASH_ID;
		const empty = !trashTree.roots.length && !trashTree.rootNotes.length;
		row.appendChild(el('span', 'ot-chevron' + (empty ? ' ot-spacer' : ''), empty ? '' : ICON.chevron));
		row.appendChild(el('span', 'ot-foldericon ot-trashicon', ICON.trash));
		row.appendChild(el('span', 'ot-label', tr('tree.trash')));
		const n = showCounts ? state.trash.notes.length : 0;
		if (n) row.appendChild(el('span', 'ot-count', String(n)));
		markRow(row, { kind: 'trash', id: TRASH_ID });
		item.appendChild(row);
		if (isOpen && !empty) {
			const children = el('div', 'ot-children');
			trashTree.roots.forEach(c => children.appendChild(folderItem(c, false, true)));
			trashTree.rootNotes.forEach(n => children.appendChild(noteRow(n, true)));
			item.appendChild(children);
		}
		return item;
	}

	// The Archive node: above the Trash. Notebooks put away with Archive, each
	// under its real parents (path rows), frozen until recovered. Unlike the
	// Trash it stays while filtering, with its matches (`view`: the filtered tree).
	function archiveItem(view, searching) {
		const isOpen = searching || expanded.has(ARCHIVE_ID);
		const item = el('div', 'ot-item ot-archiveitem');
		const row = el('div', 'ot-row ot-folder ot-archive' + (isOpen ? ' ot-open' : '') + (selectedFolder === ARCHIVE_ID ? ' ot-selected' : ''));
		row.dataset.id = ARCHIVE_ID;
		const empty = !view.roots.length;
		row.appendChild(el('span', 'ot-chevron' + (empty ? ' ot-spacer' : ''), empty ? '' : ICON.chevron));
		row.appendChild(el('span', 'ot-foldericon ot-archiveicon', ICON.archive));
		row.appendChild(el('span', 'ot-label', tr('tree.archive')));
		const n = showCounts ? archiveNotes.length : 0;
		if (n) row.appendChild(el('span', 'ot-count', String(n)));
		row.title = empty ? tr('tree.archiveHelp') : '';
		markRow(row, { kind: 'archive', id: ARCHIVE_ID });
		item.appendChild(row);
		if (isOpen && !empty) {
			const children = el('div', 'ot-children');
			view.roots.forEach(c => children.appendChild(folderItem(c, searching, false, undefined, true)));
			item.appendChild(children);
		}
		return item;
	}

	// The Favorites node: first, above Recent, with a star icon. Its rows stand
	// for their targets (current title, icon, to-do state); a favorite notebook
	// expands to show its contents. Favorites keep the order of the map; drop
	// items on the header to add them, drag favorites to reorder.
	function favoritesItem() {
		const isOpen = expanded.has(FAV_ID);
		const item = el('div', 'ot-item ot-favitem');
		const row = el('div', 'ot-row ot-folder ot-favorites' + (isOpen ? ' ot-open' : '') + (selectedFolder === FAV_ID ? ' ot-selected' : ''));
		row.dataset.id = FAV_ID;
		row.dataset.kind = 'favorites';
		const empty = !favList.length;
		row.appendChild(el('span', 'ot-chevron' + (empty ? ' ot-spacer' : ''), empty ? '' : ICON.chevron));
		row.appendChild(el('span', 'ot-foldericon ot-favicon', ICON.star));
		row.appendChild(el('span', 'ot-label', tr('tree.favorites')));
		row.title = empty ? tr('tree.favoritesHelp') : '';
		item.appendChild(row);
		if (isOpen && !empty) {
			const children = el('div', 'ot-children');
			for (const f of favList) {
				children.appendChild(f.node ? folderItem(f.node, false, false, { root: true }) : noteRow(f.data, false, false, { root: true }));
			}
			item.appendChild(children);
		}
		return item;
	}

	// The Recent node: always first, with a clock icon. Its rows are the notes
	// themselves, so every note action (and Delete, to the Trash) works on them.
	// It accepts no drops and is left out while filtering, like the Trash.
	function recentItem() {
		const isOpen = expanded.has(RECENT_ID);
		const item = el('div', 'ot-item ot-recentitem');
		const row = el('div', 'ot-row ot-folder ot-recent' + (isOpen ? ' ot-open' : '') + (selectedFolder === RECENT_ID ? ' ot-selected' : ''));
		row.dataset.id = RECENT_ID;
		row.dataset.kind = 'recent';
		const empty = !recentList.length;
		row.appendChild(el('span', 'ot-chevron' + (empty ? ' ot-spacer' : ''), empty ? '' : ICON.chevron));
		row.appendChild(el('span', 'ot-foldericon ot-recenticon', ICON.recent));
		row.appendChild(el('span', 'ot-label', tr('tree.recent')));
		item.appendChild(row);
		if (isOpen && !empty) {
			const children = el('div', 'ot-children');
			recentList.forEach(n => children.appendChild(noteRow(n, false, true)));
			item.appendChild(children);
		}
		return item;
	}

	// ---- saved searches ----------------------------------------------------
	// The Searches node: below Recent, left out while filtering and in Tags
	// view. Empty, it says how to save a search. A saved search looks like a
	// notebook row, named by its alias or its query.
	function searchesItem() {
		const isOpen = expanded.has(SEARCHES_ID);
		const item = el('div', 'ot-item ot-searchesitem');
		const row = el('div', 'ot-row ot-folder ot-searches' + (isOpen ? ' ot-open' : '') + (selectedFolder === SEARCHES_ID ? ' ot-selected' : ''));
		row.dataset.id = SEARCHES_ID;
		row.appendChild(el('span', 'ot-chevron', ICON.chevron));
		row.appendChild(el('span', 'ot-foldericon ot-searchesicon', ICON.search));
		row.appendChild(el('span', 'ot-label', tr('tree.searches')));
		markRow(row, { kind: 'searches', id: SEARCHES_ID });
		item.appendChild(row);
		if (isOpen) {
			const children = el('div', 'ot-children');
			state.searches.forEach(s => children.appendChild(savedSearchItem(s)));
			if (!state.searches.length) children.appendChild(el('div', 'ot-empty ot-searchhint', tr('searches.empty')));
			item.appendChild(children);
		}
		return item;
	}

	function savedSearchItem(s) {
		const isOpen = expanded.has(searchKey(s.id));
		const item = el('div', 'ot-item');
		const row = el('div', 'ot-row ot-folder' + (isOpen ? ' ot-open' : '') + (selectedFolder === s.id ? ' ot-selected' : ''));
		row.dataset.id = s.id;
		row.appendChild(el('span', 'ot-chevron', ICON.chevron));
		row.appendChild(el('span', 'ot-foldericon ot-searchesicon', ICON.bookmark));
		const label = el('span', 'ot-label');
		label.textContent = searchTitle(s);
		row.appendChild(label);
		row.title = queryText(s);
		const run = searchRuns.get(s.id);
		const found = run && run.done && run.key === runKey(s) ? run : null; // null: not run yet, or changed since
		if (found && !found.error) row.appendChild(el('span', 'ot-count', searchNotes(s, found).length + (found.capped ? '+' : '')));
		markRow(row, { kind: 'search', id: s.id });
		item.appendChild(row);
		if (isOpen) {
			const children = el('div', 'ot-children');
			if (!found) children.appendChild(el('div', 'ot-empty', tr('searches.running')));
			else if (found.error) {
				const box = el('div', 'ot-empty ot-searcherror');
				box.textContent = tr(found.error.key, found.error.vars);
				children.appendChild(box);
			} else {
				const notes = searchNotes(s, found);
				notes.forEach(n => children.appendChild(noteRow(n, false, false, undefined, searchKey(s.id))));
				if (!notes.length) children.appendChild(el('div', 'ot-empty', tr('search.none')));
			}
			item.appendChild(children);
		}
		return item;
	}

	// A search as it can be typed in the search box.
	const queryText = s => (s.queryMode === 'any' ? 'any:1 ' : '') + s.query;
	// What decides the ids Joplin finds. (Type is applied here, see searchNotes.)
	const runKey = s => s.queryMode + ' ' + s.query;

	// The notes a search lists: the ones Joplin found that are live and match
	// what is not left to Joplin (Q.plan), in the sort menu's order. Completed
	// to-dos are always listed, or `iscompleted:1` would be empty while they are
	// hidden. Worked out once per rebuild: a to-do just ticked leaves at once.
	function searchNotes(s, run) {
		if (run.notes && run.type === s.type) return run.notes;
		const plan = Q.plan(s.query, s.queryMode, s.type);
		run.type = s.type;
		run.notes = plan.error ? [] : T.sortNotes(Q.matches(run.ids.map(id => noteById.get(id)).filter(Boolean), plan, state.folders), treeSort());
		return run.notes;
	}

	const searchesShown = () => !!state.searches && !results && !tagMode() && !query.trim() && expanded.has(SEARCHES_ID);

	// Runs the open searches that have no current result. Called after every
	// render, so opening one (setOpen marks it), a changed query and a
	// `searchesDue` message only have to make its result out of date.
	function runSearches() {
		if (!searchesShown()) return;
		for (const s of state.searches) {
			if (!expanded.has(searchKey(s.id))) continue;
			const key = runKey(s);
			let run = searchRuns.get(s.id);
			if (run && (run.running || (run.done && !run.stale && run.key === key))) continue;
			if (!run) { run = {}; searchRuns.set(s.id, run); }
			run.running = true;
			run.stale = false;
			const finish = found => {
				run.running = false;
				const before = JSON.stringify([run.key, run.ids, run.capped, run.error]);
				Object.assign(run, { done: true, key, ids: found.ids, capped: found.capped, error: found.error, notes: null });
				if (before !== JSON.stringify([run.key, run.ids, run.capped, run.error])) render(); else runSearches();
			};
			send({ name: 'runSearch', id: s.id })
				.then(found => { if (found) finish(found); else { run.running = false; searchRuns.delete(s.id); } }) // deleted meanwhile
				.catch(() => finish({ ids: [], capped: false, error: { key: 'searches.failed', vars: { error: '' } } }));
		}
	}

	// Makes one search, or all of them, run again (now if open, else when opened).
	function staleSearches(id) {
		searchRuns.forEach((run, key) => { if (!id || key === id) run.stale = true; });
	}
	function refreshSearch(id) {
		staleSearches(id);
		if (expanded.has(searchKey(id))) runSearches(); else setOpen(searchKey(id), true);
	}

	// Save search, and New search on the Searches node: the dialog is the plugin's.
	function newSearch(text) {
		send({ name: 'editSearch', query: text }).then(id => { if (id) showSearch(id); }).catch(() => {});
	}

	// Shows a saved search: empties the search box and the filter, goes back to
	// the notebooks, opens the node and highlights the row (left closed).
	function showSearch(id) {
		clearTimeout(searchTimer);
		searchSeq++;
		search.value = '';
		results = null;
		if (tagMode()) setView('notebooks');
		clearTimeout(filterTimer);
		filter.value = '';
		query = '';
		multi.clear();
		anchor = null;
		selectedFolder = id;
		cursor = { kind: 'search', id };
		pendingSearchReveal = id;
		updateClear();
		setOpen(SEARCHES_ID, true);
		revealSearch();
	}

	function revealSearch() {
		const row = pendingSearchReveal && rowFor({ kind: 'search', id: pendingSearchReveal });
		if (!row) return; // its push has not come yet
		pendingSearchReveal = '';
		selectedFolder = row.dataset.id;
		paintSelection();
		scrollRowIntoView(row);
	}

	// Rename in the tree changes the alias only; an empty one shows the query.
	function finishSearchRename(item, alias) {
		const s = searchById(item.id);
		if (s && alias !== searchTitle(s)) {
			s.alias = alias === s.query ? '' : alias; // shown at once; the plugin confirms it
			send({ name: 'renameSearch', id: item.id, alias });
		}
		render();
	}

	// ---- Tags view rendering ----------------------------------------------
	// A tag row looks like a notebook row: chevron, tag icon, title, count. A
	// tag with no note shown is faded, with no chevron and no count. Its notes
	// carry data-tag, so one note can have a row under each of its tags.
	function tagItem(entry) {
		const id = entry.tag.id;
		const n = entry.notes.length;
		const isOpen = n > 0 && expanded.has(tagKey(id));
		const item = el('div', 'ot-item');
		const row = el('div', 'ot-row ot-folder ot-tag' + (isOpen ? ' ot-open' : '') + (n ? '' : ' ot-emptytag'));
		row.dataset.id = id;
		row.appendChild(el('span', 'ot-chevron' + (n ? '' : ' ot-spacer'), n ? ICON.chevron : ''));
		row.appendChild(el('span', 'ot-foldericon ot-tagicon', ICON.tag));
		const text = el('span', 'ot-label');
		fillLabel(text, titleOf(entry.tag));
		row.appendChild(text);
		if (n && showCounts) row.appendChild(el('span', 'ot-count', String(n)));
		markRow(row, { kind: 'tag', id });
		item.appendChild(row);
		if (isOpen) {
			const children = el('div', 'ot-children');
			entry.notes.forEach(note => children.appendChild(noteRow(note, false, false, undefined, id)));
			item.appendChild(children);
		}
		return item;
	}

	// Combined search, at the top: the chips strip (chosen tags, AND / OR,
	// count of distinct notes), then the result groups: AND one group named
	// "x and y", OR one group per tag. Result rows sit under 'res:<group>'.
	function combinedItem(c) {
		const box = el('div', 'ot-combined');
		const strip = el('div', 'ot-tagchips');
		for (const t of c.tags) {
			const chip = el('span', 'ot-chip');
			chip.appendChild(el('span'));
			chip.firstChild.textContent = titleOf(t);
			const x = el('button', 'ot-chipx', ICON.close);
			x.title = tr('tags.unpick');
			x.addEventListener('click', e => { e.stopPropagation(); togglePick(t.id); });
			chip.appendChild(x);
			strip.appendChild(chip);
		}
		const mode = el('button', 'ot-chipmode', tr(pickMode === 'and' ? 'tags.and' : 'tags.or'));
		mode.title = tr(pickMode === 'and' ? 'tags.andHelp' : 'tags.orHelp');
		mode.addEventListener('click', e => { e.stopPropagation(); pickMode = pickMode === 'and' ? 'or' : 'and'; render(); });
		strip.appendChild(mode);
		strip.appendChild(el('span', 'ot-chipcount', tr('count.notes', { n: c.count })));
		box.appendChild(strip);
		for (const g of c.groups) {
			const group = el('div', 'ot-item');
			const head = el('div', 'ot-grouphead');
			head.textContent = i18n.and(g.tags.map(titleOf));
			group.appendChild(head);
			const children = el('div', 'ot-children');
			const key = 'res:' + (pickMode === 'and' ? 'and' : g.tags[0].id);
			g.notes.forEach(note => children.appendChild(noteRow(note, false, false, undefined, key)));
			if (!g.notes.length) children.appendChild(el('div', 'ot-empty', tr('tags.noNotes')));
			group.appendChild(children);
			box.appendChild(group);
		}
		return box;
	}

	function renderTags(wrap) {
		if (!state.tags) { wrap.appendChild(el('div', 'ot-empty', tr('tags.loading'))); return; }
		if (tagPick.length >= 2) wrap.appendChild(combinedItem(T.combineTags(tagEntries, tagPick, pickMode)));
		const shown = T.filterTags(tagEntries, query);
		shown.forEach(e => wrap.appendChild(tagItem(e)));
		if (!shown.length) wrap.appendChild(el('div', 'ot-empty', query.trim() ? tr('tags.noMatches') : tr('tags.none')));
	}

	// Switches between Notebooks and Tags view. Each keeps its own filter text.
	function setView(mode, local) {
		if (mode === viewMode) return;
		viewMode = mode;
		clearTimeout(filterTimer);
		const q = filter.value;
		filter.value = savedQuery;
		savedQuery = q;
		query = filter.value;
		multi.clear();
		anchor = null;
		cursor = null;
		tagPick = [];
		if (!local) send({ name: 'setView', mode });
		renderToolbar();
		render();
	}

	// The toolbar buttons and the filter box for the view shown.
	function renderToolbar() {
		const tags = tagMode();
		viewSwitch.style.display = state.tagsView && state.tagsView.enabled ? '' : 'none';
		if (viewSwitch.dataset.view !== (tags ? 'tags' : 'notebooks')) {
			viewSwitch.dataset.view = tags ? 'tags' : 'notebooks';
			viewSwitch.innerHTML = tags ? ICON.tag : ICON.notebooks;
		}
		viewSwitch.title = tr(tags ? 'toolbar.tagsView' : 'toolbar.notebooksView');
		newButtons.forEach(b => { b.style.display = tags ? 'none' : ''; });
		newTagBtn.style.display = tags ? '' : 'none';
		emptyTagsBtn.style.display = tags ? '' : 'none';
		emptyTagsBtn.classList.toggle('ot-pressed', showEmptyTags());
		emptyTagsBtn.title = tr(showEmptyTags() ? 'toolbar.emptyTagsShown' : 'toolbar.emptyTagsHidden');
		filter.placeholder = tr(tags ? 'filter.tags' : 'filter.notes');
	}

	// Joplin's language changed (or the page had no texts): every text again. An
	// open menu closes; an open Tags or Move box keeps its language until closed.
	function relabel(data) {
		const key = JSON.stringify(data);
		if (key === shownStrings) return;
		shownStrings = key;
		useStrings(data);
		labelled.forEach(([b, k]) => { b.title = tr(k); });
		renderSearchHint();
		menu.style.display = 'none';
		closeContextMenu();
		renderToolbar();
		renderSortTitle();
		renderSync(state.sync);
		updateClear();
		render();
	}

	let newTagPending = false; // a second click while the plugin makes the tag does nothing
	function newTag() {
		if (newTagPending) return;
		// The new tag must be visible: no filter, no search results over the list.
		if (query.trim()) { clearTimeout(filterTimer); filter.value = ''; query = ''; }
		if (results) clearSearch();
		newTagPending = true;
		send({ name: 'newTag' }).finally(() => { newTagPending = false; }).then(id => {
			if (typeof id !== 'string' || !id) return;
			multi.clear();
			tagPick = [];
			selectedTag = id;
			cursor = { kind: 'tag', id };
			pendingTagReveal = id;
			render();
			revealTag();
		}).catch(() => {});
	}

	function revealTag() {
		if (!pendingTagReveal) return;
		const row = list.querySelector('.ot-tag[data-id="' + pendingTagReveal + '"]');
		if (!row) return;
		const id = pendingTagReveal;
		pendingTagReveal = '';
		paintSelection();
		scrollRowIntoView(row);
		// New tag, like a new note: the name is typed in the tree at once.
		const tag = tagById.get(id);
		if (tag && state.newTag === id && !editing) startRename({ kind: 'tag', id, title: tag.title }, row);
	}

	// The selection moved away from the tag New tag made: the plugin deletes
	// it if it is still unused and untitled. `keep`: the tag now selected.
	function leaveNewTag(keep) {
		if (!state.newTag || state.newTag === keep) return;
		send({ name: 'leaveNewTag', keep: keep || '' });
		state.newTag = '';
	}

	// A plain click (or the arrows) on a tag: select it and open it.
	function tagClick(id, redraw) {
		leaveNewTag(id);
		selectedTag = id;
		const entry = tagEntryById.get(id);
		if (entry && entry.notes.length && !expanded.has(tagKey(id))) setOpen(tagKey(id), true);
		else if (redraw) render();
		else paintSelection();
	}

	// Ctrl/Cmd+click on a tag: adds it to the combined search or takes it out.
	// The first one also takes the selected tag, as notes do.
	function togglePick(id) {
		multi.clear();
		if (!tagPick.length && selectedTag && selectedTag !== id && tagEntryById.has(selectedTag)) tagPick.push(selectedTag);
		const i = tagPick.indexOf(id);
		if (i >= 0) tagPick.splice(i, 1); else tagPick.push(id);
		tagAnchor = id;
		render();
	}

	// Shift+click on a tag: the tags shown from the anchor to this one.
	function pickRange(id) {
		const rows = Array.from(list.querySelectorAll('.ot-tag'));
		const ids = rows.map(r => r.dataset.id);
		const b = ids.indexOf(id);
		if (b < 0) return;
		let a = ids.indexOf(tagAnchor || selectedTag);
		if (a < 0) a = b;
		multi.clear();
		tagPick = ids.slice(Math.min(a, b), Math.max(a, b) + 1);
		render();
	}

	// Ends the combined search. Returns true if there was one.
	function clearPick(redraw) {
		if (!tagPick.length) return false;
		tagPick = [];
		if (redraw) render();
		return true;
	}

	function folderPath(folderId) {
		const names = [];
		let id = folderId;
		while (id && fullTree.nodes.has(id) && names.length < 20) {
			const f = fullTree.nodes.get(id).folder;
			names.unshift(displayTitle(f));
			id = f.parent_id;
		}
		const path = names.join(' / ');
		return archived.has(folderId) ? tr('search.archived', { path }) : path;
	}

	// Flat list of search results in Joplin's relevance order, each with its
	// notebook. The filter is applied here, so a new filter text needs no new search.
	function renderResults() {
		const found = results.map(id => noteById.get(id)).filter(Boolean);
		// Only what the filtered tree shows: completed to-dos follow their option too.
		const hits = searchFiltered() ? T.filterNotes(T.visibleNotes(found, state.todos.showCompleted), state.folders, query) : found;
		const wrap = el('div', 'ot-tree');
		const count = el('div', 'ot-resultcount');
		count.textContent = tr('search.count', { n: hits.length });
		wrap.appendChild(count);
		for (const note of hits) {
			const row = el('div', 'ot-result' + (note.id === state.selected ? ' ot-selected' : ''));
			row.dataset.id = note.id;
			const title = el('div', 'ot-resulttitle');
			if (isEncrypted(note)) fillEncrypted(title);
			else {
				if (note.is_todo) title.appendChild(todoBox(note, { kind: 'note', id: note.id }));
				title.appendChild(document.createTextNode(titleOf(note)));
			}
			const where = el('div', 'ot-resultpath');
			where.textContent = folderPath(note.parent_id);
			row.appendChild(title);
			row.appendChild(where);
			row.title = displayTitle(note) + '\n' + where.textContent;
			markRow(row, { kind: 'note', id: note.id });
			wrap.appendChild(row);
		}
		if (!hits.length) wrap.appendChild(el('div', 'ot-empty', tr('search.none')));
		return wrap;
	}

	// ---- multiselection --------------------------------------------------
	function clearMulti() {
		if (!multi.size) return;
		multi.clear();
		paintSelection();
	}

	// Ctrl/Cmd+click: adds or removes one item without opening it. The first
	// one also takes the open note, as in Joplin's note list (not one in the
	// Archive, unless the click was in Recent: it must not get deleted along).
	function toggleMulti(item) {
		// Trashed, favorite and other items have different actions: never mix them.
		if (Array.from(multi.values()).some(it => groupOf(it) !== groupOf(item))) multi.clear();
		const openRow = state.selected && list.querySelector('.ot-note[data-id="' + state.selected + '"], .ot-result[data-id="' + state.selected + '"]');
		if (!multi.size && openRow && !item.favRoot && !item.archive && (item.recent || !inArchive(noteById.get(state.selected))) && !(item.kind === 'note' && item.id === state.selected) && !!openRow.dataset.trash === !!item.trash) {
			multi.set(keyOf({ kind: 'note', id: state.selected }), { kind: 'note', id: state.selected, trash: !!item.trash, recent: !!item.recent });
		}
		const k = keyOf(item);
		if (multi.has(k)) multi.delete(k); else multi.set(k, item);
		anchor = item;
		paintSelection();
	}

	// Shift+click: the visible rows from the anchor to this one. Only rows of
	// the clicked kind, so a range of notes doesn't pick up the notebooks
	// between them (add those with Ctrl+click).
	// Works on rows, not ids: a note can have a row in Recent and one in the
	// tree, and the range runs between the two rows actually clicked.
	function selectRange(item, row) {
		const rows = Array.from(list.querySelectorAll('[data-kind="' + item.kind + '"]' + (item.trash ? '[data-trash]' : ':not([data-trash])') + (item.favRoot ? '[data-favroot]' : ':not([data-favroot])')
			+ (item.archive ? '[data-archive]' : ':not([data-archive])') + ':not([data-path])'));
		const b = rows.indexOf(row || rowFor(item));
		if (b < 0) return;
		const from = anchor && anchor.kind === item.kind && groupOf(anchor) === groupOf(item) ? anchor : (item.kind === 'note' ? state.selected && { kind: 'note', id: state.selected } : selectedFolder && { kind: 'folder', id: selectedFolder });
		let a = rows.indexOf(rowFor(from));
		if (a < 0) a = b;
		if (!anchor || anchor.kind !== item.kind || groupOf(anchor) !== groupOf(item)) anchor = rowItem(rows[a]);
		multi.clear();
		for (let i = Math.min(a, b); i <= Math.max(a, b); i++) {
			const it = rowItem(rows[i]);
			multi.set(keyOf(it), it);
		}
		paintSelection();
	}

	// Runs before the rows' own click handlers (capture), so a modified click
	// never opens anything. A plain click ends the multiselection.
	list.addEventListener('click', e => {
		const row = e.target.closest && e.target.closest('[data-kind]');
		if (!row || editing || e.target.closest('.ot-chevron') || e.target.closest('.ot-tick')) return; // a tick neither selects nor opens
		const item = rowItem(row);
		cursor = item;
		if (isSectionHeader(item)) { clearMulti(); anchor = null; paintCursor(); return; } // never part of a selection
		if (item.kind === 'tag') {
			// Ctrl/Cmd+click and Shift+click choose tags for the combined search
			// (tags never join a multiselection of notes). A plain click ends it.
			if (e.ctrlKey || e.metaKey || e.shiftKey) {
				e.stopPropagation();
				e.preventDefault();
				if (e.shiftKey) pickRange(item.id); else togglePick(item.id);
				return;
			}
			clearMulti();
			anchor = null;
			tagAnchor = item.id;
			if (clearPick(false)) row.dataset.repick = '1'; // the click handler redraws
			paintCursor();
			return;
		}
		if (!selectable(item)) { clearMulti(); anchor = null; paintCursor(); return; } // archived notes and path rows: a plain click
		if (e.ctrlKey || e.metaKey || e.shiftKey) {
			e.stopPropagation();
			e.preventDefault();
			if (e.shiftKey) selectRange(item, row); else toggleMulti(item);
			return;
		}
		clearMulti();
		anchor = item;
		paintCursor();
	}, true);

	// ---- to-dos -------------------------------------------------------------
	// Ticked with their checkbox or Space, as in Joplin's note list. Not in the
	// Trash or the Archive, nor in a notebook shared to read only.
	function canTick(it) {
		const note = it.kind === 'note' && !it.trash && !it.archive && noteById.get(it.id);
		return !!note && !!note.is_todo && !isEncrypted(note) && !isReadOnly(it);
	}

	// Ticks the open to-dos among these items and unticks the completed ones.
	// Shown at once; the plugin confirms it right after. False: nothing to tick.
	function tickTodos(items) {
		const changes = new Map();
		for (const it of items) {
			if (!canTick(it) || changes.has(it.id)) continue;
			const note = noteById.get(it.id);
			changes.set(it.id, !note.todo_completed);
			note.todo_completed = note.todo_completed ? 0 : Date.now();
		}
		if (!changes.size) return false;
		if (!state.todos.showCompleted) multi.clear(); // the next action must not include notes that just left the list
		rebuild();
		render();
		send({ name: 'tickTodos', items: Array.from(changes, ([id, done]) => ({ id, done })) });
		return true;
	}

	// Space. When the ticked to-do leaves its place (hidden, or sorted below the
	// open ones), the cursor goes on to the next note, as in Joplin, so several
	// can be ticked in a row. Unlike there, that note is not opened.
	function tickWithKey(row, it) {
		if (multi.size) { tickTodos(Array.from(multi.values())); return; }
		const stays = results ? !searchFiltered() || state.todos.showCompleted : (inSearch(it) ? !state.todos.onTop : state.todos.showCompleted && (it.recent || !state.todos.onTop));
		const isNote = r => !!r && r.dataset.kind === 'note';
		const next = isNote(row.nextElementSibling) ? row.nextElementSibling : row.previousElementSibling;
		if (tickTodos([it]) && !stays && isNote(next)) {
			cursor = rowItem(next);
			anchor = cursor;
			scrollRowIntoView(rowFor(cursor));
		}
	}

	// ---- row clicks -------------------------------------------------------
	// One click, one right-click and one image-error handler for every row
	// (rows carry what they stand for in data-*: rowItem). The capture handler
	// above runs first and stops modified clicks (multiselection) before these.
	const sectionEmpty = kind => (kind === 'trash' ? !trashTree || (!trashTree.roots.length && !trashTree.rootNotes.length)
		: kind === 'recent' ? !recentList.length
			: kind === 'searches' ? false // empty, it shows how to save one
				: kind === 'archive' ? !archiveTree || !archiveTree.roots.length : !favList.length);
	const headerId = { trash: TRASH_ID, recent: RECENT_ID, favorites: FAV_ID, archive: ARCHIVE_ID, searches: SEARCHES_ID };

	// The arrow: collapses and expands (not while filtering: all open then).
	function chevronClick(it) {
		if (it.kind === 'archive' && searchingTree()) return;
		if (isSectionHeader(it)) { setOpen(headerId[it.kind], !expanded.has(headerId[it.kind])); return; }
		if (searchingTree()) return;
		const key = openKeyOf(it);
		setOpen(key, !expanded.has(key));
	}

	function rowClick(row, it) {
		if (row.classList.contains('ot-result')) { send({ name: 'openNote', id: it.id }); return; }
		if (it.kind === 'tag') {
			const redraw = !!row.dataset.repick;
			delete row.dataset.repick;
			tagClick(it.id, redraw);
			return;
		}
		if (it.kind === 'note') {
			leaveNewTag('');
			// Joplin opens a trashed note read-only, with its "in the trash" banner.
			const note = itemData(it);
			if (!note) return;
			const folder = it.trash && !trashTree.nodes.has(note.parent_id) ? TRASH_ID : note.parent_id;
			if (selectedFolder !== folder) { selectedFolder = folder; paintSelection(); }
			send({ name: 'openNote', id: it.id });
			return;
		}
		if (isSectionHeader(it)) {
			// Selects the node and opens it (an empty one has nothing to open).
			const id = headerId[it.kind];
			selectedFolder = id;
			if (!expanded.has(id) && !sectionEmpty(it.kind) && !searchingTree()) setOpen(id, true); else paintSelection();
			return;
		}
		if (it.kind === 'search') { // as a notebook, but there is nothing to open in Joplin
			selectedFolder = it.id;
			if (!expanded.has(searchKey(it.id))) setOpen(searchKey(it.id), true); else paintSelection();
			return;
		}
		// In the Archive, and on a path row: expands or collapses it, nothing else.
		if (it.archive || it.path) {
			if (!it.path) selectedFolder = it.id;
			if (searchingTree()) paintSelection(); else setOpen(openKeyOf(it), !expanded.has(openKeyOf(it)));
			return;
		}
		// A notebook: selects it (opens it in Joplin, like the sidebar) and expands it.
		selectedFolder = it.id;
		const key = openKeyOf(it);
		if (!searchingTree() && !expanded.has(key)) setOpen(key, true); else paintSelection();
		if (!it.trash) send({ name: 'openFolder', id: it.id }); // Joplin can't open a trashed notebook
	}

	list.addEventListener('click', e => {
		const row = e.target.closest && e.target.closest('[data-kind]');
		if (!row || !list.contains(row)) return;
		const it = rowItem(row);
		if (e.target.closest('.ot-tick')) { tickTodos([it]); return; }
		const chevron = e.target.closest('.ot-chevron');
		if (chevron && it.kind !== 'note' && !chevron.classList.contains('ot-spacer')) { chevronClick(it); return; }
		rowClick(row, it);
	});

	list.addEventListener('contextmenu', e => {
		const row = e.target.closest && e.target.closest('[data-kind]');
		if (!row || !list.contains(row)) return;
		e.preventDefault();
		e.stopPropagation();
		const it = rowItem(row);
		if (it.kind === 'recent' || it.kind === 'favorites' || it.kind === 'archive') { closeContextMenu(); return; }
		if (!selectable(it) && !['trash', 'search', 'searches'].includes(it.kind)) { clearMulti(); closeContextMenu(); return; } // archived notes, path rows
		if (multi.size > 1 && multi.has(keyOf(it))) { showMultiMenu(e.clientX, e.clientY); return; }
		clearMulti(); // right-click outside the selection acts on that item alone
		const data = itemData(it);
		it.title = it.kind === 'trash' ? tr('tree.trash') : it.kind === 'search' && data ? searchTitle(data) : data ? data.title : '';
		showContextMenu(e.clientX, e.clientY, it, row);
	});

	// A notebook icon image that can't be shown gets the default icon. Error
	// events don't bubble: caught on the way down.
	list.addEventListener('error', e => {
		const box = e.target && e.target.tagName === 'IMG' && e.target.closest('.ot-foldericon');
		if (box) useDefaultIcon(box);
	}, true);

	// Drops items that no longer exist (deleted, trashed, moved away by synchronisation).
	function pruneMulti() {
		if (!multi.size) return;
		const t = state.trash || { folders: [], notes: [] };
		const folderIds = new Set((multiTrash() ? t.folders : state.folders).map(f => f.id));
		const noteIds = new Set((multiTrash() ? t.notes : state.notes).map(n => n.id));
		for (const [k, it] of Array.from(multi)) {
			if (!(it.kind === 'folder' ? folderIds : noteIds).has(it.id) || (it.favRoot && !favSet.has(it.id)) || changedSide(it)) multi.delete(k);
		}
	}
	// Archived or recovered meanwhile: its row is not where it was selected.
	const changedSide = it => !it.trash && !it.fav && !it.recent && !it.tag && !results
		&& !!it.archive !== (it.kind === 'folder' ? archived.has(it.id) : inArchive(noteById.get(it.id)));
	const multiTrash = () => Array.from(multi.values()).some(it => it.trash);

	// Moves the highlight without rebuilding the tree (selection changes are
	// frequent; a full render rebuilds every row).
	function paintSelection() {
		list.querySelectorAll('.ot-selected, .ot-multi').forEach(r => r.classList.remove('ot-selected', 'ot-multi'));
		if (multi.size) {
			list.querySelectorAll('[data-kind]').forEach(r => {
				if (multi.has(keyOf(rowItem(r)))) r.classList.add('ot-multi');
			});
		} else {
			if (state.selected) {
				list.querySelectorAll('.ot-note[data-id="' + state.selected + '"], .ot-result[data-id="' + state.selected + '"]')
					.forEach(r => r.classList.add('ot-selected'));
			}
			// Every row of the notebook: it can be in the tree and in Favorites.
			if (selectedFolder) list.querySelectorAll('.ot-folder[data-id="' + selectedFolder + '"]:not([data-path])').forEach(r => r.classList.add('ot-selected'));
		}
		// Tags: the ones chosen for the combined search, else the selected one.
		if (tagMode()) {
			if (tagPick.length) tagPick.forEach(id => list.querySelectorAll('.ot-tag[data-id="' + id + '"]').forEach(r => r.classList.add('ot-multi')));
			else if (selectedTag && !multi.size) list.querySelectorAll('.ot-tag[data-id="' + selectedTag + '"]').forEach(r => r.classList.add('ot-selected'));
		}
		renderNewButtons();
		paintCursor();
	}

	function render() {
		if (editing) return; // the rename's finish() redraws
		renderNewButtons();
		renderSearchHint();
		iconsOn = computeIconsOn();
		const scrollTop = list.scrollTop;
		const scrollLeft = list.scrollLeft;
		if (results) {
			list.textContent = '';
			list.appendChild(renderResults());
			list.scrollTop = scrollTop;
			list.scrollLeft = scrollLeft;
			if (multi.size) paintSelection(); else paintCursor();
			markDragged();
			return;
		}
		list.textContent = '';
		// The wrapper is as wide as the longest row, so long names scroll sideways.
		const wrap = el('div', 'ot-tree');
		if (tagMode()) {
			renderTags(wrap);
			list.appendChild(wrap);
			list.scrollTop = scrollTop;
			list.scrollLeft = scrollLeft;
			paintSelection();
			markDragged();
			return;
		}
		const view = T.filterTree(tree, query);
		const searching = !!query.trim();
		// First, where Joplin's sidebar has "All notes". Left out while filtering:
		// the filtered tree already shows every match in its notebook.
		if (state.favorites && !searching) wrap.appendChild(favoritesItem());
		if (state.recent && !searching) wrap.appendChild(recentItem());
		if (state.searches && !searching) wrap.appendChild(searchesItem());
		view.roots.forEach(r => wrap.appendChild(folderItem(r, searching)));
		view.rootNotes.forEach(n => wrap.appendChild(noteRow(n)));
		const archiveView = archiveTree && T.filterTree(archiveTree, query);
		const archiveShown = archiveTree && (!searching || archiveView.roots.length);
		if (!view.roots.length && !view.rootNotes.length && !(archiveShown && archiveView.roots.length)) {
			wrap.appendChild(el('div', 'ot-empty', tr(searching ? 'tree.noMatches' : 'tree.noNotes')));
		}
		if (archiveShown) wrap.appendChild(archiveItem(archiveView, searching));
		// Last, like Joplin's sidebar. Left out while filtering, as Joplin's search leaves out the Trash.
		if (trashTree && !searching) wrap.appendChild(trashItem());
		list.appendChild(wrap);
		list.scrollTop = scrollTop;
		list.scrollLeft = scrollLeft;
		if (multi.size) paintSelection(); else paintCursor();
		markDragged();
		runSearches();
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

	// The sort with the to-do option ("Uncompleted to-dos on top").
	const treeSort = () => Object.assign({}, state.sort, { todosOnTop: !!state.todos.onTop });

	// Rebuilds the trees, the Recent list and the counts from state. The Trash
	// keeps its completed to-dos: hiding them there would hide what can be
	// restored. Recent stays in modified-time order.
	function rebuild() {
		noteById = new Map(state.notes.map(n => [n.id, n]));
		const s = state.sharing || { shared: [], published: [], readOnly: [] };
		shareRoots = new Set(s.shared); publishedIds = new Set(s.published); readOnlyIds = new Set(s.readOnly);
		trashNoteById = new Map(state.trash ? state.trash.notes.map(n => [n.id, n]) : []);
		trashFolderById = new Map(state.trash ? state.trash.folders.map(f => [f.id, f]) : []);
		shownNotes = T.visibleNotes(state.notes, state.todos.showCompleted);
		// Completed to-dos count for "Recently active" even when hidden.
		fullTree = T.buildTree(state.folders, shownNotes, treeSort(), state.notes);
		// Kept in the tree's order: sorting takes most of a rebuild, and notes that
		// are in order already take far less, in the trees below and next time.
		const hiddenNotes = state.todos.showCompleted ? [] : state.notes.filter(n => n.is_todo && n.todo_completed);
		shownNotes = T.notesInOrder(fullTree);
		state.notes = shownNotes.concat(hiddenNotes);
		counts = null; fullCounts = null; archiveCounts = null;
		const ready = !!(state.archive && state.archive.ready);
		archived = ready ? T.archivedIds(state.folders, state.archive.values) : new Set();
		tree = fullTree; mainNotes = shownNotes; mainPaths = new Set();
		archiveTree = ready ? T.buildTree([], [], treeSort()) : null; archiveNotes = []; archivePaths = new Set();
		if (archived.size) {
			const split = T.splitArchive(state.folders, shownNotes, state.notes, archived);
			const build = x => T.buildTree(x.folders, x.notes, treeSort(), x.activity);
			tree = build(split.main); mainNotes = split.main.notes; mainPaths = split.main.paths;
			archiveTree = build(split.archive); archiveNotes = split.archive.notes; archivePaths = split.archive.paths;
		}
		// The Trash keeps its notebooks in title order.
		trashTree = state.trash ? T.buildTree(state.trash.folders, state.trash.notes, Object.assign(treeSort(), { folders: 'name-asc' })) : null; trashCounts = null;
		recentList = T.recentNotes(shownNotes, state.recent || 0);
		searchRuns.forEach((run, id) => { run.notes = null; if (!searchById(id)) searchRuns.delete(id); });
		// Tags view: only notes the tree shows (live, known, to-do option applied).
		tagById = new Map((state.tags || []).map(t => [t.id, t]));
		tagEntries = state.tags ? T.tagList(state.tags, new Map(shownNotes.map(n => [n.id, n])), treeSort(), showEmptyTags()) : [];
		tagEntryById = new Map(tagEntries.map(e => [e.tag.id, e]));
		// Favorites whose target exists now. A target in the Trash, gone, or not
		// synchronised yet is not shown; its record stays in the map.
		favSet = new Set((state.favorites || []).map(f => f.id));
		favList = (state.favorites || []).map(f => {
			if (f.type === 'folder') { const node = fullTree.nodes.get(f.id); return node ? { data: node.folder, node } : null; }
			const data = noteById.get(f.id);
			return data ? { data, node: null } : null;
		}).filter(Boolean);
	}

	// A list from the plugin: whole (an array) or { upsert, remove } since the
	// last push (see "tree pushes" in index.ts). Unchanged: the same array.
	function mergeList(old, d) {
		if (Array.isArray(d)) return d;
		if (!d || (!d.upsert.length && !d.remove.length)) return old || [];
		const byId = new Map((old || []).map(x => [x.id, x]));
		d.remove.forEach(id => byId.delete(id));
		d.upsert.forEach(x => byId.set(x.id, x));
		return Array.from(byId.values());
	}
	let drawnKey = ''; // what the last rebuild drew, besides the lists

	let resets; // the plugin's count of resets (setting resetPlugin)
	// `initial`: the first load. Later pushes don't touch `expanded`: the panel
	// owns it once loaded, and a push built just before the plugin heard of a
	// change here (setExpanded) would close a notebook that was just opened.
	function setState(data, revealSelected, initial) {
		// After a reset the panel starts over from the plugin's state, like a first load.
		if (data.resets !== resets) { resets = data.resets; initial = true; held.clear(); }
		applyHeld(data);
		const prev = state;
		const folders = mergeList(prev.folders, data.folders);
		const notes = mergeList(prev.notes, data.notes);
		const trash = data.trash ? {
			folders: mergeList(prev.trash && prev.trash.folders, data.trash.folders),
			notes: mergeList(prev.trash && prev.trash.notes, data.trash.notes),
		} : null;
		const tags = data.tags ? mergeList(prev.tags, data.tags) : null;
		const listsChanged = folders !== prev.folders || notes !== prev.notes
			|| (trash ? !prev.trash || trash.folders !== prev.trash.folders || trash.notes !== prev.trash.notes : !!prev.trash)
			|| tags !== (prev.tags || null);
		state = Object.assign({}, data, { folders, notes, trash, tags });
		// The open note: the panel's own after the first load, like `expanded`.
		// Every selection change comes as a `selected` message; a push built
		// before it would bring the old one back (and the arrows set it ahead).
		if (!initial) state.selected = prev.selected;
		if (!state.tagsView) state.tagsView = { enabled: false, view: 'notebooks', showEmpty: true };
		// The view: the saved one on the first load, and again when Tags view is
		// turned back on. Turned off: Notebooks view (the saved choice is kept).
		const enabled = !!state.tagsView.enabled;
		if (initial || (enabled && !tagsEnabledBefore)) {
			setView(state.tagsView.view === 'tags' ? 'tags' : 'notebooks', true); // does nothing when it is shown already
		}
		if (!enabled && viewMode === 'tags') setView('notebooks', true);
		tagsEnabledBefore = enabled;
		renderToolbar();
		if (data.fontSize) applyFontSize(data.fontSize);
		applyShowFilter(data.showFilter !== false);
		showIcons = data.showIcons !== false;
		showCounts = !!data.showCounts;
		applyFontFamily(data.fontFamily || '');
		applyTheme(data.themeVars);
		if (!state.nav) state.nav = { back: false, forward: false };
		renderNav();
		renderSortTitle();
		renderSync(data.sync);
		updateClear(); // the Save search button
		if (initial) expanded = new Set(data.expanded || []);
		const sent = data.icons || {};
		Object.keys(sent).forEach(id => icons.set(id, sent[id]));
		const known = new Set(state.folders.map(f => f.id));
		for (const id of Array.from(icons.keys())) if (!known.has(id)) { icons.delete(id); iconNodes.delete(id); }
		if (!state.todos) state.todos = { showCompleted: true, onTop: true };
		// Nothing the tree draws changed (only the selection, the navigation or
		// the synchronisation state): repaint, don't rebuild every row.
		const key = JSON.stringify([state.sort, state.todos, state.recent, state.favorites, state.searches, state.archive, state.sharing, state.filteredSearch, showFilter, showIcons, showCounts, state.tagsView]);
		const same = !initial && !revealSelected && !listsChanged && !Object.keys(sent).length && key === drawnKey;
		drawnKey = key;
		// A highlighted saved search stays so until another note or row is picked.
		const follow = () => { if (!searchById(selectedFolder)) followNoteFolder(state.selected); };
		if (same) {
			follow();
			paintSelection();
			return;
		}
		rebuild();
		pruneMulti();
		tagPick = tagPick.filter(id => tagEntryById.has(id));
		if (selectedTag && !tagById.has(selectedTag)) selectedTag = '';
		follow(); // also picks up a note moved to another notebook
		const inTrash = id => !!trashTree && (id === TRASH_ID || trashTree.nodes.has(id));
		const isRecent = id => (id === RECENT_ID && !!state.recent) || (id === FAV_ID && !!state.favorites) || (!!state.searches && (id === SEARCHES_ID || !!searchById(id))) || (id === ARCHIVE_ID && !!archiveTree);
		if (selectedFolder && !fullTree.nodes.has(selectedFolder) && !inTrash(selectedFolder) && !isRecent(selectedFolder)) selectedFolder = '';
		if (pendingReveal && (noteById.has(pendingReveal) || trashNote(pendingReveal))) {
			revealSelected = true; // the note we could not show earlier has arrived
			pendingReveal = '';
		}
		// revealNote redraws the tree itself, then scrolls to the row.
		// Tags view never opens tags to show the open note (that could open many).
		if (revealSelected && state.selected && !tagMode()) revealNote(state.selected, true);
		else render();
		revealTag();
		revealSearch();
	}

	// Expands the folders above a note so it is visible, then scrolls to it.
	function revealNote(noteId, doRender) {
		let added = false;
		const trashed = trashNote(noteId);
		const ids = trashed ? [...T.ancestorIds(trashTree, noteId, trashNoteById), TRASH_ID]
			: inArchive(noteById.get(noteId)) ? [...T.ancestorIds(archiveTree, noteId, noteById).map(archKey), ARCHIVE_ID]
				: T.ancestorIds(tree, noteId, noteById);
		for (const id of ids) {
			if (!expanded.has(id)) { expanded.add(id); added = true; }
		}
		if (added) persistExpanded();
		if (doRender || added) render(); else paintSelection();
		scrollRowIntoView(list.querySelector(noteRowSelector(noteId, noteItem(noteId))));
	}

	// ---- keyboard ---------------------------------------------------------
	// Like Joplin's sidebar and note list. The list takes focus when clicked
	// (or with ↓ from the filter/search box). ↑/↓ (Home/End) move through the
	// visible rows and open what they land on, Shift+↑/↓ extend a selection,
	// ←/→ collapse/expand or go to the parent/first child, Enter opens a note
	// and moves to the editor (or toggles a notebook), F2 renames, Delete moves
	// to the trash, Ctrl/Cmd+A selects the notes of the current notebook.
	list.tabIndex = 0;
	const KEY_OPEN_DELAY = 120; // holding an arrow down opens only where it stops
	let keyOpenTimer = 0;
	// After a notebook opened from the keyboard, Joplin selects one of its
	// notes. That note is highlighted but not revealed: revealing would expand
	// every collapsed notebook the arrows pass over.
	let quietUntil = 0;

	function rowItem(row) {
		const it = { kind: row.dataset.kind, id: row.dataset.id };
		if (row.dataset.trash) it.trash = true;
		if (row.dataset.recent) it.recent = true;
		if (row.dataset.fav) it.fav = true;
		if (row.dataset.favroot) it.favRoot = true;
		if (row.dataset.tag) it.tag = row.dataset.tag;
		if (row.dataset.archive) it.archive = true;
		if (row.dataset.path) it.path = true;
		return it;
	}
	// The part of a row selector that picks an item's section: Recent, a
	// favorite, inside a favorite notebook, a tag or saved search, the Archive, or
	// the tree itself.
	function sectionSel(it) {
		if (it.tag) return '[data-tag="' + it.tag + '"]';
		if (it.recent) return '[data-recent]';
		if (it.favRoot) return '[data-favroot]';
		if (it.fav) return '[data-fav]:not([data-favroot])';
		if (it.archive) return '[data-archive]';
		return ':not([data-recent]):not([data-fav]):not([data-archive]):not([data-tag])';
	}
	// A note's row in the section `where` ({ recent, fav, favRoot }; {} = the tree).
	const noteRowSelector = (id, where) => '.ot-note[data-id="' + id + '"]' + sectionSel(where);
	const isSectionHeader = it => it.kind === 'trash' || it.kind === 'recent' || it.kind === 'favorites' || it.kind === 'archive' || it.kind === 'searches';
	const searchingTree = () => !results && !tagMode() && !!query.trim(); // filtered: every notebook shown open

	// The row of an item: for a note, the one in Recent if the item came from
	// there, else the tree's (or a search result). Falls back to any row of the
	// note, for example its Recent row while its notebook is collapsed.
	function rowFor(it) {
		if (!it) return null;
		if (it.kind !== 'note') {
			return list.querySelector('.ot-folder[data-id="' + it.id + '"]' + sectionSel(it))
				|| list.querySelector('.ot-folder[data-id="' + it.id + '"]');
		}
		return list.querySelector(noteRowSelector(it.id, it) + ', .ot-result[data-id="' + it.id + '"]')
			|| list.querySelector('.ot-note[data-id="' + it.id + '"]');
	}

	// The cursor's row, or else the open note's, or else the selected notebook's.
	function cursorRow() {
		return rowFor(cursor) || rowFor(state.selected && noteItem(state.selected))
			|| rowFor(selectedFolder && { kind: 'folder', id: selectedFolder, archive: archived.has(selectedFolder) });
	}

	function paintCursor() {
		list.querySelectorAll('.ot-cursor').forEach(r => r.classList.remove('ot-cursor'));
		const row = rowFor(cursor);
		if (row) row.classList.add('ot-cursor');
	}

	function itemData(it) {
		if (it.kind === 'tag') return tagById.get(it.id);
		if (it.kind === 'search') return searchById(it.id);
		if (it.kind === 'note') return (it.trash ? trashNoteById : noteById).get(it.id);
		if (it.kind !== 'folder') return null;
		if (it.trash) return trashFolderById.get(it.id);
		const node = fullTree.nodes.get(it.id);
		return node ? node.folder : undefined;
	}

	// The row of the notebook (or Trash) a row sits in, from the DOM: the same
	// for the tree and the Trash.
	function parentRow(row) {
		const box = row.parentElement && row.parentElement.closest('.ot-children');
		return box ? box.parentElement.querySelector(':scope > .ot-row') : null;
	}

	// Moves the cursor to a row and selects it, as a click would; opening it
	// in Joplin waits until the arrows stop.
	function moveTo(row) {
		if (!row) return;
		const it = rowItem(row);
		cursor = it;
		anchor = it;
		multi.clear();
		if (it.kind === 'tag') {
			// Selected only: nothing opens in Joplin, and the arrows don't open tags.
			clearTimeout(keyOpenTimer);
			leaveNewTag(it.id);
			selectedTag = it.id;
			tagAnchor = it.id; // Shift+click ranges start here, as `anchor` does for notes
			paintSelection();
			scrollRowIntoView(row);
			return;
		}
		if (it.kind === 'note') {
			leaveNewTag('');
			state.selected = it.id;
			followNoteFolder(it.id);
		} else if (!it.path) {
			selectedFolder = it.id;
		}
		paintSelection();
		scrollRowIntoView(row);
		clearTimeout(keyOpenTimer);
		if (it.kind !== 'note' && (it.trash || it.archive || it.path || it.kind === 'search' || isSectionHeader(it))) return; // nothing to open in Joplin
		keyOpenTimer = setTimeout(() => {
			if (it.kind === 'folder') quietUntil = Date.now() + 1500;
			send({ name: it.kind === 'note' ? 'openNote' : 'openFolder', id: it.id });
		}, KEY_OPEN_DELAY);
	}

	// A tag with no notes shown: never stored as open (it would show open once
	// it gets a note), as with a click (tagClick).
	const emptyTag = it => it.kind === 'tag' && !(tagEntryById.get(it.id) || { notes: [] }).notes.length;

	// The key of a row's open state: a favorite notebook has its own.
	const openKeyOf = it => (it.kind === 'tag' ? tagKey(it.id) : it.kind === 'search' ? searchKey(it.id) : it.favRoot && it.kind === 'folder' ? favKey(it.id)
		: it.archive && it.kind === 'folder' ? archKey(it.id) : it.id);

	function setOpen(id, open) {
		if (open) expanded.add(id); else expanded.delete(id);
		// Opening a search runs it again: changed tags are not noticed otherwise.
		if (open && id === SEARCHES_ID) staleSearches();
		else if (open && id.startsWith('search:')) staleSearches(id.slice(7));
		persistExpanded();
		render();
	}

	// Shift+↑/↓: moves to the next row of the same kind and selects the range
	// from the anchor, as Shift+click does.
	function extendSelection(rows, i, step) {
		const kind = rows[i].dataset.kind;
		if (kind === 'tag' || !selectable(rowItem(rows[i]))) return; // these rows are never selected with others
		const group = groupOf(rowItem(rows[i]));
		if (!anchor || anchor.kind !== kind || groupOf(anchor) !== group) anchor = rowItem(rows[i]);
		let j = i + step;
		while (j >= 0 && j < rows.length && (rows[j].dataset.kind !== kind || rows[j].dataset.path || groupOf(rowItem(rows[j])) !== group)) j += step;
		if (j < 0 || j >= rows.length) return;
		cursor = rowItem(rows[j]);
		selectRange(cursor, rows[j]);
		scrollRowIntoView(rows[j]);
	}

	// Ctrl/Cmd+A: the visible notes of the cursor's notebook (all results in a
	// search). Found in the DOM, so it works the same inside the Trash.
	function selectAll(cur) {
		let rows;
		if (results) {
			rows = Array.from(list.querySelectorAll('.ot-result'));
		} else {
			let box;
			if (!cur) box = list.querySelector('.ot-tree');
			else if (cur.dataset.kind === 'note') box = cur.parentElement;
			else box = cur.parentElement.querySelector(':scope > .ot-children');
			rows = box ? Array.from(box.children).filter(r => r.classList.contains('ot-note')) : [];
		}
		if (!rows.length || !selectable(rowItem(rows[0]))) return;
		multi.clear();
		rows.forEach(r => multi.set(keyOf(rowItem(r)), rowItem(r)));
		anchor = rowItem(rows[0]);
		paintSelection();
	}

	list.addEventListener('keydown', e => {
		if (editing || e.target !== list || ctx.style.display !== 'none') return;
		const rows = Array.from(list.querySelectorAll('[data-kind]'));
		if (!rows.length) return;
		const mod = e.ctrlKey || e.metaKey;
		const cur = cursorRow();
		const i = cur ? rows.indexOf(cur) : -1;
		const it = cur ? rowItem(cur) : null;
		let handled = true;
		switch (e.key) {
		case 'ArrowDown':
		case 'ArrowUp': {
			if (mod || e.altKey) { handled = false; break; }
			const step = e.key === 'ArrowDown' ? 1 : -1;
			if (i < 0) moveTo(rows[step > 0 ? 0 : rows.length - 1]);
			else if (e.shiftKey) extendSelection(rows, i, step);
			else moveTo(rows[Math.min(rows.length - 1, Math.max(0, i + step))]);
			break;
		}
		case 'Home': moveTo(rows[0]); break;
		case 'End': moveTo(rows[rows.length - 1]); break;
		case 'ArrowRight':
			if (!it || it.kind === 'note' || results) break;
			if (!searchingTree() && !expanded.has(openKeyOf(it))) {
				if (!emptyTag(it)) setOpen(openKeyOf(it), true);
			} else if (rows[i + 1] && cur.parentElement.contains(rows[i + 1])) moveTo(rows[i + 1]); // first child
			break;
		case 'ArrowLeft':
			if (!it || results) break;
			if (it.kind !== 'note' && !searchingTree() && expanded.has(openKeyOf(it))) { setOpen(openKeyOf(it), false); break; }
			moveTo(parentRow(cur));
			break;
		case 'Enter':
			if (!it) break;
			if (it.kind === 'note') {
				clearTimeout(keyOpenTimer);
				send({ name: 'openNote', id: it.id, focusEditor: !it.trash && !it.archive }); // a trashed note is read-only, an archived one is for reading
			} else if (!results && !searchingTree()) {
				const key = openKeyOf(it);
				if (expanded.has(key) || !emptyTag(it)) setOpen(key, !expanded.has(key));
			}
			break;
		case ' ':
			if (mod || e.altKey || !(multi.size || (it && it.kind === 'note'))) { handled = false; break; }
			tickWithKey(cur, it);
			break;
		case 'F2': {
			if (it && it.kind === 'tag') { send({ name: 'renameTag', id: it.id }); break; } // Joplin's own prompt
			if (it && it.kind === 'search') { const s = searchById(it.id); if (s) startRename({ kind: 'search', id: it.id, title: searchTitle(s) }, cur); break; }
			const data = it && !it.trash && !it.archive && !it.path && multi.size <= 1 && itemData(it);
			if (data && !isEncrypted(data) && !isReadOnly(it)) startRename({ kind: it.kind, id: it.id, title: data.title }, cur);
			break;
		}
		case 'Delete':
		case 'Backspace': {
			if (e.key === 'Backspace' && !e.metaKey) { handled = false; break; } // Cmd+Backspace on macOS
			if (it && it.kind === 'trash' && !multi.size) { send({ name: 'emptyTrash' }); break; } // Joplin asks first
			if (it && it.kind === 'tag' && !multi.size) { send({ name: 'deleteTag', id: it.id }); break; } // the plugin asks first
			if (it && it.kind === 'search' && !multi.size) { send({ name: 'deleteSearch', id: it.id }); break; } // the plugin asks first
			if (it && (it.kind === 'recent' || it.kind === 'favorites' || it.kind === 'searches') && !multi.size) break;
			if ((it && (it.kind === 'archive' || it.archive || it.path) && !multi.size) || (multi.size && Array.from(multi.values())[0].archive)) break; // frozen: Recover first
			const items = multi.size ? Array.from(multi.values()) : (it ? [it] : []);
			if (!items.length) break;
			// A favorite: only the favorite goes, never its target (no question asked).
			if (items[0].favRoot) { send({ name: 'favRemove', ids: items.map(x => x.id) }); break; }
			const refs = items.filter(x => !isReadOnly(x)).map(x => ({ kind: x.kind, id: x.id }));
			if (!refs.length) break;
			// In the Trash, Delete means for good (the plugin or Joplin asks first).
			send({ name: items[0].trash ? 'deletePermanently' : 'delete', items: refs });
			break;
		}
		case 'a':
		case 'A':
			if (!mod || e.shiftKey || e.altKey) { handled = false; break; }
			selectAll(cur);
			break;
		default:
			handled = false;
		}
		if (!handled) return;
		e.preventDefault();
		e.stopPropagation();
		list.classList.add('ot-keyboard'); // shows the cursor outline until the next mouse click
		paintCursor();
	});
	list.addEventListener('mousedown', () => list.classList.remove('ot-keyboard'));

	// ↓ in the filter or search box moves into the list.
	function enterList(e) {
		if (e.key !== 'ArrowDown') return;
		e.preventDefault();
		list.focus({ preventScroll: true });
		const row = cursorRow() || list.querySelector('[data-kind]');
		if (!row) return;
		list.classList.add('ot-keyboard');
		if (rowFor(cursor) === row) { paintCursor(); scrollRowIntoView(row); } else moveTo(row);
	}
	filter.addEventListener('keydown', enterList);
	search.addEventListener('keydown', enterList);

	webviewApi.onMessage(message => {
		const msg = message.message || message;
		if (msg.name === 'tree') {
			takeTree(msg.data);
		} else if (msg.name === 'strings') {
			relabel(msg.strings);
		} else if (msg.name === 'focusSearch') {
			openSearch();
		} else if (msg.name === 'searchesDue') {
			staleSearches(); // notes changed: see index.ts, "saved searches"
			runSearches();
		} else if (msg.name === 'showCounts') {
			showCounts = !!msg.value;
			render();
		} else if (msg.name === 'showFilter') {
			applyShowFilter(!!msg.value);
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
			state.sync = msg.sync; // relabel() draws it again
			renderSync(msg.sync);
		} else if (msg.name === 'nav') {
			state.nav = msg.nav;
			renderNav();
		} else if (msg.name === 'selected') {
			if (quietUntil > Date.now()) {
				// Joplin picked a note in a notebook opened from the keyboard (see "keyboard").
				quietUntil = 0;
				state.selected = msg.id;
				paintSelection();
				return;
			}
			// Tags view: highlight the note in every tag that shows it; no tag is
			// opened to show it, and the row under the cursor stays where it is.
			if (tagMode()) {
				if (msg.id && !noteById.has(msg.id)) clearTimeout(keyOpenTimer);
				if (msg.id !== state.selected) { multi.clear(); anchor = null; }
				const here = cursor && cursor.kind === 'note' && cursor.id === msg.id;
				if (msg.id && !here) cursor = { kind: 'note', id: msg.id };
				state.selected = msg.id;
				followNoteFolder(msg.id);
				paintSelection();
				if (here) scrollRowIntoView(rowFor(cursor));
				return;
			}
			// Opened from Recent, Favorites or a saved search (a click or the arrows there): highlight
			// it and stay there. Like Joplin's "All notes", the tree is not expanded to it,
			// or every collapsed notebook the arrows pass in Recent would open.
			if (msg.id && cursor && (cursor.recent || cursor.fav || inSearch(cursor)) && cursor.kind === 'note' && cursor.id === msg.id) {
				state.selected = msg.id;
				followNoteFolder(msg.id);
				paintSelection();
				scrollRowIntoView(rowFor(cursor));
				return;
			}
			// A new note (one the tree doesn't know yet): an arrow-key open still
			// waiting would select the previous note again, and Joplin would
			// delete the new one. The new note keeps the focus.
			if (msg.id && !noteById.has(msg.id)) clearTimeout(keyOpenTimer);
			// A note opened some other way (history, a link) ends the multiselection.
			if (msg.id !== state.selected) { multi.clear(); anchor = null; }
			if (msg.id) cursor = noteItem(msg.id);
			state.selected = msg.id;
			followNoteFolder(msg.id); // an empty notebook selects no note: keep the clicked one
			pendingReveal = msg.id && tree && !noteById.has(msg.id) && !trashNote(msg.id) ? msg.id : '';
			if (msg.id && tree) revealNote(msg.id, false); else paintSelection();
			// Notebook rows can carry ot-selected too and come first: target the note.
			scrollRowIntoView(list.querySelector('.ot-note.ot-selected:not([data-recent]):not([data-fav]):not([data-tag]), .ot-result.ot-selected'));
		}
	});

	// ---- tree pushes ------------------------------------------------------
	// Pushes carry only what changed and build on the previous one (base ->
	// version; see index.ts). They are applied in order; one that arrives
	// early waits, and a missing one makes the panel ask for the whole tree
	// again (getTree).
	let treeVersion = -1;
	let loaded = false;
	let catchingUp = false;
	let waiting = [];
	// A push ahead of a missing one first waits this long for it (messages can
	// overtake each other, the getTree reply and pushes most of all).
	const GAP_WAIT = 1000;
	let gapTimer = 0;
	function takeTree(data) {
		waiting.push(data);
		drainTrees();
	}
	function drainTrees() {
		waiting = waiting.filter(d => d.version > treeVersion).sort((a, b) => a.version - b.version);
		if (!loaded || catchingUp) return;
		while (waiting.length && waiting[0].base === treeVersion) {
			const d = waiting.shift();
			treeVersion = d.version;
			setState(d, false);
		}
		clearTimeout(gapTimer);
		if (waiting.length) gapTimer = setTimeout(catchUp, GAP_WAIT);
	}
	function takeWhole(data, reveal) {
		if (typeof data.version === 'number' && data.version <= treeVersion) return; // older than what is shown
		treeVersion = typeof data.version === 'number' ? data.version : treeVersion;
		if (data.strings) relabel(data.strings);
		setState(data, reveal, !loaded);
		loaded = true;
		drainTrees();
	}
	function catchUp() {
		if (catchingUp) return;
		catchingUp = true;
		send({ name: 'getTree' }).then(data => {
			catchingUp = false;
			if (data && Array.isArray(data.folders)) takeWhole(data, false); else drainTrees();
		}).catch(() => { catchingUp = false; setTimeout(drainTrees, 2000); });
	}

	tree = fullTree = T.buildTree([], [], state.sort);
	renderNav();
	render();
	// Retried: if the first request fails, the panel would otherwise stay empty.
	(function loadTree() {
		send({ name: 'getTree' }).then(data => {
			if (data && Array.isArray(data.folders)) takeWhole(data, true); else setTimeout(loadTree, 2000);
		}).catch(() => setTimeout(loadTree, 2000));
	})();
})();
