# Tree Panel

An Obsidian-like file explorer for Joplin: notebooks and notes in one collapsible tree, the way Obsidian's sidebar shows folders and files.

Plugin page: https://joplinapp.org/plugins/plugin/real.ursus-tree.panel/

## More room for your notes

Joplin normally uses three columns: the notebook sidebar, the note list, and the editor. Tree Panel shows notebooks and notes in a single tree, so you no longer need the sidebar or the note list. Replace both with one panel and the editor gets their width back, about 250 px from each column with Joplin's default layout.

| Joplin's default layout | With Tree Panel |
| --- | --- |
| Sidebar · Note list · Editor | Tree · Editor |

## Features

- Notebooks and notes in a single tree, with indent guides
- Filter box that narrows the tree by title, with the match highlighted
- Search box like Joplin's own, always visible at the top (Ctrl/Cmd+F in the panel focuses it): type to see matching notes from all notebooks as a list, with Joplin's search syntax
- Sort by name, modified time, created time, or the same order as Joplin's note list
- Back and forward buttons that keep your note selection history
- The open note is highlighted and its notebooks are expanded automatically
- New note and new notebook buttons (right-click a notebook to add a note or sub-notebook there)
- Notebook icons shown as set in Joplin (emoji or image file), never changed
- Click a notebook to open it in Joplin (the arrow expands and collapses it)
- Right-click a notebook for New note and New sub-notebook (Joplin's own notebook dialog); right-click a notebook or note to rename it (inline) or delete it; Edit tags on a note opens Joplin's tag dialog; Copy Markdown link on a note copies `[title](:/id)` to paste into another note; notes and notebooks can also be moved with Move to notebook (notebooks can go to the top level). Delete asks first and moves the item to Joplin's Trash
- Select several notes or notebooks with Ctrl+click (Cmd+click on macOS) or Shift+click, then right-click to tag, copy links, move or delete them together, or drag them
- Drag and drop like Joplin's sidebar: drop notes or notebooks on a notebook to move them there, or drop a notebook on the toolbar or empty space to make it top level. Hovering a closed notebook opens it. Drag a note into the editor to insert a link to it
- Optional note counts next to each notebook (off by default; includes sub-notebooks)
- To-dos shown with a checkbox
- Themes from Joplin (Tree Panel (default), Same as Joplin, Light, Dark, OLED Dark, Solarized, Dracula, Nord, Aritim Dark), plus custom text and background colors
- Choose the font and font size (Tools > Options > Tree Panel; Ctrl/Cmd + scroll also changes the size)
- Remembers which notebooks are open, your sort order, and your history
- Updates itself when notes or notebooks change, including after sync

## Install

1. In Joplin, go to Tools > Options > Plugins (Joplin > Settings > Plugins on macOS).
2. Search for "Tree Panel" and click Install, then restart Joplin.

## Use it instead of the sidebar and the note list

On first start the plugin offers to replace them. You can also run **View > Replace sidebar and note list with file tree** at any time. It hides Joplin's sidebar and note list and opens Joplin's layout editor. Drag the **Tree Panel** item to the far left, then press Escape. Joplin remembers the position.

To get them back, use View > Toggle sidebar and View > Toggle note list.

Other commands (assignable in Keyboard Shortcuts):

- **Toggle file tree panel** (default Ctrl/Cmd+Shift+E)
- **Tree Panel: search**
- **Tree Panel: go back in note history**
- **Tree Panel: go forward in note history**

## Limitations

- Joplin does not let plugins move panels, so the one-time drag into the sidebar position is manual.
- Notebooks always sort by name. Date sorting applies to notes only.
- Desktop only.

## Development

```
npm install
npm test
npm run dist
```

`npm run dist` writes the plugin archive to `publish/`.

## Source and support

- Plugin page: https://joplinapp.org/plugins/plugin/real.ursus-tree.panel/
- Source code: https://github.com/RealUrsus/TreePanel
- Report a problem or request a feature: https://github.com/RealUrsus/TreePanel/issues

## License

MIT
