// What Tree Panel stores per notebook, in the note `.Tree Panel / notebooks.json`
// (pure logic, unit tested): one record per notebook id, one field per subject.
// Today there is one field, `archived` (the Archive node). Fields this version
// doesn't know are kept as they are, so an older plugin never drops what a
// newer one added; `format` goes up only for incompatible changes.
//
// Archive rule: a notebook uses its own `archived` value; without one it
// follows its parent; at the top level it is live. Nothing else is stored (no
// dates, paths or earlier states), and Joplin always decides the parent.

import { withDescendants } from './folders';
import { isObject, noteBody, parseNoteBody } from './notebody';

export interface NotebookRecord { archived?: boolean; [field: string]: unknown; }
export interface NotebooksData { format: number; notebooks: Record<string, NotebookRecord>; [field: string]: unknown; }
export type FolderMap = Map<string, { parent_id: string }>;

const NOTEBOOKS_FORMAT = 1;

const HEADER = 'This note is managed by the Tree Panel plugin: it stores what Tree Panel remembers about your notebooks, such as which ones are archived. Please do not edit or move it.';

// '' is the top level.
const isKey = (id: string) => id === '' || /^[0-9a-zA-Z]{32}$/.test(id);

export const emptyNotebooks = (): NotebooksData => ({ format: NOTEBOOKS_FORMAT, notebooks: {} });

export function notebooksBody(data: NotebooksData): string {
	return noteBody(HEADER, data);
}

// The data in a note body, or null when it can't be read. Callers must never
// write over a body that gives null (it may be newer, or edited).
export function parseNotebooks(body: unknown): NotebooksData | null {
	const data = parseNoteBody(body, NOTEBOOKS_FORMAT);
	if (!data || !isObject(data.notebooks)) return null;
	for (const id of Object.keys(data.notebooks)) {
		const record = data.notebooks[id];
		if (!isKey(id) || !isObject(record)) return null;
		if ('archived' in record && typeof record.archived !== 'boolean') return null;
	}
	return data as unknown as NotebooksData;
}

export function sameNotebooks(a: NotebooksData | null, b: NotebooksData | null): boolean {
	return a === b || (!!a && !!b && JSON.stringify(a) === JSON.stringify(b));
}

// A copy to change: the records are copied too.
function copyOf(data: NotebooksData): NotebooksData {
	const notebooks: Record<string, NotebookRecord> = {};
	for (const id of Object.keys(data.notebooks)) notebooks[id] = { ...data.notebooks[id] };
	return { ...data, notebooks };
}

// Records with no field left are removed, so the note stays small.
function tidy(data: NotebooksData): NotebooksData {
	for (const id of Object.keys(data.notebooks)) if (!Object.keys(data.notebooks[id]).length) delete data.notebooks[id];
	return data;
}

// The `archived` values, for the panel.
export function archivedValues(data: NotebooksData | null): Record<string, boolean> {
	const out: Record<string, boolean> = {};
	if (data) for (const id of Object.keys(data.notebooks)) {
		const { archived } = data.notebooks[id];
		if (typeof archived === 'boolean') out[id] = archived;
	}
	return out;
}

// Whether a notebook is archived (see the rule above).
export function isArchived(data: NotebooksData | null, id: string, folders: FolderMap): boolean {
	if (!data) return false;
	const seen = new Set<string>();
	for (let f = id; f && !seen.has(f);) {
		const folder = folders.get(f);
		if (!folder) break;
		seen.add(f);
		const own = data.notebooks[f] && data.notebooks[f].archived;
		if (typeof own === 'boolean') return own;
		f = folder.parent_id || '';
	}
	return false;
}

// Archives (`value` true) or recovers (false) notebooks, each with everything
// in it: its value and those below it are removed, so nothing is remembered, and
// one is stored only when following its parent doesn't already give that state.
export function setArchived(data: NotebooksData, ids: string[], value: boolean, folders: FolderMap): NotebooksData {
	const out = copyOf(data);
	const list = Array.from(folders, ([id, f]) => ({ id, parent_id: f.parent_id || '' }));
	for (const id of ids) {
		if (!folders.has(id)) continue;
		withDescendants(list, [id]).forEach(c => { if (out.notebooks[c]) delete out.notebooks[c].archived; });
		if (isArchived(out, id, folders) !== value) out.notebooks[id] = { ...out.notebooks[id], archived: value };
	}
	return tidy(out);
}

// Forgets notebooks that were deleted for good.
export function removeNotebooks(data: NotebooksData, ids: Iterable<string>): NotebooksData {
	const out = copyOf(data);
	for (const id of ids) if (id) delete out.notebooks[id];
	return out;
}

// A conflict copy folded in, field by field: a field only one side has is
// kept, and the side edited last wins where they differ. So a merge can archive
// a recovered notebook again (accepted: no note is at risk).
export function mergeNotebooks(main: NotebooksData, other: NotebooksData, otherNewer: boolean): NotebooksData {
	const out = copyOf(main);
	for (const id of Object.keys(other.notebooks)) {
		const mine = out.notebooks[id] || {};
		out.notebooks[id] = otherNewer ? { ...mine, ...other.notebooks[id] } : { ...other.notebooks[id], ...mine };
	}
	return tidy(out);
}
