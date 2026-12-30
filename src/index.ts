import joplin from 'api';
import { SettingItem, SettingItemType, MenuItemLocation, ToastType } from 'api/types';
import NoteHistory from './history';
import { LayoutItem, REPLACED_COLUMNS, TOOLBAR_WIDTH, findItem, columnsShown, isTreeFirst, toolbarWraps, treeFirstChildren } from './layout';
import { Favorite, FavoriteType, parseMapping, mappingBody, addFavorites, moveFavorites, removeFavorites, mergeFavorites, sameFavorites } from './favorites';
import { NotebooksData, emptyNotebooks, parseNotebooks, notebooksBody, sameNotebooks, mergeNotebooks, archivedValues, isArchived, setArchived, removeNotebooks } from './notebooks';
import { SearchesData, SavedSearch, emptySearches, parseSearches, searchesBody, sameSearches, mergeSearches, toSearch, putSearch, renameSearch, moveSearch, removeSearch } from './searches';
import { ServiceNote, ServiceStore, StoreIo } from './store';
import { Sharing, canTargetShare, isShareRoot, readSharing, sharingView } from './sharing';
import { versionAtLeast } from './version';
import { forEachLimited, readLinked, readTable } from './paging';
import { SentList, listDelta, resend, unchanged } from './delta';

interface Folder { id: string; title: string; parent_id: string; updated_time: number; encryption_applied: number; }
interface Note { id: string; title: string; parent_id: string; is_todo: number; todo_completed: number; user_updated_time: number; user_created_time: number; encryption_applied: number; markup_language: number; }

// encryption_applied: the item came through synchronisation and is not
// decrypted yet (its title is empty). The panel shows "Encrypted" instead.
const NOTE_FIELDS = ['id', 'title', 'parent_id', 'is_todo', 'todo_completed', 'user_updated_time', 'user_created_time', 'encryption_applied', 'markup_language'];
// Icons are not in this list: they are fetched and sent separately (see icons).
const FOLDER_FIELDS = ['id', 'title', 'parent_id', 'updated_time', 'encryption_applied'];
// Extra fields needed when a single note is fetched by id. Joplin's list
// endpoints leave out trashed and conflict notes, but GET notes/:id returns
// them, so those must be filtered here.
const ONE_NOTE_FIELDS = [...NOTE_FIELDS, 'deleted_time', 'is_conflict', 'conflict_original_id', 'created_time'];
const POLL_MS = 2000;

// ---- language ------------------------------------------------------------------
//
// Tree Panel has no language setting: it follows Joplin's (`locale`). Every
// file in src/locales is a language and is picked up by its name at build time;
// English fills in what a language lacks. Never write UI text in the code: add
// a key to every file and use tr(key). The panel gets its texts from here
// (panelStrings). pollLanguage() notices a change; the settings page, commands
// and menu items are registered once, so they follow after a restart.
const I18n = require('./panel/i18n.js');
const Query = require('./panel/query.js'); // Joplin's search syntax, for saved searches
const localeFiles = (require as any).context('./locales', false, /\.json$/); // resolved by webpack
const LANGUAGES: Record<string, Record<string, any>> = {};
for (const file of localeFiles.keys()) LANGUAGES[file.replace(/^\.\/|\.json$/g, '')] = localeFiles(file);
let joplinLocale = '';
let i18n = I18n.translator(I18n.pack('', LANGUAGES));
const tr = (key: string, vars?: Record<string, string | number>): string => i18n.tr(key, vars);
const and = (list: string[]): string => i18n.and(list);
// The panel doesn't show the texts of the settings, commands and dialogs.
const panelStrings = () => I18n.pack(joplinLocale, LANGUAGES, (key: string) => !/^(settings|command|dialog|error|readme)\./.test(key));

// Reads Joplin's language. Returns true when it changed.
async function readLanguage(): Promise<boolean> {
	let locale = '';
	try { locale = String(await joplin.settings.globalValue('locale') || ''); } catch (_e) { return false; } // keep the current one
	if (locale === joplinLocale) return false;
	joplinLocale = locale;
	i18n = I18n.translator(I18n.pack(locale, LANGUAGES));
	return true;
}

async function pollLanguage() {
	if (!await readLanguage() || !panel) return;
	await joplin.views.panels.postMessage(panel, { name: 'strings', strings: panelStrings() });
}

// Joplin's REST routes test flags as strings (`request.query.include_deleted
// === '1'`), and the plugin API passes the query on as it is: a number 1 is
// silently ignored. Always pass '1'.
const SEARCH_MAX = 1000; // search results listed

const folders = new Map<string, Folder>();
const notes = new Map<string, Note>();
// Joplin's Trash: items with deleted_time set. The list endpoints return them
// only with include_deleted=1. Shown under the Trash node at the bottom of the
// tree, never mixed with the notebooks above.
const trashFolders = new Map<string, Folder>();
const trashNotes = new Map<string, Note>();
// share_id and is_shared of the live notebooks that have one (see sharing).
// Kept apart from `folders`, which go to the panel: it has no use for the ids.
const folderShares = new Map<string, { share_id: string; is_shared: number }>();
// Synchronisation conflicts, for the conflict icon next to the synchronisation button.
// Joplin keeps the local version of a conflicting note as a copy with
// is_conflict = 1 (shown in its virtual "Conflicts" folder; the list endpoints
// return them only with include_conflicts=1). Trashed copies are left out.
interface ConflictNote { id: string; title: string; parent_id: string; original: string; }
const conflictNotes = new Map<string, ConflictNote>();
// An attachment conflict is a normal note that Joplin creates in a top-level
// notebook titled in the language Joplin had then:
// Resource.createConflictResourceNote(). All the titles we have are recognised,
// as the notebook may come from a device in another language.
const ATTACHMENT_CONFLICTS_FOLDERS = new Set(Object.values(LANGUAGES).map(l => l['conflicts.attachmentsFolder']).filter(Boolean));
let expanded: string[] = [];
let resets = 0; // goes up with each reset: the panel then takes `expanded` and the view from the plugin again

// ---- service notebook, Favorites and Archive ---------------------------------
//
// Favorites (a node at the top of the tree, like Recent) are stored in the
// note `mapping.json` of the plugin's own notebook `.Tree Panel`, so they
// synchronise like any note. That notebook is an ordinary Joplin notebook
// (Joplin shows it), but Tree Panel hides it everywhere: it, its
// sub-notebooks and its notes never enter `folders` / `notes` / the Trash
// maps, so the tree, search, Recent, counts, move targets and every message
// check (which all go through those maps) never see them.
// Inside `.Tree Panel` the plugin may create, edit and delete its own items.
// Outside it, Favorites write nothing: a favorite is only a record in the map.
// When the map can't be read (encrypted, edited, newer format), Favorites are
// not shown and the note is never written over.
//
// The Archive (setting `showArchive`) works the same way: which notebooks are
// archived is stored in the note `notebooks.json` (notebooks.ts), and archived
// notebooks are never touched. Only Tree Panel knows about the Archive: in
// Joplin itself and on other devices without it they are normal notebooks.
// Saved searches (setting `showSearches`) are stored in `searches.json`
// (searches.ts). All these notes go through one store (store.ts).
const SERVICE_FOLDER_TITLE = '.Tree Panel';
const MAPPING_TITLE = 'mapping.json';
const NOTEBOOKS_TITLE = 'notebooks.json';
const SEARCHES_TITLE = 'searches.json';
const README_TITLE = 'README'; // written once, never read or changed again (see createReadme)
const FAVORITES_ID = 'ot-favorites'; // the node's key in `expanded`; same id as in panel.js
const SEARCHES_ID = 'ot-searches'; // the same for the Searches node
let hiddenFolders = new Set<string>(); // every `.Tree Panel` (live or trashed) and everything below it
let serviceFolderId = ''; // the one in use: the oldest live top-level `.Tree Panel`
let serviceFolderIds: string[] = []; // every top-level one, live or trashed (the reset deletes them all)
// A live top-level notebook is not decrypted yet: it may be a `.Tree Panel`
// from another device, so none is created meanwhile.
let encryptedTopFolder = false;
const serviceNotes = new Map<string, ServiceNote>(); // notes in hidden folders, conflict copies included
let serviceDirty = false; // a service note changed: read the stores again
let notesNeedReload = false; // the hidden set changed: notes must be sorted again
// True once loadAll() has read every note: until then serviceNotes is empty
// and an existing map would look missing (ensureStores).
let notesLoaded = false;
// How the stores reach Joplin. A store's `value` is null without its note, or
// when that can't be read.
const storeIo: StoreIo = {
	notes: serviceNotes,
	folderId: () => serviceFolderId,
	read: async (id: string) => {
		try {
			return await joplin.data.get(['notes', id], { fields: ['id', 'body', 'encryption_applied', 'deleted_time', 'is_conflict', 'updated_time', 'user_updated_time'] });
		} catch (e) {
			if (isNotFound(e)) return null;
			throw e;
		}
	},
	write: async (id: string, body: string) => { await joplin.data.put(['notes', id], null, { body }); },
	deleteForever: async (id: string) => { await joplin.data.delete(['notes', id], { permanent: '1' }); },
};
const favoritesStore = new ServiceStore<Favorite[]>({
	title: MAPPING_TITLE, parse: parseMapping, body: mappingBody, same: sameFavorites, merge: mergeFavorites,
}, storeIo);
const notebooksStore = new ServiceStore<NotebooksData>({
	title: NOTEBOOKS_TITLE, parse: parseNotebooks, body: notebooksBody, same: sameNotebooks, merge: mergeNotebooks,
}, storeIo);
const searchesStore = new ServiceStore<SearchesData>({
	title: SEARCHES_TITLE, parse: parseSearches, body: searchesBody, same: sameSearches, merge: mergeSearches,
}, storeIo);
// Notebooks deleted for good on this device: their records are removed. Until
// then a trashed notebook keeps its record, so restoring it brings it back
// where it was (into the Archive).
const notebooksToForget = new Set<string>();
// Targets deleted on this device (not by synchronisation): their favorites
// are removed. Other devices get the new map by synchronisation.
const favoritesToRemove = new Set<string>();
let syncedSinceStart = false;
// When a notebook or note of the store was last created, by title: one that
// doesn't show up is not created again right away.
const storeCreatedAt = new Map<string, number>();
const STORE_RETRY_MS = 15000;
// The Recent node's id in `expanded` (open/closed). Not a Joplin id (those are
// 32 hex characters), so it can't clash with a notebook.
const RECENT_ID = 'ot-recent';
// How many notes the Recent node shows: 0 when it is hidden (showRecent),
// -1 for all.
function recentCountFrom(s: Settings): number {
	if (!s.showRecent) return 0;
	const n = Math.round(Number(s.recentCount));
	return Number.isFinite(n) && n !== 0 ? n : 25;
}

// Each plugin API call is a message to Joplin's main process: read the
// settings needed together in one call (joplin.settings.values).
type Settings = Record<string, any>;
const readSettings = (keys: string[]): Promise<Settings> => joplin.settings.values(keys);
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

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const SETTLE_MS = 300;

let historyReady = false; // false until the startup restore has finished
let recordTimer: ReturnType<typeof setTimeout> | undefined;

// A trashed note counts as gone. Throws when the request fails: that says
// nothing about the note, and history must not drop it (navigate() catches).
async function noteExists(id: string) {
	return !!(await fetchNote(id));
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
			// Notes of `.Tree Panel` are not part of Tree Panel's history.
			if (ids.length === 1 && !serviceNotes.has(ids[0]) && history.record(ids[0])) {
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
		const userMoved = async () => {
			const ids = await joplin.workspace.selectedNoteIds();
			return ids.length !== 1 || ids[0] !== auto;
		};
		// Asked again right before opening: a new note made meanwhile must
		// keep the focus (see "navigation and new notes").
		if (target && target !== auto && !await userMoved() && await noteExists(target) && !await userMoved()) {
			await openNote(target);
		}
	} catch (e) {
		console.warn('tree-panel: could not restore last note', e);
	} finally {
		historyReady = true;
		scheduleRecord();
	}
}

async function navigate(delta: number) {
	let id: string | null;
	try {
		id = await history.step(delta, noteExists);
	} catch (e) {
		console.warn('tree-panel: could not check the note', e);
		return;
	}
	await saveHistory();
	await pushNav();
	if (id) await openNote(id);
}

// ---- navigation and new notes ------------------------------------------------
//
// A note made by Joplin's newNote / newTodo is "provisional" until something
// is typed: Joplin deletes it for good (not to the Trash) as soon as another
// note gets selected. Opening a notebook or a note selects one late: the
// command returns at once, Joplin then loads the note list in the background
// and ends that with a NOTE_SELECT (for a notebook: its last selected or first
// note). A new note created in between is deleted by that selection before
// the user can type. So every navigation the plugin starts is tracked here,
// and a new note waits until the last one has settled.
//
// The end of a note's reload can't be seen (the selection doesn't change), so
// that wait is a guess, and Joplin's own New note button and Ctrl+N don't
// wait at all. So the rule is: a new note keeps the focus. Nothing the plugin
// started before it may move the focus back to the previous note.
// - protectNewNote(): as soon as a new note is selected, the plugin opens it
//   once more. That starts a new reload, which cancels any reload still
//   running (Joplin's refreshNotes keeps only the latest), and the new
//   reload ends by selecting the new note itself.
// - openNote() does nothing for the note that is already open, so clicking
//   it in the tree starts no reload. Joplin's note list doesn't reload there either.
// - restoreLastNote() checks the selection again right before it opens a note,
//   and the panel drops an arrow-key open still waiting when a new note arrives.
// Joplin's own clean-up is untouched: a new note left empty is still deleted
// when the user moves to another note.

const NAV_POLL_MS = 30;
const NAV_SETTLE_MS = 500; // when the end of Joplin's reload can't be seen
const NAV_SETTLE_MAX_MS = 2000;
let navSettled: Promise<void> = Promise.resolve();
let navSeq = 0;

async function navigationSettled() {
	for (let p: Promise<void> | undefined; p !== navSettled;) {
		p = navSettled;
		await p;
	}
}

async function openNote(id: string) {
	// Already open: running openNote would only reload the note list.
	try {
		const ids = await joplin.workspace.selectedNoteIds();
		if (ids.length === 1 && ids[0] === id) return;
	} catch (_e) { /* open it */ }
	navSeq++;
	const done = joplin.commands.execute('openNote', id);
	// Joplin's reload ends by selecting this same note: nothing to watch for.
	navSettled = done.then(() => sleep(NAV_SETTLE_MS), () => {});
	await done;
}

// Waits until Joplin has finished opening notebook `id`. `prior` is the note
// selection from before. The reload replaces the note list and selects a note
// in one step, so in the usual case (the selected note was in another
// notebook) a changed selection is the sign that it is over. Where the
// selection may come out the same, wait a fixed time instead.
async function folderSettled(id: string, prior: string[] | null, superseded: ()=> boolean) {
	const visible = !!prior && (prior.length
		? prior.every(n => { const note = notes.get(n); return !!note && note.parent_id !== id; })
		: Array.from(notes.values()).some(n => n.parent_id === id));
	const priorKey = JSON.stringify(prior);
	const deadline = Date.now() + (visible ? NAV_SETTLE_MAX_MS : NAV_SETTLE_MS);
	while (Date.now() < deadline) {
		if (superseded()) return; // a later navigation took over
		if (visible && JSON.stringify(await joplin.workspace.selectedNoteIds()) !== priorKey) return;
		await sleep(NAV_POLL_MS);
	}
}

// Keeps the focus on a note that was just created (see above). Called first
// for each selection change, without waiting for anything: it races a reload
// that may be about to select the previous note. A note the cache doesn't
// know yet is new, or arrived through synchronisation moments ago; opening
// that one again is harmless, as it is already selected.
function protectNewNote(id: string) {
	if (!notesLoaded) return; // still starting: every note is unknown
	if (!id || notes.has(id) || trashNotes.has(id) || conflictNotes.has(id) || serviceNotes.has(id)) return;
	// Raw command, not openNote(): it is already selected, and this is not a
	// navigation a new note should wait for.
	joplin.commands.execute('openNote', id).catch((e: any) => console.warn('tree-panel: could not keep the new note selected', e));
}

// Opens a notebook in Joplin. Returns once the command has run; the reload
// that follows is waited for by navigationSettled().
async function openFolder(id: string) {
	const seq = ++navSeq;
	const run = (async () => {
		let prior: string[] | null = null;
		try { prior = await joplin.workspace.selectedNoteIds(); } catch (_e) { /* fixed wait */ }
		await joplin.commands.execute('openFolder', id);
		return prior;
	})();
	navSettled = run.then(prior => folderSettled(id, prior, () => seq !== navSeq)).catch(() => {});
	await run;
}

// New note or to-do, in notebook `folderId` or ('') in Joplin's current one.
// One at a time, and only after any navigation has settled (see above).
let creating: Promise<void> = Promise.resolve();
function newNote(folderId: string, todo: boolean): Promise<void> {
	creating = creating.then(async () => {
		await navigationSettled();
		if (folderId) {
			if (!folders.has(folderId)) return;
			// Joplin creates the note in its active notebook. Already there: no
			// need to open it again (and reload the list).
			const active = await joplin.workspace.selectedFolder();
			if (!active || active.id !== folderId) {
				await openFolder(folderId);
				await navigationSettled();
			}
		}
		await runCommand(todo ? 'newTodo' : 'newNote');
	}).catch(e => console.warn('tree-panel: new note failed', e));
	return creating;
}

