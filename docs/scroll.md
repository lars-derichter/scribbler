# The Scroll

The Scroll shows several scribbles as one continuous text that you can edit, as
in Scrivener. Read a whole chapter from its first scene to its last, fix a
sentence that runs from one scene into the next, then save: every change goes
back into the scribble it belongs to. Each scribble stays its own file.

![A chapter and its scenes in the Scroll as one text, each scene starting with a dimmed marker line that shows its title, status and label, while the outline selects the scene under the cursor](images/scroll.webp)

## Open a chapter as one text

Right-click a scribble or a section in the outline and choose **Open as
Scroll**, or select them and run **Scribbler: Open as Scroll**. Run from the
Command Palette with nothing selected in the outline (or the outline hidden), it
opens the scribble in the active editor, and without one the Draft section.

- A scribble brings itself and everything nested under it: a chapter opens with
  all its scenes.
- A section brings all its scribbles.
- Several selected items (Cmd-click or Ctrl-click) open together. Each scribble
  shows once, in outline order, whatever order you selected them in.
- Scribbles in the Trash are never part of the Scroll. Scribbles excluded from
  export are: the Scroll is for writing, not for export.

The view opens as an editor tab named after the chapter or section (or "3
scribbles" for a selection). It is markdown, so your markdown settings, preview
and extensions work as in any scribble.

The Scroll shows the saved text of each scribble. If one of them has unsaved
changes in another editor, the Scroll opens anyway and says which one, so you
can save it and open the Scroll again. A scribble whose file is missing is left
out, with a message.

## Find your way between the Scroll and the scribbles

- **Open Scribble at Cursor** (right-click in the view, or the Command Palette)
  opens the scribble under the cursor in its own editor, at the same line and
  column. On a marker it opens at the start of the scribble's text. While a
  marker near the cursor is damaged, it says so instead of guessing which
  scribble you are in; the outline does not follow there either.
- The outline follows the cursor: move into another scribble and the outline
  selects it, a moment later. Typing never moves the selection, even when an
  edit leaves the cursor in another scribble. Turn this off with
  `scribbler.outline.followActiveEditor`, as for the editors of scribbles.
- The word count in the status bar shows the words of the whole view, and
  changes as you type. Each scribble counts as in the outline, on its own.

Suggested changes and comments in [CriticMarkup](review.md) are coloured in the
Scroll as in a scribble. A mark never runs from one scribble into the next: a
marker ends it.

## The markers

Each scribble starts with a marker line:

```markdown
<!-- scribble:k3f9 -->
# The Storm

Rain hit the deck.
```

The marker tells Scribbler where one scribble ends and the next begins; `k3f9`
is the scribble's id in `scribbler.yaml`. Markers are HTML comments, so the
markdown preview does not show them. In the editor a marker line is dimmed, with
the scribble's title after it, its status and label (tinted with the label
colour), and "excluded from export" for a scribble that is. Hover over a marker
to see the scribble's file, with a link to open it. Each scribble folds from its
marker, so you can fold the scenes you are not working on.

Leave the markers as they are: write above and below them, never on them.
Scribbler does not save a Scroll while a marker is removed, changed or doubled,
while the markers are out of the outline's order, while there is text above the
first one, or while a line looks like a marker but is not one. A line looks like
a marker when it holds `<!-- scribble` anywhere, or the end of a marker of this
view (`scribble:k3f9 -->`), such as the remains of a marker you partly deleted
or text pasted from another view. Writing about scribbles in your text is fine.

You do not have to save to find out. As soon as you damage a marker, its line is
underlined in red and the problem shows in the Problems panel, saying which
scribble it belongs to. The quick fix (the light bulb, or Cmd+., Ctrl+. on
Windows and Linux) offers:

- **Restore marker**, when Scribbler knows where the marker belongs: a marker
  you changed, or one you deleted while the text around it stayed as it was. It
  puts the marker back, and nothing else changes. When text ended up on the
  marker's line (a Backspace at the start of a scribble joins its first line
  onto the marker), Restore marker puts that text on a line of its own: it never
  takes out a word. When the text and the remains of the marker cannot be told
  apart, it is not offered. When what is left of a deleted marker sits on its
  own line (an emptied comment such as `<!-- -->`), that line is flagged: remove
  it, then Restore marker puts the marker back.
- **Revert Scroll**, always: back to the saved text, your unsaved changes in
  this view gone.

If you save anyway, the save fails with a message that says which marker and on
which line, with **Show Problem** to go there and **Revert Scroll**.

The front matter of each scribble (status, synopsis and so on) is hidden in the
Scroll and stays as it is when you save. Change metadata in the Inspector or the
outline.

