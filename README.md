# Tree Panel

An Obsidian-like file explorer for Joplin. Notebooks and notes appear in one collapsible tree, the way Obsidian shows folders and files, and that single panel replaces both Joplin's sidebar and its note list.

![Tree Panel](https://raw.githubusercontent.com/RealUrsus/TreePanel/main/screenshots/Tree%20Panel%20-%20Icons%20Option.png)

[Plugin page](https://joplinapp.org/plugins/plugin/real.ursus-tree.panel/) · [Source](https://github.com/RealUrsus/TreePanel) · [Report a problem](https://github.com/RealUrsus/TreePanel/issues)

> **New in 1.0.4:** Joplin's Trash at the bottom of the tree, full keyboard navigation, a New to-do button, Note properties in the right-click menu, and a red marker next to the [synchronisation button](#synchronisation-button) when a synchronisation finds conflicts.

## Like Obsidian's file explorer

If you have used Obsidian, you already know how this works:

- Notebooks are folders and notes are files, all in one tree with indent guides
- Click a notebook to open it; the arrow expands and collapses it
- The open note is highlighted, and the notebooks above it open automatically
- Drag and drop notes and notebooks to reorganise them
- Back and forward buttons step through the notes you opened

## More room for your notes

Joplin normally uses three columns. Tree Panel needs only one:

| Joplin's default layout | With Tree Panel |
| --- | --- |
| Sidebar · Note list · Editor | Tree · Editor |

With Joplin's default layout the editor gains about 500 px. The tree has everything you would otherwise open those columns for: search, sort, new note, new to-do, new notebook, the Trash and synchronisation.

## Synchronisation button

![Synchronisation button](https://raw.githubusercontent.com/RealUrsus/TreePanel/main/screenshots/Tree%20Panel%20-%20Sync.png)

The button at the right end of the toolbar works like the one in Joplin's sidebar: click it to synchronise. Its icon shows the current state:

| Icon | Meaning |
| --- | --- |
| Cloud with a check mark | Everything is synchronised |
| Blue cloud with an arrow | There are changes that have not been sent yet |
| Spinning arrows | Synchronising now |
| Red cloud with "!" | The last synchronisation failed |

Hover it to see when the last successful synchronisation finished. The button is hidden when synchronisation is not set up, and you can turn it off in the options.

When a synchronisation finds **conflicts**, a red icon with broken arrows appears just before the button. Hover it to see which notes changed on two devices and which attachments conflict, with what to do about them. Click it to open the first one. It disappears once every conflict is resolved.

## Features

**Find**
- Filter box: narrows the tree by title as you type and highlights the match
- Search box: searches the text of all notes, with Joplin's search syntax (Ctrl/Cmd+F in the panel)
- Sort notes by title, modified time or created time, in either direction

**Organize**
- Toolbar buttons for New note, New to-do and New notebook
- Right-click for New note, New to-do, New sub-notebook, Rename, Move to notebook, Edit tags, Copy Markdown link, Note properties and Delete
- Select several items with Ctrl+click or Shift+click (Cmd on macOS) and act on all of them
- Keyboard navigation: click the tree (or press ↓ in the filter or search box), then ↑/↓ and Home/End to move and open, ←/→ to collapse and expand, Enter to open a note in the editor, F2 to rename, Delete to move to the Trash, Shift+↑/↓ and Ctrl/Cmd+A to select
- Drop a notebook on the toolbar to make it top level; drag a note into the editor to insert a link to it
- Delete always asks first and moves items to Joplin's Trash
- Trash at the bottom of the tree, as in Joplin's sidebar: open trashed notes, restore them, delete them permanently, or empty the Trash (right-click; Delete in the Trash also deletes permanently, after a confirmation). Drop items on it to delete them. It can be turned off in the options

**Appearance**
- Original themes from Joplin (Light, Dark, OLED Dark, Solarized, Dracula, Nord, Aritim Dark) and the new Tree Panel theme (default), plus custom text and background colors
- Any installed font and size (Ctrl/Cmd + scroll also changes the size)
- Notebook icons as set in Joplin (emoji or image), and optional note counts

Settings are in Tools > Options > Tree Panel. The tree remembers which notebooks are open, your sort order and your history, and updates itself when notes change, including after a synchronisation.

## Install

1. In Joplin, go to Tools > Options > Plugins (Joplin > Settings > Plugins on macOS).
2. Search for "Tree Panel", click Install, and restart Joplin.

## Use it instead of the sidebar and the note list

On first start the plugin offers to do this for you. You can also run **View > Replace sidebar and note list with file tree** at any time. It hides the sidebar and the note list and opens Joplin's layout editor. Drag the **Tree Panel** item to the far left, then click **Done** (or press Escape). Joplin remembers the position.

To get them back, use View > Toggle sidebar and View > Toggle note list.

Commands (assignable in Keyboard Shortcuts):

- **Toggle file tree panel** (default Ctrl/Cmd+Shift+E)
- **Tree Panel: search**
- **Tree Panel: go back in note history**
- **Tree Panel: go forward in note history**

## Limitations

- Joplin does not let plugins move panels, so the one-time drag to the left is manual.
- Notebooks always sort by name. Date sorting applies to notes only.
- Desktop only.

## Development

```
npm ci
npm test
npm run dist
```

`npm run dist` writes the plugin archive (`real.ursus-tree.panel.jpl`) and its metadata (`real.ursus-tree.panel.json`) to `publish/`.

## License

MIT
