# The Scroll

The Scroll shows several scribbles as one continuous text that you can edit, as
in Scrivener. Read a whole chapter from its first scene to its last, fix a
sentence that runs from one scene into the next, and save: every change goes
back into the scribble it belongs to.

![A chapter and its scenes in the Scroll as one text, each scene starting with a dimmed marker line that shows its title, status and label, while the outline selects the scene under the cursor](images/scroll.webp)

## Open a chapter as one text

Right-click a chapter, a section or several selected scribbles in the outline
and choose **Open as Scroll**. Everything nested below them comes along, in
outline order. Scribbles that are excluded from export are in it too; the Trash
is not.

The Scroll shows the saved text of each scribble. If one has unsaved changes in
its own editor, a message says so: save it and open the Scroll again.

The Scroll works like any markdown file in VS Code, with your preview and
extensions. The status bar counts the words of everything in it.

## The markers

Each scribble starts with a dimmed marker line, followed by its title, status
and label:

```markdown
<!-- scribble:k3f9 -->
# The Storm

Rain hit the deck.
```

The marker shows where one scribble ends and the next begins. Write above and
below the markers, never on them. If you damage one by accident, its line is
underlined in red. Click the light bulb for a way out:

- **Restore marker** puts the marker back and keeps your text.
- **Revert Scroll** goes back to the saved text, without your unsaved changes.

You can fold a scribble at its marker, and hover over the marker to open its
file. The front matter is hidden: change metadata in the Inspector.

## Find your way

As you move the cursor through the Scroll, the outline selects the scribble you
are in. **Open Scribble at Cursor**, in the context menu, opens that scribble in
its own editor, at the same place.

## Save

Save as any file. Scribbler writes only the scribbles you changed, all of them
or none. New titles rename files and update links, as they do in a scribble's
own editor.

If you move a marker up or down, the lines it passes go to the other scribble. A
message says so after the save. To put them back, undo and save again.

## When Scribbler refuses to save

When a save could put words in the wrong place or overwrite other work, nothing
is written, your changes stay in the editor and a message says why. The usual
reasons:

- **A marker is damaged.** Restore it, then save.
- **A scribble changed on disk too**, for example in another program. Click
  **Compare** to see both texts, copy what you want to keep, then choose
  **Revert Scroll** and add it again.
- **A scribble has unsaved changes in its own editor.** Save or revert it there
  first.
- **VS Code restarted while the Scroll had unsaved changes.** Click **Copy to
  New Editor** to keep your text, then **Revert Scroll**, and copy your changes
  over.

**Scribbler: Compare Scroll with Saved** and **Scribbler: Revert Scroll** are
also in the Command Palette.

## What the Scroll does not do

- It doesn't change the outline. Move scribbles in the outline, then open the
  Scroll again.
- It doesn't split or merge. A split command opens the scribble under the cursor
  instead, at the same place, so you can split there.

[Technical details](technical-details.md#the-scroll) explains what Scribbler
checks before it saves.
