const assert = require('assert');
const Q = require('../src/panel/query.js');
const eq = assert.deepStrictEqual;
const cut = q => Q.terms(q).map(t => [t.name, t.neg, t.value]);
const err = (q, mode) => { const e = Q.check(q, mode); return e && e.key; };

// cut the way Joplin's filterParser.ts does (its own test cases among these)
eq(cut('abcd'), [['text', false, 'abcd']]);
eq(cut('abcd efgh'), [['text', false, 'abcd'], ['text', false, 'efgh']]);
eq(cut('"abcd efgh" -foo'), [['text', false, '"abcd efgh"'], ['text', true, 'foo']]);
eq(cut('title:abcd -body:"foo bar"'), [['title', false, 'abcd'], ['body', true, '"foo bar"']]);
eq(cut('sourceurl:https://www.google.com'), [['sourceurl', false, 'https://www.google.com']]);
eq(cut('foo:bar http://x.y tga:work'), [['text', false, 'foo:bar'], ['text', false, 'http://x.y'], ['text', false, 'tga:work']]);
eq(cut('TAG:Work Any:1'), [['tag', false, 'Work'], ['any', false, '1']]);
eq(cut('tag: work'), [['tag', false, 'work']]);
eq(cut('tag:'), []);
eq(cut('"open quote'), [['text', false, '"open quote"']]);
eq(cut('-"not this"'), [['text', true, '"not this"']]);
eq(cut('  a   b  '), [['text', false, 'a'], ['text', false, 'b']]);

// any: belongs to the switch; the rest stays as typed
eq(Q.normalize('any:1 cat  "big dog"', 'all'), { query: 'cat "big dog"', queryMode: 'any' });
eq(Q.normalize('cat any:0', 'any'), { query: 'cat', queryMode: 'all' });
eq(Q.normalize(' cat  dog ', 'any'), { query: 'cat  dog', queryMode: 'any' });

// what Joplin would answer with every note, or none
for (const q of ['', '   ', 'tag:', 'any:1', '/']) assert.strictEqual(err(q), 'searches.errorEmpty', q);
eq(Q.check('-type:todo'), { key: 'searches.errorNegated', vars: { filter: 'type' } });
assert.strictEqual(err('-iscompleted:1'), 'searches.errorNegated');
for (const q of ['type:todos', 'type:TODO', 'type:"todo"']) assert.strictEqual(err(q), 'searches.errorType', q);
assert.strictEqual(err('iscompleted:yes'), 'searches.errorCompleted');
for (const q of ['due:tomorrow', 'created:2026-01-01', 'updated:day', 'due:"day+7"', '-due:7']) assert.strictEqual(err(q), 'searches.errorDate', q);
for (const q of ['due:day+7', '-due:Day-7', 'created:2026', 'created:202601', 'updated:20260101', 'foo', '-foo', '-tag:*', 'tga:x']) assert.strictEqual(err(q), null, q);
// basic search
for (const q of ['/tag:work', '/foo -bar', '/any:1 foo bar']) assert.strictEqual(err(q), 'searches.errorBasic', q);
assert.strictEqual(err('/foo', 'any'), 'searches.errorBasic');
assert.strictEqual(err('/foo title:bar'), null);
// values Joplin mixes up
for (const q of ['id:abc tag:x', '-resource:image/* id:abc']) assert.strictEqual(err(q), 'searches.errorIdMix', q);
for (const q of ['id:abc foo', 'notebook:Work id:abc']) assert.strictEqual(err(q), null, q);

// what is sent to Joplin, and what is filtered afterwards
const plan = (query, types = [], completed = [], notebooks = null) => ({ query, types, completed, notebooks });
eq(Q.plan('invoice', 'all', 'note'), plan('invoice', ['note']));
eq(Q.plan('type:todo invoice notebook:Work', 'all', 'both'), plan('type:todo invoice notebook:Work', ['todo']));
eq(Q.plan('invoice receipt', 'any', 'todo'), plan('any:1 invoice receipt', ['todo']));
eq(Q.plan('any:1 invoice receipt type:todo iscompleted:0', 'all', 'both'), plan('any:1 invoice receipt', ['todo'], ['0']));
eq(Q.plan('type:todo iscompleted:0', 'any', 'both'), plan('type:todo iscompleted:0', ['todo'], ['0']));
eq(Q.plan('notebook:Work -notebook:Old', 'any', 'both'), plan('notebook:Work -notebook:Old'));
eq(Q.plan('notebook:"My work" -notebook:Old a b', 'any', 'both'), plan('any:1 a b', [], [], { include: ['My work'], exclude: ['Old'] }));
eq(Q.plan('notebook:Work id:abc type:note', 'all', 'both'), plan('id:abc type:note', ['note'], [], { include: ['Work'], exclude: [] }));
eq(Q.plan('type:x', 'all', 'both').error.key, 'searches.errorType');

