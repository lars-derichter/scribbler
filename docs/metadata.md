# Metadata

Every scribble can carry a status, a label, a synopsis, a word target and
whether it goes into an export. You set them in the Inspector or with commands,
and Scribbler stores them at the top of the file:

```markdown
---
status: draft
label: anna
synopsis: Anna finds the letter and decides to leave.
target: 1500
---

# The Letter
```

## The Inspector

The **Inspector** view, below the outline in the sidebar, shows the metadata of
the selected scribble and lets you change it:

- **Title**: changing it also renames the file and updates the links to it.
- **Synopsis**: a sentence or two about the scribble. It also shows when you
  hover over the scribble in the outline.
- **Status**, **Label** and **Include in export**: pick a value, or **Inherit**
  to take it from the chapter or section above. The `+` next to **Label** makes
  a new label.
- **Word target**: a number, or empty for none.

Below the fields are the word count, the progress toward the target, and
**Linked from**: the scribbles that [link to this one](links.md).

Select several scribbles to change them all at once; **Mixed** marks a value
they don't share. With a section selected, the Inspector shows the project with
its word count, the sections it counts, and its targets.

The same commands are under **Metadata** when you right-click scribbles in the
outline, and in the Command Palette.

## Inherited values

A scribble without its own status, label or include in export takes the value of
its parent, then of its section, then of the project. Set a chapter to Draft,
and all its scenes are Draft until you give one a status of its own. The
Inspector says where an inherited value comes from.

## Set a status

A new project has To do, Draft, Revised and Final. The status is the shape of
the icon in the outline.

To change the list, run **Scribbler: Edit Statuses and Labels**, which opens
`scribbler.yaml`. Each status has an `id`, a `label` and an `icon`, a name from
the
[codicon set](https://microsoft.github.io/vscode-codicons/dist/codicon.html).

## Use labels for point-of-view characters

A label colours the icon. A common use is the point-of-view character of each
scene:

1. Run **Scribbler: New Label…**, type a name such as "POV Anna" and pick a
   colour.
2. Select Anna's scenes in the outline, right-click and choose **Metadata**,
   **Set Label…**, POV Anna.

Set the label on a chapter to colour all its scenes. Choose **No label** to take
it off one of them.

![Set Label… on a scene: Inherit (currently: POV Anna from Arrival), No label, the project's labels and New Label…](images/set-label.webp)

## Exclude notes from export

**Toggle Include in Export** leaves a scribble out of exports, or puts it back.
An excluded scribble takes everything below it along, so a scene never ends up
in a manuscript without its chapter. Hover over a dimmed scribble to see why it
is excluded.

To keep a whole section out of every export, give it `defaults` in
`scribbler.yaml`: see the [reference](manifest-reference.md#sections).

## Word counts and targets

Counts follow what you type. Front matter, comments and markdown syntax are not
counted. [Suggested changes](review.md) count as if you had accepted them.

Set a target for one scribble in the Inspector or with **Set Word Target…**. For
the whole project, select a section: the Inspector then offers a **project
target** and a **session target**, the words you want to add per day.

### What the project's word count counts

The project's word count is your manuscript: in a new project, the Draft
section. Notes and the Trash don't count toward it, toward the project target or
toward today's session. The outline still shows the words of every section.

To change which sections count, right-click a section in the Outline and choose
**Add Section to Word Count** or **Remove Section from Word Count**. Both are in
the Command Palette too. Hover over a section to see whether it counts.

![The context menu of the Notes section in the Outline with Add Section to Word Count, and the Inspector showing the project's words in Draft](images/word-count.webp)

The commands change `inWordCount` in `scribbler.yaml`, the list of the sections
that count, by id. You can edit it there as well:

```yaml
inWordCount: [draft, part-two]
```

A project from before Scribbler 1.0.2 has no `inWordCount`: it counts its
section with id `draft`, or, without one, every section but the Trash.

## The status bar and today's session

The status bar shows the words of the scribble you are in. Hover over it for the
project's total, with the sections it counts, and **today's session**: the words
you added today. Deleting counts down, so the session can be negative. Words
that arrive from another computer count too.

Turn the item off with the setting `scribbler.statusBar.enabled`.

## Fix a warning

- **A status or label the project doesn't know**, after a typo for example, is
  ignored, with a warning. Put the cursor on the line and press Cmd+. (Ctrl+. on
  Windows and Linux) to add it to the project or remove it.
- **Front matter that can't be read** is often a value that starts with `*` or
  `&`. Put quotes around it: `title: "*Storm*"`.
- **A file that isn't UTF-8** can't be changed by Scribbler. Click the encoding
  in VS Code's status bar and choose **Save with Encoding**, **UTF-8**.