// Every item of a list, in whole (paging.ts says why the order matters).
function fetchAll(path: string[], fields: string[], extra: Record<string, unknown> = {}): Promise<any[]> {
	const read = path.length === 1 ? readTable : readLinked;
	return read((page, orderBy) => joplin.data.get(path, { ...extra, fields, page, limit: 100, order_by: orderBy }));
}

// Notebook icons, kept apart from the folder list because they are large
// (an image icon is a data URL, often 10-75 KB each). An icon is fetched again
// only when its notebook's iconVersion changes, and sent to the panel only
// when the panel does not have it yet.
const icons = new Map<string, { version: string; icon: string }>();
let unsentIcons = new Set<string>();

// Any edit changes updated_time. Decryption does not (it saves with
// autoTimestamp off), so the encryption state is part of the version too.
const iconVersion = (f: Folder) => `${f.updated_time}:${f.encryption_applied ? 1 : 0}`;

function setIcon(id: string, version: string, icon: unknown) {
	const value = typeof icon === 'string' ? icon : '';
	const prev = icons.get(id);
	icons.set(id, { version, icon: value });
	if (!prev || prev.icon !== value) unsentIcons.add(id);
}

// Joplin's events API only reports note changes (item_changes never holds
// folders), so this is also how folder changes are found: the light folder
// list is fetched (see pollFolders for when) and compared with the last one.
// Any edit to a notebook (title, parent, icon) changes its updated_time.
let folderSig: string | null = null; // null until the first load
// Reading every notebook on each poll costs a request per 100 of them. The
// poll reads only the newest updated_time (any local create, edit, move,
// trash or restore raises it) and reads the full list when that changed, at
// least every FOLDER_FULL_CHECK_MS, during and after a synchronisation (pulled
// notebooks keep their own, possibly older, times) and after note events from
// synchronisation, decryption or a deletion (a notebook deleted for good, or
// decrypted, keeps the newest time as it was).
const FOLDER_FULL_CHECK_MS = 30000;
let folderNewest = ''; // newest updated_time seen by the last full read
let folderFullCheckAt = 0; // when the next full read is due
let foldersUnapplied = false; // see applyEvents()
const requestFolderCheck = () => { folderFullCheckAt = 0; };

// The poll's folder check. Returns true if the folders changed.
async function pollFolders(): Promise<boolean> {
	if (folderSig !== null && !iconsDue && !sync.syncing && Date.now() < folderFullCheckAt) {
		const r = await joplin.data.get(['folders'], { fields: ['id', 'updated_time'], include_deleted: '1', order_by: 'updated_time', order_dir: 'DESC', limit: 1 });
		const newest = r.items.length ? String(r.items[0].updated_time) : '';
		if (newest === folderNewest) return false;
	}
	return loadFolders();
}

// Reloads the folders if they changed. Returns true if they did (or if icons
// that could not be read before are here now). `withIcons` false: the caller
// runs loadIcons() itself.
async function loadFolders(withIcons = true): Promise<boolean> {
	// Trashed notebooks come too (include_deleted), so trashing and restoring change the signature.
	const all: any[] = await fetchAll(['folders'], [...FOLDER_FIELDS, 'deleted_time', 'created_time', 'share_id', 'is_shared'], { include_deleted: '1' });
	// encryption_applied: decryption does not change updated_time.
	const sig = all.map(f => `${f.id}:${f.parent_id}:${f.updated_time}:${f.deleted_time ? 1 : 0}:${f.encryption_applied ? 1 : 0}:${f.share_id || ''}:${f.is_shared ? 1 : 0}`).sort().join('|');
	folderNewest = all.length ? String(all.reduce((m, f) => Math.max(m, Number(f.updated_time) || 0), 0)) : '';
	folderFullCheckAt = Date.now() + FOLDER_FULL_CHECK_MS;
	if (sig === folderSig) {
		if (!iconsDue || !withIcons) return false;
		await loadIcons();
		return unsentIcons.size > 0;
	}
	const firstLoad = folderSig === null;
	if (!firstLoad) noteLocalChange(); // the first load is not a change
	folderSig = sig;
	if (!firstLoad) searchesChanged();

	// The service notebooks and everything below them, hidden from the tree.
	const isService = (f: any) => !f.parent_id && f.title === SERVICE_FOLDER_TITLE && !f.encryption_applied;
	const hidden = new Set<string>(all.filter(isService).map(f => f.id));
	for (let grew = true; grew;) {
		grew = false;
		for (const f of all) if (!hidden.has(f.id) && hidden.has(f.parent_id)) { hidden.add(f.id); grew = true; }
	}
	const live = all.filter(f => isService(f) && !f.deleted_time)
		.sort((a, b) => (a.created_time || 0) - (b.created_time || 0) || String(a.id).localeCompare(String(b.id)));
	if ((live[0]?.id || '') !== serviceFolderId) serviceDirty = true;
	serviceFolderIds = all.filter(isService).map(f => f.id);
	serviceFolderId = live[0]?.id || '';
	encryptedTopFolder = all.some(f => !f.deleted_time && !f.parent_id && f.encryption_applied);
	if (hidden.size !== hiddenFolders.size || Array.from(hidden).some(id => !hiddenFolders.has(id))) notesNeedReload = !firstLoad;
	hiddenFolders = hidden;

	const strip = (f: any): Folder => ({ id: f.id, title: f.title, parent_id: f.parent_id, updated_time: f.updated_time, encryption_applied: f.encryption_applied ? 1 : 0 });
	const rows: Folder[] = all.filter(f => !f.deleted_time && !hidden.has(f.id)).map(strip);
	const before = Array.from(folders.keys());
	folders.clear();
	for (const f of rows) folders.set(f.id, f);
	folderShares.clear();
	for (const f of all) if ((f.share_id || f.is_shared) && folders.has(f.id)) folderShares.set(f.id, { share_id: f.share_id || '', is_shared: f.is_shared ? 1 : 0 });
	trashFolders.clear();
	for (const f of all) if (f.deleted_time && !hidden.has(f.id)) trashFolders.set(f.id, strip(f));
	// A notebook trashed or deleted on this device loses its favorite.
	if (!firstLoad && !syncAbsorbing()) for (const id of before) if (!folders.has(id)) favoritesToRemove.add(id);
	for (const id of Array.from(icons.keys())) if (!folders.has(id)) icons.delete(id);

	if (withIcons) await loadIcons();
	return true;
}

// Reads the icons that are missing or out of date. A failure is only logged:
// the notebooks are taken over by now, and the next poll tries the icons again.
let iconsDue = false;
async function loadIcons() {
	const stale = Array.from(folders.values()).filter(f => icons.get(f.id)?.version !== iconVersion(f));
	iconsDue = false;
	try {
		if (stale.length > 20) {
			// Many (first load, or after a synchronisation): one paged request is cheaper.
			for (const f of await fetchAll(['folders'], ['id', 'icon'])) {
				const folder = folders.get(f.id);
				if (folder) setIcon(f.id, iconVersion(folder), f.icon);
			}
			return;
		}
		for (const f of stale) {
			try {
				const r = await joplin.data.get(['folders', f.id], { fields: ['icon'] });
				setIcon(f.id, iconVersion(f), r.icon);
			} catch (e) {
				if (!isNotFound(e)) throw e; // deleted meanwhile: the next poll removes it
			}
		}
	} catch (e) {
		iconsDue = true;
		console.warn('tree-panel: could not read the notebook icons, will retry', e);
	}
}

// Everything that reloads the cache (the poll, a full load, a newly selected
// note) runs one at a time. Interleaved, a slow full load would replace the
// cache with rows read before a newer change, and that change would be lost.
let cacheQueue: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: ()=> Promise<T>): Promise<T> {
	const run = cacheQueue.then(fn);
	cacheQueue = run.catch(() => {});
	return run;
}

// Whether a note was deleted for good after this events cursor. Joplin does
// that by itself too: a new note left before anything is typed is removed.
async function noteDeletedSince(cursor: string): Promise<boolean> {
	for (;;) {
		const r: any = await joplin.data.get(['events'], { cursor });
		if (r.items.some((e: any) => e.item_type === 1 && e.type === 3)) return true;
		cursor = r.cursor;
		if (!r.has_more) return false;
	}
}

// Call through exclusive(), like applyEvents().
async function loadAll() {
	await loadFolders(false);
	const iconsRead = loadIcons(); // along with the notes; never fails
	// Fetch first, then swap: a tree pushed meanwhile must not see an empty cache.
	// One pass for the tree, the Trash and the conflicts: include_deleted adds
	// the trashed notes, include_conflicts the conflict copies.
	let rows: any[] = [];
	for (let attempt = 0; attempt < 3; attempt++) {
		let before: string | undefined;
		try { before = (await joplin.data.get(['events'], {})).cursor; } catch (_e) { /* no check */ }
		rows = await fetchAll(['notes'], [...NOTE_FIELDS, 'deleted_time', 'is_conflict', 'conflict_original_id', 'created_time'], { include_deleted: '1', include_conflicts: '1' });
		// A row removed while the pages were read shifts the ones after it, and
		// one of them is skipped: read again. (Added and changed notes are safe:
		// the poll fetches each of them from its event.)
		try {
			if (before === undefined || !await noteDeletedSince(before)) break;
		} catch (_e) { break; }
	}
	notes.clear();
	trashNotes.clear();
	conflictNotes.clear();
	serviceNotes.clear();
	notesNeedReload = false;
	serviceDirty = true;
	for (const n of rows) {
		if (hiddenFolders.has(n.parent_id)) {
			serviceNotes.set(n.id, pickService(n));
		} else if (n.is_conflict) {
			if (!n.deleted_time) conflictNotes.set(n.id, pickConflict(n));
		} else {
			(n.deleted_time ? trashNotes : notes).set(n.id, pickNote(n));
		}
	}
	notesLoaded = true;
	await refreshStores();
	await iconsRead;
}

// The first load, once: started with the plugin, so that it runs while Joplin
// makes the panel, and waited for by the panel's first getTree. The poll keeps
// the cache current from then on, so a panel made again later (shown, moved)
// loads nothing. One that failed starts again with the next call.
let loading: Promise<void> | null = null;
function loadOnce(): Promise<void> {
	if (!loading) {
		loading = exclusive(async () => {
			// The event cursor first: changes made while the notes are read are not lost.
			if (eventCursor === undefined) eventCursor = (await joplin.data.get(['events'], {})).cursor;
			await loadAll();
		});
		loading.catch(() => { loading = null; });
	}
	return loading;
}

function pickService(n: any): ServiceNote {
	return {
		id: n.id, title: n.title || '', parent_id: n.parent_id || '', created_time: n.created_time || 0,
		encryption_applied: n.encryption_applied ? 1 : 0, is_conflict: n.is_conflict ? 1 : 0, deleted_time: n.deleted_time || 0,
	};
}

function pickConflict(n: any): ConflictNote {
	return { id: n.id, title: n.title || '', parent_id: n.parent_id || '', original: n.conflict_original_id || '' };
}

function pickNote(n: any): Note {
	const note: any = {};
	for (const f of NOTE_FIELDS) note[f] = n[f];
	return note as Note;
}

// Joplin's data API answers "Not Found" (404) for an item that does not exist.
function isNotFound(e: any): boolean {
	return !!e && (e.httpCode === 404 || e.code === 404 || /not\s*found/i.test(String(e.message || e)));
}

