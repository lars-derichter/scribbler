# The outliner

The **Outline** in the Scribbler sidebar shows your project: its sections
(Draft, Notes, Trash and any you add) and the scribbles in them, in order and
nested. VS Code's Explorer has an Outline of its own, with the headings of the
open file: that one is not Scribbler's.

![The Outline in the Scribbler sidebar with nested scribbles, status icons in the colours of POV labels and a word target of 1,000 words, the Inspector showing a status and label inherited from the chapter, and the word count and last save point in the status bar](images/hero-outline.webp)

## What the outline shows

- **The title** of each scribble: its first heading, or its file name when it
  has none. A pandoc attribute block at the end of the heading, such as `{-}` in
  `# Appendix {-}`, is not part of the title: links name the scribble
  `[[Appendix]]`, and a rename keeps the block in the heading.
- **The word count**: `1,234 words`, or `350 / 1,000 words` with a word target.
  A scribble with children adds the total: `1,234 words · 5,600 total`.
- **The icon**: its shape is the status and its colour the label, both possibly
  [inherited](metadata.md#inherited-values) from the chapter.
- **A dimmed icon** and `excluded`: an export leaves this scribble out.

Hover over a scribble for its synopsis, status, label and file name. If
`scribbler.yaml` has an error, it is the first item in the outline: click it to
go there.

## Open a scribble

Click a scribble to look at it, and double-click or press Enter to write in it.
As in the Explorer, the next click replaces a scribble you only clicked.

The outline follows the editor: it selects the scribble you are in. Turn this
off with the setting `scribbler.outline.followActiveEditor`. **Reveal in
Outline**, in the editor's context menu, selects it when you ask.

## Add scribbles

- **New Scribble…** (the `+` button) adds one after the selected scribble, or at
  the end of the selected section.
- **New Child Scribble…** adds one inside the selected scribble.

Both ask for a title and name the file after it: _The Storm_ becomes
`the-storm.md`.

## Reorder scribbles

**With the keyboard**, use Cmd+Alt with the arrow keys (Ctrl+Alt on Windows and
Linux), in the outline or while you write in a scribble:

- **Up** and **Down** move the scribble among its siblings.
- **Right** indents it: it becomes the last child of the scribble above it.
- **Left** outdents it: it comes after its parent.

Select several scribbles in the outline to move them together.

**With the mouse**, drag scribbles and drop them:

- on a scribble, to put them right **before** it;
- on a section, to put them at its **end**;
- on the Trash, to delete them, or out of it to restore them.

To make a dragged scribble a child, drop it on the scribble that comes after its
new parent, then indent it.

**From the Explorer or the desktop**, drop markdown files on a section or a
scribble to add them to the outline. Files from outside the project are copied.

Moving a scribble to another section moves its file to that section's folder,
and [links to it follow](links.md#when-a-file-moves).

## Manage sections

Add your own sections for research, cut scenes or anything else:

- **Add Section…** (the folder button in the view's title bar) asks for a title
  and makes a folder named after it.
- **Rename Section…** (F2) changes the title. The folder keeps its name.
- **Move Section Up** and **Move Section Down** (Cmd+Alt+Up and Cmd+Alt+Down)
  change the order.
- **Delete Section** removes an empty section.

The Trash can't be renamed, moved or deleted.

## Rename a scribble

Press F2, or choose **Rename Scribble…** in the context menu. This changes the
title in the text and the name of the file, and
[links to the scribble follow](links.md#when-a-scribble-gets-a-new-title).

You can also edit the title in the text. When you save, the file gets the new
name. A file name you chose yourself, such as `01-opening.md`, stays. With VS
Code's auto-save after a delay, the new name waits until you save yourself or
leave the editor. Turn renaming on save off with the setting
`scribbler.autoRenameFiles`.

## Recover deleted scribbles

**Move to Trash** (Delete, or Cmd+Backspace) moves the selected scribbles and
their children to the Trash. In the Trash:

- **Restore from Trash** puts a scribble back where it was.
- **Delete Permanently** (the same keys) deletes the scribbles and their files,
  after a confirmation. **Empty Trash** does this for everything in it.

After a permanent delete, the text is gone unless you use
[save points](git-save-points.md). With save points on, Scribbler first keeps a
copy of the project in the history, as `Before deleting '<title>'`. The
confirmation says whether it will. To get the text back, right-click that entry
in the Save Points view: **Compare with Current** shows the deleted text to copy
from, and **Restore Project to This Copy** brings the whole project back to that
moment.

## Files changed outside Scribbler

The outline updates by itself when you change files in the Explorer, edit
`scribbler.yaml` or get changes with git. Two things may need you:

- **Missing files** show a warning icon. **Locate File…** points the scribble to
  its file, and **Remove from Project** takes it out of the outline.
- **Unlisted files** are markdown files in a section's folder that are not in
  the outline yet. They show at the end of the section: click `+` to add one.

## Keyboard shortcuts

These work while the outline has the focus, on what is selected there. The arrow
keys also work while you write in a scribble.

| Action                                          | macOS                   | Windows and Linux                     |
| ----------------------------------------------- | ----------------------- | ------------------------------------- |
| Open the scribble and write in it               | Enter                   | Enter                                 |
| New Scribble…                                   | Cmd+N                   | Ctrl+N                                |
| New Child Scribble…                             | Cmd+Alt+N               | Alt+N on Windows, Ctrl+Alt+N on Linux |
| Move Up, Move Down (also sections)              | Cmd+Alt+Up, Down        | Ctrl+Alt+Up, Down                     |
| Indent, Outdent                                 | Cmd+Alt+Right, Left     | Ctrl+Alt+Right, Left                  |
| Rename (also sections)                          | F2                      | F2                                    |
| Move to Trash; in the Trash, Delete Permanently | Delete or Cmd+Backspace | Delete or Ctrl+Backspace              |

On some computers Ctrl+Alt with the arrow keys rotates the screen or switches
workspaces. Use Alt with the arrow keys in the outline instead.

Every command is also in the Command Palette, where it acts on the scribble you
selected or wrote in last.
