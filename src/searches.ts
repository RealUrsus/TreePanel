// Saved searches, stored in the note `.Tree Panel / searches.json` (pure
// logic, unit tested): an ordered list. Fields this version doesn't know are
// kept as they are, so an older plugin never drops what a newer one added;
// `format` goes up only for incompatible changes. How a search is run is in
// panel/query.js.

export type SearchMode = 'all' | 'any';
export type SearchType = 'note' | 'todo' | 'both';
// `alias`: the name shown, '' = the query itself. `query`: as typed, without `any:`.
export interface SavedSearch { id: string; alias: string; query: string; queryMode: SearchMode; type: SearchType; [field: string]: unknown; }
export interface SearchesData { format: number; searches: SavedSearch[]; [field: string]: unknown; }

const SEARCHES_FORMAT = 1;
const MAX_TEXT = 2000;

const HEADER = 'This note is managed by the Tree Panel plugin: it stores your saved searches, which follow you to your other devices. Please do not edit or move it.';

const isObject = (x: unknown): x is Record<string, any> => !!x && typeof x === 'object' && !Array.isArray(x);
const isId = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-zA-Z]{8,64}$/.test(id);
const isMode = (m: unknown): m is SearchMode => m === 'all' || m === 'any';
const isType = (t: unknown): t is SearchType => t === 'note' || t === 'todo' || t === 'both';
const isSearch = (s: unknown): s is SavedSearch => isObject(s) && isId(s.id) && typeof s.alias === 'string' && typeof s.query === 'string' && !!s.query.trim() && isMode(s.queryMode) && isType(s.type);

export const emptySearches = (): SearchesData => ({ format: SEARCHES_FORMAT, searches: [] });

export function searchesBody(data: SearchesData): string {
	return `${HEADER}\n\n\`\`\`json\n${JSON.stringify(data, null, 2)}\n\`\`\`\n`;
}

// The data in a note body, or null when it can't be read. Callers must never
// write over a body that gives null (it may be newer, or edited).
export function parseSearches(body: unknown): SearchesData | null {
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
	if (!isObject(data) || data.format !== SEARCHES_FORMAT || !Array.isArray(data.searches) || !data.searches.every(isSearch)) return null;
	const seen = new Set<string>();
	return { ...data, searches: data.searches.filter((s: SavedSearch) => !seen.has(s.id) && !!seen.add(s.id)) } as SearchesData;
}

export function sameSearches(a: SearchesData | null, b: SearchesData | null): boolean {
	return a === b || (!!a && !!b && JSON.stringify(a) === JSON.stringify(b));
}

// A search from what the dialog sent, or null when it is not valid. The query
// itself is checked with panel/query.js. An alias that repeats the query is not stored.
export function toSearch(id: string, raw: any): SavedSearch | null {
	if (!raw) return null;
	const query = String(raw.query || '').trim().slice(0, MAX_TEXT);
	const alias = String(raw.alias || '').trim().slice(0, 250);
	const search = { id, alias: alias === query ? '' : alias, query, queryMode: raw.queryMode, type: raw.type };
	return isSearch(search) ? search : null;
}

// Adds a search at the end, or changes the one with its id, where it is.
export function putSearch(data: SearchesData, search: SavedSearch): SearchesData {
	const known = data.searches.some(s => s.id === search.id);
	return { ...data, searches: known ? data.searches.map(s => (s.id === search.id ? { ...s, ...search } : s)) : [...data.searches, search] };
}

// '' goes back to showing the query.
export function renameSearch(data: SearchesData, id: string, alias: string): SearchesData {
	const search = data.searches.find(s => s.id === id);
	const renamed = search && toSearch(id, { ...search, alias });
	return renamed ? putSearch(data, renamed) : data;
}

// Moves a search before `beforeId`, or to the end.
export function moveSearch(data: SearchesData, id: string, beforeId: string | null): SearchesData {
	const search = data.searches.find(s => s.id === id);
	if (!search || beforeId === id) return data;
	const rest = data.searches.filter(s => s.id !== id);
	const at = beforeId ? rest.findIndex(s => s.id === beforeId) : -1;
	const index = at < 0 ? rest.length : at;
	return { ...data, searches: [...rest.slice(0, index), search, ...rest.slice(index)] };
}

export function removeSearch(data: SearchesData, id: string): SearchesData {
	return { ...data, searches: data.searches.filter(s => s.id !== id) };
}

// A conflict copy folded in: searches only it has are added at the end, and the
// side edited last wins where both have one. So a merge can bring back a
// deleted search (accepted: no note is at risk).
export function mergeSearches(main: SearchesData, other: SearchesData, otherNewer: boolean): SearchesData {
	const theirs = new Map(other.searches.map(s => [s.id, s] as [string, SavedSearch]));
	const mine = new Set(main.searches.map(s => s.id));
	return {
		...main,
		searches: [
			...main.searches.map(s => { const t = theirs.get(s.id); return !t ? s : otherNewer ? { ...s, ...t } : { ...t, ...s }; }),
			...other.searches.filter(s => !mine.has(s.id)),
		],
	};
}
