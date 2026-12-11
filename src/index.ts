import joplin from 'api';
import { SettingItemType, MenuItemLocation } from 'api/types';
import NoteHistory from './history';

interface Folder { id: string; title: string; parent_id: string; updated_time: number; }
interface Note { id: string; title: string; parent_id: string; is_todo: number; todo_completed: number; user_updated_time: number; user_created_time: number; }

const NOTE_FIELDS = ['id', 'title', 'parent_id', 'is_todo', 'todo_completed', 'user_updated_time', 'user_created_time'];
// Icons are not in this list: they are fetched and sent separately (see icons).
const FOLDER_FIELDS = ['id', 'title', 'parent_id', 'updated_time'];
// Extra fields needed when a single note is fetched by id. Joplin's list
// endpoints leave out trashed and conflict notes, but GET notes/:id returns
// them, so those must be filtered here.
const ONE_NOTE_FIELDS = [...NOTE_FIELDS, 'deleted_time', 'is_conflict', 'conflict_original_id'];
const POLL_MS = 2000;

const folders = new Map<string, Folder>();
const notes = new Map<string, Note>();
// Joplin's Trash: items with deleted_time set. The list endpoints return them
// only with include_deleted=1. Shown under the Trash node at the bottom of the
// tree, never mixed with the notebooks above.
const trashFolders = new Map<string, Folder>();
const trashNotes = new Map<string, Note>();
// Synchronisation conflicts, for the conflict icon next to the sync button.
// Joplin keeps the local version of a conflicting note as a copy with
// is_conflict = 1 (shown in its virtual "Conflicts" folder; the list endpoints
// return them only with include_conflicts=1). Trashed copies are left out.
interface ConflictNote { id: string; title: string; parent_id: string; original: string; }
const conflictNotes = new Map<string, ConflictNote>();
// An attachment conflict is a normal note that Joplin creates in a top-level
// notebook with this (English) title: Resource.createConflictResourceNote().
const ATTACHMENT_CONFLICTS_FOLDER = 'Conflicts (attachments)';
let expanded: string[] = [];
let panel: string;
let eventCursor: string | undefined;

// Note selection history (back / forward), kept separately from Joplin's own so
// the tree can offer Obsidian-style navigation without relying on its enabled-state.
const history = new NoteHistory(200);

async function saveHistory() {
	await joplin.settings.setValue('history', history.serialize());
}

