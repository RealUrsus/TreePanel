// The plugin's own notes in its notebook `.Tree Panel` ("service notes"):
// `mapping.json` (Favorites), `notebooks.json` (what is stored per notebook) and
// `searches.json` (saved searches).
// This is the code they share: finding the note, reading it, changing it and
// folding in conflict copies. Joplin is reached through `StoreIo`, so it can be
// unit tested. Creating the notes is in index.ts (ensureStores).
//
// Rules: every change reads the note again right before writing it, so a
// version that arrived by synchronisation meanwhile is changed, not replaced.
// A note that can't be read (not decrypted yet, edited by hand, a newer format)
// gives null and is never written over.

export interface ServiceNote { id: string; title: string; parent_id: string; created_time: number; encryption_applied: number; is_conflict: number; deleted_time: number; }

// What is read of a store's note.
export interface StoredNote { body: string; encryption_applied: number; deleted_time: number; is_conflict: number; updated_time: number; user_updated_time: number; }

export interface StoreIo {
	notes: Map<string, ServiceNote>; // the notes in `.Tree Panel`, conflict copies included
	folderId(): string; // the `.Tree Panel` in use, or ''
	read(id: string): Promise<StoredNote | null>; // null: there is no such note; throws when the request fails
	write(id: string, body: string): Promise<void>;
	deleteForever(id: string): Promise<void>;
}

export interface StoreSpec<T> {
	title: string; // the note's title
	parse(body: unknown): T | null;
	body(value: T): string;
	same(a: T | null, b: T | null): boolean;
	// A conflict copy folded into the note. `otherNewer`: the copy was edited last.
	merge(main: T, other: T, otherNewer: boolean): T;
}

const byAge = (a: ServiceNote, b: ServiceNote) => a.created_time - b.created_time || a.id.localeCompare(b.id);

export class ServiceStore<T> {
	public id = ''; // the note in use, or ''
	public value: T | null = null; // null: no note, or it can't be read

	public constructor(public readonly spec: StoreSpec<T>, private io: StoreIo) {}

	// The note in use: the oldest live one of the `.Tree Panel` in use.
	private find(): string {
		const folderId = this.io.folderId();
		if (!folderId) return '';
		const found = Array.from(this.io.notes.values())
			.filter(n => n.parent_id === folderId && !n.deleted_time && !n.is_conflict && n.title === this.spec.title)
			.sort(byAge);
		return found.length ? found[0].id : '';
	}

	private async read(id: string, conflictCopy = false): Promise<{ value: T; time: number } | null> {
		const n = await this.io.read(id);
		if (!n || n.encryption_applied || n.deleted_time || !!n.is_conflict !== conflictCopy) return null;
		const value = this.spec.parse(n.body);
		return value === null ? null : { value, time: Number(n.user_updated_time || n.updated_time) || 0 };
	}

	// Changes the note: `change` gets what is stored now. Returns false when
	// there is no readable note (nothing is written then).
	public async write(change: (value: T, time: number)=> T): Promise<boolean> {
		if (!this.id) return false;
		const current = await this.read(this.id);
		if (!current) { this.value = null; return false; }
		const next = change(current.value, current.time);
		this.value = current.value;
		if (this.spec.same(next, current.value)) return true;
		await this.io.write(this.id, this.spec.body(next));
		this.value = next;
		return true;
	}

	// Reads the note again after a change in `.Tree Panel`, and folds in
	// conflict copies of it (changed on two devices before they synchronised):
	// their content is merged, then the copy is deleted. One that can't be read
	// is left as it is. `failed`: a request failed, try again later.
	public async refresh(): Promise<{ changed: boolean; failed: unknown }> {
		const before = this.value;
		let failed: unknown = null;
		this.id = this.find();
		try {
			const now = this.id ? await this.read(this.id) : null;
			this.value = now ? now.value : null;
			if (now) {
				const copies = Array.from(this.io.notes.values()).filter(n => n.is_conflict && !n.deleted_time && n.title === this.spec.title).sort(byAge);
				for (const copy of copies) {
					const theirs = await this.read(copy.id, true);
					if (!theirs) continue;
					if (!await this.write((value, time) => this.spec.merge(value, theirs.value, theirs.time > time))) break;
					await this.io.deleteForever(copy.id);
					this.io.notes.delete(copy.id);
				}
			}
		} catch (e) {
			failed = e || new Error('failed');
		}
		return { changed: !this.spec.same(before, this.value), failed };
	}
}
