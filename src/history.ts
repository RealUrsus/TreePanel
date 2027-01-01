// Back / forward note history. Pure logic, no Joplin imports, so it can be tested.
export default class NoteHistory {

	public ids: string[] = [];
	public index = -1;

	public constructor(private maxLength = 200) {}

	public load(ids: unknown, index: unknown) {
		this.ids = Array.isArray(ids) ? ids.filter(x => typeof x === 'string').slice(-this.maxLength) : [];
		const i = Math.trunc(Number(index));
		this.index = this.ids.length ? Math.min(Math.max(Number.isFinite(i) ? i : 0, 0), this.ids.length - 1) : -1;
	}

	public current(): string {
		return this.ids[this.index] || '';
	}

	public state() {
		return { back: this.index > 0, forward: this.index < this.ids.length - 1 };
	}

	// Records a newly selected note. Selecting the current entry again is a no-op,
	// which also covers selections caused by back/forward navigation.
	public record(id: string): boolean {
		if (!id || this.ids[this.index] === id) return false;
		this.ids = this.ids.slice(0, this.index + 1);
		this.ids.push(id);
		if (this.ids.length > this.maxLength) this.ids = this.ids.slice(-this.maxLength);
		this.index = this.ids.length - 1;
		return true;
	}

	// Moves by `delta` (-1 back, +1 forward), skipping and dropping notes for which
	// `exists` is false. Returns the note id to open, or null if there is none.
	// Steps run one at a time (a quick double Back would otherwise drop entries
	// by stale positions). If `exists` throws, nothing is changed.
	public step(delta: number, exists: (id: string)=> Promise<boolean>): Promise<string | null> {
		const run = this.stepping.then(() => this.stepNow(delta, exists));
		this.stepping = run.catch((): null => null); // the caller gets the error
		return run;
	}

	private stepping: Promise<unknown> = Promise.resolve();

	private async stepNow(delta: number, exists: (id: string)=> Promise<boolean>): Promise<string | null> {
		let idx = this.index + delta;
		while (idx >= 0 && idx < this.ids.length) {
			const id = this.ids[idx];
			const at = this.index;
			const found = await exists(id);
			// A note recorded meanwhile moved the position: start again from the current entry.
			if (this.ids[idx] !== id || this.index !== at) { idx = this.index + delta; continue; }
			if (found) {
				this.index = idx;
				return id;
			}
			this.ids.splice(idx, 1);
			if (delta < 0) { this.index -= 1; idx -= 1; }
		}
		return null;
	}

	public serialize(): string {
		return JSON.stringify({ ids: this.ids, index: this.index });
	}
}
