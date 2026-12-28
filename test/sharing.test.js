// Which sharing actions are offered, against the conditions of Joplin's commands.
const assert = require('assert');
const { readSharing, sharingView } = require('../.test-build/sharing.js');
const { versionAtLeast } = require('../.test-build/version.js');

const cache = JSON.stringify({
	shares: [
		{ id: 's1', type: 3, folder_id: 'mine', user: { id: 'me', email: 'me@example.com' } },
		{ id: 's2', type: 3, folder_id: 'theirs', user: { id: 'other', email: 'other@example.com' } },
		{ id: 's3', type: 1, note_id: 'n1', folder_id: '', user: { id: 'me', email: 'me@example.com' } },
		{ id: 's4', type: 4, folder_id: 'published', user: { id: 'me', email: 'me@example.com' } },
		null, { folder_id: 'broken' },
	],
	shareInvitations: [
		{ id: 'i1', share: { id: 's2' }, can_read: 1, can_write: 0, master_key: { content: 'secret' } },
		{ id: 'i2', share: { id: 's9' }, can_read: 1, can_write: 1 },
		{ id: 'i3', share: { id: 's1' }, can_read: 1, can_write: 0 }, // own share: never read-only
		null, {},
	],
});
const input = over => ({ target: 9, userId: 'me', accountType: 0, shareCache: cache, version: '3.8.6', ...over });
const folders = [
	{ id: 'plain', parent_id: '', share_id: '' },
	{ id: 'plainSub', parent_id: 'plain', share_id: '' },
	{ id: 'published', parent_id: '', share_id: '' },
	{ id: 'mine', parent_id: '', share_id: 's1' },
	{ id: 'mineSub', parent_id: 'mine', share_id: 's1' },
	{ id: 'theirs', parent_id: '', share_id: 's2' },
	{ id: 'theirsSub', parent_id: 'theirs', share_id: 's2' },
	{ id: 'unknown', parent_id: '', share_id: 's9' },
	{ id: 'publishedSub', parent_id: 'published', share_id: '' },
	{ id: 'publishedElsewhere', parent_id: '', share_id: '', is_shared: 1 },
];
const view = over => sharingView(readSharing(input(over)), folders);

// Only Joplin Server (9), Joplin Cloud (10) and Joplin Server Business (11).
for (const target of [0, 2, 3, 5, 6, 7, 8, undefined, null, '']) assert.strictEqual(view({ target }), null, `target ${target}`);
for (const target of [9, 10, 11, '9']) assert(view({ target }), `target ${target}`);

assert.deepStrictEqual(view(), {
	share: true, publish: true, blocked: ['mineSub', 'theirs', 'theirsSub', 'unknown'], leave: ['theirs'],
	shared: ['mine', 'theirs', 'unknown'],
	published: ['published', 'publishedElsewhere', 'publishedSub'],
	readOnly: ['theirs', 'theirsSub'],
});
assert.deepStrictEqual(view({ userId: '' }).readOnly, [], 'no user id: Joplin does not check');

// A Joplin Cloud Basic account can't share; the setting means nothing on other targets.
assert.strictEqual(view({ target: 10, accountType: 1 }).share, false);
assert.strictEqual(view({ target: 10, accountType: 1 }).publish, true);
assert.strictEqual(view({ target: 10, accountType: 2 }).share, true);
assert.strictEqual(view({ target: 9, accountType: 1 }).share, true);

// Publish notebook came with 3.7.10.
assert.strictEqual(view({ version: '3.6.16' }).publish, false);
assert.strictEqual(view({ version: '3.7.10' }).publish, true);
assert.deepStrictEqual(
	['3.7.9', '3.7.10', '3.7.24', '3.10.0', '4.0.0', '3.8.6-dev', '3.2', ''].map(v => versionAtLeast(v, '3.7.10')),
	[false, true, true, true, true, true, false, false],
);

// Owner unknown (no or unreadable cache, no user id): Leave is never offered.
for (const over of [{ shareCache: null }, { shareCache: '' }, { shareCache: '{bad' }, { shareCache: 'null' }, { shareCache: '{"shares":{}}' }, { userId: '' }]) {
	const v = view(over);
	assert.deepStrictEqual(v.leave, [], JSON.stringify(over));
	assert(v.blocked.includes('mine') && v.blocked.includes('theirs') && !v.blocked.includes('plain'), JSON.stringify(over));
}

// The cache's e-mail addresses and keys go no further.
assert(!/@|secret/.test(JSON.stringify(readSharing(input()))));

console.log('sharing tests passed');
