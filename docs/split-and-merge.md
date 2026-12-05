# Split and merge

Drafts change shape. A chapter grows into two, three short scenes turn out to be
one. Split and merge restructure your scribbles without copying and pasting text
between files.

Split and merge work on saved text. Before they change anything, Scribbles saves
every scribble involved that has unsaved changes. If a save fails, nothing
changes.

## Split at the cursor

Put the cursor where the new scribble should start and press **Cmd+Alt+K**
(**Ctrl+Alt+K** on Windows and Linux), or right-click in the editor and choose
**Split at Cursor**. The command is also in the Command Palette as **Scribbles:
Split at Cursor**.

Everything from the cursor to the end of the file moves to a new scribble right
after the current one. The current scribble keeps the text before the cursor,
its front matter and its children.

- **The title.** If the moved text starts with a heading, that heading becomes
  the new scribble's title, as a level 1 heading; headings below it move up by
  the same number of levels, so a `## Scene` with a `### Beat` becomes `# Scene`
  with `## Beat`. Otherwise Scribbles asks for a title and suggests the first
  words of the moved text. In a project with `titleMode: frontmatter`, Scribbles
  always asks.
- **Metadata.** The new scribble gets the status, label and include in export
  that the current scribble sets itself, as in Scrivener. The synopsis and word
  target stay with the current scribble.
- **Afterwards** the new scribble opens with the cursor at the start of its
  text, and the outline selects it.

Scribbles does not split when the cursor is in the front matter, in or above the
title heading, or when only blank lines follow it. A message says why.

### The keyboard shortcut

Scrivener splits with Cmd+K, but in VS Code Cmd+K (Ctrl+K) starts a chord such
as Cmd+K Cmd+S, so Scribbles uses **Cmd+Alt+K** on macOS and **Ctrl+Alt+K** on
Windows and Linux. VS Code itself does not use these keys in the editor. It
works only while a scribble's editor has the focus. Some extensions (Bookmarks,
for one) use the same keys, and on some Windows keyboard layouts Ctrl+Alt+K
types a character (Ctrl+Alt is AltGr there). To change it, open **Keyboard
Shortcuts** and search for `scribbles.splitAtCursor`.

## Split with a selection as the title

Select the title of the new scribble on one line, right-click and choose **Split
with Selection as Title** (or run **Scribbles: Split with Selection as Title**).
The split happens at the start of that line, so the whole line moves to the new
scribble, and Scribbles does not ask for a title:

- When the line is a heading, that heading becomes the title, as a level 1
  heading, with the headings below it moved up by the same number of levels. In
  a project with `titleMode: frontmatter`, the heading's text becomes the
  `title` in the front matter and the heading leaves the text.
- Any other line stays as the first line of the new scribble's text, and the
  selected words become its title.

The new scribble gets the same metadata and opens the same way as with Split at
Cursor. The command needs a selection on a single line below the title.
