# Split and merge

Drafts change shape. A chapter grows into two, three short scenes turn out to be
one. Split and merge restructure your scribbles without copying and pasting text
between files.

Split and merge work on saved text. Before they change anything, Scribbler saves
every scribble involved that has unsaved changes. If a save fails, nothing
changes. Every split and merge either completes or leaves all files and the
outline as they were, and you can undo it in one step.

## Split at the cursor

Put the cursor where the new scribble should start and press **Cmd+Alt+K**
(**Ctrl+Alt+K** on Windows and Linux), or right-click in the editor and choose
**Split at Cursor**. The command is also in the Command Palette as **Scribbler:
Split at Cursor**.

![Split at Cursor: the cursor sits before a heading, the second half becomes a new scribble right after the first in the outline, and the notification offers Undo](images/split.webp)

Everything from the cursor to the end of the file moves to a new scribble right
after the current one. The current scribble keeps the text before the cursor,
its front matter and its children.

- **The title.** If the moved text starts with a heading, that heading becomes
  the new scribble's title, as a level 1 heading; headings below it move up by
  the same number of levels, so a `## Scene` with a `### Beat` becomes `# Scene`
  with `## Beat`. Otherwise Scribbler asks for a title and suggests the first
  words of the moved text. In a project with `titleMode: frontmatter`, Scribbler
  always asks, with the heading's text as the suggestion. Keep that title and
  the heading leaves the text, with the headings below it moved up; type another
  title and the heading stays as it is.
- **Metadata.** The new scribble gets the status, label and include in export
  that the current scribble sets itself, as in Scrivener. The synopsis and word
  target stay with the current scribble.
- **Afterwards** the new scribble opens with the cursor at the start of its
  text, and the outline selects it.

Scribbler does not split when the cursor is in the front matter, in or above the
title heading, or when only blank lines follow it. A message says why.

### The keyboard shortcut

Scrivener splits with Cmd+K, but in VS Code Cmd+K (Ctrl+K) starts a chord such
as Cmd+K Cmd+S, so Scribbler uses **Cmd+Alt+K** on macOS and **Ctrl+Alt+K** on
Windows and Linux. VS Code's default shortcuts do not use these keys in a text
editor. The shortcut works only while a scribble's editor has the focus. Some
extensions (Bookmarks, for one) use the same keys, and on some Windows keyboard
layouts Ctrl+Alt+K types a character (Ctrl+Alt is AltGr there). To change it,
open **Keyboard Shortcuts** and search for `scribbler.splitAtCursor`.

## Split with a selection as the title

Select the title of the new scribble on one line, right-click and choose **Split
with Selection as Title** (or run **Scribbler: Split with Selection as Title**).
The split happens at the start of that line, so the whole line moves to the new
scribble, and Scribbler does not ask for a title:

- When the line is a heading, that heading becomes the title, as a level 1
  heading, with the headings below it moved up by the same number of levels. In
  a project with `titleMode: frontmatter`, the heading's text becomes the
  `title` in the front matter and the heading leaves the text.
- Any other line stays as the first line of the new scribble's text, and the
  selected words become its title.

The new scribble gets the same metadata and opens the same way as with Split at
Cursor. The command needs a selection on a single line below the title.

## Split by headings

A long scribble with chapters or scenes under headings can become one scribble
per heading in one step. Right-click the scribble in the outline or in its
editor and choose **Split by Headings…** (or run **Scribbler: Split by
Headings…**, which splits the scribble selected in the outline, or the one in
the active editor).

1. Pick the heading level to split at. The list shows the levels below the title
   and how many headings each has: **Level 2 · 5 headings**. Headings in code
   blocks do not count.
2. Pick where the new scribbles go:
   - **As children of** the scribble: they become its first children, before any
     children it had, so the text keeps its reading order.
   - **As siblings after** the scribble: they follow it, in order, at the same
     level. As with Split at Cursor, they get its status, label and include in
     export. Children inherit those anyway.

Each heading becomes the title of a new scribble, with the text up to the next
heading of that level. Deeper headings move up along with it: when you split at
level 2, a `###` heading inside a part becomes `##`. The text before the first
heading stays in the original scribble, with its title and front matter. File
names come from the headings (`chapter-one.md`), with `-2` added when a name is
taken.

## Merge scribbles

Select two or more scribbles in the outline (Cmd-click or Ctrl-click, or
Shift+Up and Shift+Down), right-click and choose **Merge Scribbles…**, or run
**Scribbler: Merge Scribbles…**. From the Command Palette, the selection counts
only while the outline is open, so a merge never acts on scribbles you cannot
see.

The first selected scribble in outline order is the one the others merge into.
Scribbler asks what to do with the titles of the others:

- **Keep titles as headings**: each title becomes a heading one level below the
  first scribble's title, so scenes merged into `# Chapter One` start with
  `## Scene`. Their own headings move down by the same number of levels (never
  past level 6).
- **Discard titles**: the title headings go; the other headings stay as they
  are.

Then:

- The text of each scribble is added to the end of the first one, in outline
  order, with one blank line in between. The first scribble keeps its own front
  matter; the front matter of the others (status, synopsis and so on) is not
  copied.
- The merged scribbles move to the Trash with their text unchanged, so you can
  open them there or restore them later.
- Their children become the last children of the first scribble, in outline
  order. A child that comes from another section moves to the first scribble's
  folder (with `-2` added when its file name is taken there).
- A merged scribble that sits inside the first scribble, or inside another
  merged scribble, makes way for its children: they take its place, so the
  outline keeps its reading order. Merge `Chapter` with its child `Scene` and
  the children of `Scene` stand where `Scene` stood among the children of
  `Chapter`, not at the end.

Scribbler does not merge scribbles from different projects, scribbles in the
Trash, scribbles whose file is missing, or unlisted files. A message says which
one stands in the way.

## Undo a split or merge

After a split or merge, a notification says what happened ("Split 'The Storm'
into 2 scribbles", "Merged 3 scribbles into 'The Storm'") and has an **Undo**
button. **Scribbler: Undo Last Split, Merge, Import or Review** in the Command
Palette does the same. Undo puts every file and the outline back exactly as they
were: the original text returns, scribbles a split created are deleted (their
editors close), and merged scribbles come back from the Trash with their
children.

Scribbler remembers one split or merge per project: the last one. A new split,
merge or [import](import.md) takes its place. Undo also refuses, and changes
nothing, when one of the files involved or the outline changed after the split
or merge, for example because you typed in the new scribble and saved it or
moved a scribble. The message names what changed; undo those changes first, or
restore the old text by hand (merged scribbles stay in the Trash until you empty
it). A file with unsaved changes has to be saved or reverted before undo can
check it.

VS Code's own Undo (Cmd+Z, or Ctrl+Z on Windows and Linux) does not undo a split
or merge: it works inside one editor, and a split or merge changes several
files.
