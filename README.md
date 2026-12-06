# Scribbles

A light, Scrivener-style writing environment for VS Code. A Scribbles project is
a folder of plain markdown files, one per scribble, organised in an outline in
the sidebar.

## Features

- An **Outline** view with sections (Draft, Notes, Trash and your own) and
  nested scribbles, with titles and word counts. Icons show each scribble's
  status and label colour.
- Add, rename and reorder scribbles with the keyboard or drag and drop. File
  names follow the titles.
- Status, label, synopsis, word target and include-in-export for every scribble,
  set from the outline or the **Inspector** view without typing YAML. Values
  cascade from chapters to scenes.
- Word counts that follow your typing, word targets per scribble, for the
  project and per day, and a status bar count with today's session words.
- Split a scribble at the cursor (Cmd+Alt+K or Ctrl+Alt+K), with a selection as
  the new title, or into one scribble per heading. Merge selected scribbles into
  one. Both can be undone in one step.
- Scrivenings: open a chapter, a section or any selection as one continuous
  text, edit across scenes and save. Each change goes back into its own
  scribble, and Scribbles refuses a save that could put a word in the wrong
  place. Jump from the cursor to the scribble's own file; the outline and the
  word count follow along.
- Export the outline, a selection or chosen sections to one markdown file, ready
  for pandoc: heading levels follow the outline, a pandoc YAML header comes from
  the project's metadata, and presets save an export for next time. A preset can
  run pandoc right after, to make a Word document, PDF or EPUB.
- Save points: a history of the whole project in git, without git commands.
  Autosave every few minutes, named save points that tidy the autosaves away, a
  timeline of what changed, going back to an earlier version of one scribble or
  the whole project, and sending save points to a remote to work on two
  computers.
- Import a folder of markdown notes, or a draft split over files, as scribbles
  in one step: folders become chapters, titles come from headings or file names,
  and the originals stay untouched. Undo takes the import back.
- A Trash to recover deleted scribbles.
- Works on plain files: changes made in the Explorer, by hand in
  `scribbles.yaml` or by git show up in the outline right away.
- One project per workspace folder; multi-root workspaces can hold several.

## Quick start

1. Open a folder in VS Code.
2. Click the Scribbles icon in the activity bar and choose **Create Scribbles
   Project**.
3. Start writing in the first scribble that opens.

Already have markdown notes? Choose **Import Markdown Folder…** in step 2
instead: Scribbles creates the project and turns the files into scribbles.

More in [Getting started](docs/getting-started.md),
[The outliner](docs/outliner.md), [Metadata](docs/metadata.md) and
[Split and merge](docs/split-and-merge.md), [Scrivenings](docs/scrivenings.md),
[Export](docs/export-and-pandoc.md), [Save points](docs/git-save-points.md) and
[Import](docs/import.md).

## Development

Prerequisites: Node.js (current LTS or newer), npm and VS Code 1.140 or newer.

```sh
npm ci
```

Open the folder in VS Code and press F5 (**Run Extension**). This starts the
esbuild watch task and opens an Extension Development Host with Scribbles
loaded. The extension activates in any workspace that contains a
`scribbles.yaml`, for example `test/e2e/fixtures/basic`.

| Task                  | Command                                      |
| --------------------- | -------------------------------------------- |
| Build                 | `npm run build`                              |
| Lint and format check | `npm run lint` · `npm run format:check`      |
| Fix formatting        | `npm run format`                             |
| Typecheck             | `npm run typecheck`                          |
| Unit tests            | `npm test` (`npm run coverage` for a report) |
| End-to-end tests      | `npm run test:e2e`                           |
| Package a VSIX        | `npm run package`                            |

Unit tests (Vitest) cover the pure logic in `src/core/`. End-to-end tests run in
a real VS Code, downloaded into `.vscode-test/` on the first run. To debug them,
use the **Extension Tests** launch configuration.

## Third-party notices

The Inspector uses the [codicons](https://github.com/microsoft/vscode-codicons)
icon font by Microsoft, licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The VSIX includes the
licence as `dist/codicons/LICENSE`.
