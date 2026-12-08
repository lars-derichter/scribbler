# Links between scribbles

Link one scribble to another by its title: `[[The Storm]]`, or
`[[The Storm|the night it all went wrong]]` to show other words. These are
wikilinks, as in Obsidian and Foam, so notes you import from there keep working.

## Write a link

Type `[[` in a scribble or in the Scroll. Scribbler suggests the titles of the
project, with the section and the scribble above each one, so two scenes with
similar names are easy to tell apart. Pick one and the link is closed for you.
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
- `\[[...]]`, escaped on purpose.

A title with `|`, `[[`, `]]` or a line break in it cannot be linked to: rename
the scribble first.

## Follow a link

Hold Cmd (macOS) or Ctrl (Windows, Linux) and click a link to open the scribble
it leads to. Hover over a link to see that scribble's place in the outline, its
synopsis, status, label and words, without opening it. A hover on a link that
leads nowhere says why.

## Links that lead nowhere

Open a scribble or a Scroll and Scribbler marks the links that cannot work, with
a warning in the editor and in the Problems panel:

- **No scribble has that title.** The quick fix (Cmd+. or Ctrl+.) _Create
  Scribble 'X'_ makes a scribble with that title right after the one holding the
  link, in the same place in the outline, and opens it.
- **Two or more scribbles have that title.** A link cannot say which one it
  means, so it leads to none of them. The quick fix offers to rename each of
  them: _Rename 'X' in Notes…_ asks for the new title.
- **The scribble is in the Trash.** Restore it, or link to another one.

The warnings follow every change: rename a scribble, and the links to its old
title get a warning right away, in every open editor. Scribbles in the Trash get
no warnings of their own.

## Settings

| Setting                       | Default | What it does                                                                                                                         |
| ----------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `scribbler.wikilinks.enabled` | `true`  | Suggest titles after `[[`, open links with Cmd/Ctrl+click, show the hover and the warnings. Turn it off when another extension does. |

Foam, Markdown Memo and other extensions complete `[[` too. With both on, every
title is suggested twice; turn one of them off.
