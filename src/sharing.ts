// What Joplin's sharing means for each notebook: the sharing actions it gets,
// its Shared and Published icons, and whether it is read-only. The rules are
// Joplin's own: the `enabledCondition`s of its commands (showShareFolderDialog,
// leaveSharedFolder, showPublishFolderDialog, showShareNoteDialog), which
// joplin.commands.execute() does not check, its sidebar (icons) and
// itemIsReadOnlySync() (read-only).
// Pure logic, unit tested in test/sharing.test.js.
import { withDescendants } from './folders';
import { versionAtLeast } from './version';

// Joplin Server, Joplin Cloud, Joplin Server Business (SAML): the only
// synchronisation targets that can share and publish.
const SHARING_TARGETS = [9, 10, 11];
const JOPLIN_CLOUD = 10;
const CLOUD_BASIC_ACCOUNT = 1; // can publish, but not share notebooks
const PUBLISHED_FOLDER = 4; // the share type of a published notebook

// The first Joplin with "Publish notebook" (showPublishFolderDialog).
const PUBLISH_NOTEBOOK_VERSION = '3.7.10';

export interface SharingInput {
	target: unknown; // sync.target
	userId: unknown; // sync.userId
	accountType: unknown; // sync.10.accountType
	shareCache: unknown; // sync.shareCache: Joplin's share state, as JSON
	version: string; // Joplin's version
}

// Ids only: see readCache().
export interface Sharing {
	canShare: boolean;
	canPublishNotebooks: boolean;
	userId: string;
	owners: Record<string, string>; // shared notebook id -> user id of its owner
	published: string[]; // ids of published notebooks
	readOnlyShares: string[]; // ids of shares the user may only read
}

export interface SharedFolder { id: string; parent_id: string; share_id: string; is_shared: number; }

// What the panel needs.
export interface SharingView {
	share: boolean; // Share notebook is available at all
	publish: boolean; // Publish notebook is available at all
	blocked: string[]; // notebooks that can be neither shared nor published
	leave: string[]; // notebooks shared by someone else
	shared: string[]; // the top-level notebook of each share: Shared icon, and it can't be moved
	published: string[]; // published, or inside a published notebook: Published icon
	readOnly: string[]; // notebooks whose contents the user can't change
}

// The part of Joplin's share state used here. Not ours, so nothing in it is taken for granted.
interface ShareCache {
	shares?: { id?: unknown; folder_id?: unknown; type?: unknown; user?: { id?: unknown } }[];
	shareInvitations?: { can_write?: unknown; share?: { id?: unknown } }[];
}

// The share cache also holds e-mail addresses and encryption keys: only the
// ids are taken from it, and nothing else may be kept, logged or sent on.
function readCache(shareCache: unknown, userId: string) {
	const out = { owners: {} as Record<string, string>, published: [] as string[], readOnlyShares: [] as string[] };
	let cache: ShareCache | null;
	try { cache = JSON.parse(String(shareCache || '{}')); } catch (_e) { return out; }
	const listOf = <T>(x: T[] | undefined): T[] => (Array.isArray(x) ? x.filter(Boolean) : []);
	const isId = (x: unknown): x is string => typeof x === 'string' && !!x;
	const mine = new Set<string>();
	for (const s of listOf(cache?.shares)) {
		if (isId(s.id) && userId && s.user?.id === userId) mine.add(s.id);
		if (!isId(s.folder_id)) continue;
		if (isId(s.user?.id) && !(s.folder_id in out.owners)) out.owners[s.folder_id] = s.user.id;
		if (s.type === PUBLISHED_FOLDER) out.published.push(s.folder_id);
	}
	if (!userId) return out; // Joplin checks nothing without it
	for (const i of listOf(cache?.shareInvitations)) {
		if (isId(i.share?.id) && !i.can_write && !mine.has(i.share.id)) out.readOnlyShares.push(i.share.id);
	}
	return out;
}

export const canTargetShare = (target: unknown) => SHARING_TARGETS.includes(Number(target));

// null: the synchronisation target can't share anything.
export function readSharing(input: SharingInput): Sharing | null {
	if (!canTargetShare(input.target)) return null;
	const userId = String(input.userId || '');
	return {
		canShare: !(Number(input.target) === JOPLIN_CLOUD && Number(input.accountType) === CLOUD_BASIC_ACCOUNT),
		canPublishNotebooks: versionAtLeast(input.version, PUBLISH_NOTEBOOK_VERSION),
		userId,
		...readCache(input.shareCache, userId),
	};
}

// The top-level notebook of a share. Joplin never moves it (Folder.canNestUnder),
// but the data API would.
export const isShareRoot = (f: { parent_id: string; share_id: string }) => !!f.share_id && !f.parent_id;

// `share_id` is set on a shared notebook and on everything below it; only the
// top-level one is the share itself. Its owner can share and publish it, others
// can leave it. Notebooks inside a share get none of the three.
// Joplin offers Leave when it does not know the owner either. Here neither side
// is offered then: the owner would be invited to leave their own notebook.
export function sharingView(sharing: Sharing | null, folders: SharedFolder[]): SharingView | null {
	if (!sharing) return null;
	const view: SharingView = { share: sharing.canShare, publish: sharing.canPublishNotebooks, blocked: [], leave: [], shared: [], published: [], readOnly: [] };
	const readOnlyShares = new Set(sharing.readOnlyShares);
	const published = new Set(sharing.published);
	for (const f of folders) {
		// Published on another device, and not in the cache yet.
		if (f.is_shared && !f.share_id) published.add(f.id);
		if (!f.share_id) continue;
		if (readOnlyShares.has(f.share_id)) view.readOnly.push(f.id);
		if (isShareRoot(f)) view.shared.push(f.id);
		const owner = isShareRoot(f) ? sharing.owners[f.id] || '' : '';
		const known = !!owner && !!sharing.userId;
		if (known && owner === sharing.userId) continue;
		view.blocked.push(f.id);
		if (known) view.leave.push(f.id);
	}
	if (published.size) view.published = withDescendants(folders, folders.filter(f => published.has(f.id)).map(f => f.id));
	return view;
}
