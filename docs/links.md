# Links between scribbles

Link one scribble to another by its title: `[[The Storm]]`, or
`[[The Storm|the night it all went wrong]]` to show other words. These are
wikilinks, as in Obsidian and Foam, so notes you import from there keep working.

![Two opening brackets typed in a scene: Scribbler suggests the titles of the project's scribbles, with the section and chapter of each](images/links.webp)

## Write a link

Type `[[` in a scribble or in the Scroll. Scribbler suggests the titles of the
project, with the section and the scribble above each one, so two scenes with
similar names are easy to tell apart. Pick one and the link is closed for you.
Inside a link that is there already, the title you pick replaces the old one.
Scribbles in the Trash are not suggested.

- `[[Title]]` links to the scribble called Title and shows its title.
- `[[Title|shown text]]` links to the same scribble and shows the text after the
  `|`. In a table, write the `|` as `\|`: `[[Title\|shown text]]`.

Titles match without regard to case, to spaces (two spaces read as one, and
spaces at either end do not count) and to curly or straight quotes:
`[[anna's song]]` finds _Anna’s Song_. Other punctuation counts: `[[The End.]]`
does not find _The End_.

A link is written on one line. Scribbler leaves these alone:

- text in code (`` `[[x]]` ``, fenced or indented code blocks) and in HTML;
- the front matter at the top of a scribble;
- `![[...]]`, which Obsidian uses to embed a file;
- `\[[...]]`, escaped on purpose;
- `[[...]](file.md)`, which markdown reads as an ordinary link with the text
  `[...]`.

A title with `|`, `[[`, `]]` or a line break in it cannot be linked to: rename
the scribble first.

## Follow a link

Hold Cmd (Ctrl on Windows and Linux) and click a link to open the scribble it
leads to. Hover over a link to see that scribble's place in the outline, its
synopsis, status, label and words, without opening it. A hover on a link that
leads nowhere says why.

To see which scribbles link to the one you are on, look at **Linked from** in
the [Inspector](metadata.md#the-inspector).

## When a scribble gets a new title

Rename a scribble, and the links to it follow: every `[[Old title]]` in the
project becomes `[[New title]]`, and `[[Old title|shown text]]` becomes
`[[New title|shown text]]`, shown text kept. This happens however the title
changes: **Rename Scribble…** (F2), the title in the Inspector, a new heading
(or `title` in the front matter) that you type and save, a title changed in the
Scroll, and a merge, whose merged scribbles' links then lead to the scribble
they went into.

A [suggested change or a comment](review.md#marks-in-a-title) in a title heading
is not a new title: the title is the heading as it stands before any suggestion,
so adding or editing a suggestion there rewrites no links. Accepting the change
does.

With `files.autoSave` set to `afterDelay`, the saves at a pause in typing do not
count, so a half-typed title rewrites no links: they follow on the next save you
make yourself, or when auto-save saves because the editor or the window loses
focus.

Scribbler then says what it did, "Updated 3 links in 2 scribbles", with an
**Undo** button that puts the old titles back in those links. Undo leaves a link
alone when you have changed it since. When no link pointed to the scribble, you
see no message.

- **Every scribble counts,** those in the Trash too, so a scribble you restore
  later still has working links. Files outside the outline do not.
- **Unsaved changes stay unsaved.** A scribble open with unsaved changes gets
  the new links in its editor, and you save it when you are ready. Files without
  unsaved changes are saved for you.
- **A Scroll with unsaved changes** keeps the scribbles it shows as they are:
  rewriting them would make that Scroll refuse its next save. The message names
  them; their links get a warning, so you can fix them by hand.
- **Only links that led to that one scribble** change. A link that two scribbles
  could have meant stays as it is. When the new title is one another scribble
  has too, the message says that links to it are now ambiguous.
- **Changes from outside** do not rewrite links: a title changed by git (pull,
  Restore Project to Save Point, Go Back), by undoing a split, merge or import,
  or in another program. **Restore This Version** is different: it puts the
  earlier text in the editor unsaved, and saving it counts as a title change you
  made.

## When a file moves

Ordinary markdown links and images with a relative path, such as
`[the calm](calm.md#after)` or `![Map](img/map.png)`, keep working when a file
moves or gets a new name. This happens when you rename a scribble (its file name
follows the title), drag scribbles to another section, move them to the Trash or
restore them, locate a missing file, merge, drop a file of the project from the
Explorer on the outline, or save a new title in the Scroll.

- **Links in the moved file** are written from its new folder: `img/map.png`
  becomes `../draft/img/map.png` when the scribble moves from `draft/` to
  `notes/`.
- **Links to the moved file** in other scribbles point at its new place:
  `calm.md#after` becomes `../trash/calm.md#after` when Calm goes to the Trash,
  and back again when you restore it. The `#heading` and `?query` parts stay.
- **A link that still works stays as written,** even when a shorter one would
  do.

These changes count in the same message as the title changes, "Updated 2 links
in 2 scribbles", with the same Undo, and follow the same rules for unsaved
changes and an open Scroll. A link Scribbler cannot tell apart in the text stays
as written, and the message names the scribble so you can check it: a link in a
table cell, a link split over two lines, a destination that is also written in a
code span, and a footnote whose line also holds a code span. Links in footnotes
and destinations with escaped parentheses (`notes\(1\).md`) do follow. Links in
files outside the outline, links with a full address (`https://…`) and links
that start with `/` are left alone. Moving files in the Explorer itself or in
another program changes no links, nor does an undo of a split, merge or import.

## Links in an export

An export turns each wikilink into a link to the title heading of its scribble,
so the links work in the HTML, EPUB, PDF or Word document pandoc makes. Links to
a scribble that is not in the export become plain text. See
[Export](export-and-pandoc.md#what-goes-in).

## Links that lead nowhere

Open a scribble or a Scroll and Scribbler marks the links that cannot work, with
a warning in the editor and in the Problems panel:

- **No scribble has that title.** The quick fix (Cmd+., or Ctrl+. on Windows and
  Linux) _Create Scribble 'X'_ makes a scribble with that title right after the
  one holding the link, in the same place in the outline, and opens it.
- **Two or more scribbles have that title.** A link cannot say which one it
  means, so it leads to none of them. The quick fix offers to rename each of
  them: _Rename 'X' in Notes…_ asks for the new title. Scribbles in the Trash do
  not count here: when one scribble outside the Trash has the title, the link
  leads to it, however many in the Trash have it too.
- **The scribble is in the Trash.** Only scribbles in the Trash have that title.
  Restore one, or link to another scribble.

The warnings follow every change: rename a scribble, and the links to its old
title get a warning right away, in every open editor. Only what is open in an
editor tab gets warnings, and they go when you close its last tab. Scribbles in
the Trash get no warnings of their own.

## Settings

| Setting                       | Default | What it does                                                                                                                         |
| ----------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `scribbler.wikilinks.enabled` | `true`  | Suggest titles after `[[`, open links with Cmd/Ctrl+click, show the hover and the warnings. Turn it off when another extension does. |

Foam, Markdown Memo and other extensions complete `[[` too. With both on, every
title is suggested twice; turn one of them off.
