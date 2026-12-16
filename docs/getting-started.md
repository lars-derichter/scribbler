# Getting started

Scribbler turns a folder of markdown files into a writing project. Every
scribble is one `.md` file; the order and nesting of the scribbles live in a
small project file, `scribbler.yaml`, at the root of the folder.

Scribbler not installed yet, or new to VS Code? Start with
[Installation](installation.md). Never used markdown?
[Markdown basics](markdown.md) takes a few minutes.

Prefer to learn by doing? Run **Welcome: Open Walkthrough…** from the Command
Palette and pick **Get Started with Scribbler**.

## Create a project

1. Open the folder that should hold the project (**File > Open Folder…**). If
   you have markdown files already, see
   [Start from existing files](#start-from-existing-files).
2. Click the Scribbler icon in the activity bar.
3. Click **Create Scribbler Project**, or run **Scribbler: Create Project…**
   from the Command Palette.
4. Enter a title for the project.
5. Choose **Set Up…** to pick a typeface, a quieter editor, a theme and the
   spelling language, or **Skip** to leave VS Code as it is. You can always
   [set this up later](writing-setup.md).

Scribbler opens a first, untitled scribble, so you can start writing right away.

## Start from existing files

Already have notes or a draft in markdown files? Click **Import Markdown
Folder…** instead of **Create Scribbler Project**, and pick the folder with your
files. They become scribbles in Draft, with folders as chapters. See
[Import markdown](import.md), also for adding files to a project you already
have.

## What is in a project

| Path             | What it is                                                                             |
| ---------------- | -------------------------------------------------------------------------------------- |
| `scribbler.yaml` | The project file: project title, sections, order and nesting                           |
| `draft/`         | The Draft section: the text you are writing                                            |
| `notes/`         | The Notes section: research, characters, ideas                                         |
| `trash/`         | The Trash: scribbles you deleted, ready to be restored                                 |
| `exports/`       | What you export: markdown, Word documents, e-books and PDFs. The first export makes it |
| `.scribbler/`    | Records of your Word exports, to read a reviewed document back                         |
| `.editorconfig`  | The wrap width, for Prettier and other editors                                         |
| `.prettierrc`    | Only when Prettier has no config yet: wrap prose at the width                          |

The writing setup adds `.vscode/settings.json` and `.vscode/extensions.json`,
`cspell.json` and, with markdownlint, `.markdownlint.jsonc`.

Each section is one folder without subfolders: the nesting you see in the
outline exists only in `scribbler.yaml`. You rarely need to open that file; the
[project file reference](manifest-reference.md) describes it.

Next:

- [Setting up for writing](writing-setup.md): typeface, Zen mode, typewriter
  scrolling and the wrap width.
- [Markdown basics](markdown.md): headings, emphasis, lists and footnotes.
- [The outliner](outliner.md): add, reorder, rename and recover scribbles.
- [Metadata](metadata.md): statuses, labels, synopses and word targets.
- [The Scroll](scroll.md): read and edit a chapter as one text.
- [Split and merge](split-and-merge.md): reshape scribbles without copying text.
- [Links](links.md): link scribbles by title with `[[The Storm]]`.
- [Revising and commenting](review.md): suggest changes and comment in the text.
- [Export](export-and-pandoc.md): one markdown file for pandoc, or a Word
  document, EPUB or PDF.
- [Save points](git-save-points.md): keep every version of the project.
- [Keyboard shortcuts](keyboard-shortcuts.md): Scribbler's and the handiest of
  VS Code.
