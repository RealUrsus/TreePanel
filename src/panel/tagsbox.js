// The panel's Tags box: which tags the chosen notes have, to tick and untick,
// and new ones to type. The choices themselves (`choices`) have no DOM and are
// unit tested in test/tagsbox.test.js; `open` draws the box for panel.js.
(function(root, factory) {
	if (typeof module === 'object' && module.exports) module.exports = factory();
	else root.TreePanelTagsBox = factory();
})(typeof self !== 'undefined' ? self : this, () => {
	// From the plugin's answer: { tags, counts (how many of the notes have each), notes }.
	// A row is { id, title, state, first }, with state 'all' | 'some' | 'none' of
	// the notes and `first` the state it came with. A typed new tag has no id.
	function choices({ tags, counts, notes }) {
		const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
		const all = tags.map(t => {
			const n = counts[t.id] || 0;
			const state = n >= notes ? 'all' : n > 0 ? 'some' : 'none';
			return { id: t.id, title: t.title, state, first: state };
		}).sort((a, b) => collator.compare(a.title, b.title));
		// The tags the notes have come first.
		const rows = all.filter(r => r.first !== 'none').concat(all.filter(r => r.first === 'none'));
		const created = [];

		const find = title => {
			const q = title.toLowerCase();
			return rows.find(r => r.title.toLowerCase() === q) || created.find(c => c.title.toLowerCase() === q);
		};
		const create = title => { if (!find(title)) created.push({ title, state: 'all' }); };
		// Unticked <-> ticked; a half-ticked tag goes ticked, unticked, then back
		// to half-ticked (left as it is).
		const toggle = item => {
			if (item.first === 'some') item.state = item.state === 'some' ? 'all' : item.state === 'all' ? 'none' : 'some';
			else item.state = item.state === 'all' ? 'none' : 'all';
		};
		// What the box lists for the text typed: { create: title } or { item, divider }
		// (`divider`: a line above it, between the notes' tags and the rest).
		const shown = typed => {
			const q = typed.toLowerCase();
			const match = x => x.title.toLowerCase().includes(q);
			const mine = rows.filter(r => r.first !== 'none' && match(r));
			const others = rows.filter(r => r.first === 'none' && match(r));
			return [
				...(typed && !find(typed) ? [{ create: typed }] : []),
				...created.filter(match).concat(mine).map(item => ({ item, divider: false })),
				...others.map((item, i) => ({ item, divider: i === 0 && mine.length > 0 })),
			];
		};
		const counted = state => rows.concat(created).filter(r => r.state === state).length;
		const summary = () => ({ total: rows.length + created.length, ticked: counted('all'), some: counted('some') });
		// For the plugin: tags to put on every note and to take off every note.
		const changes = () => ({
			add: rows.filter(r => r.state === 'all' && r.first !== 'all').map(r => ({ id: r.id }))
				.concat(created.filter(c => c.state === 'all').map(c => ({ title: c.title }))),
			remove: rows.filter(r => r.state === 'none' && r.first !== 'none').map(r => r.id),
		});
		return { find, create, toggle, shown, summary, changes };
	}

	// `ui`: panel.js's { el, tr }. `onClose` gets the changes, or null when cancelled.
	class Box {
		constructor(ui, answer, onClose) {
			this.ui = ui;
			this.onClose = onClose;
			this.model = choices(answer);
			this.active = -1; // the row chosen with the arrows
			this.build(answer.notes);
			this.onKey = this.onKey.bind(this);
			document.addEventListener('keydown', this.onKey, true);
			this.draw();
			this.input.focus({ preventScroll: true });
		}

		build(noteCount) {
			const { el, tr } = this.ui;
			this.modal = el('div', 'ot-modal');
			const dialog = el('div', 'ot-dialog ot-tagsbox');
			dialog.appendChild(el('div', 'ot-dialog-title', tr('menu.tags', { n: noteCount })));
			this.input = el('input', 'ot-dialog-input');
			this.input.type = 'text';
			this.input.placeholder = tr('tagsBox.filter');
			this.summary = el('div', 'ot-boxsummary');
			this.list = el('div', 'ot-dialog-list ot-checklist');
			const buttons = el('div', 'ot-dialog-buttons');
			const cancelBtn = el('button', 'ot-dialog-btn', tr('common.cancel'));
			const okBtn = el('button', 'ot-dialog-btn ot-primary', tr('common.ok'));
			buttons.append(cancelBtn, okBtn);
			dialog.append(this.input, this.summary, this.list, buttons);
			this.modal.appendChild(dialog);
			document.body.appendChild(this.modal);

			this.modal.addEventListener('mousedown', e => { if (e.target === this.modal) this.close(null); });
			cancelBtn.addEventListener('click', () => this.close(null));
			okBtn.addEventListener('click', () => this.close(this.model.changes()));
			this.input.addEventListener('input', () => { this.active = -1; this.draw(); });
		}

		close(changes) {
			document.removeEventListener('keydown', this.onKey, true);
			this.modal.remove();
			this.onClose(changes);
		}

		typed() { return this.input.value.trim(); }

		draw() {
			const { el, tr } = this.ui;
			this.shown = this.model.shown(this.typed());
			this.active = Math.min(this.active, this.shown.length - 1);
			const { total, ticked, some } = this.model.summary();
			this.list.textContent = '';
			if (!this.shown.length) this.list.appendChild(el('div', 'ot-empty', total ? tr('tags.noMatches') : tr('tags.none')));
			this.shown.forEach((s, i) => {
				if (s.divider) this.list.appendChild(el('div', 'ot-checksep'));
				const row = s.create ? this.createRow(s.create) : this.tagRow(s.item);
				if (i === this.active) row.classList.add('ot-active');
				row.addEventListener('mousedown', e => e.preventDefault()); // keeps the focus in the field
				this.list.appendChild(row);
			});
			this.summary.textContent = [tr('tagsBox.tags', { n: total }), tr('tagsBox.ticked', { n: ticked })].concat(some ? tr('tagsBox.some', { n: some }) : []).join(' · ');
		}

		// Not with el(): it would draw a title that starts like one of our icons.
		label(text) {
			const label = this.ui.el('span', 'ot-checklabel');
			label.textContent = text;
			return label;
		}

		tagRow(item) {
			const { el, tr } = this.ui;
			const row = el('label', 'ot-tagcheck');
			const box = document.createElement('input');
			box.type = 'checkbox';
			box.checked = item.state === 'all';
			box.indeterminate = item.state === 'some';
			box.tabIndex = -1;
			row.append(box, this.label(item.title));
			if (!item.id) row.appendChild(el('span', 'ot-checknote', tr('tagsBox.new')));
			row.addEventListener('click', e => { e.preventDefault(); this.toggle(item); });
			return row;
		}

		createRow(title) {
			const { el, tr } = this.ui;
			const row = el('div', 'ot-tagcheck ot-create');
			row.append(el('span', 'ot-createplus', '+'), this.label(tr('tagsBox.create', { title })));
			row.addEventListener('click', () => this.create(title));
			return row;
		}

		toggle(item) {
			this.model.toggle(item);
			this.draw();
			this.input.focus();
		}

		create(title) {
			this.model.create(title);
			this.input.value = '';
			this.active = -1;
			this.draw();
			this.input.focus();
		}

		highlight() {
			const rows = [...this.list.querySelectorAll('.ot-tagcheck')];
			rows.forEach((row, i) => row.classList.toggle('ot-active', i === this.active));
			rows[this.active].scrollIntoView({ block: 'nearest' });
		}

		onKey(e) {
			if (e.key === 'Escape') {
				e.preventDefault();
				e.stopPropagation();
				this.close(null);
			} else if (e.key === 'Enter') {
				e.preventDefault();
				this.enter();
			} else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
				e.preventDefault();
				if (!this.shown.length) return;
				this.active = e.key === 'ArrowDown' ? Math.min(this.shown.length - 1, this.active + 1) : Math.max(0, this.active - 1);
				this.highlight();
			}
		}

		// The chosen row; else the tag typed, ticked or created; else OK.
		enter() {
			const chosen = this.shown[this.active];
			const typed = this.typed();
			const same = typed && this.model.find(typed);
			if (chosen) {
				if (chosen.create) this.create(chosen.create); else this.toggle(chosen.item);
			} else if (same) {
				this.input.value = '';
				this.toggle(same);
			} else if (typed) this.create(typed);
			else this.close(this.model.changes());
		}
	}

	const open = (ui, answer, onClose) => new Box(ui, answer, onClose);

	return { choices, open };
});
