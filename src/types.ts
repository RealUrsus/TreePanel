// What Joplin's data API returns, what the panel sends, and Tree Panel's settings.

export interface Folder { id: string; title: string; parent_id: string; updated_time: number; encryption_applied: number; }
export interface Note { id: string; title: string; parent_id: string; is_todo: number; todo_completed: number; user_updated_time: number; user_created_time: number; encryption_applied: number; markup_language: number; }
export interface Tag { id: string; title: string; }

// Rows as the API gives them: only the fields asked for are there.
export interface IdRow { id: string; }
export interface FolderRow extends Folder { deleted_time: number; created_time: number; share_id: string; is_shared: number; }
export interface IconRow { id: string; icon: string; }
export interface NoteRow extends Note { deleted_time: number; is_conflict: number; conflict_original_id: string; created_time: number; }
export interface TagRow extends Tag { updated_time: number; encryption_applied: number; }

// GET events.
export interface NoteEvent { item_type: number; item_id: string; type: number; created_time?: number; source?: number; }
export interface EventPage { items: NoteEvent[]; cursor: string; has_more: boolean; }

// A message from a webview: its fields are checked where they are used.
export interface PanelMessage { name: string; [field: string]: unknown; }

export interface Settings {
	theme: string;
	textColor: string;
	backgroundColor: string;
	fontFamily: string;
	customFontFamily: string;
	fontSize: number;
	showNotebookIcons: boolean;
	showNoteCounts: boolean;
	showCompletedTodos: boolean;
	uncompletedTodosOnTop: boolean;
	showFavorites: boolean;
	showRecent: boolean;
	recentCount: number;
	showSearches: boolean;
	showArchive: boolean;
	showTrash: boolean;
	showTags: boolean;
	showSyncButton: boolean;
	showFilter: boolean;
	searchScope: string;
	resetPlugin: boolean;
	// Hidden
	syncState: string;
	setupDone: boolean;
	history: string;
	sortMode: string;
	folderSortMode: string;
	viewMode: string;
	showEmptyTags: boolean;
	expandedFolders: string;
	recentOpened: boolean;
	favoritesOpened: boolean;
	searchesOpened: boolean;
}
export type SettingKey = keyof Settings;
