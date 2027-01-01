// What changed in a list since it was last sent to the panel (index.ts, "tree
// pushes"). Pure logic, unit tested in test/delta.test.js.

export type ListDelta<T> = T[] | { upsert: T[]; remove: string[] };
// Item id -> a copy of the item as it was sent; null: send it again (resend()).
export type SentList<T> = Map<string, T | null>;

// All items of a list have the same fields: plain values, or a list of ids (a
// tag's notes). Compared field by field: with thousands of notes, making a JSON
// text of each for every push takes several times as long.
function sameItem<T extends object>(a: T, b: T): boolean {
	for (const key in b) {
		const x: unknown = a[key], y: unknown = b[key];
		if (x === y) continue;
		if (!Array.isArray(x) || !Array.isArray(y) || x.length !== y.length || x.some((v, i) => v !== y[i])) return false;
	}
	return true;
}

// The list whole (`full`), or what changed since it was last sent. `sent` keeps
// copies: the plugin changes its own items in place (a move, a rename).
export function listDelta<T extends { id: string }>(sent: SentList<T>, items: T[], full: boolean): ListDelta<T> {
	if (full) {
		sent.clear();
		for (const x of items) sent.set(x.id, { ...x });
		return items;
	}
	const upsert: T[] = [];
	const seen = new Set<string>();
	for (const x of items) {
		seen.add(x.id);
		const old = sent.get(x.id);
		if (!old || !sameItem(old, x)) { upsert.push(x); sent.set(x.id, { ...x }); }
	}
	const remove: string[] = [];
	for (const id of Array.from(sent.keys())) if (!seen.has(id)) { remove.push(id); sent.delete(id); }
	return { upsert, remove };
}

export const unchanged = (d: ListDelta<unknown>) => !Array.isArray(d) && !d.upsert.length && !d.remove.length;

// Has an item sent with the next push even if it did not change. It stays in
// `sent`: an item that is gone meanwhile must still get its `remove`.
export const resend = (sent: { set(id: string, item: null): unknown }, id: string) => { sent.set(id, null); };
