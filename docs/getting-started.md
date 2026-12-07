# Getting started

Scribbles turns a folder of markdown files into a writing project. Every
scribble is one `.md` file; the order and nesting of the scribbles live in a
small project file, `scribbler.yaml`, at the root of the folder.

Prefer to learn by doing? VS Code's Welcome page has a walkthrough, **Get
Started with Scribbles**, with a button for each step: run **Welcome: Open
Walkthrough…** from the Command Palette and pick it.

## Create a project

1. Open the folder that should hold the project (**File > Open Folder…**). It
   may be empty or already contain files, but markdown files already in it do
   not become scribbles: they stay where they are, outside the outline. To turn
   them into scribbles, start with **Import Markdown Folder…** instead (see
   [Start from existing files](#start-from-existing-files)).
2. Click the Scribbles icon in the activity bar.
3. Click **Create Scribbles Project**, or run **Scribbles: Create Project…**
   from the Command Palette.
4. Enter a title for the project. The folder name is suggested.

Scribbles then writes `scribbler.yaml`, creates the section folders `draft/`,
`notes/` and `trash/`, and opens a first scribble, `draft/untitled.md`, so you
can start writing right away.

In a multi-root workspace every workspace folder can hold its own project.
**Create Project…** asks which folder to use when more than one is free.

## Start from existing files

Already have notes or a draft in markdown files? Instead of **Create Scribbles
Project**, click **Import Markdown Folder…** in the Scribbles view (or run
**Scribbles: Import Markdown Folder…**) and pick the folder with your files.
Scribbles asks for a title, shows what it will import, and then creates the
project and turns the files into scribbles in Draft: folders become scribbles
with their files as children, and titles come from each file's first heading or
its name. When the notes are in the folder you opened, Scribbles can move them
into `draft/` instead of copying them, so git keeps their history.

To add files to a project you already have, use **Scribbles: Import Markdown…**.
[Import markdown](import.md) explains both in detail.

## What is in a project

| Path             | What it is                                                   |
| ---------------- | ------------------------------------------------------------ |
| `scribbler.yaml` | The project file: project title, sections, order and nesting |
| `draft/`         | The Draft section: the text you are writing                  |
| `notes/`         | The Notes section: research, characters, ideas               |
| `trash/`         | The Trash: scribbles you deleted, ready to be restored       |

Each section is one folder, and the folders are flat: nesting exists only in
`scribbler.yaml`, so moving a scribble in the outline never moves it between
subfolders. A section folder's name cannot start with a dot (`.git`, `.vscode`),
and Scribbles never writes outside the project folder: when a section folder is
a link to a folder elsewhere, Scribbles shows its scribbles but refuses to
change them.

You can edit `scribbler.yaml` by hand. Scribbles keeps your comments outside the
`sections` list. When the file has an error, Scribbles shows it in the Problems
panel and keeps showing the last valid outline until you fix it. The format is
described in the [project file reference](manifest-reference.md).

Next:

- [The outliner](outliner.md): add, reorder, rename and recover scribbles.
- [Metadata](metadata.md): statuses, labels, synopses and word targets.
- [Scrivenings](scrivenings.md): read and edit a chapter as one text.
- [Export](export-and-pandoc.md): one markdown file for pandoc, or a Word
  document, EPUB or PDF.
- [Save points](git-save-points.md): keep every version of the project.
