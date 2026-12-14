# The outliner

The **Scribbler** view in the Scribbler sidebar shows your project: its sections
(Draft, Notes, Trash and any you add) and the scribbles in them, in order and
nested. These pages call the tree it shows the outline.

The first time a project opens in a folder or workspace, Scribbler shows this
view. After that VS Code reopens whichever side bar view you left open. A
project that starts in Zen mode (`scribbler.zen.onOpen`) is left alone, since
Zen hides the side bar.

![The Scribbler view with a nested outline, status icons in the colours of POV labels and a word target of 1,000 words, the Inspector showing a status and label inherited from the chapter, and the word count and last save point in the status bar](images/hero-outline.webp)

## What the outline shows

- **Sections** are folders on disk. The Trash section has a trash icon and
  starts collapsed.
- **Scribbles** show their title: the first heading of the file, or the `title`
  in its front matter when the project uses `titleMode: frontmatter`. A file
  without a title shows its file name instead. The word count appears next to
  the title: `1,234 words`, or `350 / 1,000 words` when the scribble has a word
  target. A scribble with children adds the total including them
  (`1,234 words · 5,600 total`), and a section shows the words of all its
  scribbles. Counts follow what you type, before you save.
- **The icon** of a scribble shows its status (a pencil for Draft, a check for
  Revised, and so on), tinted with the colour of its label. A scribble without a
  status or label of its own shows the one it inherits from its parent, its
  section or the project.
- **Excluded scribbles**, which an export leaves out, have a dimmed icon and
  `excluded` after the word count.
