# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-12-07

The first release.

### Added

- **Projects.** Turn a folder into a writing project with **Create Project…**: a
  Draft, Notes and Trash section and a first scribble to start writing in. Each
  scribble is a plain markdown file; the order and nesting live in
  `scribbler.yaml`. A multi-root workspace can hold a project per folder.
- **Getting started walkthrough** on VS Code's Welcome page, with a button for
  each step.
- **The Scribbler view.** The sidebar outline of sections and nested scribbles,
  with titles and word counts. Add, rename, reorder, nest and un-nest with the
  keyboard or drag and drop; file names follow the titles. The outline follows
  the editor you are in, and changes made in the Explorer, by hand or by git.
- **Trash.** Deleted scribbles go to the Trash, from where you can restore them.
- **Missing and unlisted files.** A scribble whose file is gone says so, with
  Locate File… and Remove from Project; markdown files in a section folder that
  are not in the outline show under Unlisted files, ready to add.
- **Status, label, synopsis, word target and include in export** for every
  scribble, from the outline's Metadata menu or the Inspector below it. A
  chapter passes its values on to its scenes, and the Inspector says where an
  inherited value comes from. Make your own statuses and labels, with icons and
  colours.
- **Word counts** that follow your typing, with targets per scribble, for the
  project and per day, and the active scribble's count in the status bar.
- **Split** a scribble at the cursor (Cmd+Alt+K, Ctrl+Alt+K), at a selected
  title, or at every heading of a level. **Merge** selected scribbles into one,
  keeping or dropping their titles. One Undo takes a split or merge back.
- **The Scroll.** Open a chapter, a section or any selection as one text, edit
  across scenes and save: every change goes back into its own file. Scribbler
  refuses, and writes nothing, when it cannot map a save with certainty, and
  flags a damaged marker line with a quick fix while you type.
- **Export** the Draft, a selection or chosen sections to one markdown file for
  pandoc. Heading levels follow the outline, excluded scribbles stay out, and
  the project's metadata becomes the YAML header. Save an export as a preset and
  let it run pandoc to make a Word document, EPUB or PDF.
- **Import** a folder of markdown notes or a draft spread over files: folders
  become scribbles with children, titles come from headings or file names, and a
  preview shows what will happen first. Files from outside the project are
  copied, never changed; notes already in the project folder can be moved, so
  git keeps their history. One Undo takes the import back. **Import Markdown
  Folder…** creates a project and imports in one step.
- **Save points.** Keep the history of the whole project in git without git
  commands. Scribbler asks for the name and email git needs, autosaves every few
  minutes, and lets you name a save point before a big change. The Save Points
  view shows what changed and how many words; bring back an earlier version of
  one scribble, or put the whole project back, as a new save point. A project
  inside a larger repository keeps its save points there, limited to its own
  folder, after asking once.
- **Two computers.** Send save points to a server and get the latest changes, by
  hand or automatically. Scribbler never overwrites work on either side and
  explains in plain words when it cannot go on.
- **Safe by default.** In a workspace you have not trusted, Scribbler runs no
  git and no pandoc. It never writes outside the project folder, and file names
  from an import cannot pose as part of a message.
