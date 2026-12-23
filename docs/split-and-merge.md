# Split and merge

A chapter grows into two, or three short scenes turn out to be one. Split and
merge reshape your scribbles without copying and pasting between files. Both
save the scribbles involved first, and each can be undone in one step.

## Split at the cursor

Put the cursor where the new scribble should start and press **Cmd+Alt+K**
(**Alt+K** on Windows, **Ctrl+Alt+K** on Linux), or right-click and choose
**Split at Cursor**.

![Split at Cursor: the cursor sits before a heading, the second half becomes a new scribble right after the first in the outline, and the notification offers Undo](images/split.webp)

Everything from the cursor to the end moves to a new scribble right after this
one.

- **The title** is the heading the moved text starts with. Without a heading,
  Scribbler asks for one.
- **The status, label and include in export** are copied. The synopsis, the word
  target and the children stay with the first scribble.

If another extension uses the same keys, change them in **Keyboard Shortcuts**:
search for `scribbler.splitAtCursor`.

## Split with a selection as the title

Select the words that should become the title, right-click and choose **Split
with Selection as Title**. The split happens at the start of that line. A line
of ordinary text also stays in the new scribble, as its first line.

## Split by headings

This turns a long scribble into one scribble per chapter or scene.

1. Right-click the scribble in the outline or in its editor and choose **Split
   by Headings…**.
2. Pick the heading level to split at. The list says how many headings each
   level has.
3. Choose where the new scribbles go: **as children of** this scribble, or **as
   siblings after** it.

Each heading becomes the title of a new scribble. The text before the first one
stays where it is.

## Merge scribbles

Select two or more scribbles in the outline, right-click and choose **Merge
Scribbles…**. The others are added to the first one, in outline order. Choose
what happens to their titles:

- **Keep titles as headings** puts each title above its text, one level below
  the title of the first scribble.
- **Discard titles** leaves them out.

The first scribble keeps its own status, synopsis and other metadata; those of
the others are not copied. The others go to the Trash with their text unchanged,
and their children move to the merged scribble.

[Links](links.md) to the others now lead to the merged scribble. Text that comes
from a scribble in another section keeps its links and images working: Scribbler
rewrites `![Map](img/map.png)` as seen from the merged scribble's folder.

## Undo a split or merge

Click **Undo** in the message, or run **Scribbler: Undo Last Split, Merge,
Import or Review**. Every file and the outline go back to how they were. After a
merge, the links it changed in other scribbles go back too, except a link you
changed since.

Only the last split, merge, import or review can be undone, and only while the
files and the outline haven't changed since. The command is in the Command
Palette only while there is something to undo. VS Code's own Undo (Cmd+Z)
doesn't undo these, because it works inside one editor.
