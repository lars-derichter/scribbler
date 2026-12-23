# Revising and commenting

Suggest changes and leave comments in the text itself, with
[CriticMarkup](https://criticmarkup.com). The marks are plain text, so they
travel with the scribble, and any editor can read them.

| Mark                   | Written as               | Means                                |
| ---------------------- | ------------------------ | ------------------------------------ |
| Insertion              | `{++new text++}`         | add this text                        |
| Deletion               | `{--old text--}`         | remove this text                     |
| Substitution           | `{~~old~>new~~}`         | replace the old text by the new text |
| Highlight with comment | `{==text==}{>>a note<<}` | a comment on this text               |
| Comment                | `{>>a note<<}`           | a comment at this point              |

![A scene with a suggested replacement, insertion and deletion and a comment, coloured in the editor, and the Review view listing them](images/review.webp)

## Comment and suggest changes

Type the marks yourself, or let Scribbler write them. Right-click the text in a
scribble or the Scroll and choose **Review**, or use a shortcut:

| Command              | What it does                                       | macOS             | Windows            | Linux              |
| -------------------- | -------------------------------------------------- | ----------------- | ------------------ | ------------------ |
| Add Comment…         | comments on the selected text, or at the cursor    | Cmd+Alt+M         | Alt+M              | Ctrl+Alt+M         |
| Suggest Insertion…   | asks for text and puts it at the cursor            | Cmd+Alt+A         | Alt+A              | Ctrl+Alt+A         |
| Suggest Deletion     | marks the selected text for deletion               | Cmd+Alt+Backspace | Ctrl+Alt+Backspace | Ctrl+Alt+Backspace |
| Suggest Replacement… | asks for text to put in place of the selected text | Cmd+Alt+X         | Alt+X              | Ctrl+Alt+X         |
| Accept Change        | accepts the change at the cursor                   | Cmd+Alt+Y         | Alt+Y              | Ctrl+Alt+Y         |
| Reject Change        | rejects the change at the cursor                   | Cmd+Alt+J         | Alt+J              | Ctrl+Alt+J         |

To sign a comment, start it with your name: `{>>@Anna: Cut this?<<}`.

A mark stays within one paragraph, heading, list item or table cell, and marks
can't hold each other. A mark that isn't closed is underlined as a warning and
read as ordinary text.

On some Windows keyboards, Ctrl+Alt types a character. You can change the
shortcuts in **Keyboard Shortcuts**: search for `scribbler.`.

## Accept, reject and resolve

Put the cursor in a mark and use the shortcuts above, the **Review** menu or the
light bulb. **Resolve Comment** removes a comment and keeps the text it is
about.

| Mark         | Accept             | Reject             |
| ------------ | ------------------ | ------------------ |
| Insertion    | keeps the text     | removes it         |
| Deletion     | removes the text   | keeps it           |
| Substitution | keeps the new text | keeps the old text |

**Accept All Changes** and **Reject All Changes** do this for the selected text,
or for the whole scribble or Scroll without a selection. They leave the
comments; **Resolve All Comments** removes those.

For several scribbles at once, select them or a section in the outline,
right-click and choose **Review**. This changes the files directly: take it back
with **Undo** in the message, or with **Scribbler: Undo Last Split, Merge,
Import or Review**.

## Marks in a title

A suggestion or comment in a heading doesn't change the title yet:
`# {~~Calm~>Still Sea~~}` is still titled Calm. Accept the change and save, and
the file name and the links follow.

## The Review view

The **Review** view in the Scribbler sidebar lists the open changes and comments
of the whole project. Click one to go to it. Hover over it to accept, reject or
resolve it there. Right-click a scribble in the list to handle everything in it.

## Export

When you export text with marks, Scribbler asks what to do with them: accept or
reject the changes, keep the marks, or, for a Word document, turn them into
[Word tracked changes](export-and-pandoc.md#word-tracked-changes) that an editor
can answer.

## Reading a reviewed Word file back

Send a Word document you exported to an editor, and bring their tracked changes,
comments and untracked edits back into your scribbles as marks. This works even
when you renamed, moved or edited the scribbles in the meantime. It needs pandoc
and a workspace you trust.

Save the document and post your comments in Word first: Scribbler reads the
file.

1. Right-click the document in the **Exports** view or the Explorer and choose
   **Import Reviewed Word File…**. The command is also in the Command Palette,
   and then asks for the file.
2. If Scribbler asks which export it came from, pick one. The best match is
   marked.
3. The changes and comments are now in your scribbles, and the Review view lists
   them. Accept, reject or resolve them like your own. **Undo** in the message
   takes them all out again.

The marks work like the ones you write yourself:

- An editor's comment starts with their name: `{>>@Ed: Cut this?<<}`. The report
  says who made the tracked changes.
- If something doesn't fit, a report opens with the editor's text, so you can
  make that change by hand. This happens when you rewrote the sentence since,
  when the editor split or joined paragraphs, or when they changed a code block,
  where a mark can't go.
- What an editor typed stays text: a `*`, a `[` or a `#` at the start of a
  paragraph gets a backslash in the mark (`\*`), so accepting it doesn't make
  italics, a link or a heading.
- Fonts, styles and other formatting stay in Word.
- Suggestions of your own that the editor accepted or rejected in Word stay open
  in your scribbles. The message says how many, and you decide.
- Comments the editor resolved in Word are left out. The message says how many.
- Pandoc can't read tracked changes or comments inside a code block, so they
  don't come back. The message says how many there are: look for them in the
  Word file.

Scribbler can only read back documents it exported itself, as long as
`.scribbler/exports` still has the
[record of that export](export-and-pandoc.md#a-record-of-each-word-export).
[Technical details](technical-details.md#the-word-round-trip) explains how it
finds the right place for each change.

## Colours

The marks follow your colour theme: insertions and deletions look as in a diff,
deleted text is struck through, highlights have a background and comments are in
italics. To choose your own colours, set them under
`workbench.colorCustomizations` in your settings:

- `scribbler.critic.insertionBackground` and `scribbler.critic.insertionBorder`
- `scribbler.critic.deletionBackground` and `scribbler.critic.deletionBorder`
- `scribbler.critic.highlightBackground` and `scribbler.critic.highlightBorder`
- `scribbler.critic.commentForeground` and `scribbler.critic.commentBackground`

The borders show in high contrast themes.