- **Hover** over a scribble for its synopsis, status, label, word count and file
  name. For an inherited value the tooltip says where it comes from ("Status:
  Draft, inherited from _Chapter 1_"), and for an excluded scribble why
  ("Excluded from export by _Part 2_").
- **A status or label that the project does not know**, such as a typo in the
  front matter, is ignored: the scribble shows the inherited value instead. The
  tooltip and the Problems panel warn about it, and the quick fix (Cmd+. on the
  line, or Ctrl+. on Windows and Linux) adds it to the project or removes it
  from the file.
- **Errors in `scribbler.yaml`** appear as the first item of the outline. Click
  it to open `scribbler.yaml` at the problem. Until you fix it, the outline
  shows the last valid version.

In a multi-root workspace with more than one project, each project gets its own
top-level node.

To change a scribble's status, label and other metadata, see
[Metadata](metadata.md).

## Open a scribble

Click a scribble to open it. Like in the Explorer, a single click opens a
preview editor that the next click replaces and leaves the focus in the outline,
so its keys (below) act on the scribble you clicked. A double click keeps the
editor open and puts the cursor in it; Enter in the outline puts the cursor in
it too. A scribble whose file is missing shows a warning instead.

The outline follows the editor: when you switch to a scribble's editor, the
outline selects that scribble without taking the focus. In the
[Scroll](scroll.md) it selects the scribble under the cursor. Turn this off with
the setting `scribbler.outline.followActiveEditor`. To jump to the current file
in the outline yourself, right-click in the editor and choose **Reveal in
Scribbler View**, or run **Scribbler: Reveal in Scribbler View**.

## Add scribbles

- **New Scribble…** (the `+` button on a scribble or section, or the context
  menu) asks for a title and adds the scribble right after the selected
  scribble, or at the end of the selected section. With nothing selected it goes
  after the scribble in the active editor, or else to the end of Draft.
- **New Child Scribble…** adds the scribble as the last child of the selected
  scribble.

The new file is named after the title (`The Storm` becomes `the-storm.md`, or
`the-storm-2.md` when that name is taken) and opens with the cursor below the
title. Names that Windows reserves for devices (`con`, `aux`, `nul`, `prn`,
`com1` to `com9`, `lpt1` to `lpt9`) get `-1`: a scribble titled _Con_ becomes
`con-1.md`, so the project still opens on Windows.

## Reorder scribbles

**With the keyboard**, select one or more scribbles in the outline and use
(Ctrl+Alt instead of Cmd+Alt on Windows and Linux):

- **Cmd+Alt+Up / Cmd+Alt+Down**: move them up or down among their siblings.
- **Cmd+Alt+Right** (Indent): make each one the last child of the scribble above
  it, as in Scrivener.
- **Cmd+Alt+Left** (Outdent): make each one the next sibling of its parent.

The same keys work while you type in a scribble: there they move the scribble
you are writing in, and the cursor stays in the text. In scribbles they take the
place of VS Code's Add Cursor Above and Below and of switching to the previous
or next editor tab (Ctrl+Tab still does that). In the outline, Alt+Up, Alt+Down,
Alt+Right and Alt+Left work too.

The same commands are in the context menu under **Move** and in the Command
Palette. Tab and Shift+Tab are not used: in a tree view, Tab moves the focus out
of the view, and taking it over would trap keyboard users in the outline.

**With the mouse**, drag scribbles (select several with Cmd or Ctrl) and drop
them:

- on a scribble: they land right **before** it, as its siblings;
- on a section: they land at the **end** of that section;
- on the Trash: they move to the Trash (the same as **Move to Trash**);
- out of the Trash onto a scribble or section: they are restored there.

VS Code's tree views show no insertion line and pass no modifier keys to a drop,
so a drop can only mean "before this item". To make a dragged scribble a child,
drop it before the scribble that should follow it and press Cmd+Alt+Right
(Ctrl+Alt+Right).

Moving a scribble to another section moves its file to that section's folder. If
the name is taken there, the file gets a `-2` suffix. Relative links in the file
and to it are updated so they keep working: see
[Links between scribbles](links.md#when-a-file-moves).

**From the Explorer or the desktop**, drop markdown files (`.md` or `.markdown`)
on a scribble or a section to add them to the outline. Files inside the project
folder are moved into the section's folder; files from elsewhere are copied.
Other file types are skipped.

## Manage sections

Every project has Draft, Notes and Trash. Add your own sections for research,
cut scenes or anything else:

- **Add Section…** (the folder button in the view's title bar, or the context
  menu of a section) asks for a title and creates a folder named after it, for
  example `research/`. The new section goes right above the Trash.
- **Rename Section…** (or F2 on a section) changes the title shown in the
  outline. The folder keeps its name, so links between files, git history and
  anything else that points into the folder keep working. Rename the folder by
  hand in `scribbler.yaml` and on disk if you need to.
- **Move Section Up / Down** (or Cmd+Alt+Up and Cmd+Alt+Down on a section)
  changes the order of the sections.
- **Delete Section** removes an empty section from the outline, and its folder
  when that is empty too. A section with scribbles, or with markdown files
  (`.md` or `.markdown`) that are not in the outline, cannot be deleted: move
  them first. When the empty folder lies behind a link that leads out of the
  project or into a hidden folder, Scribbler refuses the whole delete and the
  section stays.

The Trash cannot be renamed, moved or deleted, and the last section besides the
Trash cannot be deleted either.

## Rename a scribble

Select a scribble and press F2, or choose **Rename Scribble…** in the context
menu. Scribbler changes the title in the file (the first heading, or `title` in
the front matter) and renames the file to match. An open editor follows the
file, even with unsaved changes; those stay unsaved.

Links to the scribble follow its new title, in the whole project: see
[Links between scribbles](links.md#when-a-scribble-gets-a-new-title).

When Scribbler cannot save the new title, it leaves the file name alone and says
so: the title is in the editor, unsaved. When the title is saved but the file
cannot be renamed, the message says that the title changed and the file name did
not; rename the scribble again to retry the file name.

You can also just edit the title in the file. When you save, Scribbler renames
the file to match the new title, and links to the scribble follow it. Turn this
off with the setting `scribbler.autoRenameFiles`; **Rename Scribble…** still
renames the file.

Renaming on save only touches files that Scribbler named: files whose name still
matches their old title, such as `the-storm.md` or `the-storm-2.md` for "The
Storm". A name you chose yourself, such as `01-opening.md`, stays, and so does a
file without a title of its own (no heading, or no `title` in frontmatter mode).
**Rename Scribble…** renames any file.

With `files.autoSave` set to `afterDelay`, every pause in typing saves the file;
Scribbler does not rename on those saves, so a half-typed title never becomes a
file name. The rename happens on the next save you make yourself, or when
auto-save saves because the editor or the window loses focus.

When the rename cannot happen yet, for example because `scribbler.yaml` has
errors or unsaved changes, Scribbler says so once and tries again on the next
save.

## Recover deleted scribbles

**Move to Trash** (Delete or Cmd+Backspace in the outline, Ctrl+Backspace on
Windows and Linux) moves the selected scribbles and their children to the Trash
section, and their files to the `trash/` folder. Nothing is lost, so there is no
confirmation. Relative links to those files follow them there, and back when you
restore them.

In the Trash:

- **Restore from Trash** puts a scribble back where it was. If its parent is
  gone, it goes to the end of its old section.
- **Delete Permanently** (or Delete, or Cmd+Backspace; Ctrl+Backspace on Windows
  and Linux) deletes the selected scribbles and their files, after a
  confirmation. Without save points Scribbler keeps no copy. With
  [save points](git-save-points.md) turned on, once you confirm, Scribbler first
  keeps the project as it is in the history, as an entry called
  `Before deleting '<title>'` (or `Before deleting 3 scribbles`), so the history
  holds the text up to the last saved word. No later save point replaces that
  entry. To get the text back, right-click the entry in the Save Points view and
  choose **Compare with Current**, which shows the deleted file next to now so
  you can copy from it, or **Restore Project to This Copy**, which brings back
  the whole project as it was right before the delete. The copy is kept even
  with `autosave: false`, because it is not an autosave. It follows the other
  rules of autosave, though: in a project without save points, before the first
  save point in a repository Scribbler did not start, or while git cannot write,
  Scribbler keeps no copy, and the confirmation says which of these it is. When
  git refuses the copy after you confirm (a `.gitignore` that leaves out the
  Trash, say), Scribbler deletes nothing and says why. **Delete Without a Copy**
  in that message deletes anyway, after a second confirmation that says the text
  cannot be recovered from the history.
- Cancel changes nothing, not even the history. When the Trash changes while the
  confirmation is open (you restore one of the scribbles, say), Scribbler
  deletes nothing and says so: look at the Trash and delete again.
- **Empty Trash** (the button on the Trash section) deletes everything in the
  Trash, after a confirmation.

## Files changed outside Scribbler

Scribbler watches the project folder. When you edit `scribbler.yaml` by hand,
rename or delete files in the Explorer, or pull changes with git, the outline
updates by itself.

- **Missing files**: a scribble whose file is gone shows a warning icon and
  "missing". Choose **Locate File…** to point it to the file (a file from
  elsewhere is copied into the section's folder), or **Remove from Project** to
  take it out of the project. Its children stay in the outline, one level up.
  Remove from Project deletes no file: if the file turns up again, it stays on
  disk and shows under Unlisted files. A notification says so after the remove.
- **Unlisted files**: markdown files (`.md` or `.markdown`) in a section's
  folder that the outline does not list appear under **Unlisted files** at the
  end of the section. Click the `+` button (**Add to Project**) to add one at
  the end of the section.
- **Changes while Scribbler edits**: when `scribbler.yaml` changes on disk while
  Scribbler is changing the outline (another window, an editor, git), Scribbler
  undoes its own change and asks you to try again, so the newer file is never
  overwritten. If it cannot undo everything, for example because a file it
  rewrote changed again meanwhile, it leaves that file as it is and the message
  names every file to check.

## Keyboard shortcuts

These work while the outline has the focus, on what is selected in it. With
nothing selected they do nothing (except New Scribble, which adds one at the end
of the Draft), never act on the scribble open in the editor. To put the focus
there from the keyboard, run **Scribbler: Focus on Scribbler View** from the
Command Palette. The four Cmd+Alt arrow keys are the exception: in a scribble's
editor they move that scribble.

| Key                                   | Action                                          |
| ------------------------------------- | ----------------------------------------------- |
| Enter                                 | Open the scribble, with the cursor in it        |
| Cmd+N (macOS), Ctrl+N                 | New Scribble…                                   |
| Cmd+Alt+N (macOS), Ctrl+Alt+N         | New Child Scribble…                             |
| Cmd+Alt+Up (macOS), Ctrl+Alt+Up       | Move Up (scribbles and sections)                |
| Cmd+Alt+Down (macOS), Ctrl+Alt+Down   | Move Down (scribbles and sections)              |
| Cmd+Alt+Right (macOS), Ctrl+Alt+Right | Indent                                          |
| Cmd+Alt+Left (macOS), Ctrl+Alt+Left   | Outdent                                         |
| F2                                    | Rename (scribbles and sections)                 |
| Delete, Cmd+Backspace (macOS)         | Move to Trash; in the Trash: Delete Permanently |
| Ctrl+Backspace (Windows, Linux)       | Move to Trash; in the Trash: Delete Permanently |

Cmd+N (Ctrl+N) normally makes a new text file, and on Windows and Linux Alt+Left
and Alt+Right mean Go Back and Go Forward. In the outline they add a scribble,
outdent and indent instead; everywhere else they keep their usual meaning.

On some Windows computers the graphics driver rotates the screen on
Ctrl+Alt+arrows, and some Linux desktops switch workspaces with them. VS Code
never sees those keys there: use Alt+arrows in the outline instead.

Commands that act on the selection in the outline, such as Indent or Locate
File…, appear in the Command Palette only while that selection fits them. The
selection counts only while the outline is visible: with the outline hidden, or
nothing selected in it, commands such as Move to Trash, Rename Scribble and
Indent act on the scribble in the active editor. A scribble you selected in a
hidden outline long ago is never their target.

When the outline and the active editor show different scribbles (with
`scribbler.outline.followActiveEditor` off, the outline stays where you left
it), a command from the Command Palette acts where you worked last. Select
something in the outline, use its keys or its context menu, and the palette acts
on the outline's selection. Switch to the editor of a scribble, or click or type
in it, and the palette acts on that scribble. Which commands the palette offers
follows the same rule. The outline's own keys and its context menu always act on
the outline's selection.

The buttons in the outline's title bar count as working in the outline: **New
Scribble…** (+) adds the scribble after the one selected in the outline, **Add
Section…** and the **…** menu's **Open Project File** and **Edit Export
Presets** use the project of the outline's selection. With nothing selected in
the outline, they use the scribble in the active editor.

If the outline ever looks out of date, click **Refresh Scribbler View** in the
view's title bar to read every file again.
