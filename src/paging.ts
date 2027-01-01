// Reading whole lists from Joplin's data API, which gives 100 items a page.
// Pure logic, unit tested in test/paging.test.js.
//
// The order decides how long this takes. Joplin adds `COLLATE NOCASE` to every
// order_by, and none of its indexes has that collation: by `id` or
// `updated_time`, SQLite reads and sorts the whole table again for each page,
// note texts included (the fields wanted are stored after them). `rowid` has no
// collation, so the table is simply read on from the last page.
// It is also a safe order: a saved item keeps its rowid, a new one goes to the
// end. (By the default, updated_time, an item saved while the pages are read
// moves to the end, and another one slips over a page boundary and is missed.)

export interface Page<T> { items: T[]; has_more: boolean; }
export type GetPage<T> = (page: number, orderBy: string)=> Promise<Page<T>>;

// Asked for together, so that the way to Joplin and back is not waited for once
// per page. Past the end a page is empty.
const PAGES_AT_ONCE = 4;

async function readPages<T>(get: GetPage<T>, orderBy: string, atOnce: number): Promise<T[]> {
	const first = await get(1, orderBy);
	const out = first.items.slice();
	let more = first.has_more;
	for (let page = 2; more; page += atOnce) {
		const pages = await Promise.all(Array.from({ length: atOnce }, (_x, i) => get(page + i, orderBy)));
		for (const p of pages) for (const item of p.items) out.push(item);
		more = pages.every(p => p.has_more);
	}
	return out;
}

// A table of Joplin's (notes, folders, tags). `rowid` is SQLite's own and not in
// Joplin's documentation: should it be refused one day, `id` works too.
export async function readTable<T>(get: GetPage<T>): Promise<T[]> {
	try {
		return await readPages(get, 'rowid', PAGES_AT_ONCE);
	} catch (_e) {
		return readPages(get, 'id', 1);
	}
}

// What belongs to one item (a tag's notes, a note's tags). Joplin collects all
// of it again for every page, so no page is asked for that may not be there.
export const readLinked = <T>(get: GetPage<T>): Promise<T[]> => readPages(get, 'id', 1);

// Runs `fn` for every item, a few at a time. Stops at the first failure.
export async function forEachLimited<T>(items: T[], limit: number, fn: (item: T)=> Promise<void>): Promise<void> {
	let next = 0;
	let failed = false;
	const worker = async () => {
		while (!failed && next < items.length) {
			try { await fn(items[next++]); } catch (e) { failed = true; throw e; }
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}
