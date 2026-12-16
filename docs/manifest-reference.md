# Project file and settings reference

A Scribbler project keeps its outline and its project-wide options in one file,
`scribbler.yaml`, at the root of the project folder. Scribbler writes and
updates it for you, so you rarely need to open it. When you do (**Scribbler:
Open Project File (scribbler.yaml)**, or the `…` menu of the Scribbler view),
this page says what each key means. Editor-wide options are VS Code settings;
they are at the end of this page.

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

Scribbler keeps your comments and the order of your keys when it changes the
file. When the file has a mistake, the Scribbler view shows the error as its
first item and in the Problems panel, and keeps showing the last valid outline
until you fix it.

## The keys

| Key         | What it holds                                                                                                                                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`   | The format version, `1`.                                                                                                                                                                                      |
| `title`     | The project's title. Export uses it as the document title unless `metadata` sets one.                                                                                                                         |
| `titleMode` | Where a scribble's title comes from: `heading` (the first heading in the file, the default) or `frontmatter` (`title` in the front matter).                                                                   |
| `wrap`      | The width scribbles are hard-wrapped at, in columns, from 20 to 200. Scribbler writes it to `.editorconfig`, where Prettier reads it. A new project gets `76`. See [Wrap width](writing-setup.md#wrap-width). |
| `metadata`  | Anything pandoc understands as [metadata](https://pandoc.org/MANUAL.html#metadata-variables), such as `author`, `lang` or `date`. Export writes it as a YAML header.                                          |
| `defaults`  | The status, label and include in export every scribble gets unless a section, a parent or the scribble itself says otherwise.                                                                                 |
| `statuses`  | The statuses you can pick, each with an `id`, a `label` and a codicon `icon`. At least one.                                                                                                                   |
| `labels`    | The labels you can pick, each with an `id`, a `label` and a `color` (a theme colour such as `charts.red`).                                                                                                    |
| `targets`   | `project`: words for the whole project (all sections except the Trash); `session`: words to add per day.                                                                                                      |
| `sections`  | The outline: the sections and the scribbles in them, in order and nested.                                                                                                                                     |
| `exports`   | Export presets, wikilinks as links or as plain text and what becomes of CriticMarkup included. See [Export](export-and-pandoc.md#presets).                                                                    |
| `git`       | Save point options. See [Save points](git-save-points.md#autosave).                                                                                                                                           |

[Metadata](metadata.md) explains statuses, labels, include in export, inherited
values and targets.

### Sections

Each section has an `id`, a `title`, the `folder` that holds its files (relative
to the project folder, without a leading dot) and its `children`. A folder may
be a link, but Scribbler writes only where the link leads inside the project and
not into a folder whose name starts with a dot, such as `.git`. A section can
have `defaults` of its own; `defaults: { include: false }` keeps a Notes or
Research section out of every export. The Trash has `kind: trash`.

### Scribbles

Each scribble in the outline has an `id` and the `file` it lives in, inside its
section's folder, and may have `children`. The id never changes, even when the
file is renamed: the Scroll, export presets and save points find a scribble by
it. Scribbles in the Trash also remember where they came from, so Restore from
Trash puts them back.

Moving a scribble in the outline only changes this list; reorder with the
outline rather than by hand, so ids and files stay together.

### Save points (`git`)

| Key               | Default | What it does                                                                                                                              |
| ----------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `autosave`        | `true`  | Keep saved changes in the history on a timer, after the first save point. With `false`, the copy before a permanent delete is still kept. |
| `intervalMinutes` | `10`    | Minutes between autosaves, from 1 to 1440.                                                                                                |
| `pushOnSavePoint` | `false` | Send every save point to the server the project's git branch follows. Connecting the project to a server turns it on.                     |
| `pullOnOpen`      | `false` | Get the latest changes from that server when the project opens, if nothing is in the way. Connecting turns it on too.                     |

## Front matter in a scribble

Metadata of one scribble lives at the top of its file. The commands and the
Inspector write it for you.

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

| Setting                                | Default  | What it does                                                                                                                                                                                                |
| -------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scribbler.outline.followActiveEditor` | `true`   | Select the active editor's scribble in the Scribbler view.                                                                                                                                                  |
| `scribbler.autoRenameFiles`            | `true`   | Rename a scribble's file to match its new title when you save it.                                                                                                                                           |
| `scribbler.statusBar.enabled`          | `true`   | Show the active scribble's word count in the status bar, with the project total and today's session in its tooltip.                                                                                         |
| `scribbler.pandoc.path`                | `pandoc` | The pandoc program that export presets with a `pandoc` step run; on Windows `pandoc.exe`, not a `.cmd` or `.bat` file. Ignored in a workspace you have not trusted.                                         |
| `scribbler.git.enabled`                | `true`   | Turn on save points. When off, Scribbler runs no git command.                                                                                                                                               |
| `scribbler.wikilinks.enabled`          | `true`   | Complete, open, preview and check wikilinks (`[[Title]]`) in scribbles and the Scroll. Turn it off when another extension (Foam, Markdown Memo) does this. See [Links](links.md).                           |
| `scribbler.zen.onOpen`                 | `false`  | Enter Zen mode when the project opens. Set it in the project's settings. See [Zen mode](writing-setup.md#zen-mode).                                                                                         |
| `scribbler.typewriter.default`         | `off`    | How typewriter scrolling starts when the project opens: `off`, `on`, or `withZen` (on in Zen mode only). See [Typewriter scrolling](writing-setup.md#typewriter-scrolling).                                 |
| `scribbler.review.author`              | empty    | Your name on the tracked changes and comments of an export to Word (`critic: word`). Empty: the name git writes on your save points. See [Word tracked changes](export-and-pandoc.md#word-tracked-changes). |
