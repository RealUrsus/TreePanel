// What changed in a list since it was last sent to the panel (index.ts, "tree
// pushes"). Pure logic, unit tested in test/delta.test.js.

export type ListDelta = any[] | { upsert: any[]; remove: string[] };
// Item id -> a copy of the item as it was sent; null: send it again (resend()).
export type SentList = Map<string, any>;

// All items of a list have the same fields: plain values, or a list of ids (a
// tag's notes). Compared field by field: with thousands of notes, making a JSON
// text of each for every push takes several times as long.
function sameItem(a: any, b: any): boolean {
	for (const key in b) {
		const x = a[key], y = b[key];
		if (x === y) continue;
		if (!Array.isArray(x) || !Array.isArray(y) || x.length !== y.length || x.some((v, i) => v !== y[i])) return false;
	}
	return true;
}

// The list whole (`full`), or what changed since it was last sent. `sent` keeps
// copies: the plugin changes its own items in place (a move, a rename).
export function listDelta(sent: SentList, items: { id: string }[], full: boolean): ListDelta {
	if (full) {
		sent.clear();
		for (const x of items) sent.set(x.id, { ...x });
		return items;
	}
	const upsert: any[] = [];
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

export const unchanged = (d: ListDelta) => !Array.isArray(d) && !d.upsert.length && !d.remove.length;

// Has an item sent with the next push even if it did not change. It stays in
// `sent`: an item that is gone meanwhile must still get its `remove`.
export const resend = (sent: SentList, id: string) => { sent.set(id, null); };
