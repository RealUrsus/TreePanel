// The language files against English and the code, and the translator itself.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const I18n = require('../src/panel/i18n.js');

const dir = path.join(__dirname, '../src/locales');
const languages = {};
for (const f of fs.readdirSync(dir)) languages[path.basename(f, '.json')] = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
const en = languages.en;
const FORMS = ['zero', 'one', 'two', 'few', 'many', 'other'];
const forms = v => (typeof v === 'string' ? [v] : Object.values(v));
const names = s => Array.from(new Set((s.match(/\{\w+\}/g) || []))).sort();

// A partial translation is fine (English fills in); wrong keys, placeholders,
// plural forms or HTML are not.
for (const [lang, strings] of Object.entries(languages)) {
	for (const [key, value] of Object.entries(strings)) {
		const at = `${lang}.json, ${key}`;
		assert(key in en, `${at}: not in en.json`);
		const expected = names(forms(en[key]).join(' ')).filter(n => n !== '{n}');
		const allowed = names(forms(en[key]).join(' ')).concat('{n}');
		if (typeof value !== 'string') {
			assert('other' in value, `${at}: needs "other"`);
			for (const form of Object.keys(value)) assert(form === '=1' || FORMS.includes(form), `${at}: unknown plural form "${form}"`);
			if ('one' in value) {
				const rules = new Intl.PluralRules(lang.replace('_', '-'));
				for (let n = 0; n <= 200; n++) assert(rules.select(n) in value, `${at}: needs the plural form "${rules.select(n)}" (${n})`);
			}
		}
		for (const text of forms(value)) {
			assert(typeof text === 'string' && text.trim(), `${at}: empty`);
			assert(!/[<>&]/.test(text.replace(/ > /g, ' ')), `${at}: no HTML`);
			for (const n of expected) assert(text.includes(n), `${at}: ${n} is missing`);
			for (const n of names(text)) assert(allowed.includes(n), `${at}: unknown ${n}`);
		}
	}
	const missing = Object.keys(en).filter(k => !(k in strings));
	if (missing.length) console.log(`${lang}.json: ${missing.length} texts not translated (shown in English): ${missing.join(', ')}`);
}

// Every key used in the code exists, and every key is used.
const code = ['index.ts', 'settings.ts', 'panel/panel.js', 'panel/i18n.js', 'panel/query.js', 'panel/tagsbox.js', 'panel/searchdialog.js'].map(f => fs.readFileSync(path.join(__dirname, '../src', f), 'utf8')).join('\n');
for (const m of code.matchAll(/\btr\('([^']+)'/g)) assert(m[1] in en, `tr('${m[1]}'): not in en.json`);
for (const key of Object.keys(en)) {
	const dynamic = key === 'conflicts.attachmentsFolder';
	assert(dynamic || code.includes(`'${key}'`), `${key}: not used`);
}

// Which language a Joplin locale gets.
const available = Object.keys(languages);
const match = l => I18n.match(l, available);
assert.deepStrictEqual(['en_GB', 'en_US', 'es_ES', 'ru_RU', 'zh_CN', 'zh-CN'].map(match), ['en', 'en', 'es', 'ru', 'zh_CN', 'zh_CN']);
assert.deepStrictEqual(['zh_TW', 'de_DE', 'bs_BA', '', undefined, null].map(match), ['en', 'en', 'en', 'en', 'en', 'en']);

// Plurals and filling in.
const tr = locale => I18n.translator(I18n.pack(locale, languages)).tr;
const ru = tr('ru_RU');
assert.deepStrictEqual([1, 2, 5, 11, 21, 22, 0].map(n => ru('count.notes', { n })), ['1 заметка', '2 заметки', '5 заметок', '11 заметок', '21 заметка', '22 заметки', '0 заметок']);
assert.strictEqual(ru('menu.exportNotes', { n: 1 }), 'Экспортировать заметку');
assert.strictEqual(ru('menu.exportNotes', { n: 21 }), 'Экспортировать 21 заметку');
assert.strictEqual(tr('en_US')('menu.tags', { n: 1 }), 'Tags');
assert.strictEqual(tr('es_ES')('count.notes', { n: 2 }), '2 notas');
assert.strictEqual(tr('de_DE')('count.notes', { n: 1 }), '1 note');
assert.strictEqual(tr('en_GB')('dialog.trashNotebook', { title: '{contents} $& x', contents: '1 note' }), 'Move the notebook "{contents} $& x" and everything in it (1 note) to the trash?');
assert.strictEqual(I18n.translator(I18n.pack('es', languages)).and(['a', 'b', 'c']), 'a y b y c');

// A partial language: English texts with English plurals. An odd locale is harmless.
const partial = I18n.translator(I18n.pack('fa_IR', { en, fa: { 'common.cancel': 'X' } }));
assert.strictEqual(partial.tr('common.cancel'), 'X');
assert.strictEqual(partial.tr('count.notes', { n: 0 }), '0 notes');
assert.strictEqual(I18n.translator(I18n.pack('%%', languages)).tr('common.ok'), 'OK');
assert.strictEqual(I18n.translator(undefined).tr('some.key'), 'some.key');
const panelOnly = I18n.pack('ru_RU', languages, k => !k.startsWith('settings.'));
assert(!('settings.theme' in panelOnly.strings) && 'menu.rename' in panelOnly.strings);

console.log('i18n tests passed');
