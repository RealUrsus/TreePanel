// Joplin's main window layout (setting `ui.layout`): a root row whose children
// are columns, or containers holding several items stacked in one column.
// Pure logic, unit tested in test/layout.test.js.

export interface LayoutItem {
	key: string;
	visible?: boolean;
	width?: number;
	height?: number;
	children?: LayoutItem[];
	[prop: string]: unknown;
}

// Joplin's columns the tree replaces.
export const REPLACED_COLUMNS = ['sideBar', 'noteList'];

// Wide enough for the default toolbar on one line: 10 buttons of 26.7px (Tags
// view's switch included), gaps, padding and Joplin's 5px resize handle, about
// 311px. The conflict icon (hidden at first) doesn't fit and wraps. The buttons
// keep their size when the font size changes. Update it when a button is added.
export const TOOLBAR_WIDTH = 315;

export function findItem(item: LayoutItem | null | undefined, key: string): LayoutItem | null {
	if (!item) return null;
	if (item.key === key) return item;
	for (const child of item.children || []) {
		const found = findItem(child, key);
		if (found) return found;
	}
	return null;
}

// The list without `key`. A container left with one item is replaced by that
// item, as Joplin does when an item is moved out of it.
function without(items: LayoutItem[], key: string): LayoutItem[] {
	const out: LayoutItem[] = [];
	for (const item of items) {
		if (!item || item.key === key) continue;
		if (!item.children) { out.push(item); continue; }
		const children = without(item.children, key);
		if (children.length === 1) {
			const only = { ...children[0] };
			delete only.height;
			if (item.width) only.width = item.width;
			out.push(only);
		} else if (children.length) {
			out.push({ ...item, children });
		}
	}
	return out;
}

function hide(items: LayoutItem[], keys: string[]): LayoutItem[] {
	return items.map(item => {
		if (item.children) return { ...item, children: hide(item.children, keys) };
		return keys.includes(item.key) ? { ...item, visible: false } : item;
	});
}

// The root's children with the panel as the first column and the sidebar and
// the note list hidden. Null when the layout is not one we understand.
export function treeFirstChildren(layout: LayoutItem | null | undefined, panelKey: string): LayoutItem[] | null {
	if (!layout || !layout.key || !Array.isArray(layout.children)) return null;
	const mine = findItem(layout, panelKey);
	if (!mine || !findItem(layout, 'editor')) return null;
	const first: LayoutItem = { ...mine, visible: true, width: mine.width || TOOLBAR_WIDTH };
	delete first.height;
	return [first, ...hide(without(layout.children, panelKey), REPLACED_COLUMNS)];
}

// Whether the sidebar or the note list is shown. A layout that can't be read or
// doesn't name them counts as shown: that is Joplin's default.
export function columnsShown(layout: LayoutItem | null | undefined): boolean {
	const found = REPLACED_COLUMNS.map(key => findItem(layout, key)).filter(Boolean);
	return !found.length || found.some(item => item?.visible !== false);
}

// Whether the layout already is what treeFirstChildren() asks for.
export function isTreeFirst(layout: LayoutItem | null | undefined, panelKey: string): boolean {
	const first = layout && layout.children && layout.children[0];
	if (!first || first.key !== panelKey || first.visible === false) return false;
	return REPLACED_COLUMNS.every(key => {
		const item = findItem(layout, key);
		return !item || item.visible === false;
	});
}

// Whether the panel is a column of its own, too narrow for its toolbar. False
// when it is stacked with others (the width is the container's) or has no
// width (it fills the space left).
export function toolbarWraps(layout: LayoutItem | null | undefined, panelKey: string): boolean {
	const mine = ((layout && layout.children) || []).find(item => item && item.key === panelKey);
	return !!mine && mine.visible !== false && typeof mine.width === 'number' && mine.width < TOOLBAR_WIDTH;
}
