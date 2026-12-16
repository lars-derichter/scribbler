# Scribbler

Write a novel, a thesis or any long text in plain markdown. Scribbler turns VS
Code into a writing room in the spirit of Scrivener: one file per section,
arranged in an outline you can nest, reorder, split and merge, with a status and
a word target for each part. When the draft is ready, it exports one manuscript
that you can turn into a Word document, an EPUB or a PDF.

The documentation and news live at [scribbler.md](https://scribbler.md).

![The Scribbler view with a nested outline, status icons in the colours of POV labels and a word target of 1,000 words, the Inspector showing a status and label inherited from the chapter, and the word count and last save point in the status bar](docs/images/hero-outline.webp)

## Why Scribbler

- **Your text stays plain markdown.** Every scribble is an ordinary `.md` file.
  Any editor, any sync service and git can read it, with or without Scribbler.
- **The structure lives in one small file.** `scribbler.yaml` holds the order
  and nesting, so moving a chapter never moves files around.
- **Nothing is lost by accident.** A Trash for deleted scribbles, one-step undo
  for split, merge and import, and save points of the whole project.
- **You stay in VS Code.** Your themes, keys, spell checker and markdown
  extensions keep working.

## Where it comes from

Scribbler is heavily inspired by
[Scrivener](https://www.literatureandlatte.com/scrivener/overview), which I
love. Sometimes it is more than I need, though, and I wanted a system built
entirely on plain markdown files: text that any editor, sync service or git can
read, without an export step to get it out.

Scribbler is not affiliated with Scrivener or Literature & Latte.

## Features

### The outline

Sections (Draft, Notes, Trash and your own) hold nested scribbles. Add, rename
and reorder them with the keyboard or the mouse; file names follow the titles.
[The outliner](docs/outliner.md)

### Metadata and targets

Give each scribble a status, a label, a synopsis and a word target in the
Inspector below the outline. A chapter passes its status and label on to its
scenes. Set word targets for the project and for each day too.
[Metadata](docs/metadata.md)

![Set Label… on a scene: Inherit (currently: POV Anna from Arrival), No label, the project's labels and New Label…](docs/images/set-label.webp)

### Links between scribbles

Link scenes and notes by title with `[[The Storm]]`, as in Obsidian and Foam.
Rename or move a scribble, and the links to it follow. They also work in the
Word document, EPUB or PDF you export. [Links](docs/links.md)

![Two opening brackets typed in a scene: Scribbler suggests the titles of the project's scribbles, with the section and chapter of each](docs/images/links.webp)

### Split and merge

Split a scribble at the cursor (Cmd+Alt+K, Ctrl+Alt+K on Windows and Linux), at
a selected title or at every heading. Merge selected scribbles into one. Each
can be undone in one step. [Split and merge](docs/split-and-merge.md)

![Split at Cursor: the cursor sits before a heading, the second half becomes a new scribble right after the first in the outline, and the notification offers Undo](docs/images/split.webp)

### The Scroll

Open a chapter, a section or any selection as one continuous text. Edit across
scenes and save, and every change goes back into its own file.
[The Scroll](docs/scroll.md)

![A chapter and its scenes in the Scroll as one text, each scene starting with a dimmed marker line that shows its title, status and label, while the outline selects the scene under the cursor](docs/images/scroll.webp)

### Revising and commenting

Suggest changes and leave comments in the text itself with
[CriticMarkup](https://criticmarkup.com), then accept or reject them one by one
or all at once. Working with an editor who uses Word? Export the marks as
tracked changes and comments, and read the reviewed document back into your
scribbles. [Revising and commenting](docs/review.md)

![A scene with a suggested replacement, insertion and deletion and a comment, coloured in the editor, and the Review view listing them](docs/images/review.webp)

### Export

Export the Draft, a selection or chosen sections to markdown, Word, EPUB or PDF
with pandoc. Heading levels follow the outline and excluded scribbles stay out.
A preset repeats an export in one click. [Export](docs/export-and-pandoc.md)

![The Export… quick pick with three presets and the Exports view with the exported files, beside the first page of the Word document the Manuscript (Word) preset made](docs/images/export.webp)

### Save points

Keep a history of the whole project without learning git. See what changed, and
bring back an earlier version of one scribble or of everything. Connect the
project to GitHub or another server to work on two computers.
[Save points](docs/git-save-points.md)

![The Save Points view with named save points, how long ago each was and its word change, beside an earlier version of a scene in a diff with Restore This Version in the editor title](docs/images/save-points.webp)

### Set up for writing

Give the project a typeface, a quieter editor, a theme and a spelling language,
without touching your other folders. Zen mode and typewriter scrolling are a
keystroke away. [Setting up for writing](docs/writing-setup.md)

![A scene in Zen mode: the page centred in Courier Prime, with nothing beside it](docs/images/zen.webp)

### Import

Turn a folder of markdown notes into scribbles in one step. Folders become
chapters, and the original files stay as they are unless you choose to move
them. [Import](docs/import.md)

![A folder of notes imported into Notes: its files nested as scribbles in the outline, and a notification with Undo](docs/images/import.webp)

## Install

Install Scribbler from the
[Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=lars-derichter.scribbler):
in VS Code, open the Extensions view, search for **Scribbler** and click
**Install**. From a terminal:
`code --install-extension lars-derichter.scribbler`.

VSCodium and other editors that use
[Open VSX](https://open-vsx.org/extension/lars-derichter/scribbler) find it
there, under the same name. Every
[GitHub release](https://github.com/lars-derichter/scribbler/releases/latest)
also carries it as a VSIX file.

New to VS Code? [Installation](docs/installation.md) takes you through it step
by step: installing VS Code or VSCodium, then Scribbler, and git and pandoc if
you want them.

### A theme to go with it

[Scribbler Theme](https://theme.scribbler.md) is the optional companion theme:
bond paper, black ink and a red ribbon, in a light, a softer and a dark variant.
Search for **Scribbler Theme** in the Extensions view.

## Quick start

1. Open the folder that should hold your project (**File > Open Folder…**).
2. Click the Scribbler icon in the activity bar and choose **Create Scribbler
   Project**. Already have notes in markdown? Choose **Import Markdown Folder…**
   instead.
3. Choose **Set Up…** to give the project a typeface, a quieter editor and a
   theme, or **Skip**.
4. Start writing in the first scribble that opens.

For the rest, run **Welcome: Open Walkthrough…** and pick **Get Started with
Scribbler**, or read [Getting started](docs/getting-started.md).

## Requirements

- VS Code 1.140 or newer.
- [Git](https://git-scm.com/downloads), only for save points.
- [Pandoc](https://pandoc.org/installing.html), only for Word, EPUB and PDF. PDF
  also needs LaTeX, such as TeX Live.

[Installation](docs/installation.md) explains how to install each of them.

## Keyboard shortcuts

| Action                            | macOS                       | Windows and Linux             |
| --------------------------------- | --------------------------- | ----------------------------- |
| New Scribble (outline)            | Cmd+N                       | Ctrl+N                        |
| New Child Scribble (outline)      | Cmd+Alt+N                   | Ctrl+Alt+N                    |
| Rename Scribble (outline)         | F2                          | F2                            |
| Move Up, Move Down                | Cmd+Alt+Up, Cmd+Alt+Down    | Ctrl+Alt+Up, Ctrl+Alt+Down    |
| Indent, Outdent                   | Cmd+Alt+Right, Cmd+Alt+Left | Ctrl+Alt+Right, Ctrl+Alt+Left |
| Move to Trash (outline)           | Delete or Cmd+Backspace     | Delete or Ctrl+Backspace      |
| Delete Permanently (in the Trash) | Delete or Cmd+Backspace     | Delete or Ctrl+Backspace      |
| Split at Cursor (editor)          | Cmd+Alt+K                   | Ctrl+Alt+K                    |
| Add Comment… (editor)             | Cmd+Alt+M                   | Ctrl+Alt+M                    |
| Suggest Insertion… (editor)       | Cmd+Alt+A                   | Ctrl+Alt+A                    |
| Suggest Deletion (editor)         | Cmd+Alt+Backspace           | Ctrl+Alt+Backspace            |
| Suggest Replacement… (editor)     | Cmd+Alt+X                   | Ctrl+Alt+X                    |
| Accept Change (editor)            | Cmd+Alt+Y                   | Ctrl+Alt+Y                    |
| Reject Change (editor)            | Cmd+Alt+J                   | Ctrl+Alt+J                    |
| Toggle Zen Mode                   | Cmd+K Z                     | Ctrl+K Z                      |
| Toggle Typewriter Scrolling       | Cmd+K T                     | Ctrl+K T                      |

The outline keys work while the Scribbler view has focus. Change any of them in
**Preferences: Open Keyboard Shortcuts**.

## Settings

The [project file and settings reference](docs/manifest-reference.md) lists the
VS Code settings and what you can set per project: statuses, labels, targets and
export presets.

## How your files are stored

A project is a folder with `scribbler.yaml`, which holds the order and nesting,
and one folder per section. Each scribble is one markdown file in its section's
folder, with its status, label, synopsis and target at the top. Save points are
commits in an ordinary git repository.
[Technical details](docs/technical-details.md) says more.

## Known limitations

- **One project per workspace folder.** A multi-root workspace can hold several.
- **The Scroll does not change the outline.** Move scribbles in the outline.
- **VS Code's own Undo (Cmd+Z) doesn't undo a split, a merge or an import**,
  because they change several files. Use the Undo button in the message, or
  **Undo Last Split, Merge, Import or Review**.
- **Only UTF-8 files** can be changed or imported.
- **In an untrusted workspace** save points are off and pandoc doesn't run.
- **No import from Scrivener's `.scriv` format.** Export from Scrivener to
  markdown files first, then import the folder.
- **Tested on macOS and Linux.** The end-to-end tests run on both; Windows has
  not been tested.
- **Desktop only.** Scribbler does not run in vscode.dev or github.dev.

## Documentation

- [Installation](docs/installation.md)
- [Getting started](docs/getting-started.md)
- [Setting up VS Code for writing](docs/writing-setup.md)
- [The outliner](docs/outliner.md)
- [Metadata](docs/metadata.md)
- [The Scroll](docs/scroll.md)
- [Split and merge](docs/split-and-merge.md)
- [Links between scribbles](docs/links.md)
- [Revising and commenting](docs/review.md), including
  [reading a reviewed Word file back](docs/review.md#reading-a-reviewed-word-file-back)
- [Import](docs/import.md)
- [Export](docs/export-and-pandoc.md)
- [Save points](docs/git-save-points.md)
- [Project file and settings reference](docs/manifest-reference.md)
- [Technical details](docs/technical-details.md): how Scribbler works, and why
- [Changelog](CHANGELOG.md)

## Development

Prerequisites: Node.js (current LTS or newer), npm and VS Code 1.140 or newer.
Run `npm ci`, open the folder in VS Code and press F5 (**Run Extension**) to
start an Extension Development Host with Scribbler loaded; open a fixture such
as `test/e2e/fixtures/basic` in it. `npm test` runs the unit tests,
`npm run test:e2e` the end-to-end tests in a real VS Code, and `npm run package`
builds the VSIX. [AGENTS.md](AGENTS.md) lists every command and the project
layout, and [docs/architecture.md](docs/architecture.md) how the code fits
together.

## Licence and notices

Scribbler is released under the [MIT licence](LICENSE).

The Inspector uses the [codicons](https://github.com/microsoft/vscode-codicons)
icon font by Microsoft, licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The VSIX includes the
licence as `dist/codicons/LICENSE`.

The S in the icon is drawn from the
[Special Elite](https://fonts.google.com/specimen/Special+Elite) typeface by
Brian J. Bonislawsky (Astigmatic), licensed under the
[Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0). The VSIX
includes the licence as `media/LICENSE-special-elite.txt`.
