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

The outline reads the files on disk. If something looks out of date, click
**Refresh Outline** in the view's title bar.
