# Getting started

Scribbler turns a folder of markdown files into a writing project. Every
scribble is one `.md` file; the order and nesting of the scribbles live in a
small project file, `scribbler.yaml`, at the root of the folder.

Scribbler not installed yet, or new to VS Code? Start with
[Installation](installation.md).

Prefer to learn by doing? VS Code's Welcome page has a walkthrough, **Get
Started with Scribbler**, with a button for each step: run **Welcome: Open
Walkthrough…** from the Command Palette and pick it.

## Create a project

1. Open the folder that should hold the project (**File > Open Folder…**). It
   may be empty or already contain files, but markdown files already in it do
   not become scribbles: they stay where they are, outside the outline. To turn
   them into scribbles, start with **Import Markdown Folder…** instead (see
   [Start from existing files](#start-from-existing-files)).
2. Click the Scribbler icon in the activity bar.
3. Click **Create Scribbler Project**, or run **Scribbler: Create Project…**
   from the Command Palette.
4. Enter a title for the project. The folder name is suggested.
5. Scribbler asks whether to set VS Code up for writing in this project: a
   typeface, a quieter editor, a theme and the spelling language. Choose **Set
   Up…** to answer a few short questions, or **Skip** to leave VS Code as it is.
   You can run **Scribbler: Set Up Writing Environment…** later; see
   [Setting up for writing](writing-setup.md).

Scribbler then writes `scribbler.yaml`, creates the section folders `draft/`,
`notes/` and `trash/`, and opens a first scribble, `draft/untitled.md`, so you
can start writing right away. The Scribbler view shows the outline the first
time a project opens; after that VS Code reopens whichever view you left open.

In a multi-root workspace every workspace folder can hold its own project.
**Create Project…** asks which folder to use when more than one is free.

## Start from existing files

Already have notes or a draft in markdown files? Instead of **Create Scribbler
Project**, click **Import Markdown Folder…** in the Scribbler view (or run
**Scribbler: Import Markdown Folder…**) and pick the folder with your files.
Scribbler asks for a title, shows what it will import, and then creates the
project and turns the files into scribbles in Draft: folders become scribbles
with their files as children, and titles come from each file's first heading or
its name. When the notes are in the folder you opened, Scribbler can move them
into `draft/` instead of copying them, so git keeps their history.

To add files to a project you already have, use **Scribbler: Import Markdown…**.
[Import markdown](import.md) explains both in detail.

## What is in a project

| Path             | What it is                                                    |
| ---------------- | ------------------------------------------------------------- |
| `scribbler.yaml` | The project file: project title, sections, order and nesting  |
| `draft/`         | The Draft section: the text you are writing                   |
| `notes/`         | The Notes section: research, characters, ideas                |
| `trash/`         | The Trash: scribbles you deleted, ready to be restored        |
| `.editorconfig`  | The wrap width, for Prettier and other editors                |
| `.prettierrc`    | Only when Prettier has no config yet: wrap prose at the width |

The writing setup adds `.vscode/settings.json` and `.vscode/extensions.json`,
`cspell.json` and, with markdownlint, `.markdownlint.jsonc`.

Each section is one folder, and the folders are flat: nesting exists only in
`scribbler.yaml`, so moving a scribble in the outline never moves it between
subfolders. A section folder's name cannot start with a dot (`.git`, `.vscode`),
and Scribbler never writes outside the project folder: when a section folder is
a link to a folder elsewhere, Scribbler shows its scribbles but refuses to
change them.

You can edit `scribbler.yaml` by hand. Scribbler keeps your comments outside the
`sections` list. When the file has an error, Scribbler shows it in the Problems
panel and keeps showing the last valid outline until you fix it. The format is
described in the [project file reference](manifest-reference.md).

Next:

- [Setting up for writing](writing-setup.md): typeface, Zen mode, typewriter
  scrolling and the wrap width.
- [The outliner](outliner.md): add, reorder, rename and recover scribbles.
- [Metadata](metadata.md): statuses, labels, synopses and word targets.
- [The Scroll](scroll.md): read and edit a chapter as one text.
- [Split and merge](split-and-merge.md): reshape scribbles without copying text.
- [Links](links.md): link scribbles by title with `[[The Storm]]`.
- [Revising and commenting](review.md): suggest changes and comment in the text.
- [Export](export-and-pandoc.md): one markdown file for pandoc, or a Word
  document, EPUB or PDF.
- [Save points](git-save-points.md): keep every version of the project.
