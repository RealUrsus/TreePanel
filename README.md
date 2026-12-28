# Tree Panel

**An Obsidian-like file explorer for Joplin, with Favorites, an Archive, Recent notes and real tag management.**

One tree replaces both the sidebar and the note list, so your editor gets the room back. Your notebooks and notes are together, the way Obsidian shows folders and files, with more built in:

- **[Favorites](#favorites)**, which Joplin doesn't have: pin the notes and notebooks you use most, in your own order, on all your devices.
- **[Archive](#archive)**, also missing from Joplin: put finished notebooks out of the way, protected from accidental changes, and bring them back whenever you need them. Nothing moves in Joplin itself.
- **[Recent](#recent)**: the notes you edited last, always one click away.
- **[Tags](#tags-view)**, done properly: see every tag with its notes, combine tags to find notes, and create, rename or delete them in place.

![Tree Panel](https://raw.githubusercontent.com/RealUrsus/TreePanel/main/screenshots/Tree%20Panel%20-%20Icons%20Option.png)

[Plugin page](https://joplinapp.org/plugins/plugin/real.ursus-tree.panel/) · [Source](https://github.com/RealUrsus/TreePanel) · [Report a problem](https://github.com/RealUrsus/TreePanel/issues)

> **New in 2.0.2:** Tick to-dos in the tree with a click or Space. With Joplin Cloud or Joplin Server you can share, publish and leave notebooks and publish notes from the [right-click menu](#right-click-menu), and shared and published notebooks show Joplin's icons. Also new there: Convert to Markdown for HTML notes, and external links to notebooks and tags. Fixed: a shared notebook could be moved into another notebook, which stopped the sharing.
>
> **New in 2.0.1:** [Tags view](#tags-view) is on by default: a button at the left of the toolbar switches between your notebooks and your tags. You can hide the filter box (Show filter box in the options), the options are grouped by what they do, and on a new installation the panel is wide enough for the whole toolbar on one line.
>
> **New in 2.0.0:** The [Archive](#archive): put notebooks you are done with out of the tree, protected from accidental changes, and recover them at any time. Nothing is moved or changed in the standard Joplin. Turn it on in Tools > Options > Tree Panel > Show Archive.
>
> **New in 1.3.1:** Tree Panel follows Joplin's language: English, Spanish, Russian and Chinese (Simplified). (Need another language? [Translate it](#add-a-translation) and send a pull request on [GitHub](https://github.com/RealUrsus/TreePanel).) Setup is now one click, and **View > Restore Joplin's sidebar and note list** undoes it.
>
> **New in 1.3.0:** [Tags view](#tags-view) with combined AND / OR search, and notebooks sorted by **Recently active**.

## Why Tree Panel

### Joplin's sidebar and note list, replaced and upgraded

Joplin normally uses three columns. Tree Panel needs one:

| Joplin's default layout | With Tree Panel |
| --- | --- |
| Sidebar · Note list · Editor | Tree · Editor |

That gives the editor about 500 px back. Nothing is lost: everything you opened those two columns for is in the tree, and then some:

- **Notebooks and notes together**, with indent guides, notebook icons and note counts. The open note is highlighted and its notebooks open by themselves.
- **Recent notes** at the top, **Trash** at the bottom, a **filter** that narrows the tree as you type, and full-text **search** with Joplin's syntax.
- **Drag and drop** to reorganise, or drag a note into the editor to link to it. **Multiselection** with Ctrl/Shift+click.
- **Full keyboard control**, plus back and forward through the notes you opened.
- A complete **right-click menu**: every action Joplin's sidebar and note list offer, running Joplin's own commands and dialogs.
- **Synchronisation status at a glance**, and a red marker that lists conflicts with what to do about them.
- Joplin's themes, any font, any size.
- **In your language:** English, Spanish, Russian or Chinese (Simplified), following Joplin's own setting.

### Tag management that works

Joplin hides tags at the bottom of the sidebar. In Tree Panel they get a whole view: one click on the toolbar switches from notebooks to tags.

- **Every tag with its notes under it**, sorted like the rest of the tree, with counts.
- **Combined search:** Ctrl+click two or more tags to list the notes that have **all** of them (AND) or **any** of them (OR).
- **Create, rename and delete** right in the list. A new tag is named in place, with no dialog.
- **A better Tags box:** tick tags on one note or many at once, filter as you type, create a tag on the spot. It lists every tag, including new ones that no note has yet.
- Your notes are never edited. Only tags, and which notes have them, change.

![Tags view](https://raw.githubusercontent.com/RealUrsus/TreePanel/main/screenshots/Tree%20Panel%20-%20Tags.png)

[More about Tags view](#tags-view). On by default; turn it off in Tools > Options > Tree Panel > Enable Tags view.

### Favorites, at last

Joplin has never had Favorites. Tree Panel does. Pin the notes and notebooks you use most to the top of the tree, in your own order, one click away.

- **On every device:** Favorites synchronise with Joplin's own synchronisation. No extra setup, no server, no account.
- **Your notes stay untouched:** no tags and no hidden data in your notes or notebooks. Tree Panel keeps the list in a note of its own.
- **Quick to use:** add one with a right-click or by dropping it on the Favorites node, and drag to reorder.

![Favorites](https://raw.githubusercontent.com/RealUrsus/TreePanel/main/screenshots/Tree%20Panel%20-%20Favorites.png)

[More about Favorites](#favorites). Off by default: Tools > Options > Tree Panel > Show Favorites.

### An Archive for finished notebooks

Joplin has no archive: a finished project either stays in your way or goes to the Trash. Tree Panel adds the place in between. Archive a notebook and it leaves the tree, with everything in it, until you want it back.

- **Out of the way, not gone:** archived notebooks wait in their own node at the bottom of the tree. You can still open, filter and search their notes.
- **Safe from accidents:** nothing in the Archive can be renamed, moved or deleted by a stray click or drag.
- **Back where it was:** Recover returns a notebook to its exact place. Archive or recover a whole notebook, or just one of its sub-notebooks.
- **Your notebooks stay untouched:** Joplin itself, your phone and your other apps still show them as normal notebooks. Only Tree Panel knows they are archived.
- **On every device:** the Archive synchronises with Joplin's own synchronisation, like Favorites.

![Archive](https://raw.githubusercontent.com/RealUrsus/TreePanel/main/screenshots/Tree%20Panel%20-%20Archive.png)

[More about the Archive](#archive). Off by default: Tools > Options > Tree Panel > Show Archive.

## Get started

1. In Joplin, go to Tools > Options > Plugins (Joplin > Settings > Plugins on macOS).
2. Search for **Tree Panel**, click Install, and restart Joplin.
3. On first start the plugin offers to replace the sidebar and the note list for you. Click OK: the tree moves to the far left and both columns are hidden. Joplin remembers the layout.

You can do step 3 again at any time with **View > Replace sidebar and note list with file tree**. To get Joplin's columns back, use **View > Restore Joplin's sidebar and note list**; the tree stays where it is.

Commands (assignable in Keyboard Shortcuts):

- **Toggle file tree panel** (default Ctrl/Cmd+Shift+E)
- **Tree Panel: search**
- **Tree Panel: go back in note history**
- **Tree Panel: go forward in note history**

## Like Obsidian's file explorer

If you have used Obsidian, you already know how this works:
- Notebooks are folders and notes are files, all in one tree with indent guides
- Click a notebook to open it; the arrow expands and collapses it
- The open note is highlighted, and the notebooks above it open automatically
- Drag and drop notes and notebooks to reorganise them
- Back and forward buttons step through the notes you opened
- Favorites at the top of the tree, like Obsidian's bookmarks, but in the same tree instead of a separate pane

## Favorites

The **Favorites** node at the very top of the tree, above Recent, holds the notes and notebooks you pick. Turn it on in Tools > Options > Tree Panel > Show Favorites.

- **On all your devices.** Favorites synchronise with Joplin's own synchronisation, to every device where Tree Panel has Favorites turned on. With synchronisation set up, a new device waits for its first successful synchronisation before it starts a list, so it picks up the Favorites you already have instead of starting a second one.
- **Your notes and notebooks are never changed.** No tags, no hidden data, no edits: Tree Panel keeps the list in its own note, `mapping.json`, in its own notebook, `.Tree Panel`. Tree Panel never shows that notebook (Joplin's sidebar and Joplin on your phone do). Please leave the note as it is: if it can't be read (for example while it is not decrypted yet), Favorites are not shown, and Tree Panel never writes over it.
- Right-click a note or notebook and choose **Add to Favorites**, or drop it on the Favorites node. Favorites keep the order you added them in; drag them inside Favorites to change it.
- A favorite works like a shortcut: it always shows the note or notebook as it is now (title, icon, to-do state), and every action in its right-click menu acts on the note or notebook itself. A favorite notebook opens on click and expands to show its contents.
- **Remove from Favorites** (or the Delete key on a favorite) removes only the favorite. The note or notebook stays where it is, and nothing goes to the Trash.
- Deleting the note or notebook itself moves it to the Trash as usual and removes its favorite. Restoring it does not bring the favorite back.
- Favorites are hidden while you type in the filter box. Collapse all and Expand all close and open them with everything else.

## Archive

Joplin has no archive of its own; this one is part of Tree Panel. The **Archive** node, just above the Trash, is for notebooks you are done with but want to keep. Turn it on in Tools > Options > Tree Panel > Show Archive.

- Right-click a notebook and choose **Archive**, or drop it on the Archive node. It leaves the main tree with all its sub-notebooks and notes, and shows in the Archive instead. You can archive several selected notebooks at once.
- **Only Tree Panel does this.** Nothing moves in Joplin and your notebooks are never changed. In Joplin's own sidebar, on your phone and in Joplin without this plugin they are normal notebooks, in the same place as before.
- **Archived notebooks are for reading.** Inside the Archive you can open notes, but there is no right-click menu for notes, no new notes, and no renaming, moving or deleting. This protects you from accidents; it is not a lock. The note itself can still be edited in Joplin's editor, and its row in Recent, Favorites, search results or Tags view works as usual.
- **Recover** (right-click a notebook in the Archive) puts it back in the tree, exactly where it was. You can recover a whole notebook or just one of its sub-notebooks.
- A sub-notebook can be archived on its own. The Archive then shows the notebooks above it as a path, faded: they are still in the main tree. In the same way, the tree shows the path to a sub-notebook you recovered from an archived notebook.

  ```
  Tree                 Archive
  Book 1               Book 1            (the path)
    Sub-book 2           Sub-book 1      (archived)
    Sub-book 3
  ```
- The filter box also searches the Archive, and search results say when a note is archived. Note counts in the tree leave archived notebooks out.
- If you delete a notebook that has archived notebooks inside, the confirmation lists them, because they go to the Trash with it.
- The Archive synchronises to every device where Tree Panel has it turned on. If you turn it off, archived notebooks show in the tree again; Tree Panel remembers them for when you turn it back on.

## The ".Tree Panel" notebook

Favorites and the Archive need a place that synchronises, so Tree Panel keeps its own data in a notebook named `.Tree Panel`. It is created when you turn on Show Favorites or Show Archive (with synchronisation set up, after the next successful synchronisation). Tree Panel hides it; Joplin's sidebar and Joplin on your phone show it.

- `mapping.json` holds your Favorites, `notebooks.json` says which notebooks are archived, and `README` explains the notebook to anyone who finds it. Please leave the two `.json` notes as they are.
- **It is safe to delete if you stop using Tree Panel.** Your notes and notebooks are not stored in it. If you delete it while you still use Tree Panel, your Favorites and Archive are cleared on all your synchronised devices, and archived notebooks return to the tree.

## Recent

The **Recent** node at the top of the tree, above your notebooks, lists the notes you modified last, newest first. It is Joplin's "All notes" sorted by modified time, cut to the number you choose, so the notes you work on are always one click away. A line separates it from your notebooks, as another separates the Trash at the bottom.

- Choose how many in Tools > Options > Tree Panel > Recent notes: 10, 25 (default), 50, 100 or All. Turn it off with Show Recent.
- A note you edit moves to the top. Notes edited on another device move up after a synchronisation. Nothing extra is stored or synchronised: Recent only sorts your notes.
- The notes in Recent are the notes themselves: open, rename, move, tag, copy a link or delete them as anywhere else in the tree. Delete moves the note to the Trash, after the usual confirmation.
- Opening a note from Recent leaves the rest of the tree as it is, and the arrow keys move within Recent. The open note is highlighted both in Recent and in its notebook.
- Recent is hidden while you type in the filter box, where every match already shows in its notebook. Collapse all and Expand all close and open it, along with the notebooks and the Trash.

## Tags view

It is on by default (turn it off in Tools > Options > Tree Panel > Enable Tags view). A toggle button at the left of the toolbar switches views, like Joplin's Markdown / Rich Text toggle: its icon shows the current view (a folder for your notebooks, a tag for your tags), and a click switches to the other one. The panel remembers which one you chose.

- Tags are listed by name, like in Joplin's sidebar. Click a tag to open it: its notes are listed under it, in the order chosen in the sort menu. A note with several tags is listed under each of them, and the open note is highlighted wherever it appears. Notes without tags are only in Notebooks view.
- The notes under a tag are the notes themselves: open, rename, move, tag, copy a link, drag into a note as a link, or delete them as in the tree.
- **Counts** follow "Show number of notes in notebooks", and like Joplin's sidebar they leave out completed to-dos when "Show completed to-dos" is off.
- **Empty tags** (no notes shown) appear faded. The empty-tags button on the toolbar hides or shows them.
- **Filter tags…** narrows the list by tag name (not by note title, and with no AND / OR: that is the combined search below). It keeps its own text: switching views doesn't carry it over.
- **Combined search:** Ctrl+click (Cmd+click) tags, or Shift+click a range. From two tags on, the matching notes are listed at the top, with the chosen tags, an AND / OR switch and the number of notes. AND lists, in one group, the notes that have all the tags; OR lists each tag with all its notes, so a note with several of the tags appears under each (the number counts it once). Results follow the sort menu and Show completed to-dos. Opening a note from the results keeps the search; the tag list stays below it, so you can Ctrl+click more tags in, also after narrowing the list with Filter tags…. Remove a tag from the search with its ×; a plain click on a tag or Escape ends the search.
- **New tag** adds "Untitled tag" (in your language) to the list with its name ready to type, as when you rename a note in the tree. Press Enter to keep the name you typed. Escape, or leaving it with the name unchanged, removes it at once. If Joplin refuses the name (it is already taken), the box opens again so you can change it.
- **Tagging notes:** right-click a note (or several selected notes) > **Tags**. With Tags view enabled this opens Tree Panel's own tags box: a filter field over a scrolling list of every tag with check boxes, including new tags no note has yet (Joplin's own box lists only tags that some note already has). The note's tags are ticked and listed first. With several notes, a tag only some of them have is half-ticked; leave it, or click it to put it on all of them or take it off all of them. Type a name no tag has to get **Create tag**. Press OK (or Enter in the empty field) to save.
- **Rename** (right-click or F2) is Joplin's own prompt. Joplin decides about duplicates: `Work` and `work` are the same tag.
- **Delete** (right-click or the Delete key) removes the tag from every note, after asking. The notes themselves are not changed. Tags have no Trash: this can't be undone, and the tag goes on every synchronised device.
- Tags from another device, or tagged in Joplin's own tag bar or Tags box, show up within a few seconds while Tags view is open. Tags that are not decrypted yet appear once they are.

## Right-click menu

Right-click a note or notebook for the same actions as in Joplin's sidebar and note list. Each one runs Joplin's own command, so it opens Joplin's own dialogs.

| Note | Notebook |
| --- | --- |
| ![Note actions](https://raw.githubusercontent.com/RealUrsus/TreePanel/main/screenshots/Tree%20Panel%20-%20Note%20Actions.png) | ![Notebook actions](https://raw.githubusercontent.com/RealUrsus/TreePanel/main/screenshots/Tree%20Panel%20-%20Notebook%20Actions.png) |

- **Export** opens a list of formats. Notes: PDF, Markdown, Markdown + Front Matter, HTML or RAW. Notebooks (with their sub-notebooks): JEX, Markdown, Markdown + Front Matter, HTML or RAW. You then choose the folder to export to. A JEX file is named after the notebook, and an existing file is never overwritten.
- **Copy external link** copies a `joplin://` link that opens the note, notebook or tag from another application.
- **Convert to Markdown** appears on HTML notes (for example web clippings saved as HTML). Joplin converts the note and puts a copy of the HTML version in the Trash. Needs Joplin 3.5.10 or later.
- **Toggle external editing** opens the note in the external editor set in Joplin's options, or stops editing it there.
- **Share notebook**, **Publish notebook** and **Publish note** appear when you synchronise with Joplin Cloud or Joplin Server, on the same notebooks and notes as in Joplin. Sharing a sub-notebook moves it to the top level; that is how Joplin shares. Publish notebook needs Joplin 3.7.10 or later, and a Joplin Cloud Basic account can publish but not share.
- **Leave notebook** appears on a notebook someone else shared with you. It removes the notebook and its notes from your Joplin for good (they don't go to the Trash); the owner keeps them.
- Shared and published notebooks have Joplin's **Shared** and **Published** icons after their name. A shared notebook stays at the top level, as in Joplin, so it has no Move. In a notebook shared with you as read-only, the actions that would change it are left out.
- With several items selected (Ctrl/Cmd+click or Shift+click), the menu offers Duplicate, Switch between note and to-do, Tags, Copy links, Publish, Export, Move and Delete for all of them.
- With the Archive turned on, notebooks also offer **Archive**. Notebooks in the Archive offer only **Recover**.
- Items in the Trash have their own menu: Restore and Delete permanently.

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
- Favorites at the top of the tree: the notes and notebooks you pick, in your own order, synchronised to your other devices, without changing your notes or notebooks (off by default)
- Recent at the top of the tree: your most recently modified notes, newest first, like Joplin's "All notes" sorted by modified time. Choose how many in the options (10, 25, 50, 100 or all; 25 by default), or turn it off. Notes edited on another device move up after a synchronisation
- Filter box: narrows the tree by title as you type and highlights the match. If you don't use it, turn it off with Show filter box in the options
- Search box: searches the text of all notes, with Joplin's search syntax, and lists up to 1,000 results (Ctrl/Cmd+F in the panel)
- Sort notebooks by title (A to Z or Z to A) or by **Recently active**: notebooks with the most recently modified notes first, notes in sub-notebooks included
- Sort notes by title, modified time or created time, in either direction. Optionally hide completed to-dos or list uncompleted to-dos first
- Tick to-dos in the tree: click the checkbox, or press Space (also for several selected to-dos)

**Organize**
- Toolbar buttons for New note, New to-do, New notebook, Sort, Collapse all, Expand all and Synchronise
- [Right-click menu](#right-click-menu) with everything Joplin's sidebar and note list offer: Rename, Move, Duplicate, Switch between note and to-do, Tags, Copy Markdown or external link, Open in new window, Toggle external editing, Convert to Markdown, Export, Edit notebook, Note properties, Add to Favorites, Delete. Notebooks also offer New note, New to-do and New sub-notebook; with Joplin Cloud or Joplin Server there are also Share, Publish and Leave; items in the Trash offer Restore and Delete permanently
- Select several items with Ctrl+click or Shift+click (Cmd on macOS) and act on all of them
- Keyboard navigation: click the tree (or press ↓ in the filter or search box), then ↑/↓ and Home/End to move and open, ←/→ to collapse and expand, Enter to open a note in the editor, Space to tick a to-do, F2 to rename, Delete to move to the Trash, Shift+↑/↓ and Ctrl/Cmd+A to select
- Move notes and notebooks by dragging them onto a notebook, or with **Move** in the right-click menu, which opens a notebook picker
- Drop a notebook on the toolbar to make it top level; drag a note into the editor to insert a link to it
- Back and forward through the notes you opened (toolbar arrows, also assignable shortcuts)
- Delete always asks first and moves items to Joplin's Trash
- [Archive](#archive) for notebooks you are done with: out of the tree, protected from accidental changes, and easy to recover. Your notebooks are never moved or changed in Joplin (off by default)
- Trash at the bottom of the tree, as in Joplin's sidebar: open trashed notes, restore them, delete them permanently, or empty the Trash (right-click; Delete in the Trash also deletes permanently, after a confirmation). Drop items on it to delete them. It can be turned off in the options
- Synchronisation button on the toolbar with the state of your last synchronisation, and a red conflict icon that lists conflicting notes and attachments (see [below](#synchronisation-button))

**Appearance**
- Original themes from Joplin (Light, Dark, OLED Dark, Solarized, Dracula, Nord, Aritim Dark) and the new Tree Panel theme (default), plus custom text and background colors
- Any installed font and size (Ctrl/Cmd + scroll also changes the size)
- Notebook icons as set in Joplin (emoji or image, [see it](https://raw.githubusercontent.com/RealUrsus/TreePanel/main/screenshots/Tree%20Panel%20-%20Icons%20Option.png)), or none for a plainer look ([without icons](https://raw.githubusercontent.com/RealUrsus/TreePanel/main/screenshots/Tree%20Panel%20-%20Vanilla%20Option.png)), and optional note counts
- Notes and notebooks that are not decrypted yet show a lock and "Encrypted", like in Joplin, and update once decryption finishes. They can't be renamed, moved or exported until then
- English, Spanish, Russian and Chinese (Simplified), following the language set in Joplin (see [Languages](#languages))

Settings are in Tools > Options > Tree Panel. The tree remembers which notebooks are open, your sort order and your history, and updates itself when notes change, including after a synchronisation.

## Languages

Tree Panel follows the language chosen in Joplin (Tools > Options > General > Language). It is available in English, Spanish, Russian and Chinese (Simplified); with any other language it is shown in English. After you change the language, the panel follows within a few seconds; the settings page, menu items and commands follow after a restart of Joplin.

### Add a translation

1. Copy `src/locales/en.json` to a file named after the language: `fa.json` for Persian, or with the region when it matters, as in `zh_CN.json`.
2. Translate the texts, not the keys. Keep `{names}` in braces as they are. Leave out what you don't translate: it is shown in English.
3. Texts that depend on a number have one entry per plural form (`one`, `few`, `many`, `other`...): use the forms your language needs. `=1` is for exactly one item and is optional. `count.notesObject` is "3 notes" as the object of a verb ("Move 3 notes..."), for languages with cases.
4. For words Joplin has too (notebook, to-do, trash...), use Joplin's own translation. `conflicts.attachmentsFolder` must be exactly the title Joplin gives that notebook.
5. Run `npm test`, which checks the file, and open a pull request. No code change is needed.

## Development
```
npm ci
npm test
npm run dist
```

`npm run dist` writes the plugin archive (`real.ursus-tree.panel.jpl`) and its metadata (`real.ursus-tree.panel.json`) to `publish/`.

## License
MIT
