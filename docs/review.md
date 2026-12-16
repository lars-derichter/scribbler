# Revising and commenting

Suggest changes and leave comments in the text itself, with
[CriticMarkup](https://criticmarkup.com). The marks are plain text, so they
travel with the scribble through git, a sync folder or an email, and any editor
can read them.

| Mark                   | Written as               | Means                                |
| ---------------------- | ------------------------ | ------------------------------------ |
| Insertion              | `{++new text++}`         | add this text                        |
| Deletion               | `{--old text--}`         | remove this text                     |
| Substitution           | `{~~old~>new~~}`         | replace the old text by the new text |
| Highlight with comment | `{==text==}{>>a note<<}` | a comment on this text               |
| Comment                | `{>>a note<<}`           | a comment at this point              |

A highlight without a comment (`{==text==}`) marks text without saying why.

![A scene with a suggested replacement, insertion and deletion and a comment, coloured in the editor, and the Review view listing them](images/review.webp)

## Where marks go

A mark is read where markdown reads running text. Scribbler leaves these alone:

- text in code (`` `{++x++}` ``, fenced or indented code blocks) and in HTML,
  HTML comments included;
- the front matter at the top of a scribble;
- `\{++...++}`, escaped on purpose.

A mark may run over several lines, but it ends in the paragraph, heading, list
item or table cell where it starts: it never crosses a blank line. Marks cannot
hold one another. A link in a mark stays a link: `{++See [[The Storm]].++}`.

A mark without its closing, one that holds another mark, or a substitution
without `~>` is not a mark: Scribbler reads it as text. While such a scribble or
Scroll is open in a tab, its opening (`{++`) is underlined as a warning, which
also shows in the Problems panel. Scribbles in the Trash get no warnings. The
warnings stay when `scribbler.wikilinks.enabled` is off: that setting is about
links only.

## Comment and suggest changes

Type the marks yourself, or let Scribbler write them. The commands are in the
Command Palette and, in a scribble or the Scroll, under **Review** when you
right-click the text:

- **Add Comment…** asks for a comment. With text selected, it highlights the
  text and attaches the comment to it (`{==text==}{>>comment<<}`); without a
  selection, it puts the comment at the cursor (`{>>comment<<}`). Its shortcut
  is **Cmd+Alt+M** on macOS and **Ctrl+Alt+M** on Windows and Linux, as in
  Google Docs and in Word on Windows.
- **Suggest Insertion…** (Cmd+Alt+A, for add) asks for text and puts it at the
  cursor as an insertion.
- **Suggest Deletion** (Cmd+Alt+Backspace) marks the selected text for deletion.
  A list marker, `>` or `#` at the start of the selection stays outside the
  mark, so the line stays a list item, quote or heading.
- **Suggest Replacement…** (Cmd+Alt+X, for exchange) asks for the text to put in
  place of the selected text, which it offers to edit, and writes a
  substitution.

On Windows and Linux, the shortcuts are Ctrl+Alt with the same key.

They work in the Scroll as in a scribble. Each is one edit, so **Undo** (Cmd+Z,
or Ctrl+Z on Windows and Linux) takes it back. Scribbler refuses a mark where it
would not be one (in code, in HTML, in the front matter, on a Scroll's marker
line, across a blank line) or where it would change the text around it (before a
heading's `#`), and says why before it asks for any text. A mark cannot go
inside another mark either, and the text you type cannot hold the characters of
a mark (`++}`, `<<}`, `{==` and the like).

The review shortcuts work while a scribble or the Scroll has the focus. On
Windows, Ctrl+Alt is AltGr on many keyboard layouts, so a shortcut may take the
place of a character you type with AltGr (AltGr+M is µ on a German layout). To
change a shortcut, open **Keyboard Shortcuts** and search for `scribbler.`
followed by the command, such as `scribbler.addComment`.

Comments Scribbler writes carry no author. A comment that starts with `@Name:`
names its author, `{>>@Ed: Cut this?<<}`, which is what the export to Word
shows; type it that way to sign your comments. A comment without one, and every
change, gets the author in the `scribbler.review.author` setting, else the name
git writes on your save points (`user.name`), else `Unknown`, since Word needs
an author on each.

## Marks in a title

A scribble's title is its heading as it stands before any suggestion: changes
rejected, comments left out, highlighted text kept.
`# {==Calm==}{>>Better title?<<}` is titled Calm, and so is
`# {~~Calm~>Still Sea~~}`. A pending suggestion or a comment in the heading
never renames the file and never rewrites links to the scribble. Accept the
change and save, and the title is Still Sea: the file is renamed and links
follow, as with any new title.

An export reads the title the way its `critic` setting reads the text: accepted,
rejected, or as it stands before any suggestion when it keeps the marks.

## Accept, reject and resolve

Put the cursor in a mark and run **Accept Change** (Cmd+Alt+Y, for yes) or
**Reject Change** (Cmd+Alt+J) for a suggested change, **Resolve Comment** for a
comment or highlight. On Windows and Linux, the shortcuts are Ctrl+Alt+Y and
Ctrl+Alt+J. All three are in the **Review** menu and the Command Palette, and in
the light bulb that shows on a mark (Cmd+., or Ctrl+. on Windows and Linux).

| Mark         | Accept             | Reject             |
| ------------ | ------------------ | ------------------ |
| Insertion    | keeps the text     | removes it         |
| Deletion     | removes the text   | keeps it           |
| Substitution | keeps the new text | keeps the old text |

Resolving a comment removes it; resolving a highlight keeps the highlighted text
and removes its comment.

**Accept All Changes** and **Reject All Changes** do the same for every
suggested change, and leave the comments; **Resolve All Comments** removes every
comment and keeps highlighted text. In a scribble or the Scroll they work on the
selected text when there is a selection (every mark it touches), else on the
whole text. Each is one edit, which Undo (Cmd+Z, or Ctrl+Z on Windows and Linux)
takes back.

To review several scribbles at once, select them (or a section, for all its
scribbles) in the Scribbler view, right-click and choose **Review**, then
**Accept All Changes**, **Reject All Changes** or **Resolve All Comments**. This
changes their files on disk in one go, and the message that says how many marks
changed has an **Undo** button; **Scribbler: Undo Last Split, Merge, Import or
Review** in the Command Palette does the same. Scribbler changes nothing while
one of the scribbles has unsaved changes (the message offers **Save**), or while
a Scroll that shows one of them has unsaved changes, or when a file changed on
disk while it worked.

Where a mark goes without a trace, Scribbler tidies the space around it: no two
spaces between words, no space before punctuation or at the end of a line, and a
line that held nothing but the mark goes with it. So does a line left with only
its list marker, `>` or `#` in front of where the mark was: `- {--salt--}` does
not leave a bare `-` behind. A line that was empty before stays, so paragraphs
never run together.

## The Review view

The **Review** view, in the Scribbler sidebar, lists the open changes and
comments of the project, grouped per scribble in outline order. Scribbles in the
Trash are left out. Each scribble says how many changes and comments it holds;
under it, each mark shows the text it is about and what kind of mark it is, and
a comment shows its note and author. The list follows the text as you type,
unsaved changes included. When nothing is left to review, the view says so and
offers **Add Comment…**.

Click a mark to open its scribble with the mark selected. Hover over a change to
accept or reject it, or over a comment to resolve it, or right-click it for the
same. This changes the scribble the way the commands do in an editor: Undo
(Cmd+Z, or Ctrl+Z on Windows and Linux) in its editor takes it back. A scribble
that had no unsaved changes is saved afterwards; one that had unsaved changes
stays that way, for you to save. While a Scroll that shows the scribble has
unsaved changes, Scribbler refuses: save or revert the Scroll first.

Right-click a scribble in the view for **Accept All Changes**, **Reject All
Changes** or **Resolve All Comments** in it. These work on its file as they do
from the Scribbler view, with an **Undo** button in the message.

## Export

An export can accept or reject every change, leaving out the comments, keep the
marks as written, or turn them into tracked changes in Word. Each export preset
says which with `critic`; when it does not, the export asks. See
[Export](export-and-pandoc.md#what-goes-in).

A preset that makes a Word document can also turn the marks into Word's tracked
changes and comments (`critic: word`), so an editor who works in Word can
accept, reject and answer them there. Set your name for them in the
`scribbler.review.author` setting. Comment notes are read as markdown, so
`*this*` in a note is italic in Word. A change that starts inside emphasis and
ends outside it (`*dark {++and* cold++}`) shows the asterisks in Word as they
are typed. See
[Word tracked changes](export-and-pandoc.md#word-tracked-changes).

## Reading a reviewed Word file back

When you export a Word document for an editor, Scribbler keeps a record of what
it exported (see
[A record of each Word export](export-and-pandoc.md#a-record-of-each-word-export)),
in `.scribbler/exports` in the project folder. Keep the records: without the
record of an export, its Word document can't be read back.

When the editor sends the document back, run **Import Reviewed Word File…** from
the Command Palette or the `...` menu of the Scribbler view. It reads the
document with pandoc, so pandoc must be installed and the workspace trusted, as
for a pandoc step.

Or right-click the document, in the Exports view or in VS Code's Explorer, and
choose the same command there: it then skips step 1.

1. Pick the `.docx` file the editor sent.
2. Pick the export it came from. Scribbler lists the records of the project,
   newest first, and marks the one whose words match the document best. It
   estimates the match of every record quickly and works it out word by word for
   the two best ("about" marks an estimate). When less than half of the
   document's words match the export you pick, it asks before going on: it may
   be another document. Reading and comparing show their progress and can be
   cancelled. When you right-clicked the exported document itself, reviewed
   where it was, and its last export is the best match, this step is skipped
   too.
3. The changes and comments are in your scribbles, as marks, and the Review view
   shows them. Accept, reject or resolve them there or in the text, like your
   own. **Undo** in the message takes them all out again.

What Scribbler could not place is not in the scribbles. The report then opens by
itself and lists it, with the editor's text and the words around it in the
document, so you can make those changes by hand. The report also says, per
scribble, how many insertions, deletions, substitutions and comments went in and
who made them; **Open Report** in the message opens it when everything fitted.

Exporting to the same file again doesn't throw a review away: Scribbler asks
before it
[replaces a Word document that was changed](export-and-pandoc.md#the-exports-view).

Save the document in Word first, and post your comments there: Scribbler reads
the file, not what is on the screen in Word. When the document seems to be open
in Word, the message says so. Scribbler reads the review, not the layout: fonts,
styles and other formatting the editor changed stay in the Word document.

Your own text stays as it is until you decide: every change becomes a mark to
accept or reject in the scribble, as if you had suggested it yourself.

- A tracked insertion becomes `{++…++}`, a deletion `{--…--}`, and a deletion
  right before an insertion a substitution, `{~~old~>new~~}`. The names of the
  people who made tracked changes are in the report, not in the marks.
- A comment on some words becomes `{==words==}{>>@Author: note<<}`, a comment at
  a point `{>>@Author: note<<}`. A reply comes right after the comment it
  answers, as a comment of its own.
- Edits the editor made with tracking off are found by comparing the document
  with the copy of its words that Scribbler kept when it exported it, and become
  marks the same way. The report counts them. Text pandoc made that no scribble
  holds, such as rendered citations, the bibliography, captions and section
  numbers, is matched as it is; an edit to it goes in the report.
- A record written by an older Scribbler, or one whose Word document could not
  be read back at the export, has no such copy. Scribbler then compares with the
  exported markdown, and opens the report to warn that text pandoc renders
  differently may show up as changes the editor did not make.
- A whole new paragraph becomes a paragraph of its own in `{++…++}`; a whole
  deleted paragraph is marked `{--…--}`, its blank lines kept.
- What the editor types goes into the scribble as it is, and is read as markdown
  there: a `*` or `_` can start emphasis, a `[` a link, and a `#` at the start
  of a new paragraph makes it a heading once accepted. Check such marks before
  you accept them.
- Edits inside code blocks are not read back into the code: they go in the
  report.

Scribbler finds each scribble by its id, so a scribble you renamed or moved
since the export still gets its changes. A scribble you changed since the export
gets the changes whose surrounding text is still there; the others go in the
report. So do changes to a scribble that is gone or in the Trash, changes that
overlap a mark the scribble already has, changes that would cut through a link,
citation, code or a wikilink's brackets, changes to a word pandoc shows without
its markup (math, `H~2~O`, `x^2^`), where accepting would lose it, a paragraph
the editor split or joined, and edits to text the export or pandoc made, such as
a title taken from a file name or a citation. Comments that run over several
paragraphs are placed on the first.

Scribbler notes in the record which files were read back against it (Undo takes
the note out again), and asks before reading the same file again. Read again,
the insertions and comments it already added are left out: the report says how
many are there already.

A scribble with unsaved changes has to be saved first; the command says so and
offers **Save**. If a scribble changes while Scribbler reads the document, in an
editor or on disk, it writes nothing and asks you to read the document back
again.

Exported with `critic: word`, the document holds your own marks as tracked
changes and comments. Those that come back unchanged are left alone. Those the
editor accepted or rejected in Word are not applied here: the message says how
many there are and the report in which scribbles, and they stay open in the
scribble for you to decide.

## Colours

Scribbler colours the marks in scribbles and in the Scroll. Inserted text and
the new side of a substitution look like added text in a diff; deleted text and
the old side look like removed text, and are struck through so the difference
does not rest on colour alone. Highlights get the background of a search match,
and comments are set in italics. The mark characters themselves (`{++`, `~>`,
`<<}`) are dimmed.

The colours follow your colour theme, light, dark or high contrast. To change
them, set these colours under `workbench.colorCustomizations` in your settings:
`scribbler.critic.insertionBackground`, `scribbler.critic.insertionBorder`,
`scribbler.critic.deletionBackground`, `scribbler.critic.deletionBorder`,
`scribbler.critic.highlightBackground`, `scribbler.critic.highlightBorder`,
`scribbler.critic.commentForeground` and `scribbler.critic.commentBackground`.
The borders show in high contrast themes.
