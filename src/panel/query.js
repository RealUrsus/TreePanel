// Joplin's search syntax for saved searches: reading a query, checking it,
// taking it apart and putting it together. Used by the plugin (index.ts), the
// panel, the search dialog (searchdialog.js) and the tests, so it has no
// dependencies and no DOM.
//
// It follows Joplin's filterParser.ts and queryBuilder.ts, because Joplin's
// search does not say when a query is wrong: a bad `type:` or `iscompleted:`
// returns every note, and a bad date returns none. Nothing may be run before
// plan() has accepted it.
(function(root, factory) {
	if (typeof module === 'object' && module.exports) module.exports = factory();
	else root.TreePanelQuery = factory();
})(typeof self !== 'undefined' ? self : this, () => {
	// The filters of the Advanced tab ('text': plain words), in the order shown.
	const FILTERS = ['text', 'title', 'body', 'tag', 'notebook', 'type', 'iscompleted', 'created', 'updated', 'due', 'resource', 'sourceurl', 'latitude', 'longitude', 'altitude', 'id'];
	const NAMES = new Set(FILTERS.filter(f => f !== 'text').concat('any'));
	const DATES = ['created', 'updated', 'due'];
	const isDate = v => /^([0-9]{8}|[0-9]{6}|[0-9]{4}|(day|week|month|year)[+-][0-9]+)$/i.test(v);

	const quoted = v => v.length > 1 && v.startsWith('"') && v.endsWith('"');

	// The terms of a query, as Joplin's getTerms() cuts them:
	// { name ('text' or a filter), neg, value, start, end }. `value` is as
	// typed, quotes included; query.slice(start, end) is the whole term.
	function terms(query) {
		const q = String(query || '');
		const out = [];
		let inQuote = false;
		let inTerm = false;
		let col = '';
		let current = '';
		let start = -1;
		const push = end => {
			let name = col;
			let value = current;
			let neg = false;
			if (name.startsWith('-')) { neg = true; name = name.slice(1); }
			if (!name) {
				name = 'text';
				if (value.startsWith('-')) { neg = true; value = value.slice(1); }
			}
			out.push({ name, neg, value, start, end });
			col = '';
			current = '';
			start = -1;
		};
		for (let i = 0; i < q.length; i++) {
			const c = q[i];
			if (c !== ' ' && start < 0) start = i;
			if (c === '"') {
				current += c;
				if (inQuote) { inQuote = false; push(i + 1); } else inQuote = true;
				continue;
			}
			if (c === ' ' && !inQuote) {
				inTerm = false;
				if (current) push(i);
				continue; // "tag: work": the filter waits for its value
			}
			if (c === ':' && !inQuote && !inTerm && NAMES.has(current.toLowerCase().replace(/^-/, ''))) {
				col = current.toLowerCase();
				current = '';
				inTerm = true;
				continue;
			}
			current += c;
		}
		if (inQuote) current += '"'; // as Joplin does
		if (current) push(q.length);
		return out;
	}

	// The query without the terms that match `drop`; the rest stays as typed.
	function without(query, drop) {
		const q = String(query || '');
		const kept = terms(q);
		if (!kept.some(drop)) return q.trim();
		return kept.filter(t => !drop(t)).map(t => q.slice(t.start, t.end)).join(' ');
	}

	// `any:` typed in the query wins over the all / any switch. Joplin looks at
	// the first one only.
	function modeOf(query, mode) {
		const any = terms(query).find(t => t.name === 'any');
		return any ? (any.value === '1' ? 'any' : 'all') : mode === 'any' ? 'any' : 'all';
	}

	// A query and its switch as they are stored: `any:` lives in the switch.
	const normalize = (query, mode) => ({ query: without(query, t => t.name === 'any'), queryMode: modeOf(query, mode) });

	// What is wrong with a query: { key (a text), vars }, or null.
	function check(query, mode) {
		const q = String(query || '').trim();
		const basic = q.startsWith('/'); // Joplin's basic search
		const text = basic ? q.slice(1) : q;
		const list = terms(text).filter(t => t.name !== 'any');
		if (!list.length) return { key: 'searches.errorEmpty' }; // Joplin would return every note
		const any = modeOf(text, mode) === 'any';
		// A basic search ignores every filter but these two, "not" and any:1.
		if (basic && (any || list.some(t => t.neg || !['text', 'title', 'body'].includes(t.name)))) return { key: 'searches.errorBasic' };
		for (const t of list) {
			if ((t.name === 'type' || t.name === 'iscompleted') && t.neg) return { key: 'searches.errorNegated', vars: { filter: t.name } };
			if (t.name === 'type' && t.value !== 'note' && t.value !== 'todo') return { key: 'searches.errorType', vars: { value: t.value } };
			if (t.name === 'iscompleted' && t.value !== '0' && t.value !== '1') return { key: 'searches.errorCompleted', vars: { value: t.value } };
			if (DATES.includes(t.name) && !isDate(t.value)) return { key: 'searches.errorDate', vars: { filter: t.name, value: t.value } };
		}
		// Joplin gives SQLite the values of these in the wrong order.
		if (list.some(t => t.name === 'id') && list.some(t => t.name === 'tag' || t.name === 'resource')) return { key: 'searches.errorIdMix' };
		return null;
	}

	// How a search is run: { error } or { query (what Joplin gets), types,
	// completed, notebooks }. The last three are applied here, see matches():
	// - `types` ('note' / 'todo') and `completed` ('0' / '1'), all of which must
	//   hold. Type is never added to the query, because any filter next to plain
	//   words makes Joplin leave out the text found inside attachments.
	// - `notebooks`: null, or { include, exclude } (titles).
	// With `any:1`, `type:` and `iscompleted:` would be alternatives in Joplin,
	// and `notebook:` next to a word makes its SQL fail (it answers with no
	// notes), so all three leave the query. `notebook:` also does next to `id:`,
	// where Joplin mixes up their values.
	function plan(query, mode, type) {
		const error = check(query, mode);
		if (error) return { error };
		const base = normalize(query, mode);
		const list = terms(base.query);
		const valuesOf = name => list.filter(t => t.name === name).map(t => t.value);
		const p = {
			query: base.query,
			types: valuesOf('type').concat(type === 'note' || type === 'todo' ? [type] : []),
			completed: valuesOf('iscompleted'),
			notebooks: null,
		};
		const any = base.queryMode === 'any';
		const own = any ? ['type', 'iscompleted', 'notebook'] : list.some(t => t.name === 'id') ? ['notebook'] : [];
		const rest = without(base.query, t => own.includes(t.name));
		// Nothing but those: they all have to hold, which Joplin does without any:1.
		if (!rest || rest === base.query) return any && rest ? Object.assign(p, { query: 'any:1 ' + rest }) : p;
		p.query = (any ? 'any:1 ' : '') + rest;
		const titles = neg => list.filter(t => t.name === 'notebook' && t.neg === neg).map(t => (quoted(t.value) ? t.value.slice(1, -1) : t.value));
		if (list.some(t => t.name === 'notebook')) p.notebooks = { include: titles(false), exclude: titles(true) };
		return p;
	}

	// The ids of the notebooks with one of these titles (as in SQL LIKE: * and %
	// stand for any text, _ for one character) and of everything below them.
	function notebooksTitled(folders, titles) {
		const like = titles.map(t => new RegExp('^' + t.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/[*%]/g, '.*').replace(/_/g, '.') + '$', 'is'));
		const out = new Set(folders.filter(f => like.some(re => re.test(f.title || ''))).map(f => f.id));
		for (let size = -1; out.size && size !== out.size;) {
			size = out.size;
			for (const f of folders) if (out.has(f.parent_id)) out.add(f.id);
		}
		return out;
	}

	// The notes that pass the part of plan() that is not left to Joplin.
	function matches(notes, p, folders) {
		const include = p.notebooks && p.notebooks.include.length ? notebooksTitled(folders, p.notebooks.include) : null;
		const exclude = p.notebooks && p.notebooks.exclude.length ? notebooksTitled(folders, p.notebooks.exclude) : null;
		return notes.filter(n => (!include || include.has(n.parent_id)) && (!exclude || !exclude.has(n.parent_id))
			&& p.types.every(t => t === (n.is_todo ? 'todo' : 'note'))
			&& p.completed.every(c => !!n.is_todo && !!n.todo_completed === (c === '1')));
	}

	// Whether only to-dos (or only notes) can match, whatever Type is chosen:
	// 'todo', 'note' or ''.
	function onlyType(query, mode) {
		const list = terms(query);
		const all = modeOf(query, mode) === 'all';
		if (list.some(t => (t.name === 'type' && t.value === 'todo') || t.name === 'iscompleted' || (all && t.name === 'due'))) return 'todo';
		return list.some(t => t.name === 'type' && t.value === 'note') ? 'note' : '';
	}

	// "not due:X" also finds to-dos without a due date (Joplin keeps 0 for
	// those), unless the query also asks for a due date.
	function lacksDueDate(query, mode) {
		const due = terms(query).filter(t => t.name === 'due');
		return modeOf(query, mode) === 'all' && due.some(t => t.neg) && !due.some(t => !t.neg);
	}

	// With any:1, "not tag:" and "not resource:" only find notes that have some
	// tag or attachment (Joplin starts from those).
	const missesWithout = (query, mode) => modeOf(query, mode) === 'any' && terms(query).some(t => t.neg && (t.name === 'tag' || t.name === 'resource'));

	// ---- the rows of the Advanced tab: { name, neg, value } -----------------
	// Quotes around a filter's value are not shown: build() adds them back. In
	// plain text they mean "these words together", so they stay.
	const rows = query => terms(query).filter(t => t.name !== 'any')
		.map(t => ({ name: t.name, neg: t.neg, value: t.name !== 'text' && quoted(t.value) ? t.value.slice(1, -1) : t.value }));

	function buildRow(row) {
		const value = String(row.value || '').trim();
		if (!value) return '';
		const head = (row.neg ? '-' : '') + (row.name === 'text' ? '' : row.name + ':');
		// Quotes only when the value would not come back as this one term.
		const back = terms(head + value);
		const plain = back.length === 1 && back[0].name === row.name && back[0].neg === !!row.neg && back[0].value === value;
		return plain ? head + value : head + '"' + value.replace(/"/g, '') + '"';
	}
	const build = list => (list || []).map(buildRow).filter(Boolean).join(' ');

	return { FILTERS, terms, modeOf, normalize, check, plan, matches, onlyType, lacksDueDate, missesWithout, rows, build };
});
