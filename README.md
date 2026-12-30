# Tree Panel

**An Obsidian-like file explorer for Joplin, with Favorites, Archive, Recent notes, Saved searches and full Tag management.**

One tree replaces both the sidebar and the note list, so your editor gets the room back. Your notebooks and notes are together, the way Obsidian shows folders and files, with more built in:

- **[Favorites](#favorites)**: pin the notes and notebooks you use most, in your own order, on all your devices.
- **[Archive](#archive)**: put finished notebooks out of the way, protected from accidental changes, and bring them back whenever you need them. Nothing moves in Joplin itself.
- **[Recent](#recent)**: the notes you edited last, always one click away.
- **[Saved searches](#saved-searches)**: keep a search in the tree and open it like a notebook.
- **[Tags](#tags-view)**: see every tag with its notes, combine tags to find notes, and create, rename or delete them in place.

![Tree Panel](https://raw.githubusercontent.com/RealUrsus/TreePanel/main/screenshots/Tree%20Panel%20-%20Icons%20Option.png)

**Install:** search for **Tree Panel** in Joplin's plugin list, click Install and restart Joplin. One click then replaces the sidebar and note list, and one click brings them back. [Get started](#get-started)

[Plugin page](https://joplinapp.org/plugins/plugin/real.ursus-tree.panel/) · [Source](https://github.com/RealUrsus/TreePanel) · [Report a problem](https://github.com/RealUrsus/TreePanel/issues)

> **New in 2.1.0:** [Saved searches](#saved-searches): keep the searches you use often at the top of the tree, each with its notes under it. Turn them on in Tools > Options > Tree Panel > Show Searches.

## Why Tree Panel

### One tree instead of two columns

Joplin normally uses three columns. With Tree Panel there are two:

| Joplin's default layout | With Tree Panel |
| --- | --- |
| Sidebar · Note list · Editor | Tree · Editor |

Two columns become one, and your editor gets the space. Nothing is lost: everything you opened those two columns for is in the tree, and then some:

- **See where you are:** notebooks and notes are in one tree, and the note you're working on is always highlighted in its place.
- **Find any note fast:** the notes you edited last are at the top of the tree. Remember part of a title? Type it in the filter box and the tree shrinks to what matches. Only remember what the note says? The search box looks inside all your notes.
- **Reorganise by dragging:** move one note or twenty at once, or drop a note into the editor to link to it.
- **Hands on the keyboard:** browse, open, rename and move to the next note without the mouse. Back and forward buttons return you to notes you had open.
- **Everything you're used to:** right-click a note or notebook for the same actions Joplin's sidebar and note list give you.
- **Know your notes are synchronised:** one icon shows it, and a red one warns you about conflicts and tells you what to do.
- **Make it yours:** pick one of Joplin's themes, or set your own colors, font and text size.
- **In your language:** English, Spanish, Russian or Chinese (Simplified), following Joplin's own setting.

### Tags get their own view

One click on the toolbar switches from notebooks to tags.

- **Every tag with its notes under it**, sorted like the rest of the tree, with counts.
- **Combined search:** Ctrl+click two or more tags to list the notes that have **all** of them (AND) or **any** of them (OR).
- **Create, rename and delete** right in the list. A new tag is named in place, with no dialog.
- **Tag many notes at once:** tick tags for one note or a whole selection, filter as you type, create a tag on the spot. The list has every tag, including new ones that no note has yet.
- Your notes are never edited. Only tags, and which notes have them, change.

![Tags view](https://raw.githubusercontent.com/RealUrsus/TreePanel/main/screenshots/Tree%20Panel%20-%20Tags.png)

[More about Tags view](#tags-view). On by default; turn it off in Tools > Options > Tree Panel > Enable Tags view.

### Favorites, one click away

Pin the notes and notebooks you use most to the top of the tree, in your own order.

- **On every device:** Favorites synchronise with Joplin's own synchronisation. No extra setup, no server, no account.
- **Your notes stay untouched:** no tags and no hidden data in your notes or notebooks. Tree Panel keeps the list in a note of its own.
- **Quick to use:** add one with a right-click or by dropping it on the Favorites node, and drag to reorder.

![Favorites](https://raw.githubusercontent.com/RealUrsus/TreePanel/main/screenshots/Tree%20Panel%20-%20Favorites.png)

[More about Favorites](#favorites). Off by default: Tools > Options > Tree Panel > Show Favorites.

### An Archive for finished notebooks

A finished project shouldn't stay in your way, but it doesn't belong in the Trash either. The Archive is the place in between. Archive a notebook and it leaves the tree, with everything in it, until you want it back.

- **Out of the way, not gone:** archived notebooks wait in their own node at the bottom of the tree. You can still open, filter and search their notes.
- **Safe from accidents:** nothing in the Archive can be renamed, moved or deleted by a stray click or drag.
- **Back where it was:** Recover returns a notebook to its exact place. Archive or recover a whole notebook, or just one of its sub-notebooks.
- **Your notebooks stay untouched:** Joplin itself, your phone and your other apps still show them as normal notebooks. Only Tree Panel knows they are archived.
- **On every device:** the Archive synchronises with Joplin's own synchronisation, like Favorites.

![Archive](https://raw.githubusercontent.com/RealUrsus/TreePanel/main/screenshots/Tree%20Panel%20-%20Archive.png)

[More about the Archive](#archive). Off by default: Tools > Options > Tree Panel > Show Archive.

### Saved searches that open like notebooks

Some questions come back every week: what is still to do, what changed lately, which notes have no tag. Save the search once, and the answer is always in the tree.

- **Always up to date:** open a search and the notes that match now are listed under it.
- **No syntax to learn:** build a search from filters such as tag, notebook and date, or type it if you know Joplin's search syntax.
- **Mistakes caught early:** Tree Panel checks the search while you write it and tells you what is wrong.
- **On every device:** saved searches synchronise with Joplin's own synchronisation, like Favorites and the Archive.

![Saved searches](https://raw.githubusercontent.com/RealUrsus/TreePanel/main/screenshots/Tree%20Panel%20-%20Saved%20Search%20Tree.png)

[More about saved searches](#saved-searches). Off by default: Tools > Options > Tree Panel > Show Searches.

## Get started

1. In Joplin, go to Tools > Options > Plugins (Joplin > Settings > Plugins on macOS).
2. Search for **Tree Panel**, click Install, and restart Joplin.
3. On first start the plugin offers to replace the sidebar and the note list for you. Click OK: the tree moves to the far left and both columns are hidden. Joplin remembers the layout.

You can do step 3 again at any time with **View > Hide sidebar and note list**. While both are hidden, the same menu item reads **Show sidebar and note list** and brings them back; the tree stays where it is. **View > Toggle Tree Panel** shows or hides the tree itself.

Commands (assignable in Keyboard Shortcuts):

- **Toggle Tree Panel** (default Ctrl/Cmd+Shift+E)
- **Tree Panel: search**
- **Tree Panel: go back in note history**
- **Tree Panel: go forward in note history**

## Coming from Obsidian?

You already know how this works: notebooks are folders, notes are files, and Favorites are your bookmarks, in the same tree instead of a separate pane. Click a notebook to open it; the arrow expands and collapses it.

## Favorites

The **Favorites** node at the very top of the tree, above Recent, holds the notes and notebooks you pick. Turn it on in Tools > Options > Tree Panel > Show Favorites.

- **On all your devices.** Favorites synchronise with Joplin's own synchronisation, to every device where Tree Panel has Favorites turned on. With synchronisation set up, a new device waits for its first successful synchronisation before it starts a list, so it picks up the Favorites you already have instead of starting a second one.
- **Where they are kept.** Tree Panel keeps the list in its own note, `mapping.json`, in its own notebook, `.Tree Panel`. Tree Panel never shows that notebook (Joplin's sidebar and Joplin on your phone do). Please leave the note as it is: if it can't be read (for example while it is not decrypted yet), Favorites are not shown, and Tree Panel never writes over it.
- Right-click a note or notebook and choose **Add to Favorites**, or drop it on the Favorites node. Favorites keep the order you added them in; drag them inside Favorites to change it.
- A favorite works like a shortcut: it always shows the note or notebook as it is now (title, icon, to-do state), and every action in its right-click menu acts on the note or notebook itself. A favorite notebook opens on click and expands to show its contents.
- **Remove from Favorites** (or the Delete key on a favorite) removes only the favorite. The note or notebook stays where it is, and nothing goes to the Trash.
- Deleting the note or notebook itself moves it to the Trash as usual and removes its favorite. Restoring it does not bring the favorite back.
- Favorites are hidden while you type in the filter box. Collapse all and Expand all close and open them with everything else.

## Archive

The **Archive** node is for notebooks you are done with but want to keep. Turn it on in Tools > Options > Tree Panel > Show Archive.

- Right-click a notebook and choose **Archive**, or drop it on the Archive node. It leaves the main tree with all its sub-notebooks and notes, and shows in the Archive instead. You can archive several selected notebooks at once.
- **Only Tree Panel knows about it.** In Joplin's own sidebar, on your phone and in Joplin without this plugin they are normal notebooks, in the same place as before.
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

Favorites, the Archive and saved searches need a place that synchronises, so Tree Panel keeps its own data in a notebook named `.Tree Panel`. It is created when you turn on Show Favorites, Show Archive or Show Searches (with synchronisation set up, after the next successful synchronisation). Tree Panel hides it; Joplin's sidebar and Joplin on your phone show it.

- `mapping.json` holds your Favorites, `notebooks.json` says which notebooks are archived, `searches.json` holds your saved searches, and `README` explains the notebook to anyone who finds it. Please leave the `.json` notes as they are.
- **It is safe to delete if you stop using Tree Panel.** Your notes and notebooks are not stored in it. If you delete it while you still use Tree Panel, your Favorites, Archive and saved searches are cleared on all your synchronised devices, and archived notebooks return to the tree.

## Recent

The **Recent** node at the top of the tree, above your notebooks, lists the notes you modified last, newest first. It is Joplin's "All notes" sorted by modified time, cut to the number you choose.

- Choose how many in Tools > Options > Tree Panel > Recent notes: 10, 25 (default), 50, 100 or All. Turn it off with Show Recent.
- A note you edit moves to the top. Notes edited on another device move up after a synchronisation. Nothing extra is stored or synchronised: Recent only sorts your notes.
- The notes in Recent are the notes themselves: open, rename, move, tag, copy a link or delete them as anywhere else in the tree. Delete moves the note to the Trash, after the usual confirmation.
- Opening a note from Recent leaves the rest of the tree as it is, and the arrow keys move within Recent. The open note is highlighted both in Recent and in its notebook.
- Recent is hidden while you type in the filter box, where every match already shows in its notebook. Collapse all and Expand all close and open it, along with the notebooks.

## Saved searches

The **Searches** node, below Recent, keeps the searches you use often. Open one and its notes are listed under it, always up to date. Turn it on in Tools > Options > Tree Panel > Show Searches.

- **Save a search:** type it in the search box and click the bookmark. You can also right-click **Searches** and choose **New search**. When the search in the box is already saved, the bookmark is filled and a click takes you to it.
- **Basic:** type the search with Joplin's search syntax and choose whether a note must match **all of them** or **any of them**. Give the search a name if you like. **Type** says what to list: notes (the default), to-dos, or both. It changes to To-do by itself when only to-dos can match, until you choose a type yourself.
- **Advanced:** build the same search from a list of filters (tag, notebook, dates, attachments and the rest), without knowing the syntax.
- Tree Panel checks the search as you type and tells you what is wrong, so a mistake such as `type:x` doesn't list every note.
- The notes under a search are the notes themselves: open, rename, move, tag or delete them as anywhere else in the tree. They follow the order chosen in the sort menu. Up to 1,000 are listed.
- Completed to-dos are listed even when "Show completed to-dos" is off, and so are notes in archived notebooks. Notes in the Trash are not.
- Right-click a search to edit, rename, refresh or delete it, or to copy its query. Drag searches to reorder them. Deleting a search never touches its notes.
- An open search follows your changes after about 10 seconds, the time Joplin needs to index them. Tag changes made outside Tree Panel are the exception: use **Refresh**, or close and open the search.
- Searches are hidden while you type in the filter box and in Tags view. They synchronise to every device where Tree Panel has Show Searches turned on.

| Save the search you typed | Build one from filters |
| --- | --- |
| ![The bookmark in the search box](https://raw.githubusercontent.com/RealUrsus/TreePanel/main/screenshots/Tree%20Panel%20-%20Saved%20Search%20Tag.png) | ![New search, Advanced tab](https://raw.githubusercontent.com/RealUrsus/TreePanel/main/screenshots/Tree%20Panel%20-%20Saved%20Search%20Advanced.png) |

Some searches to start with:

| Search | Type | Finds |
| --- | --- | --- |
| `-tag:*` | Note and to-do | Everything without a tag |
| `type:todo iscompleted:0` | To-do | Open to-dos |
| `iscompleted:0 due:1971 -due:day+7` | To-do | Open to-dos due within a week, or overdue |
| `notebook:Work invoice` | Note | "invoice" in the notebook Work and its sub-notebooks |
| `updated:day-7` | Note and to-do | Changed in the last 7 days |
| `resource:image/*` | Note | Notes with a picture |

Joplin finds notebooks by title only, so `notebook:Work` searches every notebook named Work.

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

Right-click a note or notebook for the same actions as in Joplin's sidebar and note list. They run Joplin's own commands and open its own dialogs.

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

## More features

- **To-dos:** tick them in the tree with a click or Space, hide completed ones, or list open ones first.
- **Sorting:** notebooks by title or by **Recently active** (the most recently modified notes first, sub-notebooks included); notes by title, modified time or created time, in either direction.
- **Filter and search:** the filter box matches note titles and notebook names as you type, not the text of notes; Show filter box in the options turns it off. The search box (Ctrl/Cmd+F in the panel) searches the text of all notes with Joplin's search syntax and lists up to 1,000 results. It ignores the filter unless you set **Search box looks in** to **Only notes the filter shows** in the options: then filter by `Linux` and search for `RAG` to find the notes about RAG that have Linux in their title or notebook name. Completed to-dos are then listed only while Show completed to-dos is on. The filter is applied to the 1,000 results, so a very common search word can miss some notes.
- **Selecting several items:** Ctrl+click (Cmd+click) or Shift+click, then act on all of them.
- **Dragging:** drop notes and notebooks on a notebook to move them, a notebook on the toolbar to make it top level, or a note in the editor to insert a link. **Move** in the right-click menu opens a notebook picker instead.
- **Keyboard:** click the tree, or press ↓ in the filter or search box. Then ↑/↓ and Home/End move and open, ←/→ collapse and expand, Enter opens a note in the editor, Space ticks a to-do, F2 renames, Delete moves to the Trash, Shift+↑/↓ and Ctrl/Cmd+A select.
- **Trash:** Delete always asks first and moves items to Joplin's Trash, at the bottom of the tree. Right-click there to restore, delete permanently or empty the Trash (the Delete key there also deletes permanently, after a confirmation). Items dropped on it are deleted too. You can turn it off in the options.
- **Look:** Joplin's themes (Light, Dark, OLED Dark, Solarized, Dracula, Nord, Aritim Dark) or the Tree Panel theme (default), your own text and background colors, and any installed font. Ctrl/Cmd+scroll changes the text size. Notebook icons ([with](https://raw.githubusercontent.com/RealUrsus/TreePanel/main/screenshots/Tree%20Panel%20-%20Icons%20Option.png), [without](https://raw.githubusercontent.com/RealUrsus/TreePanel/main/screenshots/Tree%20Panel%20-%20Vanilla%20Option.png)) and note counts are optional.
- **Encrypted items:** notes and notebooks that are not decrypted yet show a lock and "Encrypted", as in Joplin, and update once decryption finishes. They can't be renamed, moved or exported until then.

Settings are in Tools > Options > Tree Panel. The tree remembers which notebooks are open, your sort order and your history, and updates itself when notes change, including after a synchronisation.

### Reset

To start over, go to Tools > Options > Tree Panel > Show Advanced Settings, tick **Reset Tree Panel** and click OK. After a confirmation:

- every option, the sort order, the open notebooks and the note history go back to their defaults;
- the [`.Tree Panel` notebook](#the-tree-panel-notebook) with your Favorites, Archive list and saved searches is deleted permanently, on all your synchronised devices. This cannot be undone. Archived notebooks return to the tree. (A note of your own that you put in that notebook goes to Joplin's Trash instead.)

Your own notes and notebooks are not changed. Joplin's sidebar and note list stay as they are (the **View** menu hides or shows them), and your other devices keep their own options: where Favorites, the Archive or Searches are turned on there, Tree Panel creates a new, empty `.Tree Panel`.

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

## Earlier versions

- **2.0.1:** [Tags view](#tags-view) is on by default: a button at the left of the toolbar switches between your notebooks and your tags. You can hide the filter box (Show filter box in the options), the options are grouped by what they do, and on a new installation the panel is wide enough for the whole toolbar on one line.
- **2.0.0:** The [Archive](#archive): put notebooks you are done with out of the tree, protected from accidental changes, and recover them at any time. Nothing is moved or changed in the standard Joplin. Turn it on in Tools > Options > Tree Panel > Show Archive.
- **1.3.1:** Tree Panel follows Joplin's language: English, Spanish, Russian and Chinese (Simplified). (Need another language? [Translate it](#add-a-translation) and send a pull request on [GitHub](https://github.com/RealUrsus/TreePanel).) Setup is now one click, and **View > Show sidebar and note list** undoes it.
- **1.3.0:** [Tags view](#tags-view) with combined AND / OR search, and notebooks sorted by **Recently active**.

## License
MIT
