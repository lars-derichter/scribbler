# Scrivenings

Scrivenings shows several scribbles as one continuous text that you can edit, as
in Scrivener. Read a whole chapter from its first scene to its last, fix a
sentence that runs from one scene into the next, then save: every change goes
back into the scribble it belongs to. Each scribble stays its own file.

## Open a chapter as one text

Right-click a scribble or a section in the outline and choose **Open as
Scrivenings**, or select them and run **Scribbles: Open as Scrivenings**.

- A scribble brings itself and everything nested under it: a chapter opens with
  all its scenes.
- A section brings all its scribbles.
- Several selected items (Cmd-click or Ctrl-click) open together. Each scribble
  shows once, in outline order, whatever order you selected them in.
- Scribbles in the Trash are never part of Scrivenings. Scribbles excluded from
  export are: Scrivenings is for writing, not for export.

The view opens as an editor tab named after the chapter or section (or "3
scribbles" for a selection). It is markdown, so your markdown settings, preview
and extensions work as in any scribble.

Scrivenings shows the saved text of each scribble. If one of them has unsaved
changes in another editor, Scrivenings opens anyway and says which one, so you
can save it and open Scrivenings again. A scribble whose file is missing is left
out, with a message.

## The markers

Each scribble starts with a marker line:

```markdown
<!-- scribble:k3f9 -->
# The Storm

Rain hit the deck.
```

The marker tells Scribbles where one scribble ends and the next begins; `k3f9`
is the scribble's id in `scribbles.yaml`. Markers are HTML comments, so the
markdown preview does not show them. In the editor a marker line is dimmed, with
the scribble's title after it, its status and label (tinted with the label
colour), and "excluded from export" for a scribble that is. Hover over a marker
to see the scribble's file, with a link to open it. Each scribble folds from its
marker, so you can fold the scenes you are not working on. Leave them as they
are: write above and below them, never on them. Scribbles does not save
Scrivenings while a marker is removed, changed, doubled or moved, or while there
is text above the first one. A message says which marker and on which line, with
**Show Problem** to go there and **Revert Scrivenings** to start again from the
saved text.

The front matter of each scribble (status, synopsis and so on) is hidden in
Scrivenings and stays as it is when you save. Change metadata in the Inspector
or the outline.

A blank line before a marker belongs to the layout of the view, not to the
scribble above it. Scrivenings shows each scribble's text exactly as it is in
its file, including blank lines at its end.

## What happens on save

Save Scrivenings as any file (Cmd+S or Ctrl+S, or auto-save). Scribbles then:

1. checks the markers,
2. finds the scribbles whose text you changed,
3. writes only those files, all of them or none.

A scribble you did not change is never written, even if its file changed on disk
in the meantime. A written file keeps its front matter, its line endings (CRLF
stays CRLF), a byte order mark and whether it ends with a line break. Saving a
new title follows `scribbles.autoRenameFiles`, as saving the scribble itself
would: the file is renamed to match the title.

## When Scribbles refuses to save

Scribbles never guesses. When a save could put words in the wrong place or
overwrite other work, it saves nothing, says why and keeps your changes in the
editor:

- **A marker is damaged.** Restore it (or **Revert Scrivenings**), then save.
- **A scribble changed in Scrivenings and on disk.** You edited "The Storm" here
  while it changed somewhere else: in its own editor, by git, by a sync tool.
  **Compare** shows the saved text next to yours; copy what you want to keep,
  then **Revert Scrivenings** and add it again.
- **A scribble you changed has unsaved changes in its own editor.** Save or
  revert that editor first (**Open 'The Storm'**), then save Scrivenings.
- **A scribble of the view went to the Trash or left the outline.** The view no
  longer matches the outline: copy your changes, then revert.
- **A file is not UTF-8.** Scribbles never rewrites such a file. Convert it to
  UTF-8 first.

When a file of the view changes on disk while you have unsaved changes, VS Code
says the file on disk is newer when you save, with **Compare** and
**Overwrite**. Overwrite is safe here: Scribbles still writes only the scribbles
you changed, and refuses a scribble that changed on disk too.

Without unsaved changes, Scrivenings follows the files: when a scribble changes
on disk, after a save in another editor, a restored save point or a pull, the
view reloads. Restoring a save point or getting the latest changes first saves
any Scrivenings view with unsaved changes, so nothing you wrote there is lost.

## What Scrivenings does not do

- It does not change the outline. Reorder, add and remove scribbles in the
  outline; open Scrivenings again to see the new order.
- It does not show unsaved text from other editors, or metadata.
- It does not split or merge. Split in the scribble itself.
- After VS Code restarts with unsaved changes in a Scrivenings view, Scribbles
  cannot tell which text the view started from, so it refuses to save it. Use
  **Compare**, copy your changes, and revert.
