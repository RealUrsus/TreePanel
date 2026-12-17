// Favorites list stored in the note `.Tree Panel / mapping.json` (pure logic,
// unit tested). A favorite is a target's Joplin id and its type: like a
// symlink, it shows whatever the note or notebook currently is.

export type FavoriteType = 'note' | 'folder';
export interface Favorite { id: string; type: FavoriteType; }

export const MAPPING_FORMAT = 1;

const HEADER = 'This note is managed by the Tree Panel plugin: it stores your Tree Panel Favorites, which follow you to your other devices. Please do not edit or move it.';

const isId = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-zA-Z]{32}$/.test(id);
const isType = (t: unknown): t is FavoriteType => t === 'note' || t === 'folder';

// The note body for a list: a short line saying what the note is, then the JSON.
export function mappingBody(list: Favorite[]): string {
	const json = JSON.stringify({ format: MAPPING_FORMAT, favorites: list.map(f => ({ id: f.id, type: f.type })) }, null, 2);
	return `${HEADER}\n\n\`\`\`json\n${json}\n\`\`\`\n`;
}

// The list in a note body, or null when it can't be read: no JSON, invalid
// JSON, another format, or any entry that is not a valid favorite. Callers
// must never write over a body that gives null (it may be newer, or edited).
export function parseMapping(body: unknown): Favorite[] | null {
	if (typeof body !== 'string') return null;
	const start = body.indexOf('{');
	const end = body.lastIndexOf('}');
	if (start < 0 || end < start) return null;
	let data: any;
	try {
		data = JSON.parse(body.slice(start, end + 1));
	} catch (_e) {
		return null;
	}
	if (!data || typeof data !== 'object' || data.format !== MAPPING_FORMAT || !Array.isArray(data.favorites)) return null;
	const out: Favorite[] = [];
	const seen = new Set<string>();
	for (const f of data.favorites) {
		if (!f || !isId(f.id) || !isType(f.type)) return null;
		if (seen.has(f.id)) continue;
		seen.add(f.id);
		out.push({ id: f.id, type: f.type });
	}
	return out;
}

// Puts `items` before the favorite `beforeId`, or at the end when it is not
// in the list. Items already in the list are moved there, in the order given.
function place(list: Favorite[], items: Favorite[], beforeId: string | null): Favorite[] {
	const moving = new Set(items.map(f => f.id));
	const rest = list.filter(f => !moving.has(f.id));
	const at = beforeId && !moving.has(beforeId) ? rest.findIndex(f => f.id === beforeId) : -1;
	const index = at < 0 ? rest.length : at;
	return [...rest.slice(0, index), ...items, ...rest.slice(index)];
}

function unique(items: Favorite[]): Favorite[] {
	const seen = new Set<string>();
	return items.filter(f => isId(f.id) && isType(f.type) && !seen.has(f.id) && !!seen.add(f.id));
}

// Adds items that are not favorites yet, before `beforeId` (or at the end).
export function addFavorites(list: Favorite[], items: Favorite[], beforeId: string | null = null): Favorite[] {
	const known = new Set(list.map(f => f.id));
	const added = unique(items).filter(f => !known.has(f.id));
	return added.length ? place(list, added, beforeId) : list;
}

// Moves favorites (by id) before `beforeId` (or to the end), keeping their order.
export function moveFavorites(list: Favorite[], ids: string[], beforeId: string | null = null): Favorite[] {
	const wanted = new Set(ids);
	const items = list.filter(f => wanted.has(f.id));
	return items.length ? place(list, items, beforeId) : list;
}

export function removeFavorites(list: Favorite[], ids: Iterable<string>): Favorite[] {
	const gone = new Set(ids);
	const out = list.filter(f => !gone.has(f.id));
	return out.length === list.length ? list : out;
}

// A conflict copy's list merged into the main one: its favorites that the
// main list lacks are added at the end.
export function mergeFavorites(main: Favorite[], other: Favorite[]): Favorite[] {
	return addFavorites(main, other);
}

export function sameFavorites(a: Favorite[] | null, b: Favorite[] | null): boolean {
	if (!a || !b) return a === b;
	return a.length === b.length && a.every((f, i) => f.id === b[i].id && f.type === b[i].type);
}
