# Tree Panel

An Obsidian-like file explorer for Joplin. Notebooks and notes appear in one collapsible tree, the way Obsidian shows folders and files, and that single panel replaces both Joplin's sidebar and its note list.

![Tree Panel](https://raw.githubusercontent.com/RealUrsus/TreePanel/main/screenshots/Tree%20Panel%20-%20Icons%20Option.png)

[Plugin page](https://joplinapp.org/plugins/plugin/real.ursus-tree.panel/) · [Source](https://github.com/RealUrsus/TreePanel) · [Report a problem](https://github.com/RealUrsus/TreePanel/issues)

> **New in 1.1.0:**
> - [Recent](#recent) at the top of the tree: your most recently modified notes, newest first, like Joplin's "All notes" sorted by modified time. Choose how many (10, 25, 50, 100 or all) or turn it off in the options. Collapse all and Expand all now include Recent and the Trash.
> - More in the [right-click menu](#right-click-menu): Duplicate, Switch between note and to-do, Open in new window, Toggle external editing, Copy external link, Export, and Edit notebook (title and icon). Duplicate, Switch, Export and Copy links also work on a multiselection.
> - [To-do options](#to-dos): show or hide completed to-dos, and list uncompleted to-dos first.
> - Notes and notebooks that are not decrypted yet show a lock and "Encrypted" instead of "Untitled", and update once decryption finishes.
>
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

With Joplin's default layout the editor gains about 500 px. The tree has everything you would otherwise open those columns for: your most recent notes, search, sort, to-do options, new note, new to-do, new notebook, export, the Trash and synchronisation.

## Recent

The **Recent** node at the top of the tree, above your notebooks, lists the notes you modified last, newest first. It is Joplin's "All notes" sorted by modified time, cut to the number you choose, so the notes you work on are always one click away. A line separates it from your notebooks, as another separates the Trash at the bottom.

- Choose how many in Tools > Options > Tree Panel > Recent notes: 10, 25 (default), 50, 100 or All. Turn it off with Show Recent.
- A note you edit moves to the top. Notes edited on another device move up after a synchronisation. Nothing extra is stored or synchronised: Recent only sorts your notes.
- The notes in Recent are the notes themselves: open, rename, move, tag, copy a link or delete them as anywhere else in the tree. Delete moves the note to the Trash, after the usual confirmation.
- Opening a note from Recent leaves the rest of the tree as it is, and the arrow keys move within Recent. The open note is highlighted both in Recent and in its notebook.
- Recent is hidden while you type in the filter box, where every match already shows in its notebook. Collapse all and Expand all close and open it, along with the notebooks and the Trash.

## Right-click menu

Right-click a note or notebook for the same actions as in Joplin's sidebar and note list. Each one runs Joplin's own command, so it opens Joplin's own dialogs.

| Note | Notebook |
| --- | --- |
| ![Note actions](https://raw.githubusercontent.com/RealUrsus/TreePanel/main/screenshots/Tree%20Panel%20-%20Note%20Actions.png) | ![Notebook actions](https://raw.githubusercontent.com/RealUrsus/TreePanel/main/screenshots/Tree%20Panel%20-%20Notebook%20Actions.png) |

| On a note | On a notebook |
| --- | --- |
| Open in new window | New note, New to-do, New sub-notebook |
| Toggle external editing | Edit notebook (title and icon) |
| Rename, Move to notebook | Rename, Move to notebook |
| Duplicate, Switch to to-do / Switch to note | Export |
| Edit tags | Delete |
| Copy Markdown link, Copy external link | |
| Export, Note properties | |
| Delete | |

- **Export** opens a list of formats. Notes: PDF, Markdown, Markdown + Front Matter, HTML or RAW. Notebooks (with their sub-notebooks): JEX, Markdown, Markdown + Front Matter, HTML or RAW. You then choose the folder to export to. A JEX file is named after the notebook, and an existing file is never overwritten.
- **Copy external link** copies a `joplin://` link that opens the note from another application.
- **Toggle external editing** opens the note in the external editor set in Joplin's options, or stops editing it there.
- With several items selected (Ctrl/Cmd+click or Shift+click), the menu offers Duplicate, Switch between note and to-do, Edit tags, Copy links, Export, Move and Delete for all of them.
- Items in the Trash have their own menu: Restore and Delete permanently.

## To-dos

Two options, in the sort menu on the toolbar and in Tools > Options > Tree Panel, work like the ones in Joplin's View menu:

- **Show completed to-dos**: turn it off to hide to-dos that are done, in the tree, in Recent and in the note counts. Search results and the Trash still show them.
- **Uncompleted to-dos on top**: lists the to-dos that are not done first in each notebook, in the chosen sort order, then the other notes. Recent always stays in order of modification.

Both are on by default, as in Joplin.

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
- Recent at the top of the tree: your most recently modified notes, newest first, like Joplin's "All notes" sorted by modified time. Choose how many in the options (10, 25, 50, 100 or all; 25 by default), or turn it off. Notes edited on another device move up after a synchronisation
- Filter box: narrows the tree by title as you type and highlights the match
- Search box: searches the text of all notes, with Joplin's search syntax (Ctrl/Cmd+F in the panel)
- Sort notes by title, modified time or created time, in either direction. Optionally hide completed to-dos or list uncompleted to-dos first

**Organize**
- Toolbar buttons for New note, New to-do and New notebook
- [Right-click menu](#right-click-menu) with everything Joplin's sidebar and note list offer: Rename, Move, Duplicate, Switch between note and to-do, Edit tags, Copy Markdown or external link, Open in new window, Toggle external editing, Export, Edit notebook, Note properties, Delete
- Select several items with Ctrl+click or Shift+click (Cmd on macOS) and act on all of them
- Keyboard navigation: click the tree (or press ↓ in the filter or search box), then ↑/↓ and Home/End to move and open, ←/→ to collapse and expand, Enter to open a note in the editor, F2 to rename, Delete to move to the Trash, Shift+↑/↓ and Ctrl/Cmd+A to select
- Drop a notebook on the toolbar to make it top level; drag a note into the editor to insert a link to it
- Delete always asks first and moves items to Joplin's Trash
- Trash at the bottom of the tree, as in Joplin's sidebar: open trashed notes, restore them, delete them permanently, or empty the Trash (right-click; Delete in the Trash also deletes permanently, after a confirmation). Drop items on it to delete them. It can be turned off in the options

**Appearance**
- Original themes from Joplin (Light, Dark, OLED Dark, Solarized, Dracula, Nord, Aritim Dark) and the new Tree Panel theme (default), plus custom text and background colors
- Any installed font and size (Ctrl/Cmd + scroll also changes the size)
- Notebook icons as set in Joplin (emoji or image), or none for a plainer look ([without icons](https://raw.githubusercontent.com/RealUrsus/TreePanel/main/screenshots/Tree%20Panel%20-%20Vanilla%20Option.png)), and optional note counts
- Notes and notebooks that are not decrypted yet show a lock and "Encrypted", like in Joplin, and update once decryption finishes. They can't be renamed, moved or exported until then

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
- Single notes can't be exported as JEX: Joplin's export command for notes always writes to a folder. Export the notebook, or use File > Export all.
- Publish and Share (Joplin Cloud) are not in the menu yet. Use Joplin's note list or sidebar for them.
- Plugins can't tell whether a note is in a read-only shared notebook. Joplin refuses changes to such notes, and the plugin shows its error.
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
