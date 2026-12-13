# Metadata

Every scribble can carry a status, a label, a synopsis, a word target and
whether it goes into an export. You set them with commands, never by typing
YAML; Scribbler stores them in the front matter at the top of the file.

```markdown
---
status: draft
label: anna
synopsis: Anna finds the letter and decides to leave.
target: 1500
---

# The Letter
```

## Where to find the commands

- Right-click scribbles in the outline and open the **Metadata** submenu.
- Or run them from the Command Palette: **Scribbler: Set Status…**, **Scribbler:
  Set Label…**, **Scribbler: Toggle Include in Export**, **Scribbler: Edit
  Synopsis…** and **Scribbler: Set Word Target…**.

They act on the scribbles selected in the outline. With nothing selected, or
with the outline hidden, they act on the scribble in the active editor. Set
Status, Set Label, Toggle Include in Export and Set Word Target change every
selected scribble at once.

If a scribble is open in an editor, the change goes into the editor. An editor
without unsaved changes is saved right away; one with unsaved changes keeps
them, with the new metadata added, until you save. The outline shows the new
values right away in both cases. When one of several files cannot be written,
the others still change, and a warning names the files that failed.

## The Inspector

The **Inspector** view, below the outline in the Scribbler sidebar, shows the
metadata of the scribble selected in the outline (or, with nothing selected
there or the outline hidden, of the scribble in the active editor) and lets you
change it in place:

- **Title**: type a new title and press Enter or move on to another field.
  Scribbler renames the scribble, file included, as Rename Scribble does, and
  links to it follow the new title.
- **Synopsis**: saved when you leave the field, and after a short pause in
  typing.
- **Status**, **Label** and **Include in export**: pick a value, or **Inherit**
  to take it from above. With the keyboard, the arrow keys move through the
  values without changing anything yet; Enter, or moving on to another field,
  applies the one you are on, and Escape goes back. A value picked from the list
  that Space or Alt+Down opens (on macOS, the arrow keys open it too) applies
  right away, as a mouse choice does. Under an inherited value, a muted line
  says where it comes from. The `+` button next to **Label** (**New Label…**)
  adds a label to the project (a new project has none yet) and gives it to the
  scribble.
- **Word target**: type a number and press Enter or move on to another field;
  leave it empty for no target. Escape restores the current target.

Below the fields are the words in the scribble, the words including its
children, and a bar that shows the progress toward the target.

At the bottom, **Linked from** lists the scribbles whose [wikilinks](links.md)
lead to this one, in outline order, each with its section (and the scribble
above it). Click one to open it. Links in code, to a title two scribbles share,
and from files outside the outline do not count.

With several scribbles selected, the Inspector shows the values they share and
**Mixed** for the others. A change applies to all of them; the title can only be
changed for one scribble at a time.

A scribble whose file is missing has no metadata to change. The Inspector then
shows the others, says at the top how many it leaves out and why, and counts
them in the title (**2 of 3 scribbles**), even when one is left. A selection
that spans several projects changes nothing: the fields are off and the
Inspector says why. Select scribbles of one project instead.

With no scribble selected (for example a section), the Inspector shows the
project: its title, the words in all sections except the Trash, and the project
and session targets, which you can set there.

Changes made elsewhere, with a command, in the front matter or on disk, show up
in the Inspector right away.

## Inherited values

Status, label and include in export **cascade**: a scribble without its own
value takes its parent's, then its section's defaults, then the project's
defaults (`defaults` in `scribbler.yaml`). So setting a chapter to Draft makes
all its scenes Draft, until you give a scene a status of its own.

The pickers start with **Inherit**, which shows what the scribble would get
("Inherit (currently: Draft from Chapter 1)"). Choosing it removes the
scribble's own value.

## Set a status