// Loads one note by id: { note, trashed }, or null if it does not exist or is
// a conflict copy. GET notes/:id returns trashed notes like any other, so
// callers must look at `trashed` (see fetchNote for the tree).
// Throws on any other failure: a request that failed says nothing about the
// note, and taking it as "deleted" would drop a live note from the tree.
async function fetchNoteState(id: string): Promise<{ note: Note; trashed: boolean } | null> {
	let n: any;
	try {
		n = await joplin.data.get(['notes', id], { fields: ONE_NOTE_FIELDS });
	} catch (e) {
		if (!isNotFound(e)) throw e;
		conflictNotes.delete(id);
		if (serviceNotes.delete(id)) serviceDirty = true;
		return null;
	}
	// A note of the service notebook: kept apart, never in the tree.
	if (n && hiddenFolders.has(n.parent_id)) {
		serviceNotes.set(id, pickService(n));
		conflictNotes.delete(id);
		serviceDirty = true;
		return null;
	}
	if (serviceNotes.delete(id)) serviceDirty = true; // moved out of it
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

// ---- stores in `.Tree Panel` ------------------------------------------------------
//
// Everything here runs inside exclusive() (the cache queue), so reads and
// writes of a store never interleave. See store.ts for how one is read,
// changed and merged.

// Reads the stores again after a change to the service notebook. Returns true
// if anything they hold changed.
async function refreshStores(): Promise<boolean> {
	if (!serviceDirty) return false;
	serviceDirty = false;
	let changed = false;
	for (const store of [favoritesStore, notebooksStore, searchesStore]) {
		const r = await store.refresh();
		if (r.changed) changed = true;
		if (r.failed) {
			serviceDirty = true; // try again on the next poll
			console.warn(`tree-panel: could not read ${store.spec.title}`, r.failed);
		}
	}
	return changed;
}

// Removes the favorites of targets deleted on this device (see
// favoritesToRemove). A target that is live again (restored meanwhile) keeps it.
async function removeDeletedFavorites(): Promise<boolean> {
	if (!favoritesToRemove.size) return false;
	const taken = Array.from(favoritesToRemove);
	const ids = taken.filter(id => !notes.has(id) && !folders.has(id));
	// A local copy: TypeScript drops the null check on the module variable inside the callback.
	const before = favoritesStore.value;
	if (!before) return false; // the map can't be read now: kept for later
	const done = () => { for (const id of taken) favoritesToRemove.delete(id); };
	if (!ids.some(id => before.some(f => f.id === id))) { done(); return false; }
	try {
		// false: the map is gone or unreadable; kept for later.
		if (await favoritesStore.write(list => removeFavorites(list, ids))) done();
	} catch (e) {
		console.warn('tree-panel: could not remove deleted favorites, will retry', e);
	}
	return !sameFavorites(before, favoritesStore.value);
}

// Removes the records of notebooks deleted for good on this device. One that
// exists again (or still) keeps its record.
async function forgetDeletedNotebooks() {
	if (!notebooksToForget.size) return;
	const taken = Array.from(notebooksToForget);
	const ids = taken.filter(id => !folders.has(id) && !trashFolders.has(id));
	if (!notebooksStore.value) return; // can't be read now: kept for later
	try {
		if (await notebooksStore.write(data => removeNotebooks(data, ids))) taken.forEach(id => notebooksToForget.delete(id));
	} catch (e) {
		console.warn('tree-panel: could not remove deleted notebooks, will retry', e);
	}
}

// The removals still to write after a deletion. Returns true if the panel
// shows something else now (a notebook deleted for good is gone from it already).
async function cleanStores(): Promise<boolean> {
	await forgetDeletedNotebooks();
	return removeDeletedFavorites();
}

// Creates `.Tree Panel` and the notes the features turned on need: mapping.json
// for Favorites, notebooks.json for the Archive, searches.json for saved
// searches. With synchronisation set up, only after a synchronisation has
// succeeded since Joplin started: the notebook may exist on another device and
// not be here yet, and a second one would be made. Returns true if it created
// anything.
async function ensureStores(): Promise<boolean> {
	const s = await readSettings(['showFavorites', 'showArchive', 'showSearches']);
	const missing: { title: string; body: string }[] = [];
	if (s.showFavorites && !favoritesStore.id) missing.push({ title: MAPPING_TITLE, body: mappingBody([]) });
	if (s.showArchive && !notebooksStore.id) missing.push({ title: NOTEBOOKS_TITLE, body: notebooksBody(emptyNotebooks()) });
	if (s.showSearches && !searchesStore.id) missing.push({ title: SEARCHES_TITLE, body: searchesBody(emptySearches()) });
	if (!missing.length || !notesLoaded || folderSig === null) return false;
	if (Number(await joplin.settings.globalValue('sync.target')) > 0 && !syncedSinceStart) return false;
	// Something not decrypted yet may be the notebook or the note: wait.
	if (!serviceFolderId && encryptedTopFolder) return false;
	if (serviceFolderId && Array.from(serviceNotes.values()).some(n => n.parent_id === serviceFolderId && !n.deleted_time && n.encryption_applied)) return false;
	const due = (title: string) => {
		if (Date.now() - (storeCreatedAt.get(title) || 0) < STORE_RETRY_MS) return false;
		storeCreatedAt.set(title, Date.now());
		return true;
	};
	let created = false;
	try {
		if (!serviceFolderId) {
			if (!due(SERVICE_FOLDER_TITLE)) return false;
			const folder = await joplin.data.post(['folders'], null, { title: SERVICE_FOLDER_TITLE, parent_id: '' });
			await loadFolders();
			notesNeedReload = false; // a new, empty notebook: no note to sort again
			if (serviceFolderId !== folder.id) return false; // an older one exists after all: the next poll uses it
		}
		for (const { title, body } of missing) {
			if (!due(title)) continue;
			await createServiceNote(title, body);
			created = true;
		}
		if (created) {
			await createReadme();
			serviceDirty = true;
			await refreshStores();
		}
	} catch (e) {
		console.warn('tree-panel: could not create the .Tree Panel notes', e);
	}
	return created;
}

async function createServiceNote(title: string, body: string) {
	const note = await joplin.data.post(['notes'], null, { title, parent_id: serviceFolderId, body });
	serviceNotes.set(note.id, pickService({ ...note, created_time: note.created_time || Date.now() }));
	serviceDirty = true;
}

// A note that says what `.Tree Panel` is and that it is safe to delete, for
// anyone who meets it in Joplin's sidebar, on a phone or after removing the
// plugin. Made along with a store note when there is none, in Joplin's language
// at that moment; the plugin never reads or changes it. The store works
// without it, so a failure is only logged.
async function createReadme() {
	if (Array.from(serviceNotes.values()).some(n => n.parent_id === serviceFolderId && !n.deleted_time && !n.is_conflict && n.title === README_TITLE)) return;
	try {
		await createServiceNote(README_TITLE, tr('readme.body', { mapping: `\`${MAPPING_TITLE}\``, notebooks: `\`${NOTEBOOKS_TITLE}\``, searches: `\`${SEARCHES_TITLE}\`` }));
	} catch (e) {
		console.warn('tree-panel: could not create the README note', e);
	}
}

// ---- synchronisation button -------------------------------------------------------------
//
// Joplin does not tell plugins whether everything is synchronised, so the plugin works
// it out itself: a change made outside a synchronisation means "not synchronised" until the next
// synchronisation succeeds. Covered: notes (events API) and notebooks (folder polling).
// Tags and attachments are not seen. A running synchronisation also shows as "not synchronised".

// ItemChange.source in Joplin: 2 means synchronisation, and decryption uses the same id.
const ITEM_CHANGE_SOURCE_SYNC = 2;
// GET events leaves `source` out unless asked for.
const EVENT_FIELDS = ['id', 'item_type', 'item_id', 'type', 'created_time', 'source'];
// Changes read this long after a synchronisation ends are taken as pulled by it.
const SYNC_SETTLE_MS = 2 * POLL_MS + 1000;

const sync = {
	syncing: false,
	startedAt: 0, // start of the running or latest synchronisation
	settleUntil: 0,
	last: 0, // end of the last successful synchronisation (saved)
	error: false, // the latest synchronisation failed (saved)
	pending: false, // local changes since the last successful synchronisation (saved)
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
	// A running synchronisation shows as "not synchronised"; a plugin that never saw a
	// successful synchronisation does not know, so it says "not synchronised" too.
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
	const attachmentFolders = new Set(Array.from(folders.values()).filter(f => !f.parent_id && ATTACHMENT_CONFLICTS_FOLDERS.has(f.title)).map(f => f.id));
	const attachmentList = (attachmentFolders.size ? Array.from(notes.values()).filter(n => attachmentFolders.has(n.parent_id)) : []).sort((a, b) => (a.title || '').localeCompare(b.title || ''));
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
		attachmentsFolder: folderTitle(attachmentList[0]?.parent_id || ''),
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

// A notebook change was found. Outside a synchronisation, the user made it.
function noteLocalChange() {
	if (!syncAbsorbing()) markPending();
}

// Whether a note event comes from the user rather than from a sync.
function isLocalEvent(e: any): boolean {
	if (typeof e.source === 'number') {
		if (e.source === ITEM_CHANGE_SOURCE_SYNC) return false;
		// Made before the latest synchronisation started: that synchronisation sent it.
		return !(typeof e.created_time === 'number' && e.created_time < sync.startedAt);
	}
	return !syncAbsorbing();
}

// selectedNoteIds, not selectedNote: the latter loads the whole note body,
// and this runs on every selection change and every tree push.
async function selectedNoteId(): Promise<string> {
	const ids = await joplin.workspace.selectedNoteIds();
	return ids && ids.length ? ids[0] : '';
}

const SORT_MODES: Record<string, { field: string; desc: boolean }> = {
	'name-asc': { field: 'name', desc: false },
	'name-desc': { field: 'name', desc: true },
	'updated-desc': { field: 'updated', desc: true },
	'updated-asc': { field: 'updated', desc: false },
	'created-desc': { field: 'created', desc: true },
	'created-asc': { field: 'created', desc: false },
};

// Notebook sorts, separate from the note sort (`folderSortMode`).
// 'active-desc' ("Recently active"): by the newest note inside, sub-notebooks
// included (computed in the panel's buildTree).
const FOLDER_SORT_MODES = ['name-asc', 'name-desc', 'active-desc'];

function sortFrom(s: Settings) {
	let mode: string = s.sortMode;
	if (!SORT_MODES[mode]) mode = 'name-asc'; // also the removed 'joplin' mode
	const folders = FOLDER_SORT_MODES.includes(s.folderSortMode) ? s.folderSortMode : 'name-asc';
	return { mode, ...SORT_MODES[mode], folders };
}

// `watchUpdated`: the modified time is shown in order (a date sort or the
// Recent node), so a change to it alone needs a redraw.
function sameNote(a: Note, b: Note, sortField: string, watchUpdated = false) {
	if (a.title !== b.title || a.parent_id !== b.parent_id || a.is_todo !== b.is_todo || a.todo_completed !== b.todo_completed) return false;
	if (!!a.encryption_applied !== !!b.encryption_applied) return false;
	if (a.markup_language !== b.markup_language) return false; // decides Convert to Markdown
	if ((sortField === 'updated' || watchUpdated) && a.user_updated_time !== b.user_updated_time) return false;
	if (sortField === 'created' && a.user_created_time !== b.user_created_time) return false;
	return true;
}

// Whether an edit leaves the note where it is shown: only its modified time
// went up, and it already was the newest note where that time decides the
// order (all notes for Recent and for "Recently active" notebooks, its
// notebook for a date sort). The newest of all notes already puts every
// notebook above it first among its siblings. The common case is typing in
// the newest note, which Joplin saves every few seconds: without this, each
// save would send and redraw the whole tree.
function staysInPlace(old: Note, fresh: Note, sortField: string, recentShown: boolean): boolean {
	if (!sameNote(old, fresh, sortField === 'updated' ? 'name' : sortField)) return false;
	if (fresh.user_updated_time < old.user_updated_time) return false;
	for (const n of notes.values()) {
		if (n.id === old.id || (!recentShown && n.parent_id !== old.parent_id)) continue;
		if (n.user_updated_time >= old.user_updated_time) return false;
	}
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
function fontFamilyFrom(s: Settings): string {
	const custom = String(s.customFontFamily || '').replace(/[^\p{L}\p{N} ,'"._-]/gu, '').trim();
	if (custom) return custom;
	return FONT_STACKS[s.fontFamily] || '';
}
const getFontFamily = async () => fontFamilyFrom(await readSettings(['customFontFamily', 'fontFamily']));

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
function themeVarsFrom(s: Settings): Record<string, string> {
	const base = THEMES[s.theme];
	// No fixed palette: the Tree Panel theme, the colors of Joplin's own sidebar.
	// Unknown values (the old 'sidebar' and the removed 'joplin') get it too.
	const customText = cleanColor(s.textColor);
	const customBg = cleanColor(s.backgroundColor);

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
const getThemeVars = async () => themeVarsFrom(await readSettings(['theme', 'textColor', 'backgroundColor']));

function fontSizeFrom(s: Settings): number {
	const n = Number(s.fontSize);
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

const SNAPSHOT_SETTINGS = [
	'sortMode', 'folderSortMode', 'fontSize', 'customFontFamily', 'fontFamily', 'theme', 'textColor', 'backgroundColor',
	'showFilter', 'searchScope', 'showNotebookIcons', 'showNoteCounts', 'showTrash', 'showRecent', 'recentCount',
	'showCompletedTodos', 'uncompletedTodosOnTop', 'showFavorites', 'showArchive', 'showSearches', 'showTags', 'viewMode', 'showEmptyTags',
];

// ---- tree pushes: only what changed ---------------------------------------------
//
// The lists (notebooks, notes, the Trash) are sent whole only when the panel
// asks (getTree: on load, or to catch up after a missed push). Every other
// push carries, per list, the items added or changed since the last push
// ({ upsert, remove }), and a push that changes nothing is not sent. Each push
// has a version and the version it builds on (base): the panel applies pushes
// in order and asks for the whole tree again when one is missing.
// Anything the panel changes on its own ahead of the plugin (a rename shows
// the new title at once) must be sent again: see resendItem().

const sentLists: Record<'folders' | 'notes' | 'trashFolders' | 'trashNotes' | 'tags', SentList> = { folders: new Map(), notes: new Map(), trashFolders: new Map(), trashNotes: new Map(), tags: new Map() };
let trashSent = false; // the panel has the Trash lists
let tagsSent = false; // the panel has the tag list
let treeVersion = 0;
let sentRest = ''; // the rest of the last push (settings, Favorites...), to skip unchanged ones

// Sends an item with the next push even if the plugin's copy did not change.
function resendItem(kind: 'note' | 'folder', id: string) {
	resend(sentLists[kind === 'folder' ? 'folders' : 'notes'], id);
}

const restKey = (data: any) => JSON.stringify({ ...data, folders: 0, notes: 0, icons: 0, trash: data.trash ? 1 : 0, tags: data.tags ? 1 : 0 });

// What snapshot() needs to ask Joplin for (the only awaited part).
async function snapshotInput() {
	const [s, selected, syncState] = await Promise.all([
		readSettings(SNAPSHOT_SETTINGS),
		selectedNoteId(),
		syncView(),
		loadSharing(),
	]);
	return { s, selected, syncState };
}

// Everything the panel needs. Not `full`: the lists hold only changes.
// Synchronous: the caller numbers the push before anything else can take
// changes from the lists, so pushes are numbered in the order they were taken.
function snapshot(input: { s: Settings; selected: string; syncState: any }, full: boolean) {
	const { s, selected, syncState } = input;
	const showTrash = !!s.showTrash;
	if (!showTrash) { trashSent = false; sentLists.trashFolders.clear(); sentLists.trashNotes.clear(); }
	const fullTrash = full || !trashSent;
	if (showTrash) trashSent = true;
	// Tags only while Tags view is shown and loaded (null: not shown, or still loading).
	const tagView = s.showTags && s.viewMode === 'tags';
	const tagsOn = tagView && tagsLoaded;
	if (!tagsOn) { tagsSent = false; sentLists.tags.clear(); }
	const fullTags = full || !tagsSent;
	if (tagsOn) tagsSent = true;
	return {
		sort: sortFrom(s),
		todos: { showCompleted: !!s.showCompletedTodos, onTop: !!s.uncompletedTodosOnTop },
		fontSize: fontSizeFrom(s),
		fontFamily: fontFamilyFrom(s),
		themeVars: themeVarsFrom(s),
		showFilter: s.showFilter !== false,
		filteredSearch: s.searchScope === 'filter', // the filter text limits the search box
		showIcons: !!s.showNotebookIcons,
		showCounts: !!s.showNoteCounts,
		sync: syncState,
		sharing: currentSharing(), // null: the synchronisation target can't share
		canConvert: versionAtLeast(joplinVersion, CONVERT_VERSION), // Convert to Markdown
		folders: listDelta(sentLists.folders, Array.from(folders.values()), full),
		icons: takeUnsentIcons(),
		notes: listDelta(sentLists.notes, Array.from(notes.values()), full),
		recent: recentCountFrom(s),
		// null: no Favorites node (turned off, or the map can't be read).
		favorites: s.showFavorites && favoritesStore.value ? favoritesStore.value : null,
		// null: no Searches node, as for Favorites. Their notes are not in here:
		// the panel asks for those of an open search (runSearch).
		searches: s.showSearches && searchesStore.value ? searchesStore.value.searches : null,
		// null: turned off. `ready` false: there is no readable notebooks.json yet,
		// so nothing shows as archived. `values`: { notebook id: archived? }.
		archive: s.showArchive ? { ready: !!notebooksStore.value, values: archivedValues(notebooksStore.value) } : null,
		trash: showTrash ? {
			folders: listDelta(sentLists.trashFolders, Array.from(trashFolders.values()), fullTrash),
			notes: listDelta(sentLists.trashNotes, Array.from(trashNotes.values()), fullTrash),
		} : null,
		// `view`: the saved choice; the panel owns it after its first load.
		tagsView: { enabled: !!s.showTags, view: s.viewMode === 'tags' ? 'tags' : 'notebooks', showEmpty: s.showEmptyTags !== false },
		tags: tagsOn ? listDelta(sentLists.tags, tagItems(), fullTags) : null,
		newTag: newTag ? newTag.id : '',
		expanded,
		resets,
		selected,
		nav: history.state(),
		version: 0,
		base: null as number | null, // null: the lists are whole
	};
}

async function pushTree() {
	if (!panel || !treeVersion) return; // the panel has not asked yet: getTree gives it everything
	const input = await snapshotInput();
	// No await from here to postMessage, so pushes leave in version order.
	const data = snapshot(input, false);
	const rest = restKey(data);
	const listsSame = unchanged(data.folders) && unchanged(data.notes) && (!data.trash || (unchanged(data.trash.folders) && unchanged(data.trash.notes))) && (!data.tags || unchanged(data.tags));
	if (listsSame && !Object.keys(data.icons).length && rest === sentRest) return;
	sentRest = rest;
	// The panel shows the synchronisation state of every push: pushSync()
	// compares with what was sent last, this one included.
	syncSent = JSON.stringify(data.sync);
	data.base = treeVersion;
	data.version = ++treeVersion; // counted even if the post fails: the panel then sees a gap and catches up
	await joplin.views.panels.postMessage(panel, { name: 'tree', data });
}

// A note that was just created or moved is not in the cache until the next
// refresh. Add it right away so the tree can show and follow it.
async function ensureSelectedNoteKnown(id: string) {
	try {
		if (!id || notes.has(id)) return;
		const added = await exclusive(async () => {
			if (notes.has(id)) return false;
			const note = await fetchNote(id);
			if (!note) return false;
			if (!folders.has(note.parent_id)) await loadFolders();
			notes.set(id, note);
			return true;
		});
		if (added) await pushTree();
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
	const children = new Map<string, string[]>();
	for (const f of folders.values()) {
		const list = children.get(f.parent_id);
		if (list) list.push(f.id); else children.set(f.parent_id, [f.id]);
	}
	const out = [id];
	const seen = new Set(out);
	for (let i = 0; i < out.length; i++) {
		for (const c of children.get(out[i]) || []) if (!seen.has(c)) { seen.add(c); out.push(c); }
	}
	return out;
}

async function renameItem(kind: string, id: unknown, title: unknown): Promise<boolean> {
	const name = String(title || '').trim().slice(0, 250);
	if (!isKind(kind) || typeof id !== 'string' || !name) return false;
	try {
		// Through the cache queue, like every change to the cache (see exclusive()).
		return await exclusive(async () => {
			const item = kind === 'folder' ? folders.get(id) : notes.get(id);
			if (!item || item.encryption_applied || isReadOnly(kind, id)) return false; // not decrypted yet: nothing to rename
			await joplin.data.put([kind === 'folder' ? 'folders' : 'notes', id], null, { title: name });
			item.title = name;
			return true;
		});
	} catch (e) {
		console.warn('tree-panel: rename failed', e);
		return false;
	} finally {
		// The panel showed the new title already: send the item either way,
		// so a failed rename shows the old title again.
		if (isKind(kind) && typeof id === 'string') resendItem(kind, id);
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
	const items = toItems(rawItems);
	let moved = 0;
	try {
		// Checks and changes run in the cache queue, so they see the cache as it
		// is now and no reload replaces it half way.
		moved = await exclusive(() => moveInCache(items, targetId));
	} finally {
		await pushTree();
	}
	return moved;
}

// Call through exclusive().
async function moveInCache(items: ItemRef[], targetId: string): Promise<number> {
	if (targetId && (!folders.has(targetId) || isReadOnly('folder', targetId))) return 0;
	const movingFolders = new Set(items.filter(i => i.kind === 'folder').map(i => i.id));
	const insideMoved = (folderId: string) => isInsideAny(folderId, movingFolders);
	let moved = 0;
	for (const { kind, id } of items) {
		const isFolder = kind === 'folder';
		const item = isFolder ? folders.get(id) : notes.get(id);
		if (!item || item.encryption_applied || isReadOnly(kind, id)) continue; // not decrypted yet, or shared to read only
		const parent = item.parent_id || '';
		const share = isFolder ? folderShares.get(id) : undefined;
		// Joplin refuses this one (Folder.canNestUnder), the data API does not:
		// inside another notebook, a shared notebook would stop being shared.
		if (share && isShareRoot({ parent_id: parent, share_id: share.share_id })) continue;
		if (parent === targetId || insideMoved(parent)) continue;
		if (!isFolder && !targetId) continue; // a note always lives in a notebook
		if (isFolder && targetId && folderAndDescendants(id).includes(targetId)) continue;
		try {
			// A notebook leaving a share for the top level: its share_id goes at once,
			// as in Folder.moveToFolder, or Joplin takes it for a share of its own.
			const leavesShare = !!share && !!share.share_id && !targetId;
			await joplin.data.put([isFolder ? 'folders' : 'notes', id], null, leavesShare ? { parent_id: targetId, share_id: '' } : { parent_id: targetId });
			if (share && leavesShare) share.share_id = '';
			item.parent_id = targetId;
			moved++;
		} catch (e) {
			console.warn('tree-panel: move failed', e);
		}
	}
	return moved;
}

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
		if (!item || seen.has(key) || isReadOnly(i.kind, i.id) || isInsideAny(item.parent_id || '', folderSet)) return false;
		seen.add(key);
		return true;
	});
	if (!items.length) return 0;

	const folderItems = items.filter(i => i.kind === 'folder');
	const noteItems = items.filter(i => i.kind === 'note');
	const inside = new Set(folderItems.flatMap(f => folderAndDescendants(f.id)));
	const innerNotes = Array.from(notes.values()).filter(n => inside.has(n.parent_id)).length;
	const subCount = inside.size - folderItems.length;
	const contentList = [tr('count.notes', { n: innerNotes })];
	if (subCount) contentList.push(tr('count.subNotebooks', { n: subCount }));
	const contents = and(contentList);

	let question: string;
	if (items.length === 1 && folderItems.length) {
		question = tr('dialog.trashNotebook', { title: folders.get(folderItems[0].id)?.title || tr('common.untitled'), contents });
	} else if (items.length === 1) {
		question = tr('dialog.trashNote', { title: notes.get(noteItems[0].id)?.title || tr('common.untitled') });
	} else {
		const what: string[] = [];
		if (noteItems.length) what.push(tr('count.notesObject', { n: noteItems.length }));
		if (folderItems.length) what.push(tr('count.notebooks', { n: folderItems.length }));
		question = folderItems.length
			? tr('dialog.trashItemsWith', { n: folderItems.length, items: and(what), contents })
			: tr('dialog.trashItems', { items: and(what) });
	}

	const archived = await archivedInside(folderItems.map(f => f.id), inside);
	const answer = await joplin.views.dialogs.showMessageBox([question, archived, tr('dialog.trashHint', { n: items.length })].filter(Boolean).join('\n\n'));
	if (answer !== 0) return 0;

	let deleted = 0;
	try {
		// The question above was asked outside the cache queue (a dialog must not
		// block it); the deletion and the cache change run inside it.
		deleted = await exclusive(() => deleteInCache(items));
	} finally {
		await pushTree();
	}
	if (deleted < items.length) {
		const failed = items.length - deleted;
		await toast(tr('error.trash', { n: failed }), ToastType.Error);
	}
	return deleted;
}

// Archived notebooks that go to the Trash with the notebooks being deleted: they
// show in the Archive, not under their parent, so the question names them.
const ARCHIVED_LIST = 10;
async function archivedInside(listed: string[], inside: Set<string>): Promise<string> {
	const data = notebooksStore.value;
	if (!data || !await joplin.settings.value('showArchive')) return '';
	const titles = Array.from(inside)
		.filter(id => !listed.includes(id) && isArchived(data, id, folders) && !isArchived(data, folders.get(id)?.parent_id || '', folders))
		.map(id => folders.get(id)?.title || tr('common.untitled'))
		.sort((a, b) => a.localeCompare(b));
	if (!titles.length) return '';
	const lines = titles.slice(0, ARCHIVED_LIST).map(t => `• ${t}`);
	if (titles.length > lines.length) lines.push(tr('conflicts.more', { n: titles.length - lines.length }));
	return `${tr('dialog.trashArchived', { n: titles.length })}\n${lines.join('\n')}`;
}

// Call through exclusive().
async function deleteInCache(items: ItemRef[]): Promise<number> {
	let deleted = 0;
	for (const { kind, id } of items) {
		try {
			await joplin.data.delete([kind === 'folder' ? 'folders' : 'notes', id]);
		} catch (e) {
			console.warn('tree-panel: delete failed', e);
			continue;
		}
		deleted++;
		favoritesToRemove.add(id); // deleted here: its favorite goes too (next poll)
		// Shown in the Trash at once; the next poll confirms it.
		if (kind === 'folder') {
			const ids = new Set(folderAndDescendants(id));
			ids.forEach(f => favoritesToRemove.add(f));
			for (const n of Array.from(notes.values())) {
				if (!ids.has(n.parent_id)) continue;
				favoritesToRemove.add(n.id);
				notes.delete(n.id);
				trashNotes.set(n.id, n);
			}
			ids.forEach(f => { const folder = folders.get(f); if (folder) trashFolders.set(f, folder); folders.delete(f); });
		} else {
			const note = notes.get(id);
			if (note) trashNotes.set(id, note);
			notes.delete(id);
		}
	}
	return deleted;
}

// ---- Favorites actions ------------------------------------------------------------
//
// Adding, removing and reordering only change the map: a favorite's target is
// never touched. Only live notes and notebooks the tree knows can be added
// (never anything in `.Tree Panel`, the Trash or a conflict copy).

function toFavorites(raw: unknown): Favorite[] {
	return toItems(raw)
		.filter(i => (i.kind === 'folder' ? folders : notes).has(i.id))
		.map(i => ({ id: i.id, type: i.kind as FavoriteType }));
}

const favoriteIds = (raw: unknown): string[] => (Array.isArray(raw) ? raw.filter((id: unknown) => typeof id === 'string') : []);
const beforeIdOf = (raw: unknown): string | null => (typeof raw === 'string' && raw ? raw : null);

async function changeFavorites(change: (list: Favorite[])=> Favorite[]): Promise<boolean> {
	let ok = false;
	try {
		ok = await exclusive(() => favoritesStore.write(change));
		if (!ok) await toast(tr('error.favorites'), ToastType.Error);
	} catch (e) {
		console.warn('tree-panel: could not change the Favorites', e);
		await toast(tr('error.favoritesFailed', { error: errorText(e) }), ToastType.Error);
	} finally {
		await pushTree();
	}
	return ok;
}

// ---- Archive actions --------------------------------------------------------------
//
// Archive and Recover only change notebooks.json: the notebooks themselves, and
// the notes in them, are never touched.

async function archiveNotebooks(rawIds: unknown, value: boolean): Promise<boolean> {
	const ids = Array.isArray(rawIds) ? rawIds.filter((id: unknown) => typeof id === 'string' && folders.has(id)) : [];
	if (!ids.length || !await joplin.settings.value('showArchive')) return false;
	let ok = false;
	try {
		ok = await exclusive(async () => {
			if (!notebooksStore.id) await ensureStores();
			return notebooksStore.write(data => setArchived(data, ids, value, folders));
		});
		// No note yet: it waits for a synchronisation, or for decryption.
		if (!ok) await toast(tr(notebooksStore.id ? 'error.archive' : 'error.archiveWait'), notebooksStore.id ? ToastType.Error : ToastType.Info);
	} catch (e) {
		console.warn('tree-panel: could not change the Archive', e);
		await toast(tr('error.archiveFailed', { error: errorText(e) }), ToastType.Error);
	} finally {
		await pushTree();
	}
	return ok;
}

// ---- saved searches -----------------------------------------------------------------
//
// The Searches node lists the searches stored in searches.json; the user's
// notes are never touched. The panel decides which ones run: it asks with
// runSearch when a search is opened, and again for the open ones after a
// `searchesDue` message. That comes after a change, but only once Joplin has
// it in its search index (SearchEngine.scheduleSyncTables: 10 s after the
// first change), and when the day changes, for dates like day-7. Tag changes
// made outside Tree Panel are not seen: opening the search again shows them.

const SEARCH_INDEX_MS = 12000;
let searchesChangedAt = 0;
let searchesDueAt = 0; // 0: nothing to run again
let searchesDay = new Date().toDateString();

function searchesChanged() {
	searchesChangedAt = Date.now();
	// Not moved by later changes: while someone types, the open searches still
	// follow, every SEARCH_INDEX_MS.
	if (!searchesDueAt) searchesDueAt = searchesChangedAt + SEARCH_INDEX_MS;
}

async function pollSearches() {
	const day = new Date().toDateString();
	if (day !== searchesDay) { searchesDay = day; searchesDueAt = Date.now(); }
	if (!searchesDueAt || Date.now() < searchesDueAt || !panel) return;
	if (!searchesStore.value || !await joplin.settings.value('showSearches')) { searchesDueAt = 0; return; }
	try { if (!await joplin.views.panels.visible(panel)) return; } catch (_e) { /* as if visible */ } // hidden: stays due
	const settled = searchesChangedAt + SEARCH_INDEX_MS;
	searchesDueAt = Date.now() < settled ? settled : 0; // changed again meanwhile: once more
	await joplin.views.panels.postMessage(panel, { name: 'searchesDue' });
}

// The ids Joplin finds for a query, most relevant first. Joplin runs the whole
// search again for each page of 100 (collectionToPaginatedResults), so the
// pages are capped; `capped`: there are more.
async function searchIds(query: string): Promise<{ ids: string[]; capped: boolean }> {
	const ids: string[] = [];
	let more = true;
	for (let page = 1; more && ids.length < SEARCH_MAX; page++) {
		let r: any;
		try {
			r = await joplin.data.get(['search'], { query, type: 'note', fields: ['id'], page, limit: 100 });
		} catch (e) {
			if (page === 1) throw e;
			console.warn('tree-panel: search stopped early', e); // what was found so far is still good
			break;
		}
		for (const item of r.items) ids.push(item.id);
		more = !!r.has_more;
	}
	return { ids: ids.filter(id => !serviceNotes.has(id)), capped: more };
}

// Runs a saved search for the panel, one at a time. The panel drops what is not
// in the tree's lists and applies the part of the plan that Joplin doesn't
// (Query.matches). `error`: a text's key, shown under the search.
interface SearchResult { ids: string[]; capped: boolean; error: { key: string; vars?: Record<string, string> } | null; }
let searchQueue: Promise<unknown> = Promise.resolve();
function runSavedSearch(id: unknown): Promise<SearchResult | null> {
	const run = searchQueue.then(async (): Promise<SearchResult | null> => {
		const search = searchesStore.value?.searches.find(s => s.id === id);
		if (!search) return null;
		const plan = Query.plan(search.query, search.queryMode, search.type);
		if (plan.error) return { ids: [], capped: false, error: plan.error }; // Joplin would list every note
		try {
			return { ...await searchIds(plan.query), error: null };
		} catch (e) {
			console.warn('tree-panel: saved search failed', e);
			return { ids: [], capped: false, error: { key: 'searches.failed', vars: { error: errorText(e) } } };
		}
	});
	searchQueue = run.catch(() => {});
	return run;
}

async function changeSearches(change: (data: SearchesData)=> SearchesData): Promise<boolean> {
	let ok = false;
	try {
		ok = await exclusive(() => searchesStore.write(change));
		if (!ok) await toast(tr('error.searches'), ToastType.Error);
	} catch (e) {
		console.warn('tree-panel: could not change the saved searches', e);
		await toast(tr('error.searchesFailed', { error: errorText(e) }), ToastType.Error);
	} finally {
		// The panel may show the change already (a new alias): send the list
		// again, so a failed one goes back to what is stored.
		sentRest = '';
		await pushTree();
	}
	return ok;
}

async function deleteSearch(id: unknown): Promise<boolean> {
	const search = searchesStore.value?.searches.find(s => s.id === id);
	if (!search) return false;
	if (await joplin.views.dialogs.showMessageBox(tr('dialog.deleteSearch', { title: search.alias || search.query })) !== 0) return false;
	return await changeSearches(data => removeSearch(data, search.id));
}

// The dialog for a new or an existing search (panel/searchdialog.js). A click
// on one of Joplin's own buttons always closes a dialog, so Save, which can
// refuse, is a button inside it: it sends `save`, and saveDraft() closes the
// dialog when that worked. Cancel is next to it (`cancel`), and Joplin's own row
// of buttons stays empty. One dialog is made and used again.
let searchDialog = '';
let searchDraft: { id: string; saved: boolean } | null = null; // the search being edited
const newSearchId = () => Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
const dialogStrings = () => I18n.pack(joplinLocale, LANGUAGES, (key: string) => /^(searches|common)\./.test(key));

async function createSearchDialog(): Promise<string> {
	const handle = await joplin.views.dialogs.create('treePanelSearch');
	for (const file of ['i18n.js', 'query.js', 'searchdialog.js', 'searchdialog.css']) await joplin.views.dialogs.addScript(handle, `./panel/${file}`);
	// The same call as for a panel: Joplin has no other for dialogs.
	await joplin.views.panels.onMessage(handle, async (msg: any) => {
		if (msg.name === 'save') return await saveDraft(msg.search);
		if (msg.name === 'choices') return await searchChoices();
		if (msg.name === 'cancel') await joplin.views.panels.hide(handle);
		return null;
	});
	return handle;
}

// Titles offered while typing a tag or notebook filter.
async function searchChoices(): Promise<{ tag: string[]; notebook: string[] }> {
	const titles = (list: any[]) => Array.from(new Set(list.filter(x => !x.encryption_applied && x.title).map(x => String(x.title)))).sort((a, b) => a.localeCompare(b));
	let all: any[] = [];
	try { all = await fetchAll(['tags'], ['id', 'title', 'encryption_applied']); } catch (_e) { /* typed by hand then */ }
	return { tag: titles(all), notebook: titles(Array.from(folders.values())) };
}

// Opens the dialog for the search `id`, or for a new one with this query.
// Returns the id once saved, '' when cancelled.
async function editSearch(id: unknown, query: unknown): Promise<string> {
	const data = searchesStore.value;
	const known = id ? data?.searches.find(s => s.id === id) : undefined;
	if (!data || (id && !known) || !await joplin.settings.value('showSearches')) return '';
	const search: SavedSearch = known || { id: newSearchId(), alias: '', type: 'note', ...Query.normalize(query, 'all') };
	const draft = { id: search.id, saved: false };
	try {
		if (!searchDialog) searchDialog = await createSearchDialog();
		// Escape pressed twice outside the page can close it without Joplin noticing,
		// and it would not open again.
		else await joplin.views.panels.hide(searchDialog);
		searchDraft = draft;
		await joplin.views.dialogs.setButtons(searchDialog, []); // without a list, Joplin adds OK and Cancel
		const attr = (value: unknown) => escapeHtml(JSON.stringify(value));
		const shown = { alias: search.alias, query: search.query, queryMode: search.queryMode, type: search.type, isNew: !known };
		await joplin.views.dialogs.setHtml(searchDialog, `<div id="search-dialog" data-search="${attr(shown)}" data-strings="${attr(dialogStrings())}"></div>`);
		await joplin.views.dialogs.open(searchDialog); // until it is closed
	} catch (e) {
		console.warn('tree-panel: the search dialog failed', e);
		await toast(tr('error.searchesFailed', { error: errorText(e) }), ToastType.Error);
	}
	return draft.saved ? draft.id : '';
}

// Save in the dialog. Returns { error }: '' when saved, else what to show in it.
async function saveDraft(raw: any): Promise<{ error: string }> {
	const draft = searchDraft;
	if (!draft || !raw) return { error: tr('error.searches') };
	const search = toSearch(draft.id, { ...raw, ...Query.normalize(raw.query, raw.queryMode) });
	const wrong = Query.check(search ? search.query : '', search ? search.queryMode : 'all');
	if (wrong || !search) return { error: tr(wrong ? wrong.key : 'searches.errorEmpty', wrong ? wrong.vars : undefined) };
	try {
		if (!await exclusive(() => searchesStore.write(data => putSearch(data, search)))) return { error: tr('error.searches') };
	} catch (e) {
		console.warn('tree-panel: could not save the search', e);
		return { error: tr('error.searchesFailed', { error: errorText(e) }) };
	}
	draft.saved = true;
	await pushTree(); // before the dialog closes: the panel then goes to its row
	await joplin.views.panels.hide(searchDialog);
	return { error: '' };
}

// ---- Tags view ----------------------------------------------------------------
//
// The panel can show tags instead of notebooks (setting `showTags`, view in
// the hidden `viewMode`). Tagging a note changes no `updated_time`, is not in
// GET events (only Note.ts records item changes) and plugins get no tag
// events, so tags are polled, and only while Tags view is enabled and shown:
// - the tag list (one paged request) on every poll: create, rename, delete,
//   decryption. A new (or newly decrypted) tag gets its notes loaded at once;
// - the tags of the open note on every poll, and for TAG_WATCH_MS after Edit
//   tags the tags of the notes it ran on (setTags returns before its dialog
//   closes, so its end can't be seen);
// - which notes each tag has (one request per tag): all of them when the view
//   is opened, after a synchronisation and after the plugin's own tag actions,
//   and otherwise every TAG_CYCLE_MS, spread over that time in small batches.
// Encrypted tags are left out entirely until they are decrypted.
// Writes: POST tags (New tag), DELETE tags/:id/notes/:noteId + DELETE tags/:id
// (Delete, like Joplin's Tag.untagAll), DELETE tags/:id of an abandoned new
// tag, PUT tags/:id {title} (a new tag's name, typed in the tree). Rename on a
// tag is Joplin's own renameTag command. Notes are never touched.

interface Tag { id: string; title: string; }
const tags = new Map<string, Tag>(); // decrypted tags only
const tagNotes = new Map<string, string[]>(); // tag id -> note ids (sorted), as Joplin returns them (no trashed notes)
let tagSig: string | null = null;
let tagsLoaded = false; // a full load ran since the view was opened: the panel can be sent the tags
let tagsFullReload = true;
let tagQueue: string[] = []; // tags still to reload in this cycle
let tagCycleAt = 0; // when the next cycle starts
const TAG_CYCLE_MS = 30000;
const TAG_WATCH_MS = 60000;
const TAGS_AT_ONCE = 4; // requests at a time when every tag is read
const tagWatch = new Map<string, number>(); // note id -> until when its tags are re-read
// The tag New tag just made. Deleted again (like an abandoned new note) when
// the selection moves away while it still has its untitled name and no notes.
// `noteId`: the open note when it was made (a late reselection of that same
// note is not the user moving away).
let newTag: { id: string; title: string; noteId: string } | null = null;

// The poll read a change that has not been pushed yet. Kept when a later request
// in the same poll fails, so the next poll still pushes it.
let pushDue = false;

async function tagsActive(): Promise<boolean> {
	const s = await readSettings(['showTags', 'viewMode']);
	if (!s.showTags || s.viewMode !== 'tags' || !panel) return false;
	try { return !!await joplin.views.panels.visible(panel); } catch (_e) { return true; }
}

// Reads the tag list. Returns true if it changed.
async function loadTagList(): Promise<boolean> {
	const all: any[] = await fetchAll(['tags'], ['id', 'title', 'updated_time', 'encryption_applied']);
	const sig = all.map(t => `${t.id}:${t.updated_time}:${t.encryption_applied ? 1 : 0}`).sort().join('|');
	if (sig === tagSig) return false;
	tagSig = sig;
	tags.clear();
	for (const t of all) if (!t.encryption_applied) tags.set(t.id, { id: t.id, title: t.title || '' });
	for (const id of Array.from(tagNotes.keys())) if (!tags.has(id)) tagNotes.delete(id);
	return true;
}

const sameIds = (a: string[] | undefined, b: string[]) => !!a && a.length === b.length && a.every((x, i) => x === b[i]);

// Reads which notes a tag has. Returns true if that changed.
async function loadTagNotes(id: string): Promise<boolean> {
	let rows: any[];
	try {
		rows = await fetchAll(['tags', id, 'notes'], ['id']);
	} catch (e) {
		if (!isNotFound(e)) throw e;
		tagNotes.delete(id);
		return tags.delete(id); // deleted meanwhile
	}
	const ids = Array.from(new Set(rows.map(r => String(r.id)))).sort();
	const old = tagNotes.get(id);
	tagNotes.set(id, ids);
	return !sameIds(old, ids);
}

// Reads the tags of one note and updates the tags' note lists. Returns true
// if anything changed.
async function loadNoteTags(noteId: string): Promise<boolean> {
	let rows: any[];
	try {
		rows = await fetchAll(['notes', noteId, 'tags'], ['id']);
	} catch (e) {
		if (isNotFound(e)) return false;
		throw e;
	}
	const has = new Set(rows.map(r => String(r.id)));
	let changed = false;
	for (const [tagId, ids] of tagNotes) {
		const i = ids.indexOf(noteId);
		if (has.has(tagId) && i < 0) {
			tagNotes.set(tagId, [...ids, noteId].sort());
			changed = true;
		} else if (!has.has(tagId) && i >= 0) {
			tagNotes.set(tagId, ids.filter(x => x !== noteId));
			changed = true;
		}
	}
	return changed; // a tag not in the list yet: the next tag-list read loads it
}

// The poll's tag part. Call through exclusive(). Returns true if anything the
// panel shows changed.
async function pollTags(): Promise<boolean> {
	if (!await tagsActive()) {
		tagsLoaded = false;
		return false;
	}
	let changed = await loadTagList();
	if (changed) pushDue = true; // the new list is taken: it would not count as changed again
	let urgent: string[];
	if (tagsFullReload || !tagsLoaded) {
		urgent = Array.from(tags.keys());
		tagQueue = [];
		tagCycleAt = Date.now() + TAG_CYCLE_MS;
	} else {
		urgent = Array.from(tags.keys()).filter(id => !tagNotes.has(id)); // new or just decrypted
	}
	await forEachLimited(urgent, TAGS_AT_ONCE, async id => { if (await loadTagNotes(id)) changed = true; });
	if (tagsFullReload || !tagsLoaded) {
		tagsFullReload = false;
		if (!tagsLoaded) changed = true; // the panel gets the tags now
		tagsLoaded = true;
	}

	const now = Date.now();
	const watched = new Set<string>();
	const open = await selectedNoteId();
	if (open) watched.add(open);
	for (const [id, until] of Array.from(tagWatch)) {
		if (until < now) tagWatch.delete(id); else watched.add(id);
	}
	for (const id of watched) if (await loadNoteTags(id)) changed = true;

	// The batched reload: every tag once per TAG_CYCLE_MS.
	if (!tagQueue.length && now >= tagCycleAt) {
		tagQueue = Array.from(tags.keys());
		tagCycleAt = now + TAG_CYCLE_MS;
	}
	const batch = Math.max(1, Math.ceil(tags.size / (TAG_CYCLE_MS / POLL_MS)));
	for (let i = 0; i < batch && tagQueue.length; i++) {
		const id = tagQueue.shift() as string;
		if (tags.has(id) && await loadTagNotes(id)) changed = true;
	}
	return changed;
}

// Every tag's notes at once, when Tags view is opened or turned on. A request
// that fails is not an error for the caller: the next poll loads the rest.
async function loadTagsNow() {
	tagsFullReload = true;
	try {
		await exclusive(pollTags);
	} catch (e) {
		console.warn('tree-panel: could not load the tags, will retry', e);
	}
}

function tagItems() {
	return Array.from(tags.values(), t => ({ id: t.id, title: t.title, notes: tagNotes.get(t.id) || [] }));
}

// New tag: like New note, it makes the tag at once, named "Untitled tag" (or
// "Untitled tag (2)"... when taken); the panel then opens a name box on its row.
// Joplin decides about duplicates (case-insensitive): when it refuses a name,
// the list is read again and the next free name is tried.
// A second New tag while one is being made gets the same tag: otherwise the
// first would never be tracked as `newTag`, nor abandoned.
let tagCreation: Promise<string> | null = null;
function createTag(): Promise<string> {
	if (!tagCreation) tagCreation = createTagNow().finally(() => { tagCreation = null; });
	return tagCreation;
}

async function createTagNow(): Promise<string> {
	if (!await joplin.settings.value('showTags')) return '';
	await abandonNewTag();
	let opened = '';
	try { opened = await selectedNoteId(); } catch (_e) { /* none */ }
	let created: Tag | null = null;
	try {
		created = await exclusive(async () => {
			for (let i = 1; i <= 100; i++) {
				const title = i === 1 ? tr('tags.newTitle') : `${tr('tags.newTitle')} (${i})`;
				const taken = () => Array.from(tags.values()).some(t => t.title.toLowerCase() === title.toLowerCase());
				if (taken()) continue;
				try {
					const tag = await joplin.data.post(['tags'], null, { title });
					return { id: tag.id, title: tag.title || title };
				} catch (e) {
					await loadTagList();
					if (taken()) continue; // the list was behind: try the next name
					throw e;
				}
			}
			return null;
		});
	} catch (e) {
		console.warn('tree-panel: could not create the tag', e);
		await toast(tr('error.newTagFailed', { error: errorText(e) }), ToastType.Error);
		return '';
	}
	if (!created) return '';
	tags.set(created.id, created);
	tagNotes.set(created.id, []);
	newTag = { ...created, noteId: opened };
	// Empty tags hidden: show them, or the tag just made would not appear.
	if (!await joplin.settings.value('showEmptyTags')) await joplin.settings.setValue('showEmptyTags', true);
	await pushTree();
	return created.id; // the panel opens the name box on the new row
}

// A new tag's name, typed in the panel's tree. Joplin checks the name (PUT saves with
// userSideValidation: no case-insensitive duplicate of another tag) and its
// error is shown as a toast. Returns true when saved.
async function renameTag(id: unknown, title: unknown): Promise<boolean> {
	const name = String(title || '').trim().slice(0, 250);
	if (typeof id !== 'string' || !name || !tags.has(id)) return false;
	try {
		await exclusive(async () => {
			await joplin.data.put(['tags', id], null, { title: name });
			const fresh = await joplin.data.get(['tags', id], { fields: ['id', 'title'] });
			const tag = tags.get(id);
			if (tag) tag.title = fresh && fresh.title ? fresh.title : name;
		});
		if (newTag && newTag.id === id) newTag = null; // named: kept
		searchesChanged();
		return true;
	} catch (e) {
		console.warn('tree-panel: could not rename the tag', e);
		await toast(tr('error.renameTagFailed', { error: errorText(e) }), ToastType.Error);
		return false;
	} finally {
		await pushTree();
	}
}

// The panel's own Tags box (note right-click > Tags, while Tags view is
// enabled). Joplin's box only offers tags that some note has already
// (Tag.allWithNotes), so a tag made with New tag could not be picked there.
// Returns every decrypted tag, empty ones included, and for each tag how many
// of `noteIds` have it (`counts`: all = ticked, some = half-ticked). Read
// fresh, without touching the Tags view cache.
async function noteTagsChoices(noteIds: string[]): Promise<{ tags: Tag[]; counts: Record<string, number>; notes: number }> {
	const all: any[] = await fetchAll(['tags'], ['id', 'title', 'encryption_applied']);
	const list = all.filter(t => !t.encryption_applied).map(t => ({ id: String(t.id), title: String(t.title || '') }));
	const counts: Record<string, number> = {};
	for (const id of noteIds) {
		for (const t of await fetchAll(['notes', id, 'tags'], ['id'])) counts[String(t.id)] = (counts[String(t.id)] || 0) + 1;
	}
	return { tags: list, counts, notes: noteIds.length };
}

// Saves what the panel's Tags box changed: `add` (ticked) tags go on every
// note (a note that has one is left as it is), `remove` (unticked) tags come
// off every note; a half-ticked tag left alone is not sent. An added entry
// is {id} (an existing tag) or {title} (typed: created with POST tags, where
// Joplin refuses case-insensitive duplicates; then the existing tag of that
// name is used). Links only: POST tags/:id/notes (Tag.addNote) and
// DELETE tags/:id/notes/:noteId (Tag.removeNote). The notes themselves are
// not changed, and a tag left without notes is kept.
async function saveNoteTags(rawIds: unknown, rawAdd: unknown, rawRemove: unknown): Promise<boolean> {
	const ids = liveNoteIds(rawIds);
	const add = Array.isArray(rawAdd) ? rawAdd.filter(a => a && (typeof a.id === 'string' || typeof a.title === 'string')) : [];
	const remove = Array.isArray(rawRemove) ? rawRemove.filter((x: unknown) => typeof x === 'string') as string[] : [];
	if (!ids.length || (!add.length && !remove.length)) return false;
	const changed = new Set<string>();
	let created = false;
	try {
		const addIds: string[] = [];
		for (const a of add) {
			if (typeof a.id === 'string' && a.id) { addIds.push(a.id); continue; }
			const title = String(a.title).trim();
			if (!title) continue;
			try {
				const tag = await joplin.data.post(['tags'], null, { title });
				addIds.push(tag.id);
				created = true;
			} catch (e) {
				const all: any[] = await fetchAll(['tags'], ['id', 'title']);
				const same = all.find(t => String(t.title || '').toLowerCase() === title.toLowerCase());
				if (!same) throw e;
				addIds.push(same.id);
			}
		}
		for (const tagId of addIds) {
			for (const noteId of ids) await joplin.data.post(['tags', tagId, 'notes'], null, { id: noteId });
			changed.add(tagId);
		}
		for (const tagId of remove) {
			for (const noteId of ids) await joplin.data.delete(['tags', tagId, 'notes', noteId]);
			changed.add(tagId);
		}
		return true;
	} catch (e) {
		console.warn('tree-panel: could not save the tags', e);
		await toast(tr('error.tagsFailed', { error: errorText(e) }), ToastType.Error);
		return false;
	} finally {
		if (newTag && changed.has(newTag.id)) newTag = null; // in use now: kept
		if (changed.size) searchesChanged();
		if (changed.size || created) {
			try {
				await exclusive(async () => {
					if (created) await loadTagList();
					for (const id of changed) if (tags.has(id)) await loadTagNotes(id);
				});
			} catch (_e) { /* the poll catches up */ }
			await pushTree();
		}
	}
}

// Deletes the tag New tag made if it was left as it was: still its untitled
// name and no notes. Only that tag, never any other. `keepId`: the selection
// is still on it. Returns true if it was deleted.
async function abandonNewTag(keepId = ''): Promise<boolean> {
	const t = newTag;
	if (!t || t.id === keepId) return false;
	newTag = null;
	try {
		return await exclusive(async () => {
			let fresh: any;
			try {
				fresh = await joplin.data.get(['tags', t.id], { fields: ['id', 'title'] });
			} catch (e) {
				if (!isNotFound(e)) throw e;
				tags.delete(t.id);
				tagNotes.delete(t.id);
				return true;
			}
			if (!fresh || fresh.title !== t.title) return false; // renamed: kept
			if ((await fetchAll(['tags', t.id, 'notes'], ['id'])).length) return false; // in use: kept
			await joplin.data.delete(['tags', t.id]);
			tags.delete(t.id);
			tagNotes.delete(t.id);
			return true;
		});
	} catch (e) {
		console.warn('tree-panel: could not delete the unused new tag', e);
		return false;
	}
}

// Delete on a tag: what Joplin's sidebar "Remove" does (Tag.untagAll): every
// link first, then the tag. DELETE tags/:id alone (Tag.delete) would leave the
// links behind. Joplin's question first, outside the cache queue.
async function deleteTag(id: unknown): Promise<boolean> {
	const tag = typeof id === 'string' ? tags.get(id) : undefined;
	if (!tag) return false;
	let count = -1;
	try { count = (await fetchAll(['tags', tag.id, 'notes'], ['id'])).length; } catch (_e) { /* asked without the count */ }
	const question = [tr('dialog.deleteTag', { title: tag.title })];
	if (count > 0) question.push(tr('dialog.deleteTagNotes', { n: count }));
	question.push(tr('dialog.deleteTagWarning'));
	const answer = await joplin.views.dialogs.showMessageBox(question.join('\n\n'));
	if (answer !== 0) return false;
	// GET tags/:id/notes leaves trashed notes out (Tag.noteIds), and
	// DELETE tags/:id removes no links: find the trashed notes' links
	// through notes/:id/tags, which lists them (Joplin's own delete,
	// Tag.untagAll, removes every link too). One request per trashed note, so
	// it runs before entering the cache queue, or a large Trash would hold up
	// the tree's updates. Inside the queue only notes trashed since are read.
	const checked = new Set<string>();
	const trashedWithTag = new Set<string>();
	const checkTrash = async () => {
		for (const noteId of Array.from(trashNotes.keys())) {
			if (checked.has(noteId)) continue;
			let noteTags: any[] = [];
			try {
				noteTags = await fetchAll(['notes', noteId, 'tags'], ['id']);
			} catch (e) {
				if (!isNotFound(e)) throw e; // deleted for good meanwhile: no link left
			}
			checked.add(noteId);
			if (noteTags.some(t => t.id === tag.id)) trashedWithTag.add(noteId);
		}
	};
	try {
		await checkTrash();
		return await exclusive(async () => {
			await checkTrash();
			let rows: any[];
			try {
				rows = await fetchAll(['tags', tag.id, 'notes'], ['id']);
			} catch (e) {
				if (!isNotFound(e)) throw e;
				rows = [];
			}
			const linked = new Set(rows.map(r => String(r.id)));
			trashedWithTag.forEach(id => linked.add(id));
			// A link that can't be removed stops it: the tag stays, so no link
			// is left pointing to a tag that no longer exists.
			for (const noteId of linked) {
				try {
					await joplin.data.delete(['tags', tag.id, 'notes', noteId]);
				} catch (e) {
					if (!isNotFound(e)) throw e; // the note is gone: so is its link
				}
			}
			try {
				await joplin.data.delete(['tags', tag.id]);
			} catch (e) {
				if (!isNotFound(e)) throw e;
			}
			tags.delete(tag.id);
			tagNotes.delete(tag.id);
			if (newTag && newTag.id === tag.id) newTag = null;
			searchesChanged();
			return true;
		});
	} catch (e) {
		console.warn('tree-panel: could not delete the tag', e);
		tagNotes.delete(tag.id); // read its notes again on the next poll
		await toast(tr('error.deleteTagFailed', { error: errorText(e) }), ToastType.Error);
		return false;
	} finally {
		await pushTree();
	}
}

// ---- note and notebook commands -------------------------------------------------
//
// Duplicate, switch type, new window, external editing, export and Edit
// notebook all run Joplin's own commands. joplin.commands.execute() does not
// check a command's enabled state, so the items Joplin would refuse (trashed,
// not decrypted yet, or in a notebook shared to read only) are left out here.

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const errorText = (e: unknown) => (e && (e as any).message ? (e as any).message : String(e));

async function toast(message: string, type: ToastType = ToastType.Info) {
	try {
		await joplin.views.dialogs.showToast({ message, type, duration: type === ToastType.Error ? 8000 : 4000 });
	} catch (_e) { /* older Joplin: no toasts */ }
}

async function runCommand(name: string, ...args: any[]): Promise<boolean> {
	try {
		await joplin.commands.execute(name, ...args);
		return true;
	} catch (e: any) {
		console.warn(`tree-panel: ${name} failed`, e);
		await toast(`${name}: ${e && e.message ? e.message : e}`, ToastType.Error);
		return false;
	}
}

// The ids of a list sent by the panel that are live (not trashed) notes or
// notebooks and are decrypted.
function liveNoteIds(raw: unknown): string[] {
	if (!Array.isArray(raw)) return [];
	return Array.from(new Set(raw.filter((id: unknown) => { const n = typeof id === 'string' ? notes.get(id) : undefined; return !!n && !n.encryption_applied; }))) as string[];
}
function liveFolderIds(raw: unknown): string[] {
	if (!Array.isArray(raw)) return [];
	return Array.from(new Set(raw.filter((id: unknown) => { const f = typeof id === 'string' ? folders.get(id) : undefined; return !!f && !f.encryption_applied; }))) as string[];
}

// The same without the notes the user can't change.
const writableNoteIds = (raw: unknown) => liveNoteIds(raw).filter(id => !isReadOnly('note', id));
const writableFolder = (id: unknown): id is string => typeof id === 'string' && folders.has(id) && !isReadOnly('folder', id);

// Ticks or unticks to-dos, as the checkbox and Space do in Joplin's note list.
// Each item says what it becomes, so a second click on its way changes nothing.
async function tickTodos(raw: unknown) {
	const wanted = new Map<string, boolean>();
	if (Array.isArray(raw)) for (const i of raw) if (i && typeof i.id === 'string') wanted.set(i.id, !!i.done);
	const ids = writableNoteIds(Array.from(wanted.keys()));
	let error: unknown = null;
	try {
		await exclusive(async () => {
			for (const id of ids) {
				const note = notes.get(id);
				const done = wanted.get(id);
				if (!note || !note.is_todo || !!note.todo_completed === done) continue;
				const time = done ? Date.now() : 0;
				try {
					await joplin.data.put(['notes', id], null, { todo_completed: time });
					note.todo_completed = time;
				} catch (e) {
					console.warn('tree-panel: could not tick a to-do', e);
					error = e;
				}
			}
		});
	} finally {
		// The panel showed it ticked already: send it either way (see renameItem).
		wanted.forEach((_done, id) => resendItem('note', id));
		await pushTree();
	}
	if (error) await toast(tr('error.tickFailed', { error: errorText(error) }), ToastType.Error);
}

// Joplin's "Convert to Markdown" (HTML notes only; it skips the others). The
// command is older, but takes a list only from this version on.
const CONVERT_VERSION = '3.5.10';
const MARKUP_HTML = 2;
async function convertNotes(raw: unknown) {
	const ids = writableNoteIds(raw).filter(id => notes.get(id)?.markup_language === MARKUP_HTML);
	if (ids.length && versionAtLeast(joplinVersion, CONVERT_VERSION)) await runCommand('convertNoteToMarkdown', ids);
}

// Formats offered by Export, with Joplin's names for them. They are fixed:
// plugins can't list Joplin's export modules. Notes are exported with the
// exportNotes command, which always writes to a folder, so the JEX format
// (a single file) is offered for notebooks only. PDF uses exportPdf, which
// asks for the file itself.
const NOTE_EXPORT_FORMATS = ['pdf', 'md', 'md_frontmatter', 'html', 'raw'];
const FOLDER_EXPORT_FORMATS = ['md', 'md_frontmatter', 'html', 'raw', 'jex'];

async function pickExportFolder(): Promise<string> {
	const picked = await joplin.views.dialogs.showOpenDialog({
		title: tr('export.pickTitle'),
		buttonLabel: tr('export.pickButton'),
		properties: ['openDirectory', 'createDirectory'],
	} as any);
	return Array.isArray(picked) && typeof picked[0] === 'string' ? picked[0] : '';
}

// A JEX file in `dir` named after `title`, with " (2)", " (3)"... added
// when the name is taken, so no file is ever overwritten.
async function jexPath(dir: string, title: string): Promise<string> {
	const fs = joplin.require('fs-extra');
	const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
	const base = (title || tr('export.fileName')).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 100) || tr('export.fileName');
	const root = dir.endsWith(sep) ? dir : dir + sep;
	for (let i = 1; ; i++) {
		const file = `${root}${base}${i === 1 ? '' : ` (${i})`}.jex`;
		if (!await fs.pathExists(file)) return file;
	}
}

async function exportNotes(rawIds: unknown, format: unknown) {
	const ids = liveNoteIds(rawIds);
	if (!ids.length || typeof format !== 'string' || !NOTE_EXPORT_FORMATS.includes(format)) return;
	if (format === 'pdf') { await runCommand('exportPdf', ids); return; }
	const dir = await pickExportFolder();
	if (!dir) return;
	if (await runCommand('exportNotes', ids, format, dir)) await toast(tr('export.notesDone', { n: ids.length, path: dir }), ToastType.Success);
}

async function exportFolders(rawIds: unknown, format: unknown) {
	const ids = liveFolderIds(rawIds);
	if (!ids.length || typeof format !== 'string' || !FOLDER_EXPORT_FORMATS.includes(format)) return;
	const dir = await pickExportFolder();
	if (!dir) return;
	// exportFolders needs a file path for JEX and a folder for the others.
	const target = format === 'jex' ? await jexPath(dir, ids.length === 1 ? folders.get(ids[0])?.title || '' : '') : dir;
	if (await runCommand('exportFolders', ids, format, target)) await toast(tr('export.notebooksDone', { n: ids.length, path: target }), ToastType.Success);
}

// ---- sharing --------------------------------------------------------------------
//
// Share notebook, Leave notebook, Publish notebook and Publish note run
// Joplin's own commands and dialogs. Which of them an item gets is decided in
// sharing.ts, from Joplin's settings (its share state is one of them,
// `sync.shareCache`) and each notebook's share_id.

let sharing: Sharing | null = null;
let joplinVersion = '';

// Reads the sharing state. Returns true if it changed. Called with every tree
// push and by the poll: plugins aren't told when Joplin's settings change.
// One setting at a time: globalValues() came with Joplin 3.3.4.
async function loadSharing(): Promise<boolean> {
	const get = (key: string) => joplin.settings.globalValue(key);
	let fresh: Sharing | null = null;
	try {
		if (!joplinVersion) joplinVersion = String((await joplin.versionInfo()).version || '');
		const target = await get('sync.target');
		if (canTargetShare(target)) {
			const [userId, shareCache, accountType] = await Promise.all([get('sync.userId'), get('sync.shareCache'), get('sync.10.accountType')]);
			fresh = readSharing({ target, userId, accountType, shareCache, version: joplinVersion });
		}
	} catch (e) {
		console.warn('tree-panel: could not read the sharing state', e);
		return false; // keep the current one
	}
	if (JSON.stringify(fresh) === JSON.stringify(sharing)) return false;
	sharing = fresh;
	return true;
}

// All notebooks: one inside a published notebook has nothing of its own to tell.
const currentSharing = () => sharingView(sharing, Array.from(folders.values(), f => ({
	id: f.id, parent_id: f.parent_id || '', share_id: '', is_shared: 0, ...folderShares.get(f.id),
})));

// Whether an item is in a notebook someone shared with the user to read only.
// Joplin refuses to change those. A note follows its notebook, as its own
// share_id does (Folder.updateNoteShareIds).
function isReadOnly(kind: string, id: string): boolean {
	if (!sharing || !sharing.readOnlyShares.length) return false;
	const share = folderShares.get(kind === 'folder' ? id : notes.get(id)?.parent_id || '');
	return !!share && sharing.readOnlyShares.includes(share.share_id);
}

async function publishNotes(rawIds: unknown) {
	const ids = liveNoteIds(rawIds);
	if (ids.length && currentSharing()) await runCommand('showShareNoteDialog', ids);
}

async function shareNotebook(rawId: unknown) {
	const [id] = liveFolderIds([rawId]);
	const view = currentSharing();
	if (id && view && view.share && !view.blocked.includes(id)) await runCommand('showShareFolderDialog', id);
}

async function publishNotebook(rawId: unknown) {
	const [id] = liveFolderIds([rawId]);
	const view = currentSharing();
	if (id && view && view.publish && !view.blocked.includes(id)) await runCommand('showPublishFolderDialog', id);
}

// Joplin asks first, checks with the server that the share is someone else's,
// and shows its own error. The notebook and everything in it is then deleted
// here for good (not to the Trash), so their favorites and records go too.
async function leaveNotebook(rawId: unknown) {
	const [id] = liveFolderIds([rawId]);
	const view = currentSharing();
	if (!id || !view || !view.leave.includes(id)) return;
	const inside = new Set(folderAndDescendants(id));
	const noteIds = Array.from(notes.values()).filter(n => inside.has(n.parent_id)).map(n => n.id);
	if (!await runCommand('leaveSharedFolder', id)) return;
	await exclusive(async () => {
		// The command also returns when the user cancelled or it failed.
		if (await loadFolders()) foldersUnapplied = true; // for the next poll, if this stops here
		if (folders.has(id)) return;
		await loadAll();
		inside.forEach(f => { favoritesToRemove.add(f); notebooksToForget.add(f); });
		noteIds.forEach(n => favoritesToRemove.add(n));
		await cleanStores();
	});
	await pushTree();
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
	await exclusive(async () => {
		const before = Array.from(trashFolders.keys());
		await loadAll();
		// Notebooks deleted for good here: their records go too.
		for (const id of before) if (!folders.has(id) && !trashFolders.has(id)) notebooksToForget.add(id);
		await forgetDeletedNotebooks();
	});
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
		await toast(tr('error.restoreFailed', { error: errorText(e) }), ToastType.Error);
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
		let question: string;
		if (folderItems.length === 1 && !noteItems.length) {
			question = tr('dialog.deleteForeverNotebook', { title: trashFolders.get(folderItems[0].id)?.title || tr('common.untitled') });
		} else {
			const what: string[] = [];
			if (noteItems.length) what.push(tr('count.notesObject', { n: noteItems.length }));
			what.push(tr('count.notebooks', { n: folderItems.length }));
			question = tr('dialog.deleteForeverItems', { n: folderItems.length, items: and(what) });
		}
		const answer = await joplin.views.dialogs.showMessageBox(question);
		if (answer !== 0) return;
		// Like Joplin's Empty trash: the notes first, then the notebooks.
		// DELETE folders/:id deletes only the live notes inside (Folder.noteIds
		// leaves trashed ones out), so the trashed notes of a listed notebook,
		// at any depth, are deleted one by one here, or they would stay in the
		// Trash without a notebook.
		const inside = new Set<string>();
		for (const { id } of folderItems) {
			inside.add(id);
			for (let grew = true; grew;) {
				grew = false;
				for (const f of trashFolders.values()) if (!inside.has(f.id) && inside.has(f.parent_id)) { inside.add(f.id); grew = true; }
			}
		}
		const noteIds = new Set(noteItems.map(i => i.id));
		for (const n of trashNotes.values()) if (inside.has(n.parent_id)) noteIds.add(n.id);
		const targets: ItemRef[] = [...Array.from(noteIds, id => ({ kind: 'note' as const, id })), ...folderItems];
		let failed = 0;
		for (const { kind, id } of targets) {
			try {
				await joplin.data.delete([kind === 'folder' ? 'folders' : 'notes', id], { permanent: '1' });
			} catch (e) {
				console.warn('tree-panel: permanent delete failed', e);
				failed++;
			}
		}
		if (failed) await toast(tr('error.deleteForever', { n: failed }), ToastType.Error);
	} catch (e) {
		console.warn('tree-panel: permanent delete failed', e);
		await toast(tr('error.deleteForeverFailed', { error: errorText(e) }), ToastType.Error);
	} finally {
		await reloadAfterTrash();
	}
}

async function emptyTrash() {
	try {
		await joplin.commands.execute('emptyTrash'); // asks itself
	} catch (e) {
		console.warn('tree-panel: empty trash failed', e);
		await toast(tr('error.emptyTrashFailed', { error: errorText(e) }), ToastType.Error);
	} finally {
		await reloadAfterTrash();
	}
}

// Notes with a change event that is not applied yet, with the number of failed
// attempts to fetch each. The events cursor only moves forward, so without
// this a poll that fails halfway would lose the changes it had already read.
const pendingNotes = new Map<string, number>();
// Pending notes with a change made on this device (not by synchronisation).
const localNotes = new Set<string>();
const FETCH_ATTEMPTS = 3;

// Applies changes reported by the events API. Returns true if the tree changed.
// Call through exclusive().
async function applyEvents(): Promise<boolean> {
	let changed = false;

	// Folders: not covered by the events API, see loadFolders() and pollFolders().
	// foldersUnapplied: a poll that saw a change failed before pushing it;
	// loadFolders() already took the new signature, so it would not say again.
	const foldersChanged = (await pollFolders()) || foldersUnapplied;
	foldersUnapplied = foldersChanged; // cleared by the poll once pushed
	if (foldersChanged) changed = true;
	// A notebook trashed or removed elsewhere (or by synchronisation) can leave cached
	// notes whose parent is gone; the tree would show them at the top level.
	// Reload the notes rather than rely on note events for that. The same
	// when a notebook became or stopped being part of `.Tree Panel` (seen
	// here or by an earlier loadFolders()).
	if (notesNeedReload || (foldersChanged && Array.from(notes.values()).some(n => !folders.has(n.parent_id)))) {
		await loadAll(); // reads the stores too
		await cleanStores();
		return true;
	}

	if (eventCursor === undefined) {
		const r = await joplin.data.get(['events'], {});
		eventCursor = r.cursor;
		return changed;
	}

	let local = false;
	for (;;) {
		const r: any = await joplin.data.get(['events'], { cursor: eventCursor, fields: EVENT_FIELDS });
		for (const e of r.items) {
			if (e.item_type !== 1) continue;
			// May come with notebook changes the light check can't see.
			if (e.type === 3 || e.source === ITEM_CHANGE_SOURCE_SYNC) requestFolderCheck();
			if (!pendingNotes.has(e.item_id)) pendingNotes.set(e.item_id, 0);
			if (isLocalEvent(e)) { local = true; localNotes.add(e.item_id); }
		}
		eventCursor = r.cursor;
		if (!r.has_more) break;
	}
	if (local) markPending();
	if (Array.from(pendingNotes.keys()).some(id => !serviceNotes.has(id))) searchesChanged();
	if (!pendingNotes.size) {
		if (await refreshStores()) changed = true;
		if (await cleanStores()) changed = true;
		return changed;
	}

	const s = await readSettings(['sortMode', 'folderSortMode', 'showRecent', 'recentCount']);
	const sortField = sortFrom(s).field;
	// Modified times decide an order the tree shows: Recent, or notebooks by
	// "Recently active".
	const watchUpdated = recentCountFrom(s) !== 0 || sortFrom(s).folders === 'active-desc';

	// Many changes (a synchronisation): reading all notes, 100 per request, is
	// cheaper than one request for each changed one.
	if (pendingNotes.size > Math.max(50, notes.size / 100)) {
		const before = new Set(notes.keys());
		await loadAll();
		// Notes deleted on this device lose their favorites.
		for (const id of Array.from(localNotes)) if (before.has(id) && !notes.has(id)) favoritesToRemove.add(id);
		localNotes.clear();
		pendingNotes.clear();
		await cleanStores();
		return true;
	}

	for (const id of Array.from(pendingNotes.keys())) {
		let got: { note: Note; trashed: boolean } | null; // null: deleted for good, or conflict
		try {
			got = await fetchNoteState(id);
		} catch (e) {
			// The request failed: the note is as it was. Try again on the next
			// poll, and give up (take it as gone) only after a few attempts.
			const attempts = (pendingNotes.get(id) || 0) + 1;
			if (attempts < FETCH_ATTEMPTS) {
				pendingNotes.set(id, attempts);
				console.warn('tree-panel: could not load a changed note, will retry', e);
				continue;
			}
			// Still failing: never take it as deleted (that would also drop its
			// favorite on every device). The cache keeps it as it was, and the
			// next poll reloads every note.
			console.warn('tree-panel: could not load a changed note, reloading all', e);
			pendingNotes.delete(id);
			localNotes.delete(id);
			notesNeedReload = true;
			continue;
		}
		// A note in a notebook not loaded yet (new, or just synchronised) may
		// belong to `.Tree Panel`: load the notebooks, then look again.
		if (got && !got.trashed && !folders.has(got.note.parent_id) && !hiddenFolders.has(got.note.parent_id)) {
			try {
				await loadFolders();
				if (hiddenFolders.has(got.note.parent_id)) got = await fetchNoteState(id);
			} catch (_e) { /* shown where it is; the next poll fixes it */ }
		}
		pendingNotes.delete(id);
		const wasLocal = localNotes.delete(id);
		const fresh = got && !got.trashed ? got.note : null;
		const old = notes.get(id);
		// Trashed or deleted on this device: its favorite goes too.
		if (!fresh && old && wasLocal) favoritesToRemove.add(id);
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
			if (!old || (!sameNote(old, fresh, sortField, watchUpdated) && !staysInPlace(old, fresh, sortField, watchUpdated))) changed = true;
			notes.set(id, fresh);
		}
	}
	if (await refreshStores()) changed = true;
	if (await cleanStores()) changed = true;
	return changed;
}

// ---- replacing Joplin's sidebar and note list ----

const LAYOUT_WAIT_MS = 3000;
const LAYOUT_POLL_MS = 100;

// Joplin's main window layout as it saves it, or null if it can't be read.
async function readLayout(): Promise<LayoutItem | null> {
	try {
		return (await joplin.settings.globalValue('ui.layout')) || null;
	} catch (_e) {
		return null;
	}
}

// Joplin saves the layout shortly after each change: waits until it passes the
// test. Returns null if it doesn't in time.
async function waitForLayout(test: (layout: LayoutItem | null) => boolean): Promise<LayoutItem | null> {
	const end = Date.now() + LAYOUT_WAIT_MS;
	for (;;) {
		const layout = await readLayout();
		if (test(layout)) return layout;
		if (Date.now() >= end) return null;
		await sleep(LAYOUT_POLL_MS);
	}
}

// Shows or hides Joplin's sidebar and note list. Joplin only has toggles, so a
// column is left alone when it can't be told whether it is shown.
async function setColumnsVisible(visible: boolean) {
	const commands: Record<string, string> = { sideBar: 'toggleSideBar', noteList: 'toggleNoteList' };
	const layout = await readLayout();
	for (const key of REPLACED_COLUMNS) {
		const item = findItem(layout, key);
		if (item && (item.visible !== false) !== visible) await runCommand(commands[key]);
	}
}

// Changes one property of a layout item. The plugin API has no call for this:
// it uses the store behind `joplin.views.panels`, which is private to Joplin
// and may go away, so callers must check the result. Joplin validates the new
// layout itself with this action (its MAIN_LAYOUT_SET does not).
async function setLayoutProp(itemKey: string, propName: string, propValue: unknown) {
	await (joplin.views.panels as any).store.dispatch({ type: 'MAIN_LAYOUT_SET_ITEM_PROP', itemKey, propName, propValue });
}

// Joplin gives a new panel 250 px, too narrow for the toolbar: it would start
// on two lines. Only for the first start; after that the width is the user's.
async function fitToolbar() {
	try {
		const layout = await waitForLayout(l => !!findItem(l, panel));
		if (!toolbarWraps(layout, panel)) return;
		await setLayoutProp(panel, 'width', TOOLBAR_WIDTH);
		// Saved before anything else reads the layout: putTreeFirst() keeps the width it finds.
		await waitForLayout(l => !toolbarWraps(l, panel));
	} catch (error) {
		console.warn('tree-panel: could not widen the panel', error);
	}
}

// Makes the tree the first column and hides the sidebar and the note list, in
// one step. False means "not done, let the user do it".
async function putTreeFirst(): Promise<boolean> {
	try {
		const layout = await waitForLayout(l => !!findItem(l, panel));
		if (isTreeFirst(layout, panel)) return true;
		const children = treeFirstChildren(layout, panel);
		if (!layout || !children) return false;
		await setLayoutProp(layout.key, 'children', children);
		return !!(await waitForLayout(l => isTreeFirst(l, panel)));
	} catch (error) {
		console.warn('tree-panel: could not change the layout', error);
		return false;
	}
}

// The tree shows notebooks and notes together, so it replaces both Joplin's
// sidebar and its note list, which gives that width back to the editor.
// If the tree can't be moved from here, the user moves it once in Joplin's
// layout editor (arrow buttons, no dragging); Joplin remembers the position.
async function replaceSidebar() {
	await joplin.views.panels.show(panel, true);
	if (await putTreeFirst()) return;

	const answer = await joplin.views.dialogs.showMessageBox(tr('dialog.layoutManual'));
	if (answer !== 0) return;
	await setColumnsVisible(false);
	await runCommand('toggleLayoutMoveMode', true);
}

// ---- items in Joplin's View menu ---------------------------------------------------
//
//   Toggle Tree Panel
//   Hide sidebar and note list   (Show ... while both are hidden)
//
// A menu item's text is its command's and can't be changed, but the item can be
// given another command: Joplin then draws the menu again. Like setLayoutProp()
// that goes through Joplin's store; if it is closed one day, one item that is
// right either way is used.
const COLUMNS_ITEM = 'treePanelColumnsMenu';
let columnsCommand = ''; // the command the item has now; '' when it can't be changed

async function setMenuCommand(itemId: string, commandName: string) {
	const [, pluginId] = /^plugin-view-(.+)-treePanel$/.exec(panel) || [];
	if (!pluginId) throw new Error(`unknown panel id: ${panel}`);
	await (joplin.views.panels as any).store.dispatch({ type: 'PLUGIN_VIEW_PROP_SET', pluginId, id: `plugin-view-${pluginId}-${itemId}`, name: 'commandName', value: commandName });
}

const columnsCommandFor = (layout: LayoutItem | null) => (columnsShown(layout) ? 'treePanel.replaceSidebar' : 'treePanel.restoreSidebar');

async function createMenu() {
	const { menuItems } = joplin.views;
	await menuItems.create('treePanelToggleMenu', 'treePanel.toggle', MenuItemLocation.View, { accelerator: 'CmdOrCtrl+Shift+E' });
	try {
		await setMenuCommand('treePanelToggleMenu', 'treePanel.toggle'); // changes nothing: does it work?
		columnsCommand = columnsCommandFor(await readLayout());
	} catch (e) {
		console.warn('tree-panel: menu items can\'t follow the layout', e);
	}
	await menuItems.create(COLUMNS_ITEM, columnsCommand || 'treePanel.toggleColumns', MenuItemLocation.View);
}

// Called by the poll too: F10, F11 and Joplin's own menu change the columns as well.
async function updateMenu() {
	if (!columnsCommand) return;
	const command = columnsCommandFor(await readLayout());
	if (command === columnsCommand) return;
	await setMenuCommand(COLUMNS_ITEM, command);
	columnsCommand = command;
}

async function hideColumns() {
	await replaceSidebar();
	await updateMenu();
}

async function showColumns() {
	await setColumnsVisible(true);
	await waitForLayout(columnsShown);
	await updateMenu();
}

// The question on the first start. Not awaited by onStart: Joplin counts the
// plugin as started only when onStart has returned, and a failure in here must
// not stop the plugin.
async function offerSetup() {
	try {
		if (await joplin.settings.value('setupDone')) return;
		await joplin.settings.setValue('setupDone', true);
		await fitToolbar(); // whatever the answer below
		const answer = await joplin.views.dialogs.showMessageBox(tr('dialog.setup', { replace: tr('command.replace'), restore: tr('command.restore') }));
		if (answer === 0) await replaceSidebar();
	} catch (e) {
		console.warn('tree-panel: setup failed', e);
	}
}

// ---- first open state, and the reset ----------------------------------------------

// These sections start open once; after that they keep whatever the user chose.
// (An empty Searches section says how to save a search.)
const OPEN_ONCE: [string, string][] = [['recentOpened', RECENT_ID], ['favoritesOpened', FAVORITES_ID], ['searchesOpened', SEARCHES_ID]];
async function openSectionsOnce() {
	const opened = await readSettings(OPEN_ONCE.map(([flag]) => flag));
	const now = OPEN_ONCE.filter(([flag]) => !opened[flag]);
	if (!now.length) return;
	expanded = Array.from(new Set([...expanded, ...now.map(([, id]) => id)]));
	await joplin.settings.setValue('expandedFolders', JSON.stringify(expanded));
	for (const [flag] of now) await joplin.settings.setValue(flag, true);
}

// Every setting's default, hidden ones included: filled where they are registered.
const settingDefaults = new Map<string, unknown>();
// Not touched by a reset: the column layout is not reset either, so there is no
// reason to ask about it again, and when Joplin last synchronised is a fact.
const KEPT_ON_RESET = ['setupDone', 'syncState'];

// Deletes every `.Tree Panel` for good, one already in the Trash too: a reset
// leaves nothing of the plugin behind. Only the plugin's own notes are
// destroyed: a note someone else put in there goes to the Trash. Throws when
// something can't be deleted. Call through exclusive().
const OWN_TITLES = [MAPPING_TITLE, NOTEBOOKS_TITLE, SEARCHES_TITLE, README_TITLE];
async function deleteServiceData() {
	await loadFolders(); // one may just have arrived by synchronisation
	// The cache knows the conflict copies (a new store note would take their
	// content over again); reading the notebooks again finds what is newer.
	const found = new Map<string, ServiceNote>(serviceNotes);
	for (const id of Array.from(hiddenFolders)) {
		for (const n of await fetchAll(['folders', id, 'notes'], ['id', 'title', 'parent_id', 'created_time', 'encryption_applied', 'is_conflict', 'deleted_time'], { include_deleted: '1' })) found.set(n.id, pickService(n));
	}
	for (const n of Array.from(found.values())) {
		const own = serviceFolderIds.includes(n.parent_id) && !n.encryption_applied && OWN_TITLES.includes(n.title);
		if (own) await joplin.data.delete(['notes', n.id], { permanent: '1' });
		else if (!n.deleted_time) await joplin.data.delete(['notes', n.id]);
		serviceNotes.delete(n.id);
	}
	// Takes the notebooks inside along.
	for (const id of serviceFolderIds) await joplin.data.delete(['folders', id], { permanent: '1' });
	await loadFolders();
	serviceDirty = true;
	await refreshStores();
	favoritesToRemove.clear();
	notebooksToForget.clear();
	storeCreatedAt.clear(); // a feature turned on again gets its note at once
}

// Setting `resetPlugin`: back to how Tree Panel was when it was installed. The
// data goes first: if that fails, the settings stay as they are. Both in one
// turn of the queue, or the poll could make a new `.Tree Panel` in between
// (ensureStores). Returns false when cancelled or failed.
async function resetPlugin(): Promise<boolean> {
	if (await joplin.views.dialogs.showMessageBox(tr('dialog.reset')) !== 0) return false;
	try {
		await abandonNewTag();
		await exclusive(async () => {
			await deleteServiceData();
			for (const [key, value] of Array.from(settingDefaults)) {
				if (!KEPT_ON_RESET.includes(key)) await joplin.settings.setValue(key, value);
			}
			expanded = [];
			await openSectionsOnce();
			history.load([], 0);
			tagsLoaded = false;
			resets++;
		});
	} catch (e) {
		console.warn('tree-panel: reset failed', e);
		await toast(tr('error.resetFailed', { error: errorText(e) }), ToastType.Error);
		await pushTree();
		return false;
	}
	scheduleRecord(); // the open note starts the new history
	await pushTree();
	await toast(tr('reset.done'));
	return true;
}

joplin.plugins.register({
	onStart: async function() {
		// Not awaited: it takes the longest, and needs none of what follows.
		loadOnce().catch(e => console.warn('tree-panel: could not load the notes, will retry', e));
		await readLanguage(); // first: the settings below are registered in it
		await joplin.settings.registerSection('treePanel', { label: 'Tree Panel', iconName: 'fas fa-sitemap' });
		const settingItems: Record<string, SettingItem> = {
			// Joplin lists a section's settings in this order and has no headings inside
			// a section: keep each group together.
			// Look
			theme: {
				section: 'treePanel',
				value: 'treePanel',
				type: SettingItemType.String,
				isEnum: true,
				public: true,
				label: tr('settings.theme'),
				description: tr('settings.themeHelp'),
				options: {
					treePanel: 'Tree Panel',
					light: tr('settings.themeLight'),
					dark: tr('settings.themeDark'),
					oledDark: tr('settings.themeOledDark'),
					solarizedLight: tr('settings.themeSolarizedLight'),
					solarizedDark: tr('settings.themeSolarizedDark'),
					dracula: 'Dracula',
					nord: 'Nord',
					aritimDark: tr('settings.themeAritimDark'),
				},
			},
			textColor: {
				section: 'treePanel',
				value: '',
				type: SettingItemType.String,
				public: true,
				label: tr('settings.textColor'),
				description: tr('settings.textColorHelp'),
			},
			backgroundColor: {
				section: 'treePanel',
				value: '',
				type: SettingItemType.String,
				public: true,
				label: tr('settings.backgroundColor'),
				description: tr('settings.backgroundColorHelp'),
			},
			fontFamily: {
				section: 'treePanel',
				value: '',
				type: SettingItemType.String,
				isEnum: true,
				public: true,
				label: tr('settings.font'),
				description: tr('settings.fontHelp'),
				options: {
					'': tr('settings.fontDefault'),
					system: tr('settings.fontSystem'),
					sans: tr('settings.fontSans'),
					serif: tr('settings.fontSerif'),
					mono: tr('settings.fontMono'),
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
				label: tr('settings.customFont'),
				description: tr('settings.customFontHelp'),
			},
			fontSize: {
				section: 'treePanel',
				value: 13,
				type: SettingItemType.Int,
				public: true,
				label: tr('settings.fontSize'),
				description: tr('settings.fontSizeHelp'),
				minimum: 9,
				maximum: 28,
				step: 1,
			},
			// Notebooks and notes in the tree
			showNotebookIcons: {
				section: 'treePanel',
				value: true,
				type: SettingItemType.Bool,
				public: true,
				label: tr('settings.icons'),
				description: tr('settings.iconsHelp'),
			},
			showNoteCounts: {
				section: 'treePanel',
				value: false,
				type: SettingItemType.Bool,
				public: true,
				label: tr('settings.counts'),
				description: tr('settings.countsHelp'),
			},
			showCompletedTodos: {
				section: 'treePanel',
				value: true,
				type: SettingItemType.Bool,
				public: true,
				label: tr('todos.showCompleted'),
				description: tr('settings.showCompletedHelp'),
			},
			uncompletedTodosOnTop: {
				section: 'treePanel',
				value: true,
				type: SettingItemType.Bool,
				public: true,
				label: tr('todos.onTop'),
				description: tr('settings.onTopHelp'),
			},
			// Sections of the tree, from top to bottom
			showFavorites: {
				section: 'treePanel',
				value: false,
				type: SettingItemType.Bool,
				public: true,
				label: tr('settings.favorites'),
				description: tr('settings.favoritesHelp'),
			},
			showRecent: {
				section: 'treePanel',
				value: true,
				type: SettingItemType.Bool,
				public: true,
				label: tr('settings.recent'),
				description: tr('settings.recentHelp'),
			},
			recentCount: {
				section: 'treePanel',
				value: 25,
				type: SettingItemType.Int,
				isEnum: true,
				public: true,
				label: tr('settings.recentCount'),
				description: tr('settings.recentCountHelp'),
				options: { 10: '10', 25: '25', 50: '50', 100: '100', [-1]: tr('settings.recentCountAll') },
			},
			showSearches: {
				section: 'treePanel',
				value: false,
				type: SettingItemType.Bool,
				public: true,
				label: tr('settings.searches'),
				description: tr('settings.searchesHelp'),
			},
			showArchive: {
				section: 'treePanel',
				value: false,
				type: SettingItemType.Bool,
				public: true,
				label: tr('settings.archive'),
				description: tr('settings.archiveHelp'),
			},
			showTrash: {
				section: 'treePanel',
				value: true,
				type: SettingItemType.Bool,
				public: true,
				label: tr('settings.trash'),
				description: tr('settings.trashHelp'),
			},
			// Toolbar and boxes above the tree
			showTags: {
				section: 'treePanel',
				value: true,
				type: SettingItemType.Bool,
				public: true,
				label: tr('settings.tags'),
				description: tr('settings.tagsHelp'),
			},
			showSyncButton: {
				section: 'treePanel',
				value: true,
				type: SettingItemType.Bool,
				public: true,
				label: tr('settings.syncButton'),
				description: tr('settings.syncButtonHelp'),
			},
			showFilter: {
				section: 'treePanel',
				value: true,
				type: SettingItemType.Bool,
				public: true,
				label: tr('settings.filter'),
				description: tr('settings.filterHelp'),
			},
			searchScope: {
				section: 'treePanel',
				value: 'all',
				type: SettingItemType.String,
				isEnum: true,
				public: true,
				label: tr('settings.searchScope'),
				description: tr('settings.searchScopeHelp'),
				options: {
					all: tr('settings.searchScopeAll'),
					filter: tr('settings.searchScopeFilter'),
				},
			},
			// Under "Show Advanced Settings". Plugins can't have a button in the options
			// (Joplin gives theirs no click), so it is a check box that never stays ticked.
			resetPlugin: {
				section: 'treePanel',
				value: false,
				type: SettingItemType.Bool,
				public: true,
				advanced: true,
				label: tr('settings.reset'),
				description: tr('settings.resetHelp'),
			},
			// Hidden: what the plugin remembers
			syncState: {
				value: '{}',
				type: SettingItemType.String,
				public: false,
				label: 'Synchronisation button state',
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
			folderSortMode: {
				value: 'name-asc',
				type: SettingItemType.String,
				public: false,
				label: 'Notebook sort order',
			},
			viewMode: {
				value: 'notebooks',
				type: SettingItemType.String,
				public: false,
				label: 'Panel view (notebooks or tags)',
			},
			showEmptyTags: {
				value: true,
				type: SettingItemType.Bool,
				public: false,
				label: 'Show empty tags',
			},
			expandedFolders: {
				value: '[]',
				type: SettingItemType.String,
				public: false,
				label: 'Expanded folders',
			},
			recentOpened: {
				value: false,
				type: SettingItemType.Bool,
				public: false,
				label: 'Recent node opened once',
			},
			favoritesOpened: {
				value: false,
				type: SettingItemType.Bool,
				public: false,
				label: 'Favorites node opened once',
			},
			searchesOpened: {
				value: false,
				type: SettingItemType.Bool,
				public: false,
				label: 'Searches node opened once',
			},
		};
		await joplin.settings.registerSettings(settingItems);
		for (const key of Object.keys(settingItems)) settingDefaults.set(key, settingItems[key].value);
		// In one call: each one waits its turn in Joplin's main process, which is busy now.
		const saved = await readSettings(['resetPlugin', 'expandedFolders', 'theme', 'sortMode', 'syncState', 'history']);
		// Left ticked when Joplin was closed before the question: never reset at startup.
		if (saved.resetPlugin) await joplin.settings.setValue('resetPlugin', false);
		try {
			const ids = JSON.parse(saved.expandedFolders);
			expanded = Array.isArray(ids) ? ids.filter((id: unknown) => typeof id === 'string') : [];
		} catch (_e) { expanded = []; }
		await openSectionsOnce();

		if (['joplin', 'sidebar'].includes(saved.theme)) await joplin.settings.setValue('theme', 'treePanel');
		if (saved.sortMode === 'joplin') await joplin.settings.setValue('sortMode', 'name-asc');

		try {
			const st = JSON.parse(saved.syncState);
			sync.last = Number(st.last) || 0;
			sync.error = !!st.error;
			sync.pending = !!st.pending;
		} catch (_e) { /* unknown until the next synchronisation */ }

		try {
			const h = JSON.parse(saved.history);
			history.load(h.ids, h.index);
		} catch (_e) { /* start with empty history */ }

		panel = await joplin.views.panels.create('treePanel');
		// Before the page and its scripts: Joplin drops a message nobody handles
		// yet, and the panel would ask for the tree again only 2 s later.
		await joplin.views.panels.onMessage(panel, async (msg: any) => {
			switch (msg.name) {
			case 'getTree': {
				// The whole tree: on load, or because the panel lost a push. The cache
				// is current once the first load is done.
				await loadOnce();
				const input = await snapshotInput();
				// A (re)loaded panel has no icons yet: send all of them. Only now,
				// after the await: a push made meanwhile would take them, and the
				// panel drops pushes older than this reply.
				unsentIcons = new Set(icons.keys());
				const data = snapshot(input, true);
				sentRest = restKey(data);
				data.version = ++treeVersion;
				syncSent = JSON.stringify(data.sync);
				return { ...data, strings: panelStrings() }; // the page's own may be from before a language change
			}
			case 'synchronize':
				// Joplin's own command, as its sidebar button. Ignored while a synchronisation runs.
				if (!sync.syncing) await runCommand('synchronize');
				return;
			case 'openNote':
				if (typeof msg.id !== 'string' || !msg.id) return;
				await openNote(msg.id);
				if (msg.focusEditor) {
					// Enter in the tree: go on typing in the note, as from Joplin's note list.
					try { await joplin.commands.execute('focusElementNoteBody'); } catch (e) { console.warn('tree-panel: could not focus the editor', e); }
				}
				return;
			case 'openFolder':
				if (typeof msg.id === 'string' && folders.has(msg.id)) await openFolder(msg.id);
				return;
			case 'newSubFolder':
				// Joplin's own "New notebook" dialog, with the parent preset.
				if (writableFolder(msg.id)) await runCommand('newFolder', msg.id);
				return;
			case 'newNoteIn':
				if (writableFolder(msg.id)) await newNote(msg.id, !!msg.todo);
				return;
			case 'newNote':
				await newNote('', !!msg.todo);
				return;
			case 'newFolder':
				await runCommand('newFolder');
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
				const ids = liveNoteIds(msg.ids);
				if (ids.length && await runCommand('setTags', ids)) {
					// The dialog is still open: watch these notes' tags for a while.
					const until = Date.now() + TAG_WATCH_MS;
					ids.forEach(id => tagWatch.set(id, until));
				}
				return;
			}
			case 'setView': {
				const mode = msg.mode === 'tags' ? 'tags' : 'notebooks';
				await joplin.settings.setValue('viewMode', mode);
				if (mode === 'tags') {
					await loadTagsNow();
				} else {
					tagsLoaded = false;
					await abandonNewTag();
				}
				await pushTree();
				return;
			}
			case 'setShowEmptyTags':
				await joplin.settings.setValue('showEmptyTags', !!msg.value);
				await pushTree();
				return;
			case 'newTag':
				return await createTag();
			case 'leaveNewTag':
				// The panel's selection moved away from the tag New tag made.
				if (await abandonNewTag(typeof msg.keep === 'string' ? msg.keep : '')) await pushTree();
				return;
			case 'renameTag':
				// {id, title}: the name of a new tag, typed in the tree; Joplin checks it.
				if (typeof msg.title === 'string') return await renameTag(msg.id, msg.title);
				// {id}: Rename on a tag is Joplin's own prompt, checks and error box.
				// The poll sees the new title.
				if (typeof msg.id === 'string' && tags.has(msg.id)) await runCommand('renameTag', msg.id);
				return;
			case 'deleteTag':
				return await deleteTag(msg.id);
			case 'noteTags':
				// The panel's own Tags box: every tag (empty ones too) and the notes' tags.
				if (!await joplin.settings.value('showTags')) return null;
				return await noteTagsChoices(liveNoteIds(msg.ids));
			case 'saveNoteTags':
				if (!await joplin.settings.value('showTags')) return false;
				return await saveNoteTags(msg.ids, msg.add, msg.remove);
			case 'duplicateNotes': {
				const ids = writableNoteIds(msg.ids);
				if (ids.length) await runCommand('duplicateNote', ids);
				return;
			}
			case 'toggleNoteType': {
				const ids = writableNoteIds(msg.ids);
				if (ids.length) await runCommand('toggleNoteType', ids);
				return;
			}
			case 'openInNewWindow':
				if (liveNoteIds([msg.id]).length) await runCommand('openNoteInNewWindow', msg.id);
				return;
			case 'externalEdit': {
				// Starts external editing, or stops it if the note is already open there.
				const ids = writableNoteIds([msg.id]);
				if (ids.length) await runCommand('toggleExternalEditing', ids[0]);
				return;
			}
			case 'exportNotes':
				return await exportNotes(msg.ids, msg.format);
			case 'exportFolders':
				return await exportFolders(msg.ids, msg.format);
			case 'editFolder': {
				// Joplin's own notebook dialog: title, icon, parent.
				const ids = liveFolderIds([msg.id]);
				if (ids.length && writableFolder(ids[0])) await runCommand('openFolderDialog', { folderId: ids[0] });
				return;
			}
			case 'tickTodos':
				return await tickTodos(msg.items);
			case 'convertNotes':
				return await convertNotes(msg.ids);
			case 'publishNotes':
				return await publishNotes(msg.ids);
			case 'shareFolder':
				return await shareNotebook(msg.id);
			case 'publishFolder':
				return await publishNotebook(msg.id);
			case 'leaveFolder':
				return await leaveNotebook(msg.id);
			case 'setTodoOption': {
				const key = msg.key === 'showCompleted' ? 'showCompletedTodos' : msg.key === 'onTop' ? 'uncompletedTodosOnTop' : '';
				if (key) await joplin.settings.setValue(key, !!msg.value); // onChange pushes the tree
				return;
			}
			case 'noteProperties':
				// Joplin's own Note properties dialog (dates, location, author, source URL...).
				if (liveNoteIds([msg.id]).length) await runCommand('showNoteProperties', msg.id);
				return;
			case 'copyText':
				if (typeof msg.text === 'string' && msg.text) await joplin.clipboard.writeText(msg.text);
				return;
			case 'search': {
				const query = String(msg.query || '').trim();
				if (!query) return [];
				try {
					return (await searchIds(query)).ids;
				} catch (e) {
					console.warn('tree-panel: search failed', e);
					return [];
				}
			}
			case 'runSearch':
				return await runSavedSearch(msg.id);
			case 'editSearch':
				return await editSearch(msg.id, msg.query);
			case 'renameSearch':
				if (typeof msg.id !== 'string') return false;
				return await changeSearches(data => renameSearch(data, msg.id, String(msg.alias || '')));
			case 'moveSearch':
				if (typeof msg.id !== 'string') return false;
				return await changeSearches(data => moveSearch(data, msg.id, beforeIdOf(msg.beforeId)));
			case 'deleteSearch':
				return await deleteSearch(msg.id);
			case 'setFontSize':
				await joplin.settings.setValue('fontSize', Math.min(28, Math.max(9, Math.round(Number(msg.value) || 13))));
				return;
			case 'setSort':
				if (!SORT_MODES[msg.mode]) return;
				await joplin.settings.setValue('sortMode', msg.mode);
				await pushTree();
				return;
			case 'setFolderSort':
				if (!FOLDER_SORT_MODES.includes(msg.mode)) return;
				await joplin.settings.setValue('folderSortMode', msg.mode);
				await pushTree();
				return;
			case 'favAdd': {
				const items = toFavorites(msg.items);
				return items.length ? await changeFavorites(list => addFavorites(list, items, beforeIdOf(msg.beforeId))) : false;
			}
			case 'favMove':
				return await changeFavorites(list => moveFavorites(list, favoriteIds(msg.ids), beforeIdOf(msg.beforeId)));
			case 'favRemove':
				return await changeFavorites(list => removeFavorites(list, favoriteIds(msg.ids)));
			case 'archive':
				return await archiveNotebooks(msg.ids, true);
			case 'recover':
				return await archiveNotebooks(msg.ids, false);
			case 'setExpanded':
				expanded = Array.isArray(msg.expanded) ? msg.expanded.filter((id: unknown) => typeof id === 'string') : [];
				await joplin.settings.setValue('expandedFolders', JSON.stringify(expanded));
				return;
			}
		});

		// Sent together (they arrive in this order).
		await Promise.all([
			joplin.views.panels.setHtml(panel, `<div id="app" data-strings="${escapeHtml(JSON.stringify(panelStrings()))}"></div>`),
			...['i18n.js', 'tree.js', 'query.js', 'panel.js', 'panel.css'].map(file => joplin.views.panels.addScript(panel, `./panel/${file}`)),
		]);

		await joplin.commands.register({
			name: 'treePanel.toggle',
			label: tr('command.toggle'),
			iconName: 'fas fa-sitemap',
			execute: async () => {
				const visible = await joplin.views.panels.visible(panel);
				await joplin.views.panels.show(panel, !visible);
			},
		});
		await joplin.commands.register({
			name: 'treePanel.back',
			label: tr('command.back'),
			execute: () => navigate(-1),
		});
		await joplin.commands.register({
			name: 'treePanel.forward',
			label: tr('command.forward'),
			execute: () => navigate(1),
		});
		await joplin.commands.register({
			name: 'treePanel.search',
			label: tr('command.search'),
			iconName: 'fas fa-search',
			execute: async () => {
				await joplin.views.panels.show(panel, true);
				await joplin.views.panels.postMessage(panel, { name: 'focusSearch' });
			},
		});
		await joplin.commands.register({
			name: 'treePanel.replaceSidebar',
			label: tr('command.replace'),
			iconName: 'fas fa-sitemap',
			execute: hideColumns,
		});
		await joplin.commands.register({
			name: 'treePanel.restoreSidebar',
			label: tr('command.restore'),
			iconName: 'fas fa-columns',
			execute: showColumns,
		});
		await joplin.commands.register({
			name: 'treePanel.toggleColumns',
			label: tr('command.toggleColumns'),
			iconName: 'fas fa-columns',
			execute: async () => (columnsShown(await readLayout()) ? hideColumns() : showColumns()),
		});
		await createMenu();

		await joplin.settings.onChange(async (event: { keys: string[] }) => {
			if (!panel) return;
			if (event.keys.includes('resetPlugin') && await joplin.settings.value('resetPlugin')) {
				await joplin.settings.setValue('resetPlugin', false);
				if (await resetPlugin()) return; // the settings it changed come as an event of their own
			}
			if (event.keys.includes('fontSize')) {
				await joplin.views.panels.postMessage(panel, { name: 'fontSize', value: fontSizeFrom(await readSettings(['fontSize'])) });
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
			if (['showFavorites', 'showArchive', 'showSearches'].some(k => event.keys.includes(k))) {
				await exclusive(ensureStores);
				await pushTree();
			}
			if (event.keys.includes('showTags')) {
				if (await joplin.settings.value('showTags')) {
					await loadTagsNow();
				} else {
					tagsLoaded = false; // no tag loading or polling while it is off
					await abandonNewTag();
				}
				await pushTree();
			}
			if (['showTrash', 'showRecent', 'recentCount', 'showCompletedTodos', 'uncompletedTodosOnTop', 'searchScope'].some(k => event.keys.includes(k))) await pushTree();
			if (event.keys.includes('fontFamily') || event.keys.includes('customFontFamily')) {
				await joplin.views.panels.postMessage(panel, { name: 'fontFamily', value: await getFontFamily() });
			}
			if (event.keys.includes('showFilter')) {
				await joplin.views.panels.postMessage(panel, { name: 'showFilter', value: !!(await joplin.settings.value('showFilter')) });
			}
		});

		// Selections can follow each other faster than a new note is fetched:
		// only the latest one is sent, so an older one can't arrive last.
		let selectionSeq = 0;
		await joplin.workspace.onNoteSelectionChange(async (event: { value?: string[] }) => {
			const seq = ++selectionSeq;
			try {
				scheduleRecord();
				const id = event && Array.isArray(event.value) ? event.value[0] || '' : await selectedNoteId();
				protectNewNote(id);
				// Moving to another note leaves a new tag as it is: an unused one goes.
				if (newTag && id && id !== newTag.noteId && await abandonNewTag()) await pushTree();
				await ensureSelectedNoteKnown(id);
				if (seq === selectionSeq) await pushSelected(id);
			} catch (e) {
				console.warn('tree-panel: selection change failed', e);
			}
		});

		await joplin.workspace.onSyncStart(async () => {
			sync.syncing = true;
			sync.startedAt = Date.now();
			await pushSync();
		});
		await joplin.workspace.onSyncComplete(async (event: { withErrors: boolean }) => {
			sync.syncing = false;
			sync.settleUntil = Date.now() + SYNC_SETTLE_MS;
			requestFolderCheck(); // notebooks it pulled keep their own times
			tagsFullReload = true; // tags pulled by it: read every tag's notes again
			searchesChanged();
			sync.error = !!event.withErrors;
			if (!sync.error) {
				sync.pending = false;
				sync.last = Date.now();
				syncedSinceStart = true; // `.Tree Panel` may be created now (ensureStores)
			}
			await saveSyncState();
			await pushSync();
		});

		restoreLastNote(); // runs in the background

		let busy = false;
		const poll = async () => {
			if (busy) return;
			busy = true;
			// Each step on its own: one that fails does not hold up the others.
			const step = async (name: string, run: ()=> Promise<unknown>) => {
				try { await run(); } catch (e) { console.warn(`tree-panel: poll failed (${name})`, e); }
			};
			const pushIfDue = async () => {
				if (!pushDue) return;
				await pushTree();
				pushDue = false;
			};
			try {
				await step('notes', async () => {
					await loadOnce(); // done long ago, unless it failed
					if (await exclusive(applyEvents)) pushDue = true;
					await pushIfDue();
					foldersUnapplied = false;
				});
				await step('tags', async () => { if (await exclusive(pollTags)) pushDue = true; await pushIfDue(); });
				await step('stores', async () => { if (await exclusive(ensureStores)) pushDue = true; await pushIfDue(); });
				await step('searches', pollSearches);
				await step('sharing', async () => { if (await loadSharing()) pushDue = true; await pushIfDue(); });
				await step('language', pollLanguage);
				await step('menu', updateMenu);
				await step('synchronisation', pushSync); // also catches synchronisation being set up or turned off in Joplin
			} finally {
				busy = false;
			}
		};
		setInterval(poll, POLL_MS);
		poll(); // at once too: Tags view gets its tags from it

		offerSetup(); // runs in the background
	},
});