const folders = [{ id: 'w', title: 'Work', parent_id: '' }, { id: 'ws', title: 'Sub', parent_id: 'w' }, { id: 'wss', title: 'Deep', parent_id: 'ws' }, { id: 'h', title: 'Home (old)', parent_id: '' }];
const notes = [{ id: 'note', is_todo: 0, todo_completed: 0, parent_id: 'w' }, { id: 'open', is_todo: 1, todo_completed: 0, parent_id: 'wss' }, { id: 'done', is_todo: 1, todo_completed: 5, parent_id: 'h' }];
const pass = (q, mode, type) => Q.matches(notes, Q.plan(q, mode, type), folders).map(n => n.id).join(' ');
eq([['x', 'all', 'both'], ['x', 'all', 'note'], ['x', 'any', 'todo'], ['x iscompleted:0', 'any', 'both'], ['x iscompleted:1', 'all', 'todo'], ['type:todo', 'all', 'note']].map(a => pass(...a)), ['note open done', 'note', 'open done', 'open', 'done', '']);
eq(['x notebook:work', 'x -notebook:sub', 'x notebook:Work -notebook:Sub', 'x notebook:"home (old)"', 'x notebook:H*', 'x notebook:Wor_', 'x notebook:None', 'x notebook:Deep notebook:Home*'].map(q => pass(q, 'any', 'both')), ['note open', 'note done', 'note', 'done', 'done', 'note open', '', 'open done']);

// Type changes to To-do by itself
for (const [q, mode, want] of [['type:todo', 'all', 'todo'], ['foo iscompleted:0', 'any', 'todo'], ['due:day+0', 'all', 'todo'], ['foo due:day+0', 'any', ''], ['any:1 foo due:day+0', 'all', ''], ['type:note', 'all', 'note'], ['foo', 'all', '']]) {
	assert.strictEqual(Q.onlyType(q, mode), want, `${q} (${mode})`);
}
eq(['-due:day+7', 'due:1971 -due:day+7', 'due:day+7', 'foo'].map(q => Q.lacksDueDate(q, 'all')), [true, false, false, false]);
assert.strictEqual(Q.lacksDueDate('-due:day+7', 'any'), false);

eq([['foo -tag:x', 'any'], ['-resource:image/*', 'any'], ['foo -tag:x', 'all'], ['tag:x', 'any']].map(a => Q.missesWithout(...a)), [true, true, false, false]);

// rows and back
const row = (name, value, neg = false) => ({ name, neg, value });
eq(Q.rows('any:1 tag:"to do" -"big dog" invoice'), [row('tag', 'to do'), row('text', '"big dog"', true), row('text', 'invoice')]);
eq(Q.build([row('tag', 'to do'), row('text', 'big dog', true), row('text', ''), row('due', 'day+7', true)]), 'tag:"to do" -"big dog" -due:day+7');
eq(Q.build([row('text', 'type:todo')]), '"type:todo"', 'plain text never turns into a filter');
eq(Q.build([row('text', '-x')]), '"-x"');
eq(Q.build([row('tag', 'a "b" c')]), 'tag:"a b c"');
for (const q of ['invoice', '-tag:*', 'notebook:"My work" invoice', '-title:"a b" "x y" -z', 'sourceurl:https://a.b/c', 'resource:image/*', 'tag:a:b', '/foo bar', 'tag:""x']) {
	eq(Q.rows(Q.build(Q.rows(q))), Q.rows(q).filter(r => r.value), q);
}
assert.strictEqual(Q.build(Q.rows('notebook:"My work" -invoice "a b"')), 'notebook:"My work" -invoice "a b"');

console.log('query tests passed');
