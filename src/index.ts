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
const ONE_NOTE_FIELDS = [...NOTE_FIELDS, 'deleted_time', 'is_conflict'];
const POLL_MS = 2000;

const folders = new Map<string, Folder>();
const notes = new Map<string, Note>();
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

async function fetchAll(path: string[], fields: string[]): Promise<any[]> {
	const out: any[] = [];
	for (let page = 1; ; page++) {
		const r = await joplin.data.get(path, { fields, page, limit: 100 });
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
let folderSig = '';

// Reloads the folders if they changed. Returns true if they did.
async function loadFolders(): Promise<boolean> {
	const rows: Folder[] = await fetchAll(['folders'], FOLDER_FIELDS);
	const sig = rows.map(f => `${f.id}:${f.parent_id}:${f.updated_time}`).sort().join('|');
	if (sig === folderSig) return false;
	folderSig = sig;
	folders.clear();
	for (const f of rows) folders.set(f.id, f);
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
	notes.clear();
	for (const n of await fetchAll(['notes'], NOTE_FIELDS)) notes.set(n.id, n);
}

// Loads one note by id. Returns null if it does not exist, is in the trash,
// or is a conflict copy (none of which the tree shows).
async function fetchNote(id: string): Promise<Note | null> {
	let n: any;
	try {
		n = await joplin.data.get(['notes', id], { fields: ONE_NOTE_FIELDS });
	} catch (_e) {
		return null;
	}
	if (!n || n.deleted_time || n.is_conflict) return null;
	const note: any = {};
	for (const f of NOTE_FIELDS) note[f] = n[f];
	return note as Note;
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

// 'joplin' mode follows the note sort order chosen in Joplin's own settings.
async function resolveSort() {
	let mode: string = await joplin.settings.value('sortMode');
	if (mode === 'joplin') {
		const [field, reverse] = await joplin.settings.globalValues(['notes.sortOrder.field', 'notes.sortOrder.reverse']);
		const f = String(field || '');
		return { mode, field: f === 'title' ? 'name' : (f.includes('created') ? 'created' : 'updated'), desc: !!reverse };
	}
	if (!SORT_MODES[mode]) mode = 'name-asc';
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
	georgia: 'Georgia, serif',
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

// CSS variables for the panel's colors. Empty means "follow Joplin's own theme".
// A custom text or background color is applied on top of the chosen theme, and
// the secondary colors (faded text, divider, selection, hover) are derived from it.
async function getThemeVars(): Promise<Record<string, string>> {
	const stored = await joplin.settings.value('theme');
	const mode = stored === 'sidebar' ? 'treePanel' : stored; // 'sidebar' was this theme's old name
	const base = THEMES[mode];
	const sidebar = mode === 'treePanel'; // the colors of Joplin's own sidebar
	const customText = cleanColor(await joplin.settings.value('textColor'));
	const customBg = cleanColor(await joplin.settings.value('backgroundColor'));
	if (!base && !sidebar && !customText && !customBg) return {};

	// When following Joplin, the real theme colors are only known to the panel,
	// so they are referenced through CSS variables there.
	const defaultBg = sidebar ? 'var(--joplin-background-color2, var(--joplin-background-color))' : 'var(--joplin-background-color)';
	const defaultText = sidebar ? 'var(--joplin-color2, var(--joplin-color))' : 'var(--joplin-color)';
	const bg = customBg || (base ? base.bg : defaultBg);
	const text = customText || (base ? base.text : defaultText);
	const custom = !!(customText || customBg);
	const mix = (pct: number, other: string) => `color-mix(in srgb, ${text} ${pct}%, ${other})`;

	const vars: Record<string, string> = {
		'--joplin-color-faded': base && !custom ? base.faded : mix(65, bg),
		'--joplin-divider-color': base && !custom ? base.divider : mix(18, bg),
		'--joplin-selected-color': base && !custom ? base.selected : (sidebar && !custom ? 'var(--joplin-selected-color2, var(--joplin-selected-color))' : mix(20, bg)),
		'--joplin-background-color-hover3': mix(10, 'transparent'),
		'--joplin-background-color3': mix(6, 'transparent'),
	};
	// Never assign a variable from itself (that would make it invalid).
	if (customBg || base || sidebar) vars['--joplin-background-color'] = bg;
	if (customText || base || sidebar) vars['--joplin-color'] = text;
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
	const [sort, fontSize, fontFamily, themeVars, showIcons, showCounts, selected] = await Promise.all([
		resolveSort(),
		getFontSize(),
		getFontFamily(),
		getThemeVars(),
		joplin.settings.value('showNotebookIcons'),
		joplin.settings.value('showNoteCounts'),
		selectedNoteId(),
	]);
	return {
		sort,
		fontSize,
		fontFamily,
		themeVars,
		showIcons: !!showIcons,
		showCounts: !!showCounts,
		folders: Array.from(folders.values()),
		icons: takeUnsentIcons(),
		notes: Array.from(notes.values()),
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
async function ensureSelectedNoteKnown() {
	try {
		const id = await selectedNoteId();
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

async function pushSelected() {
	if (!panel) return;
	await joplin.views.panels.postMessage(panel, { name: 'selected', id: await selectedNoteId() });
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
		question = `Move the notebook "${folders.get(folderItems[0].id).title}" and everything in it (${contents.join(' and ')}) to the trash?`;
	} else if (items.length === 1) {
		question = `Move the note "${notes.get(noteItems[0].id).title}" to the trash?`;
	} else {
		const what = [];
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
			if (kind === 'folder') {
				const ids = new Set(folderAndDescendants(id));
				for (const n of Array.from(notes.values())) if (ids.has(n.parent_id)) notes.delete(n.id);
				ids.forEach(f => folders.delete(f));
			} else {
				notes.delete(id);
			}
		}
	} finally {
		await pushTree();
	}
	return deleted;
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
	for (;;) {
		const r = await joplin.data.get(['events'], { cursor: eventCursor });
		for (const e of r.items) {
			if (e.item_type === 1) noteChanged.add(e.item_id);
		}
		eventCursor = r.cursor;
		if (!r.has_more) break;
	}
	if (!noteChanged.size) return changed;

	const sortField = (await resolveSort()).field;

	if (noteChanged.size > 50) {
		await loadAll();
		return true;
	}

	for (const id of noteChanged) {
		const fresh = await fetchNote(id); // null: deleted, trashed or conflict
		const old = notes.get(id);
		if (!fresh) {
			if (old) { notes.delete(id); changed = true; }
		} else if (!old || !sameNote(old, fresh, sortField)) {
			notes.set(id, fresh);
			changed = true;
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
					joplin: 'Same as Joplin',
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
		try { expanded = JSON.parse(await joplin.settings.value('expandedFolders')); } catch (_e) { expanded = []; }

		try {
			const h = JSON.parse(await joplin.settings.value('history'));
			history.load(h.ids, h.index);
		} catch (_e) { /* start with empty history */ }

		panel = await joplin.views.panels.create('treePanel');
		await joplin.views.panels.setHtml(panel, '<div id="app"></div>');
		await joplin.views.panels.addScript(panel, './panel/tree.js');
		await joplin.views.panels.addScript(panel, './panel/panel.js');
		await joplin.views.panels.addScript(panel, './panel/panel.css');

		await joplin.views.panels.onMessage(panel, async (msg: any) => {
			switch (msg.name) {
			case 'getTree':
				// A (re)loaded panel has no icons yet: send all of them.
				unsentIcons = new Set(icons.keys());
				await loadAll();
				return await snapshot();
			case 'openNote':
				await joplin.commands.execute('openNote', msg.id);
				return;
			case 'openFolder':
				if (typeof msg.id === 'string' && folders.has(msg.id)) await joplin.commands.execute('openFolder', msg.id);
				return;
			case 'newSubFolder':
				// Joplin's own "New notebook" dialog, with the parent preset.
				if (typeof msg.id === 'string' && folders.has(msg.id)) await joplin.commands.execute('newFolder', msg.id);
				return;
			case 'newNoteIn':
				await joplin.commands.execute('openFolder', msg.id);
				await joplin.commands.execute('newNote');
				return;
			case 'newNote':
				await joplin.commands.execute('newNote');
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
			case 'setTags': {
				// Joplin's own "Add or remove tags" dialog. Takes a list, ready for multiselect.
				const ids = Array.isArray(msg.ids) ? msg.ids.filter((id: unknown) => typeof id === 'string' && notes.has(id)) : [];
				if (ids.length) await joplin.commands.execute('setTags', ids);
				return;
			}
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
				await joplin.settings.setValue('sortMode', msg.mode);
				await pushTree();
				return;
			case 'setExpanded':
				expanded = msg.expanded;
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
			if (event.keys.includes('fontFamily') || event.keys.includes('customFontFamily')) {
				await joplin.views.panels.postMessage(panel, { name: 'fontFamily', value: await getFontFamily() });
			}
		});

		await joplin.workspace.onNoteSelectionChange(async () => {
			scheduleRecord();
			await ensureSelectedNoteKnown();
			await pushSelected();
		});

		restoreLastNote(); // runs in the background

		let busy = false;
		setInterval(async () => {
			if (busy) return;
			busy = true;
			try {
				if (await applyEvents()) await pushTree();
			} catch (e) {
				console.warn('tree-panel: poll failed', e);
			} finally {
				busy = false;
			}
		}, POLL_MS);
	},
});
