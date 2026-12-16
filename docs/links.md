# Links between scribbles

Link one scribble to another by its title: `[[The Storm]]`. These are wikilinks,
as in Obsidian and Foam, so notes you import from there keep working.

![Two opening brackets typed in a scene: Scribbler suggests the titles of the project's scribbles, with the section and chapter of each](images/links.webp)

## Write a link

Type `[[` in a scribble or in the Scroll, and pick a title from the list.

- `[[The Storm]]` shows the title.
- `[[The Storm|that night]]` shows other words. In a table, write the `|` as
  `\|`.

Capitals and extra spaces don't matter: `[[the storm]]` works too. To write
brackets that are not a link, start with a backslash: `\[[`.

## Follow a link

Hold Cmd (Ctrl on Windows and Linux) and click a link to open the scribble.
Hover over it to see the synopsis, status and word count.

**Linked from**, in the [Inspector](metadata.md#the-inspector), shows which
scribbles link to the one you are on.

## When a scribble gets a new title

Rename a scribble, and the links to it follow in the whole project, however you
change the title. Words you chose to show stay as they are. A message says how
many links changed, with an **Undo** button.

- The links change once you save the new title yourself or leave the editor, not
  at every pause while VS Code saves automatically.
- A [suggested change in a title](review.md#marks-in-a-title) changes no links
  until you accept it.
- Scribbles in an open Scroll with unsaved changes are skipped. The message
  names them.
- A title that changes outside Scribbler, or through a restored save point,
  changes no links.

## When a file moves

Ordinary markdown links and images, such as `[the calm](calm.md)` and
`![Map](img/map.png)`, also keep working when you rename a scribble or move it
to another section or the Trash. Scribbler rewrites them in the scribble and in
the scribbles that link to it.

If it isn't sure about a link, it leaves it alone, and the message names the
scribble to check. Moving files in the Explorer or another program changes no
links.

## Links in an export

Links work in the Word document, e-book or PDF too. See
[Export](export-and-pandoc.md#what-goes-in).

## Links that lead nowhere

A link that can't work gets a warning. Press Cmd+. (Ctrl+. on Windows and Linux)
on it for a fix:

- **No scribble has that title.** Create one right there.
- **Two or more scribbles have that title.** Rename one of them.
- **The scribble is in the Trash.** Restore it, or link to another.

## Settings

Foam, Markdown Memo and other extensions also suggest titles after `[[`. If
every title shows twice, turn one of them off. For Scribbler, set
`scribbler.wikilinks.enabled` to `false`: this stops the suggestions, clicks and
warnings, but links still follow a rename.