A blank line before a marker belongs to the layout of the view, not to the
scribble above it. The Scroll shows each scribble's text exactly as it is in its
file, including blank lines at its end.

## What happens on save

Save a Scroll as any file (Cmd+S, Ctrl+S on Windows and Linux, or auto-save).
Scribbler then:

1. checks the markers,
2. finds the scribbles whose text you changed,
3. writes only those files, all of them or none.

A marker moved up or down between its neighbours, without passing another
marker, moves the boundary between two scribbles: the lines it passed now belong
to the other scribble, as if you had cut them from the end of one and pasted
them at the start of the next. That is a fine edit and Scribbler saves it, but
it says "Moved text from 'The Harbour' to 'The Storm'." after the save, so a
marker moved by accident (Alt+Up on its line) does not go unnoticed. Undo in the
view, then save, puts the text back.

A scribble you did not change is never written, even if its file changed on disk
in the meantime. A written file keeps its front matter, its line endings (CRLF
stays CRLF) and a byte order mark. Its text ends as the scribble ends in the
view: a line break you type at the end of a scribble is saved, and one you
delete is gone. Saving a new title follows `scribbler.autoRenameFiles`, as
saving the scribble itself would: the file is renamed to match the title. With
`files.autoSave` set to `afterDelay`, a pause in typing saves a title that may
be half typed, so the rename waits for the next save of the view that you make
yourself (Cmd+S, or Ctrl+S on Windows and Linux), even if that save changes
another scribble. Links to a scribble whose title changed follow the new title
(see [Links](links.md#when-a-scribble-gets-a-new-title)), in this Scroll's other
scribbles too: the view reads them again after the save.

## When Scribbler refuses to save

Scribbler never guesses. When a save could put words in the wrong place or
overwrite other work, it saves nothing, says why and keeps your changes in the
editor:

- **A marker is damaged.** Restore it (or **Revert Scroll**), then save.
- **A scribble changed in this Scroll and on disk.** You edited "The Storm" here
  while it changed somewhere else: in its own editor, by git, by a sync tool.
  **Compare** shows the saved text next to yours; copy what you want to keep,
  then **Revert Scroll** and add it again. When the file already holds exactly
  the text you have here, there is no conflict: nothing needs writing.
- **A scribble you changed has unsaved changes in its own editor.** Save or
  revert that editor first (**Open 'The Storm'**), then save this Scroll.
- **A scribble of the view went to the Trash or left the outline.** The view no
  longer matches the outline: copy your changes, then revert.
- **A file is not UTF-8.** Scribbler never rewrites such a file. Convert it to
  UTF-8 first.

While a Scroll is the active editor, the Command Palette has the same two
buttons: **Scribbler: Compare Scroll with Saved** and **Scribbler: Revert
Scroll**.

A refused save keeps the editor dirty, and VS Code reports the save as failed,
with the same explanation. When you saved yourself, Scribbler also shows its own
message with the buttons, so you see two notifications. With auto-save on,
Scribbler shows its message only the first time a save is refused for a reason,
not after every pause in your typing; the red underline stays until the problem
is gone.

When a file of the view changes on disk while you have unsaved changes, VS Code
says the file on disk is newer when you save, with **Compare** and
**Overwrite**. Overwrite is safe here: Scribbler still writes only the scribbles
you changed, and refuses a scribble that changed on disk too.

Without unsaved changes, a Scroll follows the files: when a scribble changes on
disk, after a save in another editor, a restored save point or a pull, the view
reloads. Changes to other files, such as an export or a scribble the view
doesn't hold, leave it alone. Restoring a save point or getting the latest
changes first saves any Scroll with unsaved changes, so nothing you wrote there
is lost.

## What the Scroll does not do

- It does not change the outline. Reorder, add and remove scribbles in the
  outline; open the Scroll again to see the new order.
- It does not show unsaved text from other editors, or metadata.
- It does not split or merge. A split command (Split at Cursor, Split with
  Selection as Title, Split by Headings) run in a Scroll opens the scribble
  under the cursor at the same place instead, to split there. After the split, a
  Scroll without unsaved changes reloads and shows the new scribble, if it falls
  inside the view: a split puts the new scribble right after the old one, so
  splitting the chapter you opened in the Scroll puts it after the chapter,
  outside the view.
- It does not save unsaved changes kept from before VS Code restarted. VS Code
  restores them in the view, but Scribbler no longer knows which text they were
  made on, so it cannot tell your changes from changes on disk, and it never
  guesses. The save is refused with **Copy to New Editor**, which puts the
  view's whole text in a new untitled editor so nothing you typed is lost,
  **Compare**, which shows the files as they are now next to the view, and
  **Revert Scroll**. Copy, revert, then bring your changes over from the copy.