**Set Status…** offers the project's statuses with their icons. The status is
the scribble's icon in the outline. A new project has To do, Draft, Revised and
Final; edit the list with **Scribbler: Edit Statuses and Labels**, which opens
`scribbler.yaml` at the `statuses:` key. Each status has an `id`, a `label` and
an `icon` from the
[codicon set](https://microsoft.github.io/vscode-codicons/dist/codicon.html).

## Use labels for point-of-view characters

A label is a colour on the scribble's icon. A common use is the point-of-view
character of each scene, so you see at a glance whose chapter it is.

1. Run **Scribbler: New Label…**, choose **New Label…** at the end of the **Set
   Label…** list, or click the `+` button next to the Inspector's **Label**
   field.
2. Type a name, such as "POV Anna", and pick a colour.
3. Select Anna's scenes in the outline and choose **Set Label…** › POV Anna.

Set the label on a chapter to colour all its scenes. To take an inherited label
off one scene, choose **No label** (stored as `label: none`).

![Set Label… on a scene: Inherit (currently: POV Anna from Arrival), No label, the project's labels and New Label…](images/set-label.webp)

## Exclude notes from export

**Toggle Include in Export** decides whether a scribble goes into an export.
Excluded scribbles have a dimmed icon and `excluded` after their word count.
With a mix of included and excluded scribbles selected, the first toggle
excludes them all.

An excluded scribble excludes everything below it, even children that say
`include: true`: a scene never ends up in a manuscript without its chapter.
Hover over a dimmed scribble to see why it is excluded: "Excluded from export by
_Part 2_" names the scribble above it, and "by the section defaults" means its
section's `defaults` say `include: false`. Section defaults are a good way to
keep a Notes or Research section out of every export.

## Synopsis

**Edit Synopsis…** sets a sentence or two about the scribble. It shows in the
outline's tooltip and in the Inspector.

## Word counts and targets

The outline shows each scribble's words next to its title, and for a scribble
with children the total including them: `1,234 words · 5,600 total`. Sections
show the words of all their scribbles. The counts follow what you type, a moment
after you stop, without saving. Front matter, comments, link addresses and
markdown syntax are not counted. Link text, image descriptions and code are:
inline and fenced code count as written, with any comment or tag in them. So
does markup written with entities or a backslash (`&lt;!--`, `\<b>`), which the
reader sees as text. A comment without its closing `-->` hides nothing: pandoc
shows it, and the words after it count. Text in Chinese, Japanese or Thai,
written without spaces between words, is split into words by the system's
dictionary for that script, so a sentence counts as several words rather than
one.

Suggested changes and comments in [CriticMarkup](https://criticmarkup.com) count
as the text would read with the changes accepted: inserted text, the new side of
a replacement and highlighted text count; deleted text, the old side of a
replacement and comments do not. So `The {~~wind~>gale~~} rose{>>Why?<<}` counts
three words. A mark without its closing (`{++` and no `++}`) is text, and counts
as such. This holds wherever Scribbler counts words: the outline, the status bar
and today's session, targets, the Scroll and the export summary.

**Set Word Target…** sets how many words a scribble should get; leave the box
empty to remove the target. Thousands separators are fine: `1,500`, `1.500` and
`1 500` are read as 1500. A separator anywhere else is an error, so `2.5` is
refused rather than read as 25. With a target, the outline shows the progress
(`350 / 1,000 words`) and the tooltip the percentage.

For the whole project, set a **project target** (all sections except the Trash)
and a **session target** (words to add per day) in the Inspector's project
overview, or in `scribbler.yaml`:

```yaml
targets: { project: 80000, session: 500 }
```

## The status bar and today's session

While a scribble is the active editor, the status bar shows its words
(`1,234 words`), or its progress toward its target (`350 / 1,000`). Hover over
it for the project's total and **today's session**: the words you added to the
project today, with the progress toward the session target. Click it to show the
Inspector.

The session counts net words: deleting text counts down, so it can be negative
(`−20`). It starts at the first count of each calendar day and survives a
restart of VS Code on the same day. Words added by other means, such as a
`git pull`, count too.

Turn the status bar item off with the setting `scribbler.statusBar.enabled`.

## Statuses or labels the project does not know

When the front matter names a status or label that is not in `scribbler.yaml`,
for example after a typo, Scribbler ignores it and shows the inherited value.
The tooltip and the Problems panel warn about it. Put the cursor on the line and
press Cmd+. (Ctrl+. on Windows and Linux) to add it to the project or remove it
from the file.

When the front matter itself is not valid YAML, Scribbler does not change the
file. Fix it first; the warning has an **Open File** button.

A common case is a value that starts with `*` or `&`, such as an italic title
written the markdown way: `title: *Storm*`. YAML reads `*` and `&` at the start
of a value as references, not text. Put quotes around the value:
`title: "*Storm*"`. Scribbler still loads the rest of the project and shows the
scribble with the title from its heading or file name.

Scribbler only rewrites files saved as UTF-8 (with or without a byte order mark,
which it keeps). It refuses to change the metadata or title of a file in another
encoding, because rewriting it would garble its special characters. Convert the
file first: in VS Code, click the encoding in the status bar and choose **Save
with Encoding**, **UTF-8**.
