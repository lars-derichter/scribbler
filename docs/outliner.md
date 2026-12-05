# The outliner

The **Outline** view in the Scribbles sidebar shows your project: its sections
(Draft, Notes, Trash and any you add) and the scribbles in them, in order and
nested.

## What the outline shows

- **Sections** are folders on disk. The Trash section has a trash icon and
  starts collapsed.
- **Scribbles** show their title: the first heading of the file, or the `title`
  in its front matter when the project uses `titleMode: frontmatter`. A file
  without a title shows its file name instead. The word count appears next to
  the title; hover for the file name.
- **Errors in `scribbles.yaml`** appear as the first item of the outline. Click
  it to open the manifest at the problem. Until you fix it, the outline shows
  the last valid version.

In a multi-root workspace with more than one project, each project gets its own
top-level node.

## Open a scribble

Click a scribble to open it. Like in the Explorer, a single click opens a
preview editor that the next click replaces, and a double click keeps the editor
open. A scribble whose file is missing shows a warning instead.

The outline follows the editor: when you switch to a scribble's editor, the
outline selects that scribble without taking the focus. Turn this off with the
setting `scribbles.outline.followActiveEditor`. To jump to the current file in
the outline yourself, right-click in the editor and choose **Reveal in
Outline**, or run **Scribbles: Reveal in Outline**.

## Add scribbles

- **New Scribble** (the `+` button on a scribble or section, or the context
  menu) asks for a title and adds the scribble right after the selected
  scribble, or at the end of the selected section. With nothing selected it goes
  to the end of Draft.
- **New Child Scribble** adds the scribble as the last child of the selected
  scribble.

The new file is named after the title (`The Storm` becomes `the-storm.md`, or
`the-storm-2.md` when that name is taken) and opens with the cursor below the
title.

## Rename a scribble

Select a scribble and press F2, or choose **Rename Scribble** in the context
menu. Scribbles changes the title in the file (the first heading, or `title` in
the front matter) and renames the file to match. An open editor follows the
file, even with unsaved changes; those stay unsaved.

You can also just edit the title in the file. When you save, Scribbles renames
the file to match the new title. Turn this off with the setting
`scribbles.autoRenameFiles`; **Rename Scribble** still renames the file. A file
whose title comes from its file name (no heading) is never renamed on save.

## Recover deleted scribbles

**Move to Trash** (Delete, or Cmd+Backspace on macOS, in the outline) moves the
selected scribbles and their children to the Trash section, and their files to
the `trash/` folder. Nothing is lost, so there is no confirmation.

In the Trash:

- **Restore from Trash** puts a scribble back where it was. If its parent is
  gone, it goes to the end of its old section.
- **Delete Permanently** deletes the selected scribbles and their files, after a
  confirmation. This cannot be undone.
- **Empty Trash** (the button on the Trash section) deletes everything in the
  Trash, after a confirmation.

## Keyboard shortcuts

These work while the outline has the focus.

| Key                             | Action        |
| ------------------------------- | ------------- |
| F2                              | Rename        |
| Delete, Cmd+Backspace (macOS)   | Move to Trash |
| Ctrl+Backspace (Windows, Linux) | Move to Trash |

The outline reads the files on disk. If something looks out of date, click
**Refresh Outline** in the view's title bar.
