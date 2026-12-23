# Project file and settings reference

A project keeps its outline and its options in one file, `scribbler.yaml`, at
the root of the project folder. Scribbler writes it for you, so you rarely need
to open it.

To open it, run **Scribbler: Open Project File (scribbler.yaml)**. Scribbler's
VS Code settings are at the [end of this page](#vs-code-settings).

## A complete example

```yaml
version: 1
title: The Lighthouse
titleMode: heading
wrap: 76
metadata:
  author: Anna O'Brien
  lang: en-GB
defaults: { status: todo }
statuses:
  - { id: todo, label: To do, icon: circle-outline }
  - { id: draft, label: Draft, icon: edit }
  - { id: revised, label: Revised, icon: check }
  - { id: final, label: Final, icon: pass-filled }
labels:
  - { id: anna, label: POV Anna, color: charts.red }
targets: { project: 80000, session: 500 }
sections:
  - id: draft
    title: Draft
    folder: draft
    children:
      - id: k3f9
        file: part-one.md
        children:
          - { id: p2q8, file: the-storm.md }
  - id: notes
    title: Notes
    folder: notes
    defaults: { include: false }
    children: []
  - { id: trash, title: Trash, folder: trash, kind: trash, children: [] }
exports:
  - name: Manuscript
    select: [draft]
    output: exports/manuscript.md
    pandoc: { args: [-o, exports/manuscript.docx] }
git:
  autosave: true
  intervalMinutes: 10
  pushOnSavePoint: false
  pullOnOpen: false
```

Scribbler keeps your comments and the order of your keys. When the file has a
mistake, the Outline shows it as its first item, above the last valid outline.

## The keys

| Key           | What it holds                                                                                                                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`     | The format version, `1`.                                                                                                                                                                                      |
| `title`       | The project's title. Export uses it as the document title unless `metadata` sets one.                                                                                                                         |
| `titleMode`   | Where a scribble's title comes from: `heading` (the first heading in the file, the default) or `frontmatter` (`title` in the front matter).                                                                   |
| `wrap`        | The width scribbles are wrapped at, in columns, from 20 to 200. See [Wrap width](writing-setup.md#wrap-width).                                                                                                |
| `metadata`    | Anything pandoc understands as [metadata](https://pandoc.org/MANUAL.html#metadata-variables), such as `author`, `lang` or `date`. Export writes it as a YAML header.                                          |
| `defaults`    | The status, label and include in export every scribble gets unless a section, a parent or the scribble itself says otherwise.                                                                                 |
| `statuses`    | The statuses you can pick, each with an `id`, a `label` and a codicon `icon`. At least one.                                                                                                                   |
| `labels`      | The labels you can pick, each with an `id`, a `label` and a `color` (a theme colour such as `charts.red`).                                                                                                    |
| `targets`     | `project`: words for the project's word count; `session`: words to add per day.                                                                                                                               |
| `inWordCount` | The ids of the sections in the project's word count, such as `[draft]`. Without it, the section with id `draft`. See [What the project's word count counts](metadata.md#what-the-projects-word-count-counts). |
| `sections`    | The outline: the sections and the scribbles in them, in order and nested.                                                                                                                                     |
| `exports`     | Export presets. See [Export](export-and-pandoc.md#presets).                                                                                                                                                   |
| `git`         | Save point options. See [Save points](git-save-points.md#autosave).                                                                                                                                           |

[Metadata](metadata.md) explains statuses, labels, include in export, inherited
values and targets.

### Sections

Each section has an `id`, a `title`, the `folder` that holds its files (inside
the project folder, without a leading dot) and its `children`. A section can
have `defaults` of its own; `defaults: { include: false }` keeps a Notes or
Research section out of every export. The Trash has `kind: trash`.

### Scribbles

Each scribble has an `id`, the `file` it lives in (directly in the section's
folder, without a leading dot) and, optionally, `children`. The id never
changes, even when the file is renamed. Scribbles in the Trash also remember
where they came from. Reorder in the outline rather than by hand, so ids and
files stay together.

### Save points (`git`)

| Key               | Default | What it does                                                                               |
| ----------------- | ------- | ------------------------------------------------------------------------------------------ |
| `autosave`        | `true`  | Keep saved changes in the history on a timer, after the first save point.                  |
| `intervalMinutes` | `10`    | Minutes between autosaves, from 1 to 1440.                                                 |
| `pushOnSavePoint` | `false` | Send every save point to the server. Connecting the project to a server turns it on.       |
| `pullOnOpen`      | `false` | Get the latest changes from the server when the project opens. Connecting turns it on too. |

## Front matter in a scribble

The metadata of a scribble is at the top of its file. The Inspector writes it
for you.

```markdown
---
status: draft
label: anna
synopsis: Anna finds the letter and decides to leave.
target: 1500
include: false
---

# The Letter
```

| Key        | What it holds                                                         |
| ---------- | --------------------------------------------------------------------- |
| `title`    | The title, in a project with `titleMode: frontmatter`.                |
| `synopsis` | A sentence or two about the scribble.                                 |
| `status`   | A status id from `statuses`.                                          |
| `label`    | A label id from `labels`, or `none` to take an inherited label off.   |
| `include`  | `false` leaves the scribble, and everything below it, out of exports. |
| `target`   | How many words the scribble should get.                               |

Other keys, such as tags or dates from another app, stay as they are.

## VS Code settings

Change these in **Settings** (search for "Scribbler") or in `settings.json`.

| Setting                                | Default  | What it does                                                                                                                                                                |
| -------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scribbler.outline.followActiveEditor` | `true`   | Select the active editor's scribble in the Outline.                                                                                                                         |
| `scribbler.autoRenameFiles`            | `true`   | Rename a scribble's file to match its new title when you save it.                                                                                                           |
| `scribbler.statusBar.enabled`          | `true`   | Show the active scribble's word count in the status bar.                                                                                                                    |
| `scribbler.pandoc.path`                | `pandoc` | The pandoc program to run; on Windows `pandoc.exe`, not a `.cmd` or `.bat` file.                                                                                            |
| `scribbler.git.enabled`                | `true`   | Turn on save points. When off, Scribbler runs no git command.                                                                                                               |
| `scribbler.wikilinks.enabled`          | `true`   | Suggest, open and check links (`[[Title]]`). Turn it off when another extension does this. See [Links](links.md).                                                           |
| `scribbler.zen.onOpen`                 | `false`  | Enter Zen mode when the project opens. See [Zen mode](writing-setup.md#zen-mode).                                                                                           |
| `scribbler.typewriter.default`         | `off`    | How typewriter scrolling starts when the project opens: `off`, `on`, or `withZen` (on in Zen mode only). See [Typewriter scrolling](writing-setup.md#typewriter-scrolling). |
| `scribbler.review.author`              | empty    | Your name on tracked changes and comments in Word. Empty: the name on your save points. See [Word tracked changes](export-and-pandoc.md#word-tracked-changes).              |
