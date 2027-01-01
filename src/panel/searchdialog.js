// The dialog for a new or saved search (index.ts, editSearch). It edits one
// draft: { alias, type, query, queryMode }. The search string is the truth: the
// Basic tab shows it in a box, the Advanced tab as rows (Q.rows / Q.build) with
// the string below them, so nothing is lost when switching. Save asks the
// plugin, which closes the dialog or answers what is wrong; Cancel and Escape ask
// it to close the dialog.
(function() {
	const Q = window.TreePanelQuery;

	// Joplin puts the page in before it loads this script, but does not promise it.
	function start(tries) {
		const root = document.getElementById('search-dialog');
		if (root) open(root); else if (tries) setTimeout(() => start(tries - 1), 50);
	}

	function el(tag, cls, text) {
		const e = document.createElement(tag);
		if (cls) e.className = cls;
		if (text !== undefined) e.textContent = text;
		return e;
	}

	function open(root) {
		const i18n = window.TreePanelI18n.translator(JSON.parse(root.dataset.strings));
		const tr = i18n.tr;
		document.documentElement.lang = i18n.langTag || 'en';
		const draft = JSON.parse(root.dataset.search);
		let tab = 'basic';
		let rows = [];
		let typeChosen = !draft.isNew; // picked by the user: it no longer follows the search string
		let saving = false;

		root.textContent = '';
		root.appendChild(el('div', 'sd-title', tr(draft.isNew ? 'searches.newTitle' : 'searches.editTitle')));

		const field = (label, control, parent) => {
			const box = el('label', 'sd-field');
			box.appendChild(el('span', 'sd-label', label));
			box.appendChild(control);
			(parent || root).appendChild(box);
			return control;
		};
		const textBox = tag => {
			const box = el(tag || 'input', 'sd-input');
			if (!tag) box.type = 'text';
			box.spellcheck = false;
			return box;
		};

		const alias = field(tr('searches.alias'), textBox());
		alias.value = draft.alias;
		const type = field(tr('searches.type'), el('select', 'sd-input'));
		for (const [value, label] of [['note', 'searches.typeNote'], ['todo', 'searches.typeTodo'], ['both', 'searches.typeBoth']]) {
			const option = el('option', '', tr(label));
			option.value = value;
			type.appendChild(option);
		}
		type.value = draft.type;

		const tabs = el('div', 'sd-tabs');
		const tabButtons = [['basic', 'searches.basic'], ['advanced', 'searches.advanced']].map(([name, label]) => {
			const b = el('button', 'sd-tab', tr(label));
			b.type = 'button';
			b.addEventListener('click', () => { tab = name; rows = Q.rows(draft.query); drawTab(); });
			tabs.appendChild(b);
			return [name, b];
		});
		root.appendChild(tabs);
		const page = el('div', 'sd-page');
		root.appendChild(page);

		const modes = el('div', 'sd-modes');
		const modeButtons = [['all', 'searches.all'], ['any', 'searches.any']].map(([value, label]) => {
			const box = el('label', 'sd-mode');
			const radio = el('input');
			radio.type = 'radio';
			radio.name = 'mode';
			radio.addEventListener('change', () => {
				// The switch takes over from an `any:` typed in the string.
				setQuery(Q.normalize(draft.query, draft.queryMode).query, true);
				draft.queryMode = value;
				refresh();
			});
			box.appendChild(radio);
			box.appendChild(el('span', '', tr(label)));
			modes.appendChild(box);
			return [value, radio];
		});
		root.appendChild(modes);

		const preview = el('div', 'sd-preview');
		root.appendChild(preview);
		const error = el('div', 'sd-error');
		error.setAttribute('role', 'alert');
		root.appendChild(error);
		const buttons = el('div', 'sd-buttons');
		const button = (label, onClick) => {
			const b = el('button', 'sd-button', label);
			b.type = 'button';
			b.addEventListener('click', onClick);
			buttons.appendChild(b);
			return b;
		};
		const saveBtn = button(tr('searches.saveButton'), save);
		button(tr('common.cancel'), cancel);
		root.appendChild(buttons);

		// Titles offered in tag and notebook rows; they arrive a moment later.
		for (const name of ['tag', 'notebook']) {
			const list = el('datalist');
			list.id = 'sd-' + name;
			root.appendChild(list);
		}
		webviewApi.postMessage({ name: 'choices' }).then(choices => {
			for (const name of ['tag', 'notebook']) {
				for (const title of (choices && choices[name]) || []) {
					const option = el('option');
					option.value = title;
					document.getElementById('sd-' + name).appendChild(option);
				}
			}
		}).catch(e => console.warn('tree-panel: could not read the tags and notebooks to offer', e));

		let queryBox = null; // the box with the whole string, on both tabs
		function setQuery(query, show) {
			draft.query = query;
			if (show && queryBox) queryBox.value = query;
		}

		function drawTab() {
			tabButtons.forEach(([name, b]) => b.classList.toggle('sd-on', name === tab));
			page.textContent = '';
			if (tab === 'basic') {
				queryBox = field(tr('searches.query'), textBox(), page);
			} else {
				page.appendChild(el('div', 'sd-label', tr('searches.filters')));
				const list = el('div', 'sd-rows');
				page.appendChild(list);
				const drawRows = () => { list.textContent = ''; rows.forEach((row, i) => list.appendChild(rowBox(row, i, drawRows))); };
				drawRows();
				const add = el('button', 'sd-add', '+ ' + tr('searches.addFilter'));
				add.type = 'button';
				add.addEventListener('click', () => {
					rows.push({ name: 'tag', neg: false, value: '' });
					drawRows();
					list.lastChild.querySelector('input[type=text]').focus();
				});
				page.appendChild(add);
				queryBox = field(tr('searches.queryEditable'), textBox('textarea'), page);
				queryBox.addEventListener('input', () => { rows = Q.rows(queryBox.value); drawRows(); });
			}
			queryBox.value = draft.query;
			queryBox.addEventListener('input', () => { setQuery(queryBox.value); refresh(); });
			refresh();
		}

		const HINTS = { type: 'note, todo', iscompleted: '0, 1', created: 'day-7, 20261201', updated: 'day-7, 202612', due: 'day+7, 20261231', resource: 'image/*', sourceurl: '*example.com*', latitude: '48.8', longitude: '2.3', altitude: '100' };
		const noNot = name => name === 'type' || name === 'iscompleted'; // Joplin can't negate these

		function rowBox(row, i, redraw) {
			const box = el('div', 'sd-row');
			const changed = () => { setQuery(Q.build(rows), true); refresh(); };
			const name = el('select', 'sd-input sd-filter');
			for (const f of Q.FILTERS) {
				const option = el('option', '', f === 'text' ? tr('searches.plainText') : f);
				option.value = f;
				name.appendChild(option);
			}
			name.value = row.name;
			name.setAttribute('aria-label', tr('searches.filter'));
			name.addEventListener('change', () => { row.name = name.value; if (noNot(row.name)) row.neg = false; redraw(); changed(); });
			const not = el('label', 'sd-not');
			const check = el('input');
			check.type = 'checkbox';
			check.checked = row.neg;
			check.disabled = noNot(row.name) && !row.neg;
			check.addEventListener('change', () => { row.neg = check.checked; changed(); });
			not.appendChild(check);
			not.appendChild(el('span', '', tr('searches.not')));
			const value = textBox();
			value.value = row.value;
			value.placeholder = HINTS[row.name] || (row.name === 'text' ? tr('searches.hintText') : row.name === 'tag' || row.name === 'notebook' ? tr('searches.hintName') : '');
			if (row.name === 'tag' || row.name === 'notebook') value.setAttribute('list', 'sd-' + row.name);
			value.addEventListener('input', () => { row.value = value.value; changed(); });
			const remove = el('button', 'sd-remove', '×');
			remove.type = 'button';
			remove.title = tr('searches.removeFilter');
			remove.addEventListener('click', () => { rows.splice(i, 1); redraw(); changed(); });
			[name, not, value, remove].forEach(c => box.appendChild(c));
			return box;
		}

		// The preview, the switches and what is wrong, for the draft as it is now.
		function refresh() {
			const mode = Q.modeOf(draft.query, draft.queryMode);
			modeButtons.forEach(([value, radio]) => { radio.checked = value === mode; });
			const only = Q.onlyType(draft.query, draft.queryMode);
			if (!typeChosen) draft.type = type.value = only === 'todo' ? 'todo' : 'note';

			const plan = Q.plan(draft.query, draft.queryMode, draft.type);
			preview.textContent = '';
			const sent = el('div', '', tr('searches.sent') + ' ');
			sent.appendChild(el('code', '', plan.error ? '…' : plan.query));
			preview.appendChild(sent);
			const line = text => preview.appendChild(el('div', 'sd-line', text));
			if (!plan.error) {
				if (draft.type !== 'both') line(tr(draft.type === 'todo' ? 'searches.keepsTodos' : 'searches.keepsNotes'));
				const used = Q.terms(draft.query).map(t => t.name);
				const always = ['type', 'iscompleted', 'notebook'].filter(f => used.includes(f));
				if (mode === 'any' && always.length) line(tr('searches.alwaysApply', { filters: always.join(', ') }));
				if (Q.lacksDueDate(draft.query, draft.queryMode)) line(tr('searches.dueHint'));
				if (Q.missesWithout(draft.query, draft.queryMode)) line(tr('searches.anyNotHint'));
				if (only && draft.type !== 'both' && draft.type !== only) line(tr(only === 'todo' ? 'searches.onlyTodos' : 'searches.onlyNotes'));
			}
			// An empty string is not a mistake yet, but can't be saved.
			error.textContent = plan.error && draft.query.trim() ? tr(plan.error.key, plan.error.vars) : '';
			saveBtn.disabled = !!plan.error || saving;
		}

		function save() {
			if (saveBtn.disabled) return;
			saving = true;
			saveBtn.disabled = true;
			const search = { alias: alias.value, type: draft.type, query: draft.query, queryMode: draft.queryMode };
			const failed = text => { saving = false; refresh(); error.textContent = text; };
			webviewApi.postMessage({ name: 'save', search }).then(answer => {
				if (answer && answer.error) failed(answer.error); // else the plugin has closed the dialog
			}).catch(e => failed(String((e && e.message) || e)));
		}

		function cancel() { webviewApi.postMessage({ name: 'cancel' }).catch(e => console.warn('tree-panel: could not close the dialog', e)); }

		type.addEventListener('change', () => { typeChosen = true; draft.type = type.value; refresh(); });
		// Enter saves from any box. Escape cancels: Joplin does that only for a
		// dialog with a Cancel button of its own.
		document.addEventListener('keydown', e => {
			if (e.isComposing) return;
			if (e.key === 'Escape') {
				e.preventDefault();
				cancel();
			} else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') {
				e.preventDefault();
				save();
			}
		});
		drawTab();
		const first = draft.query ? alias : queryBox;
		setTimeout(() => first.focus(), 100); // after Joplin has focused the dialog itself
	}

	start(40);
})();
