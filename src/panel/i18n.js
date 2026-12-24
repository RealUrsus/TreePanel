// Translations: finds the language for Joplin's `locale` setting and fills in
// texts. Used by the plugin (index.ts), the panel (panel.js) and the tests, so
// it has no dependencies and no DOM. The texts are in src/locales/*.json, one
// file per language: { key: text } or, for texts that depend on a number `n`,
// { key: { "=1": …, one: …, few: …, many: …, other: … } } (the plural forms of
// Intl.PluralRules; "=1" is for exactly 1 and wins over them).
(function(root, factory) {
	if (typeof module === 'object' && module.exports) module.exports = factory();
	else root.TreePanelI18n = factory();
})(typeof self !== 'undefined' ? self : this, () => {
	const DEFAULT = 'en';
	const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

	// The language file for a Joplin locale ('es_ES'): the file with that exact
	// name, else the one of the language ('es'), else English. Chinese has only
	// 'zh_CN' (Simplified), so 'zh_TW' (Traditional) gets English.
	function match(locale, available) {
		const name = String(locale || '').replace(/-/g, '_');
		if (available.includes(name)) return name;
		const language = name.split('_')[0].toLowerCase();
		return available.includes(language) ? language : DEFAULT;
	}

	// 'es_ES' -> 'es-ES' for Intl; undefined (the system's) if Intl refuses it.
	function tag(locale) {
		try {
			return Intl.getCanonicalLocales(String(locale || '').replace(/_/g, '-'))[0];
		} catch (_e) {
			return undefined;
		}
	}

	// What a translator needs for one language. `fallback`: the English texts it
	// lacks. `keep`: which keys to include (all without it).
	function pack(locale, languages, keep) {
		const language = match(locale, Object.keys(languages));
		const strings = {};
		const fallback = {};
		for (const key of Object.keys(languages[DEFAULT])) {
			if (keep && !keep(key)) continue;
			if (has(languages[language], key)) strings[key] = languages[language][key];
			else fallback[key] = languages[DEFAULT][key];
		}
		return { locale: String(locale || ''), language, strings, fallback };
	}

	function translator(data) {
		const { locale, language, strings, fallback } = Object.assign({ locale: '', language: DEFAULT, strings: {}, fallback: {} }, data);
		const rules = { own: new Intl.PluralRules(tag(language)), en: new Intl.PluralRules(DEFAULT) };
		// The text for a key with its {names} filled in from `vars`. `vars.n`
		// chooses the plural form. An unknown key comes back as it is.
		function tr(key, vars) {
			const own = has(strings, key);
			let text = own ? strings[key] : fallback[key];
			if (text && typeof text === 'object') {
				const n = Number(vars && vars.n) || 0;
				const form = (own ? rules.own : rules.en).select(n);
				text = has(text, '=' + n) ? text['=' + n] : has(text, form) ? text[form] : text.other;
			}
			if (typeof text !== 'string') return key;
			// One pass, so a title that contains "{n}" is left alone.
			return text.replace(/\{(\w+)\}/g, (all, name) => (vars && has(vars, name) ? String(vars[name]) : all));
		}
		// ['a', 'b', 'c'] -> 'a and b and c'
		const and = list => (list.length ? list.reduce((a, b) => tr('list.and', { a, b })) : '');
		return { tr, and, language, langTag: tag(language), localeTag: tag(locale) };
	}

	return { match, pack, translator };
});
