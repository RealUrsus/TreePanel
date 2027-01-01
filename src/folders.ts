// Walking the notebook tree. Pure logic, unit tested in test/folders.test.js.

interface Nested { id: string; parent_id: string; }

// The notebooks in `ids` and everything below them, parents first.
export function withDescendants(folders: Iterable<Nested>, ids: Iterable<string>): string[] {
	const children = new Map<string, string[]>();
	for (const f of Array.from(folders)) {
		const siblings = children.get(f.parent_id);
		if (siblings) siblings.push(f.id); else children.set(f.parent_id, [f.id]);
	}
	const out = new Set(ids);
	// A set that grows while it is walked: each new notebook gets its turn too.
	out.forEach(id => (children.get(id) || []).forEach(child => out.add(child)));
	return Array.from(out);
}

// Whether a notebook is one of `ids` or below one of them.
export function isInside(folders: Map<string, { parent_id: string }>, folderId: string, ids: Set<string>): boolean {
	const seen = new Set<string>(); // synchronisation can leave two notebooks inside each other
	for (let id = folderId; id && !seen.has(id); id = folders.get(id)?.parent_id || '') {
		if (ids.has(id)) return true;
		seen.add(id);
	}
	return false;
}