async function pushNav() {
	if (!panel) return;
	await joplin.views.panels.postMessage(panel, { name: 'nav', nav: history.state() });
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const SETTLE_MS = 300;

let historyReady = false; // false until the startup restore has finished
let recordTimer: ReturnType<typeof setTimeout> | undefined;

async function noteExists(id: string) {
	return !!(await fetchNote(id)); // a trashed note counts as gone
}

// Records the selection only once it has settled. Joplin selects other notes
// briefly while it reloads the list (startup, switching notebooks), and those
// must not become history entries.
function scheduleRecord() {
	if (!historyReady) return;
	if (recordTimer) clearTimeout(recordTimer);
	recordTimer = setTimeout(async () => {
		try {
			const ids = await joplin.workspace.selectedNoteIds();
			if (ids.length === 1 && history.record(ids[0])) {
				await saveHistory();
				await pushNav();
			}
		} catch (e) {
			console.warn('tree-panel: could not record history', e);
		}
	}, SETTLE_MS);
}

// Joplin opens the first note of the notebook on startup. Reopen the note that
// was current in the history instead, unless the user already picked another.
async function restoreLastNote() {
	try {
		const target = history.current();
		let auto = '';
		for (let i = 0; i < 100 && !auto; i++) {
			const ids = await joplin.workspace.selectedNoteIds();
			if (ids.length === 1) auto = ids[0]; else await sleep(100);
		}
		await sleep(SETTLE_MS + 200);
		const ids = await joplin.workspace.selectedNoteIds();
		const userMoved = ids.length !== 1 || ids[0] !== auto;
		if (target && !userMoved && target !== auto && await noteExists(target)) {
			await joplin.commands.execute('openNote', target);
		}
	} catch (e) {
		console.warn('tree-panel: could not restore last note', e);
	} finally {
		historyReady = true;
		scheduleRecord();
	}
}

async function navigate(delta: number) {
	const id = await history.step(delta, noteExists);
	await saveHistory();
	await pushNav();
	if (id) await joplin.commands.execute('openNote', id);
}

async function fetchAll(path: string[], fields: string[], extra: Record<string, unknown> = {}): Promise<any[]> {
	const out: any[] = [];
	for (let page = 1; ; page++) {
		const r = await joplin.data.get(path, { ...extra, fields, page, limit: 100 });
		out.push(...r.items);
		if (!r.has_more) break;
	}
	return out;
}

// Notebook icons, kept apart from the folder list because they are large
// (an image icon is a data URL, often 10-75 KB each). An icon is fetched again
// only when its notebook's updated_time changes, and sent to the panel only
// when the panel does not have it yet.
const icons = new Map<string, { time: number; icon: string }>();
let unsentIcons = new Set<string>();

function setIcon(id: string, time: number, icon: unknown) {
	const value = typeof icon === 'string' ? icon : '';
	const prev = icons.get(id);
	icons.set(id, { time, icon: value });
	if (!prev || prev.icon !== value) unsentIcons.add(id);
}

// Joplin's events API only reports note changes (item_changes never holds
// folders), so this is also how folder changes are found: the light folder
// list is fetched on every poll and compared with the last one. Any edit to a
// notebook (title, parent, icon) changes its updated_time.
let folderSig: string | null = null; // null until the first load

// Reloads the folders if they changed. Returns true if they did.
async function loadFolders(): Promise<boolean> {
	// Trashed notebooks come too (include_deleted), so trashing and restoring change the signature.
	const all: any[] = await fetchAll(['folders'], [...FOLDER_FIELDS, 'deleted_time'], { include_deleted: 1 });
	const sig = all.map(f => `${f.id}:${f.parent_id}:${f.updated_time}:${f.deleted_time ? 1 : 0}`).sort().join('|');
	if (sig === folderSig) return false;
	if (folderSig !== null) noteLocalChange(); // the first load is not a change
	folderSig = sig;
	const strip = (f: any): Folder => ({ id: f.id, title: f.title, parent_id: f.parent_id, updated_time: f.updated_time });
	const rows: Folder[] = all.filter(f => !f.deleted_time).map(strip);
	folders.clear();
	for (const f of rows) folders.set(f.id, f);
	trashFolders.clear();
	for (const f of all) if (f.deleted_time) trashFolders.set(f.id, strip(f));
	for (const id of Array.from(icons.keys())) if (!folders.has(id)) icons.delete(id);

	const stale = rows.filter(f => { const c = icons.get(f.id); return !c || c.time !== f.updated_time; });
	if (stale.length > 20) {
		// Many (first load, or after a sync): one paged request is cheaper.
		for (const f of await fetchAll(['folders'], ['id', 'icon'])) {
			const folder = folders.get(f.id);
			if (folder) setIcon(f.id, folder.updated_time, f.icon);
		}
	} else {
		for (const f of stale) {
			try {
				const r = await joplin.data.get(['folders', f.id], { fields: ['icon'] });
				setIcon(f.id, f.updated_time, r.icon);
			} catch (_e) { /* deleted meanwhile: the next poll removes it */ }
		}
	}
	return true;
}

async function loadAll() {
	await loadFolders();
	// Fetch first, then swap: a tree pushed meanwhile must not see an empty cache.
	// One pass for the tree, the Trash and the conflicts: include_deleted adds
	// the trashed notes, include_conflicts the conflict copies.
	const rows: any[] = await fetchAll(['notes'], [...NOTE_FIELDS, 'deleted_time', 'is_conflict', 'conflict_original_id'], { include_deleted: 1, include_conflicts: 1 });
	notes.clear();
	trashNotes.clear();
	conflictNotes.clear();
	for (const n of rows) {
		if (n.is_conflict) {
			if (!n.deleted_time) conflictNotes.set(n.id, pickConflict(n));
		} else {
			(n.deleted_time ? trashNotes : notes).set(n.id, pickNote(n));
		}
	}
}

function pickConflict(n: any): ConflictNote {
	return { id: n.id, title: n.title || '', parent_id: n.parent_id || '', original: n.conflict_original_id || '' };
}

function pickNote(n: any): Note {
	const note: any = {};
	for (const f of NOTE_FIELDS) note[f] = n[f];
	return note as Note;
}

// Loads one note by id: { note, trashed }, or null if it does not exist or is
// a conflict copy. GET notes/:id returns trashed notes like any other, so
// callers must look at `trashed` (see fetchNote for the tree).
async function fetchNoteState(id: string): Promise<{ note: Note; trashed: boolean } | null> {
	let n: any;
	try {
		n = await joplin.data.get(['notes', id], { fields: ONE_NOTE_FIELDS });
	} catch (_e) {
		conflictNotes.delete(id);
		return null;
	}
	// Conflict copies are tracked apart (conflict icon), never in the tree.
	if (n && n.is_conflict && !n.deleted_time) conflictNotes.set(id, pickConflict(n)); else conflictNotes.delete(id);
	if (!n || n.is_conflict) return null;
	return { note: pickNote(n), trashed: !!n.deleted_time };
}

// Loads one note for the tree. Returns null if it does not exist, is in the
// trash, or is a conflict copy.
async function fetchNote(id: string): Promise<Note | null> {
	const r = await fetchNoteState(id);
	return r && !r.trashed ? r.note : null;
}

// ---- sync button -------------------------------------------------------------
//
// Joplin does not tell plugins whether everything is synced, so the plugin works
// it out itself: a change made outside a sync means "not synced" until the next
// sync succeeds. Covered: notes (events API) and notebooks (folder polling).
// Tags and attachments are not seen. A running sync also shows as "not synced".

// ItemChange.source in Joplin: 2 means sync, and decryption uses the same id.
const ITEM_CHANGE_SOURCE_SYNC = 2;
// GET events leaves `source` out unless asked for.
const EVENT_FIELDS = ['id', 'item_type', 'item_id', 'type', 'created_time', 'source'];
// Changes read this long after a sync ends are taken as pulled by it.
const SYNC_SETTLE_MS = 2 * POLL_MS + 1000;

const sync = {
	syncing: false,
	startedAt: 0, // start of the running or latest sync
	settleUntil: 0,
	last: 0, // end of the last successful sync (saved)
	error: false, // the latest sync failed (saved)
	pending: false, // local changes since the last successful sync (saved)
};
let syncSent = ''; // what the panel was last told

const syncAbsorbing = () => sync.syncing || Date.now() < sync.settleUntil;

async function saveSyncState() {
	await joplin.settings.setValue('syncState', JSON.stringify({ last: sync.last, error: sync.error, pending: sync.pending }));
}

async function syncView() {
	const [show, target] = await Promise.all([
		joplin.settings.value('showSyncButton'),
		joplin.settings.globalValue('sync.target'),
	]);
	// A running sync shows as "not synced"; a plugin that never saw a
	// successful sync does not know, so it says "not synced" too.
	let status = 'synced';
	if (sync.syncing) status = 'pending';
	else if (sync.error) status = 'error';
	else if (sync.pending || !sync.last) status = 'pending';
	return { visible: !!show && Number(target) > 0, status, syncing: sync.syncing, last: sync.last, conflicts: conflictsView() };
}

// What the conflict icon shows: note conflicts (copies with is_conflict) and
// attachment conflicts (notes in Joplin's "Conflicts (attachments)" notebook),
// each with the notebook it belongs to. At most CONFLICT_LIST of each are
// listed; the counts are always complete.
const CONFLICT_LIST = 10;
function conflictsView() {
	const folderTitle = (id: string) => folders.get(id)?.title || '';
	const byTitle = (a: { title: string }, b: { title: string }) => a.title.localeCompare(b.title);
	const noteList = Array.from(conflictNotes.values()).sort(byTitle);
	const attachmentFolders = new Set(Array.from(folders.values()).filter(f => !f.parent_id && f.title === ATTACHMENT_CONFLICTS_FOLDER).map(f => f.id));
	const attachmentList = Array.from(notes.values()).filter(n => attachmentFolders.has(n.parent_id)).sort((a, b) => (a.title || '').localeCompare(b.title || ''));
	return {
		notes: noteList.length,
		attachments: attachmentList.length,
		noteItems: noteList.slice(0, CONFLICT_LIST).map(c => ({
			id: c.id,
			title: c.title,
			// The original note's notebook when it still exists, else the copy's own.
			folder: folderTitle(notes.get(c.original)?.parent_id || c.parent_id),
			hasOriginal: notes.has(c.original),
		})),
		attachmentItems: attachmentList.slice(0, CONFLICT_LIST).map(n => ({ id: n.id, title: n.title || '' })),
	};
}

// Sends the button state to the panel if it changed.
async function pushSync() {
	if (!panel) return;
	const view = await syncView();
	const key = JSON.stringify(view);
	if (key === syncSent) return;
	syncSent = key;
	await joplin.views.panels.postMessage(panel, { name: 'sync', sync: view });
}

function markPending() {
	if (sync.pending) return;
	sync.pending = true;
	saveSyncState().catch(() => {});
}

// A notebook change was found. Outside a sync, the user made it.
function noteLocalChange() {
	if (!syncAbsorbing()) markPending();
}

// Whether a note event comes from the user rather than from a sync.
function isLocalEvent(e: any): boolean {
	if (typeof e.source === 'number') {
		if (e.source === ITEM_CHANGE_SOURCE_SYNC) return false;
		// Made before the latest sync started: that sync sent it.
		return !(typeof e.created_time === 'number' && e.created_time < sync.startedAt);
	}
	return !syncAbsorbing();
}

async function selectedNoteId(): Promise<string> {
	const n = await joplin.workspace.selectedNote();
	return n ? n.id : '';
}

const SORT_MODES: Record<string, { field: string; desc: boolean }> = {
	'name-asc': { field: 'name', desc: false },
	'name-desc': { field: 'name', desc: true },
	'updated-desc': { field: 'updated', desc: true },
	'updated-asc': { field: 'updated', desc: false },
	'created-desc': { field: 'created', desc: true },
	'created-asc': { field: 'created', desc: false },
};

async function resolveSort() {
	let mode: string = await joplin.settings.value('sortMode');
	if (!SORT_MODES[mode]) mode = 'name-asc'; // also the removed 'joplin' mode
	return { mode, ...SORT_MODES[mode] };
}

function sameNote(a: Note, b: Note, sortField: string) {
	if (a.title !== b.title || a.parent_id !== b.parent_id || a.is_todo !== b.is_todo || a.todo_completed !== b.todo_completed) return false;
	if (sortField === 'updated' && a.user_updated_time !== b.user_updated_time) return false;
	if (sortField === 'created' && a.user_created_time !== b.user_created_time) return false;
	return true;
}

const FONT_STACKS: Record<string, string> = {
	system: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
	sans: "'Helvetica Neue', Helvetica, Arial, sans-serif",
	serif: "Georgia, 'Times New Roman', Times, serif",
	mono: "'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace",
	inter: "Inter, 'Segoe UI', system-ui, sans-serif",
	segoe: "'Segoe UI', Tahoma, sans-serif",
	verdana: 'Verdana, Geneva, sans-serif',
	cascadia: "'Cascadia Code', 'Cascadia Mono', Consolas, monospace",
	jetbrains: "'JetBrains Mono', Consolas, monospace",
};

// Returns the CSS font-family to use, or '' to keep Joplin's own font. A custom
// name typed in the settings wins over the list. Only plain font-name characters
// are allowed, so nothing typed there can break out of the CSS declaration.
async function getFontFamily(): Promise<string> {
	const custom = String(await joplin.settings.value('customFontFamily') || '').replace(/[^\p{L}\p{N} ,'"._-]/gu, '').trim();
	if (custom) return custom;
	return FONT_STACKS[await joplin.settings.value('fontFamily')] || '';
}

// Palettes taken from Joplin's own themes: background, text, faded text, divider, selection.
const THEMES: Record<string, { bg: string; text: string; faded: string; divider: string; selected: string }> = {
	light: { bg: '#ffffff', text: '#32373F', faded: '#627184', divider: '#dddddd', selected: '#e5e5e5' },
	dark: { bg: '#1D2024', text: '#dddddd', faded: '#999999', divider: '#555555', selected: '#616161' },
	oledDark: { bg: '#000000', text: '#dddddd', faded: '#777777', divider: '#3D444E', selected: '#616161' },
	solarizedLight: { bg: '#fdf6e3', text: '#657b83', faded: '#839496', divider: '#eee8d5', selected: '#eee8d5' },
	solarizedDark: { bg: '#002b36', text: '#839496', faded: '#657b83', divider: '#586e75', selected: '#073642' },
	dracula: { bg: '#282a36', text: '#f8f8f2', faded: '#6272a4', divider: '#bd93f9', selected: '#44475a' },
	nord: { bg: '#2e3440', text: '#e5e9f0', faded: '#d8dee9', divider: '#5e81ac', selected: '#81a1c1' },
	aritimDark: { bg: '#10151a', text: '#d3dae3', faded: '#666a73', divider: '#141a21', selected: '#2b5278' },
};

// Accepts #rgb, #rrggbb, #rrggbbaa or rgb()/rgba() and nothing else, so a typed
// value can never escape the CSS declaration it ends up in.
function cleanColor(value: unknown): string {
	const v = String(value || '').trim();
	if (/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v)) return v;
	if (/^rgba?\(\s*[\d.]+%?\s*(,\s*[\d.]+%?\s*){2,3}\)$/i.test(v)) return v;
	return '';
}

// CSS variables for the panel's colors.
// A custom text or background color is applied on top of the chosen theme, and
// the secondary colors (faded text, divider, selection, hover) are derived from it.
async function getThemeVars(): Promise<Record<string, string>> {
	const base = THEMES[await joplin.settings.value('theme')];
	// No fixed palette: the Tree Panel theme, the colors of Joplin's own sidebar.
	// Unknown values (the old 'sidebar' and the removed 'joplin') get it too.
	const customText = cleanColor(await joplin.settings.value('textColor'));
	const customBg = cleanColor(await joplin.settings.value('backgroundColor'));

	// The real Joplin theme colors are only known to the panel, so they are
	// referenced through CSS variables there.
	const defaultBg = 'var(--joplin-background-color2, var(--joplin-background-color))';
	const defaultText = 'var(--joplin-color2, var(--joplin-color))';
	const bg = customBg || (base ? base.bg : defaultBg);
	const text = customText || (base ? base.text : defaultText);
	const custom = !!(customText || customBg);
	const mix = (pct: number, other: string) => `color-mix(in srgb, ${text} ${pct}%, ${other})`;

	const vars: Record<string, string> = {
		'--joplin-color-faded': base && !custom ? base.faded : mix(65, bg),
		'--joplin-divider-color': base && !custom ? base.divider : mix(18, bg),
		'--joplin-selected-color': custom ? mix(20, bg) : (base ? base.selected : 'var(--joplin-selected-color2, var(--joplin-selected-color))'),
		'--joplin-background-color-hover3': mix(10, 'transparent'),
		'--joplin-background-color3': mix(6, 'transparent'),
	};
	vars['--joplin-background-color'] = bg;
	vars['--joplin-color'] = text;
	return vars;
}

async function getFontSize(): Promise<number> {
	const n = Number(await joplin.settings.value('fontSize'));
	return Number.isFinite(n) ? Math.min(28, Math.max(9, Math.round(n))) : 13;
}

// Icons the panel does not have yet, by folder id. The panel keeps the ones it
// already received, so a normal tree update carries no icon data at all.
function takeUnsentIcons(): Record<string, string> {
	const out: Record<string, string> = {};
	unsentIcons.forEach(id => { const c = icons.get(id); if (c) out[id] = c.icon; });
	unsentIcons = new Set();
	return out;
}

async function snapshot() {
	const [sort, fontSize, fontFamily, themeVars, showIcons, showCounts, selected, syncState, showTrash] = await Promise.all([
		resolveSort(),
		getFontSize(),
		getFontFamily(),
		getThemeVars(),
		joplin.settings.value('showNotebookIcons'),
		joplin.settings.value('showNoteCounts'),
		selectedNoteId(),
		syncView(),
		joplin.settings.value('showTrash'),
	]);
	return {
		sort,
		fontSize,
		fontFamily,
		themeVars,
		showIcons: !!showIcons,
		showCounts: !!showCounts,
		sync: syncState,
		folders: Array.from(folders.values()),
		icons: takeUnsentIcons(),
		notes: Array.from(notes.values()),
		trash: showTrash ? { folders: Array.from(trashFolders.values()), notes: Array.from(trashNotes.values()) } : null,
		expanded,
		selected,
		nav: history.state(),
	};
}

async function pushTree() {
	if (!panel) return;
	await joplin.views.panels.postMessage(panel, { name: 'tree', data: await snapshot() });
}

// A note that was just created or moved is not in the cache until the next
// refresh. Add it right away so the tree can show and follow it.
async function ensureSelectedNoteKnown(id: string) {
	try {
		if (!id || notes.has(id)) return;
		const note = await fetchNote(id);
		if (!note) return;
		if (!folders.has(note.parent_id)) await loadFolders();
		notes.set(id, note);
		await pushTree();
	} catch (e) {
		console.warn('tree-panel: could not load the selected note', e);
	}
}

async function pushSelected(id: string) {
	if (!panel) return;
	await joplin.views.panels.postMessage(panel, { name: 'selected', id });
}

// ---- rename and delete ------------------------------------------------------

function isKind(kind: unknown): kind is 'note' | 'folder' {
	return kind === 'note' || kind === 'folder';
}

// The folder with all the folders below it.
function folderAndDescendants(id: string): string[] {
	const out = [id];
	for (let i = 0; i < out.length; i++) {
		for (const f of folders.values()) {
			if (f.parent_id === out[i] && !out.includes(f.id)) out.push(f.id);
		}
	}
	return out;
}

async function renameItem(kind: string, id: unknown, title: unknown): Promise<boolean> {
	const name = String(title || '').trim().slice(0, 250);
	if (!isKind(kind) || typeof id !== 'string' || !name) return false;
	const item = kind === 'folder' ? folders.get(id) : notes.get(id);
	if (!item) return false;
	try {
		await joplin.data.put([kind === 'folder' ? 'folders' : 'notes', id], null, { title: name });
		item.title = name;
		return true;
	} catch (e) {
		console.warn('tree-panel: rename failed', e);
		return false;
	} finally {
		await pushTree();
	}
}

type ItemRef = { kind: 'note' | 'folder', id: string };

// The valid { kind, id } entries of a list sent by the panel.
function toItems(raw: unknown): ItemRef[] {
	if (!Array.isArray(raw)) return [];
	return raw.filter(i => i && isKind(i.kind) && typeof i.id === 'string').map(i => ({ kind: i.kind, id: i.id }));
}

// Whether a folder is one of `set` or below one of them.
function isInsideAny(folderId: string, set: Set<string>): boolean {
	const seen = new Set<string>();
	for (let id = folderId; id && !seen.has(id); id = folders.get(id)?.parent_id || '') {
		if (set.has(id)) return true;
		seen.add(id);
	}
	return false;
}

// Moves notes and notebooks into a notebook ('' = top level, notebooks only),
// the same change as Joplin's "Move to notebook" or a drag in its sidebar.
// Used by the Move picker (one item) and by drag and drop (a list, ready for
// multiselect). Each item is checked on its own: a notebook never goes into
// itself or one of its sub-notebooks, a note never goes to the top level, and
// an item inside another moved notebook is skipped (it moves with it).
// Returns how many items moved; the tree is pushed once at the end.
async function moveItems(rawItems: unknown, targetId: unknown): Promise<number> {
	if (typeof targetId !== 'string') return 0;
	if (targetId && !folders.has(targetId)) return 0;
	const items = toItems(rawItems);
	const movingFolders = new Set(items.filter(i => i.kind === 'folder').map(i => i.id));
	const insideMoved = (folderId: string) => isInsideAny(folderId, movingFolders);
	let moved = 0;
	try {
		for (const { kind, id } of items) {
			const isFolder = kind === 'folder';
			const item = isFolder ? folders.get(id) : notes.get(id);
			if (!item) continue;
			const parent = item.parent_id || '';
			if (parent === targetId || insideMoved(parent)) continue;
			if (!isFolder && !targetId) continue; // a note always lives in a notebook
			if (isFolder && targetId && folderAndDescendants(id).includes(targetId)) continue;
			try {
				await joplin.data.put([isFolder ? 'folders' : 'notes', id], null, { parent_id: targetId });
				item.parent_id = targetId;
				moved++;
			} catch (e) {
				console.warn('tree-panel: move failed', e);
			}
		}
	} finally {
		await pushTree();
	}
	return moved;
}

const plural = (n: number, word: string) => `${n} ${n === 1 ? word : word + 's'}`;

// Deleting always moves items to Joplin's trash, where they can be restored.
// The plugin never passes the "permanent" option, and asks first, once for
// the whole list. Items inside a deleted notebook go with it.
async function deleteItems(rawItems: unknown): Promise<number> {
	const all = toItems(rawItems);
	const folderSet = new Set(all.filter(i => i.kind === 'folder' && folders.has(i.id)).map(i => i.id));
	const seen = new Set<string>();
	const items = all.filter(i => {
		const item = i.kind === 'folder' ? folders.get(i.id) : notes.get(i.id);
		const key = i.kind + ':' + i.id;
		if (!item || seen.has(key) || isInsideAny(item.parent_id || '', folderSet)) return false;
		seen.add(key);
		return true;
	});
	if (!items.length) return 0;

	const folderItems = items.filter(i => i.kind === 'folder');
	const noteItems = items.filter(i => i.kind === 'note');
	const inside = new Set(folderItems.flatMap(f => folderAndDescendants(f.id)));
	const innerNotes = Array.from(notes.values()).filter(n => inside.has(n.parent_id)).length;
	const subCount = inside.size - folderItems.length;
	const contents = [plural(innerNotes, 'note')];
	if (subCount) contents.push(plural(subCount, 'sub-notebook'));

	let question: string;
	if (items.length === 1 && folderItems.length) {
		const title = folders.get(folderItems[0].id)?.title || 'Untitled';
		question = `Move the notebook "${title}" and everything in it (${contents.join(' and ')}) to the trash?`;
	} else if (items.length === 1) {
		const title = notes.get(noteItems[0].id)?.title || 'Untitled';
		question = `Move the note "${title}" to the trash?`;
	} else {
		const what: string[] = [];
		if (noteItems.length) what.push(plural(noteItems.length, 'note'));
		if (folderItems.length) what.push(plural(folderItems.length, 'notebook'));
		question = `Move ${what.join(' and ')} to the trash?`;
		if (folderItems.length) question += ` The ${folderItems.length === 1 ? 'notebook contains' : 'notebooks contain'} ${contents.join(' and ')}.`;
	}

	const answer = await joplin.views.dialogs.showMessageBox(`${question}\n\nYou can restore ${items.length === 1 ? 'it' : 'them'} from Joplin's Trash.`);
	if (answer !== 0) return 0;

	let deleted = 0;
	try {
		for (const { kind, id } of items) {
			try {
				await joplin.data.delete([kind === 'folder' ? 'folders' : 'notes', id]);
			} catch (e) {
				console.warn('tree-panel: delete failed', e);
				continue;
			}
			deleted++;
			// Shown in the Trash at once; the next poll confirms it.
			if (kind === 'folder') {
				const ids = new Set(folderAndDescendants(id));
				for (const n of Array.from(notes.values())) if (ids.has(n.parent_id)) { notes.delete(n.id); trashNotes.set(n.id, n); }
				ids.forEach(f => { const folder = folders.get(f); if (folder) trashFolders.set(f, folder); folders.delete(f); });
			} else {
				const note = notes.get(id);
				if (note) trashNotes.set(id, note);
				notes.delete(id);
			}
		}
	} finally {
		await pushTree();
	}
	return deleted;
}

// ---- Trash ----------------------------------------------------------------------
//
// Restore and permanent delete use Joplin's own commands where it has them
// (restoreNote, restoreFolder, permanentlyDeleteNote, emptyTrash: the last two
// ask for confirmation themselves). Joplin has no command to delete a notebook
// for good, so that one is asked here and done through the data API
// (DELETE ?permanent=1), as is a mixed list (one question for everything).

// The valid trashed items of a list sent by the panel, leaving out items inside
// a listed trashed notebook (they go with it).
function toTrashItems(raw: unknown): ItemRef[] {
	const all = toItems(raw).filter(i => (i.kind === 'folder' ? trashFolders : trashNotes).has(i.id));
	const listed = new Set(all.filter(i => i.kind === 'folder').map(i => i.id));
	const insideListed = (folderId: string) => {
		const seen = new Set<string>();
		for (let id = folderId; id && !seen.has(id); id = trashFolders.get(id)?.parent_id || '') {
			if (listed.has(id)) return true;
			seen.add(id);
		}
		return false;
	};
	const seen = new Set<string>();
	return all.filter(i => {
		const key = i.kind + ':' + i.id;
		if (seen.has(key)) return false;
		seen.add(key);
		const item = i.kind === 'folder' ? trashFolders.get(i.id) : trashNotes.get(i.id);
		return !insideListed(item?.parent_id || '');
	});
}

// Reloads everything after a Trash action: restoring or deleting moves many
// items at once (a notebook takes its contents along).
async function reloadAfterTrash() {
	await loadAll();
	await pushTree();
}

async function restoreItems(raw: unknown) {
	const items = toTrashItems(raw);
	const noteIds = items.filter(i => i.kind === 'note').map(i => i.id);
	const folderIds = items.filter(i => i.kind === 'folder').map(i => i.id);
	try {
		// Joplin puts items whose notebook is gone into "Restored items".
		if (folderIds.length) await joplin.commands.execute('restoreFolder', folderIds);
		if (noteIds.length) await joplin.commands.execute('restoreNote', noteIds);
	} catch (e) {
		console.warn('tree-panel: restore failed', e);
	} finally {
		await reloadAfterTrash();
	}
}

async function deletePermanently(raw: unknown) {
	const items = toTrashItems(raw);
	if (!items.length) return;
	const noteItems = items.filter(i => i.kind === 'note');
	const folderItems = items.filter(i => i.kind === 'folder');
	try {
		if (!folderItems.length) {
			await joplin.commands.execute('permanentlyDeleteNote', noteItems.map(i => i.id)); // asks itself
			return;
		}
		const what: string[] = [];
		if (folderItems.length === 1 && !noteItems.length) {
			what.push(`the notebook "${trashFolders.get(folderItems[0].id)?.title || 'Untitled'}" and everything in it`);
		} else {
			if (noteItems.length) what.push(plural(noteItems.length, 'note'));
			what.push(plural(folderItems.length, 'notebook') + ' with everything in ' + (folderItems.length === 1 ? 'it' : 'them'));
		}
		const answer = await joplin.views.dialogs.showMessageBox(`Permanently delete ${what.join(' and ')}?\n\nThis cannot be undone.`);
		if (answer !== 0) return;
		for (const { kind, id } of items) {
			try {
				await joplin.data.delete([kind === 'folder' ? 'folders' : 'notes', id], { permanent: 1 });
			} catch (e) {
				console.warn('tree-panel: permanent delete failed', e);
			}
		}
	} catch (e) {
		console.warn('tree-panel: permanent delete failed', e);
	} finally {
		await reloadAfterTrash();
	}
}

async function emptyTrash() {
	try {
		await joplin.commands.execute('emptyTrash'); // asks itself
	} catch (e) {
		console.warn('tree-panel: empty trash failed', e);
	} finally {
		await reloadAfterTrash();
	}
}

// Applies changes reported by the events API. Returns true if the tree changed.
async function applyEvents(): Promise<boolean> {
	let changed = false;

	// Folders: not covered by the events API, see loadFolders().
	if (await loadFolders()) {
		changed = true;
		// A notebook trashed or removed elsewhere (or by sync) can leave cached
		// notes whose parent is gone; the tree would show them at the top level.
		// Reload the notes rather than rely on note events for that.
		if (Array.from(notes.values()).some(n => !folders.has(n.parent_id))) {
			await loadAll();
			return true;
		}
	}

	if (eventCursor === undefined) {
		const r = await joplin.data.get(['events'], {});
		eventCursor = r.cursor;
		return changed;
	}

	const noteChanged = new Set<string>();
	let local = false;
	for (;;) {
		const r: any = await joplin.data.get(['events'], { cursor: eventCursor, fields: EVENT_FIELDS });
		for (const e of r.items) {
			if (e.item_type !== 1) continue;
			noteChanged.add(e.item_id);
			if (!local && isLocalEvent(e)) local = true;
		}
		eventCursor = r.cursor;
		if (!r.has_more) break;
	}
	if (local) markPending();
	if (!noteChanged.size) return changed;

	const sortField = (await resolveSort()).field;

	if (noteChanged.size > 50) {
		await loadAll();
		return true;
	}

	for (const id of noteChanged) {
		const got = await fetchNoteState(id); // null: deleted for good, or conflict
		const fresh = got && !got.trashed ? got.note : null;
		const old = notes.get(id);
		if (got && got.trashed) {
			const t = trashNotes.get(id);
			if (!t || !sameNote(t, got.note, sortField)) changed = true;
			trashNotes.set(id, got.note);
		} else if (trashNotes.delete(id)) {
			changed = true; // restored, or deleted from the Trash for good
		}
		if (!fresh) {
			if (old) { notes.delete(id); changed = true; }
		} else {
			// Always keep the fresh copy (a later switch to a date sort needs the
			// real times), but only redraw for changes the tree shows.
			if (!old || !sameNote(old, fresh, sortField)) changed = true;
			notes.set(id, fresh);
		}
	}
	return changed;
}

// Whether a column of Joplin's main layout ('sideBar', 'noteList') is shown.
async function layoutItemVisible(key: string): Promise<boolean> {
	try {
		const layout = await joplin.settings.globalValue('ui.layout');
		const find = (item: any): any => {
			if (!item) return null;
			if (item.key === key) return item;
			for (const c of item.children || []) { const r = find(c); if (r) return r; }
			return null;
		};
		const found = find(layout);
		return !(found && found.visible === false);
	} catch (_e) {
		return true; // assume visible
	}
}

// The tree shows notebooks and notes together, so it replaces both Joplin's
// sidebar and its note list, which gives that width back to the editor.
// Hides both (if shown) and opens Joplin's layout editor so the user can drag
// the tree panel to the far left. Joplin does not let plugins move panels
// themselves, so this one drag is manual and is remembered.
async function replaceSidebar() {
	if (await layoutItemVisible('sideBar')) await joplin.commands.execute('toggleSideBar');
	if (await layoutItemVisible('noteList')) await joplin.commands.execute('toggleNoteList');
	await joplin.views.panels.show(panel, true);
	await joplin.commands.execute('toggleLayoutMoveMode', true);
}

joplin.plugins.register({
	onStart: async function() {
		await joplin.settings.registerSection('treePanel', { label: 'Tree Panel', iconName: 'fas fa-sitemap' });
		await joplin.settings.registerSettings({
			theme: {
				section: 'treePanel',
				value: 'treePanel',
				type: SettingItemType.String,
				isEnum: true,
				public: true,
				label: 'Theme',
				description: 'Tree Panel is this plugin\'s own default look. The other choices are Joplin\'s built-in themes.',
				options: {
					treePanel: 'Tree Panel',
					light: 'Light',
					dark: 'Dark',
					oledDark: 'OLED Dark',
					solarizedLight: 'Solarized Light',
					solarizedDark: 'Solarized Dark',
					dracula: 'Dracula',
					nord: 'Nord',
					aritimDark: 'Aritim Dark',
				},
			},
			textColor: {
				section: 'treePanel',
				value: '',
				type: SettingItemType.String,
				public: true,
				label: 'Text color',
				description: 'Optional. Overrides the theme. Use a hex code such as #e0e0e0 or rgb(224, 224, 224). Empty uses the theme.',
			},
			backgroundColor: {
				section: 'treePanel',
				value: '',
				type: SettingItemType.String,
				public: true,
				label: 'Background color',
				description: 'Optional. Overrides the theme. Use a hex code such as #1e1e1e or rgb(30, 30, 30). Empty uses the theme.',
			},
			showNotebookIcons: {
				section: 'treePanel',
				value: true,
				type: SettingItemType.Bool,
				public: true,
				label: 'Show notebook icons',
				description: 'Shows the icon set for each notebook in Joplin (Edit notebook > Icon). Icons are only displayed, never changed.',
			},
			showTrash: {
				section: 'treePanel',
				value: true,
				type: SettingItemType.Bool,
				public: true,
				label: 'Show Trash',
				description: 'Shows Joplin\'s Trash at the bottom of the tree, where deleted items can be restored or deleted permanently.',
			},
			showNoteCounts: {
				section: 'treePanel',
				value: false,
				type: SettingItemType.Bool,
				public: true,
				label: 'Show number of notes in notebooks',
				description: 'Shows how many notes each notebook holds, including its sub-notebooks.',
			},
			fontFamily: {
				section: 'treePanel',
				value: '',
				type: SettingItemType.String,
				isEnum: true,
				public: true,
				label: 'Font',
				description: 'Fonts must be installed on your computer. To use any other font, type its name below.',
				options: {
					'': 'Joplin default',
					system: 'System UI',
					sans: 'Sans-serif (Helvetica / Arial)',
					serif: 'Serif (Georgia)',
					mono: 'Monospace',
					inter: 'Inter',
					segoe: 'Segoe UI',
					verdana: 'Verdana',
					cascadia: 'Cascadia Code',
					jetbrains: 'JetBrains Mono',
				},
			},
			customFontFamily: {
				section: 'treePanel',
				value: '',
				type: SettingItemType.String,
				public: true,
				advanced: false,
				label: 'Custom font name',
				description: 'Optional. Overrides the list above, for example: Fira Sans, Calibri',
			},
			fontSize: {
				section: 'treePanel',
				value: 13,
				type: SettingItemType.Int,
				public: true,
				label: 'Font size (px)',
				description: 'Text size in the tree. You can also hold Ctrl (Cmd on macOS) and scroll over the tree.',
				minimum: 9,
				maximum: 28,
				step: 1,
			},
			showSyncButton: {
				section: 'treePanel',
				value: true,
				type: SettingItemType.Bool,
				public: true,
				label: 'Show sync button',
				description: 'Shows a Synchronise button at the right end of the toolbar. Its icon shows whether everything is synchronised. It is hidden when synchronisation is not set up in Joplin.',
			},
			syncState: {
				value: '{}',
				type: SettingItemType.String,
				public: false,
				label: 'Sync button state',
			},
			setupDone: {
				value: false,
				type: SettingItemType.Bool,
				public: false,
				label: 'Sidebar replacement offered',
			},
			history: {
				value: '{}',
				type: SettingItemType.String,
				public: false,
				label: 'Note history',
			},
			sortMode: {
				value: 'name-asc',
				type: SettingItemType.String,
				public: false,
				label: 'Tree sort order',
			},
			expandedFolders: {
				value: '[]',
				type: SettingItemType.String,
				public: false,
				label: 'Expanded folders',
			},
		});
		try {
			const saved = JSON.parse(await joplin.settings.value('expandedFolders'));
			expanded = Array.isArray(saved) ? saved.filter((id: unknown) => typeof id === 'string') : [];
		} catch (_e) { expanded = []; }

		if (['joplin', 'sidebar'].includes(await joplin.settings.value('theme'))) await joplin.settings.setValue('theme', 'treePanel');
		if (await joplin.settings.value('sortMode') === 'joplin') await joplin.settings.setValue('sortMode', 'name-asc');

		try {
			const st = JSON.parse(await joplin.settings.value('syncState'));
			sync.last = Number(st.last) || 0;
			sync.error = !!st.error;
			sync.pending = !!st.pending;
		} catch (_e) { /* unknown until the next sync */ }

		try {
			const h = JSON.parse(await joplin.settings.value('history'));
			history.load(h.ids, h.index);
		} catch (_e) { /* start with empty history */ }

		// Take the event cursor before the panel's first full load, so changes made
		// in between are not lost (the first poll would otherwise start later).
		try { eventCursor = (await joplin.data.get(['events'], {})).cursor; } catch (_e) { /* first poll retries */ }

		panel = await joplin.views.panels.create('treePanel');
		await joplin.views.panels.setHtml(panel, '<div id="app"></div>');
		await joplin.views.panels.addScript(panel, './panel/tree.js');
		await joplin.views.panels.addScript(panel, './panel/panel.js');
		await joplin.views.panels.addScript(panel, './panel/panel.css');

		await joplin.views.panels.onMessage(panel, async (msg: any) => {
			switch (msg.name) {
			case 'getTree': {
				// A (re)loaded panel has no icons yet: send all of them.
				unsentIcons = new Set(icons.keys());
				await loadAll();
				const data = await snapshot();
				syncSent = JSON.stringify(data.sync);
				return data;
			}
			case 'synchronize':
				// Joplin's own command, as its sidebar button. Ignored while a sync runs.
				if (!sync.syncing) await joplin.commands.execute('synchronize');
				return;
			case 'openNote':
				if (typeof msg.id !== 'string' || !msg.id) return;
				await joplin.commands.execute('openNote', msg.id);
				if (msg.focusEditor) {
					// Enter in the tree: go on typing in the note, as from Joplin's note list.
					try { await joplin.commands.execute('focusElementNoteBody'); } catch (e) { console.warn('tree-panel: could not focus the editor', e); }
				}
				return;
			case 'openFolder':
				if (typeof msg.id === 'string' && folders.has(msg.id)) await joplin.commands.execute('openFolder', msg.id);
				return;
			case 'newSubFolder':
				// Joplin's own "New notebook" dialog, with the parent preset.
				if (typeof msg.id === 'string' && folders.has(msg.id)) await joplin.commands.execute('newFolder', msg.id);
				return;
			case 'newNoteIn':
				if (typeof msg.id !== 'string' || !folders.has(msg.id)) return;
				await joplin.commands.execute('openFolder', msg.id);
				await joplin.commands.execute(msg.todo ? 'newTodo' : 'newNote');
				return;
			case 'newNote':
				await joplin.commands.execute(msg.todo ? 'newTodo' : 'newNote');
				return;
			case 'newFolder':
				await joplin.commands.execute('newFolder');
				return;
			case 'navBack':
				await navigate(-1);
				return;
			case 'navForward':
				await navigate(1);
				return;
			case 'rename':
				return await renameItem(msg.kind, msg.id, msg.title);
			case 'move':
				return await moveItems(msg.items, msg.targetId);
			case 'delete':
				return await deleteItems(msg.items);
			case 'restore':
				return await restoreItems(msg.items);
			case 'deletePermanently':
				return await deletePermanently(msg.items);
			case 'emptyTrash':
				return await emptyTrash();
			case 'setTags': {
				// Joplin's own "Add or remove tags" dialog. Takes a list, ready for multiselect.
				const ids = Array.isArray(msg.ids) ? msg.ids.filter((id: unknown) => typeof id === 'string' && notes.has(id)) : [];
				if (ids.length) await joplin.commands.execute('setTags', ids);
				return;
			}
			case 'noteProperties':
				// Joplin's own Note properties dialog (dates, location, author, source URL...).
				if (typeof msg.id === 'string' && notes.has(msg.id)) await joplin.commands.execute('showNoteProperties', msg.id);
				return;
			case 'copyText':
				if (typeof msg.text === 'string' && msg.text) await joplin.clipboard.writeText(msg.text);
				return;
			case 'search': {
				const query = String(msg.query || '').trim();
				if (!query) return [];
				const ids: string[] = [];
				try {
					for (let page = 1; ids.length < 5000; page++) {
						const r = await joplin.data.get(['search'], { query, type: 'note', fields: ['id'], page, limit: 100 });
						for (const item of r.items) ids.push(item.id);
						if (!r.has_more) break;
					}
				} catch (e) {
					console.warn('tree-panel: search failed', e);
				}
				return ids;
			}
			case 'setFontSize':
				await joplin.settings.setValue('fontSize', Math.min(28, Math.max(9, Math.round(Number(msg.value) || 13))));
				return;
			case 'setSort':
				if (!SORT_MODES[msg.mode]) return;
				await joplin.settings.setValue('sortMode', msg.mode);
				await pushTree();
				return;
			case 'setExpanded':
				expanded = Array.isArray(msg.expanded) ? msg.expanded.filter((id: unknown) => typeof id === 'string') : [];
				await joplin.settings.setValue('expandedFolders', JSON.stringify(expanded));
				return;
			}
		});

		await joplin.commands.register({
			name: 'treePanel.toggle',
			label: 'Toggle file tree panel',
			iconName: 'fas fa-sitemap',
			execute: async () => {
				const visible = await joplin.views.panels.visible(panel);
				await joplin.views.panels.show(panel, !visible);
			},
		});
		await joplin.commands.register({
			name: 'treePanel.back',
			label: 'Tree Panel: go back in note history',
			execute: () => navigate(-1),
		});
		await joplin.commands.register({
			name: 'treePanel.forward',
			label: 'Tree Panel: go forward in note history',
			execute: () => navigate(1),
		});
		await joplin.commands.register({
			name: 'treePanel.search',
			label: 'Tree Panel: search',
			iconName: 'fas fa-search',
			execute: async () => {
				await joplin.views.panels.show(panel, true);
				await joplin.views.panels.postMessage(panel, { name: 'focusSearch' });
			},
		});
		await joplin.commands.register({
			name: 'treePanel.replaceSidebar',
			label: 'Replace sidebar and note list with file tree',
			iconName: 'fas fa-sitemap',
			execute: replaceSidebar,
		});
		await joplin.views.menuItems.create('treePanelReplaceMenu', 'treePanel.replaceSidebar', MenuItemLocation.View);
		await joplin.views.menuItems.create('treePanelToggleMenu', 'treePanel.toggle', MenuItemLocation.View, { accelerator: 'CmdOrCtrl+Shift+E' });

		if (!(await joplin.settings.value('setupDone'))) {
			await joplin.settings.setValue('setupDone', true);
			const answer = await joplin.views.dialogs.showMessageBox(
				'Use the file tree instead of the sidebar and note list?\n\n'
				+ 'The tree shows notebooks and notes together, so both columns can go '
				+ 'and the editor gets their space.\n\n'
				+ 'OK hides the sidebar and the note list and opens the layout editor. '
				+ 'Drag the "Tree Panel" item to the far left, then click Done. '
				+ 'You only need to do this once.\n\n'
				+ 'You can run it later from View > Replace sidebar and note list with file tree.');
			if (answer === 0) await replaceSidebar();
		}

		await joplin.settings.onChange(async (event: { keys: string[] }) => {
			if (!panel) return;
			if (event.keys.includes('fontSize')) {
				await joplin.views.panels.postMessage(panel, { name: 'fontSize', value: await getFontSize() });
			}
			if (event.keys.includes('showNoteCounts')) {
				await joplin.views.panels.postMessage(panel, { name: 'showCounts', value: !!(await joplin.settings.value('showNoteCounts')) });
			}
			if (event.keys.includes('showNotebookIcons')) {
				await joplin.views.panels.postMessage(panel, { name: 'showIcons', value: !!(await joplin.settings.value('showNotebookIcons')) });
			}
			if (['theme', 'textColor', 'backgroundColor'].some(k => event.keys.includes(k))) {
				await joplin.views.panels.postMessage(panel, { name: 'theme', vars: await getThemeVars() });
			}
			if (event.keys.includes('showSyncButton')) await pushSync();
			if (event.keys.includes('showTrash')) await pushTree();
			if (event.keys.includes('fontFamily') || event.keys.includes('customFontFamily')) {
				await joplin.views.panels.postMessage(panel, { name: 'fontFamily', value: await getFontFamily() });
			}
		});

		await joplin.workspace.onNoteSelectionChange(async () => {
			scheduleRecord();
			const id = await selectedNoteId();
			await ensureSelectedNoteKnown(id);
			await pushSelected(id);
		});

		await joplin.workspace.onSyncStart(async () => {
			sync.syncing = true;
			sync.startedAt = Date.now();
			await pushSync();
		});
		await joplin.workspace.onSyncComplete(async (event: { withErrors: boolean }) => {
			sync.syncing = false;
			sync.settleUntil = Date.now() + SYNC_SETTLE_MS;
			sync.error = !!event.withErrors;
			if (!sync.error) {
				sync.pending = false;
				sync.last = Date.now();
			}
			await saveSyncState();
			await pushSync();
		});

		restoreLastNote(); // runs in the background

		let busy = false;
		setInterval(async () => {
			if (busy) return;
			busy = true;
			try {
				if (await applyEvents()) await pushTree();
				await pushSync(); // also catches sync being set up or turned off in Joplin
			} catch (e) {
				console.warn('tree-panel: poll failed', e);
			} finally {
				busy = false;
			}
		}, POLL_MS);
	},
});
