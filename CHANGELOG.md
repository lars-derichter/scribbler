# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Extension scaffold with a `Scribbles: Show Version` command.
- Scribbles view in the activity bar, with a welcome view that explains what
  Scribbles does.
- `Scribbles: Create Project` writes `scribbles.yaml`, creates the Draft, Notes
  and Trash folders and opens a first scribble.
- Projects are detected per workspace folder. Errors in `scribbles.yaml` show in
  the Problems panel; the last valid outline stays in use.
- Outline view with sections and nested scribbles, their titles and word counts,
  and one node per project in multi-root workspaces.
- `Scribbles: Refresh Outline` and `Scribbles: Open Manifest`.
- Click a scribble to open it (double click keeps the editor open). The outline
  follows the active editor (`scribbles.outline.followActiveEditor`);
  `Scribbles: Reveal in Outline` jumps to the current file.
- New Scribble and New Child Scribble, with file names from the title. Names
  Windows reserves (`con`, `aux`, `nul`, `com1`, ...) get `-1`.
- Rename Scribble (F2) changes the title and the file name. Saving a scribble
  with a new title renames its file (`scribbles.autoRenameFiles`).
- Move to Trash (Delete), Restore from Trash, Delete Permanently and Empty
  Trash.
- Reorder with Move Up, Move Down, Indent and Outdent (Alt+arrow keys in the
  outline), and with drag and drop: a drop on a scribble places before it, a
  drop on a section appends. Markdown files dropped from the Explorer are added
  to the outline.
- Add Section, Rename Section (the folder keeps its name), Move Section Up and
  Down, and Delete Section for empty sections. The Trash stays fixed.
- The outline follows changes on disk. Missing files show a warning with Locate
  File… and Remove from Outline; unlisted markdown files appear under Unlisted
  files with Add to Outline.
- Scribble icons show the status, tinted with the label colour; scribbles
  excluded from export are dimmed. Tooltips show the synopsis, status and label
  with where inherited values come from. Unknown statuses and labels in front
  matter get a warning with quick fixes.
- Metadata commands, in the outline's Metadata submenu and the palette: Set
  Status…, Set Label…, Toggle Include in Export, Edit Synopsis… and Set Word
  Target…, with Inherit and No label choices. New Label… and Edit Statuses and
  Labels manage the lists.
- `label: none` clears an inherited label; `targets` in `scribbles.yaml` holds
  project and session word targets.
- Inspector view below the outline: edit the title, synopsis, status, label,
  include in export and word target of the selected scribbles, with inherited
  values and their sources, words and target progress. With nothing selected it
  shows the project's words and targets.
- Word counts follow unsaved text. Scribbles with a target show
  `350 / 1,000 words`, scribbles with children add their total, and sections
  show their words.
- Status bar word count for the active scribble, with the project total and
  today's session words in its tooltip (`scribbles.statusBar.enabled`).
- Split at Cursor (Cmd+Alt+K, Ctrl+Alt+K on Windows and Linux) moves the text
  after the cursor to a new scribble right after the current one, with the
  current scribble's status, label and include in export. A heading at the
  cursor becomes the new title. Unsaved changes are saved first.
- Split with Selection as Title splits at the start of the selected line. A
  heading line becomes the new title; otherwise the selected words become the
  title and the line stays in the text.
- Split by Headings… makes one scribble per heading of a chosen level, as
  children of the scribble or as siblings after it. Deeper headings move up
  along with the split level.
- Merge Scribbles appends the text of the selected scribbles to the first one in
  outline order, keeping their titles as headings or discarding them. The merged
  scribbles move to the Trash unchanged; their children move to the first
  scribble.
- Undo for split and merge: the notification's Undo button or Undo Last Split,
  Merge or Import restores the files and the outline exactly, unless one of them
  changed since.
- Export…, in the palette and the outline's title bar: run an export preset,
  export the outline selection (also Export Selection… in the context menu) or
  picked sections to one markdown file, or run the last export again. Heading
  levels follow the outline (`baseLevel`, titles left out per depth with `emit`,
  optional section titles), excluded scribbles are left out, and the project's
  `metadata` becomes a pandoc YAML header. Unsaved editor text is exported. Save
  as Preset… keeps an ad hoc export in `scribbles.yaml`; Edit Export Presets
  opens them. Warnings go to the Scribbles output channel.
- Export presets can run pandoc after the export (`pandoc: { args: [...] }`),
  with progress and cancel, the command line and pandoc's messages in the output
  channel, and `scribbles.pandoc.path` to point at the executable. Pandoc steps
  run only in a trusted workspace.
- Save Points view below the Inspector. **Start Tracking History** starts a git
  history in the project folder, with a `.gitignore` and a first save point
  "Start"; a project inside an existing repository uses that one, limited to the
  project folder, after asking once; git never looks above the project folder
  otherwise. A project moved or renamed inside such a repository says where its
  earlier save points were made. `scribbles.git.enabled` turns every git feature
  off, and in an untrusted workspace Scribbles runs no git at all.
- Autosave: after the first save point, the project's saved changes go into its
  history every `git.intervalMinutes` (10, from 1 to 1440) when something
  changed, limited to the project folder (`git.autosave`, now on by default). A
  status bar item shows when the project was last saved, with what is not in the
  history yet and why autosave is paused, if it is. A folder in the project with
  a git repository of its own is not counted as a change; the tooltip names it.
- Create Save Point… (status bar, Save Points view, palette) asks for a name and
  an optional description, saves the project's editors and makes a save point.
  The autosaves since the last save point become part of it, unless they are on
  a remote already, and unless they were amended or changed files outside the
  project. A save point or autosave that git would make without a scribble or
  `scribbles.yaml`, because a `.gitignore` ignores it, is refused and names the
  file.
- Restore Project to This Save Point… (Save Points view) and Undo Last Save
  Point put the whole project back as it was, as a new save point, after keeping
  the current text in an autosave. Show Earlier Versions… (outline, editor)
  lists the save points where a scribble differs, opens a diff, and Restore This
  Version puts the earlier text in the editor, unsaved. A restore that would
  overwrite a file git ignores (and so is in no save point) changes nothing and
  names the file.
- The Save Points view shows the history newest first: **Changes since "<last
  save point>"** with its autosaves, then each save point with how long ago it
  was and how many words it added or removed, and changes made outside
  Scribbles, muted. Tooltips list the changed files. A click opens the changes
  of a save point in one multi-file diff; Compare with Current compares a save
  point with the files now.
- `git: pushOnSavePoint` sends each save point to the remote (never forced; a
  project inside a larger repository asks first, once per workspace), and
  `git: pullOnOpen` gets the latest changes when the project opens, only when
  that changes nothing on this computer but moving forward. **Get Latest
  Changes** does the same on demand. Diverged histories, changes in the way,
  sign-in problems and another program busy with the history change nothing and
  are explained in plain words, naming the server by its host.
- Open as Scrivenings (outline context menu, palette) shows the selected
  scribbles and sections, with everything nested under them, as one editable
  markdown text in outline order, without the Trash. A marker line starts each
  scribble. Saving writes only the scribbles you changed, all or none, keeping
  their front matter, line endings and byte order mark, and renames a file when
  its title changed (`scribbles.autoRenameFiles`). A save is refused, with
  nothing written, while a marker is damaged, when a changed scribble also
  changed on disk or has unsaved changes in its own editor, or when a scribble
  of the view went to the Trash; the message offers Revert Scrivenings, Compare
  and Open. Without unsaved changes the view follows the files on disk. Restore,
  undo of a save point and Get Latest Changes save Scrivenings views first.
- Scrivenings markers are dimmed and followed by the scribble's title, status
  and label (in the label colour) and "excluded from export" where it applies. A
  hover shows the file with an Open scribble link; each scribble folds from its
  marker.
- Damaged Scrivenings markers are flagged while you type, in the editor and the
  Problems panel, with the quick fixes Restore marker (where its place is
  certain; text joined onto a marker line goes onto a line of its own, never
  away) and Revert Scrivenings. On auto-save a refusal message shows once per
  reason. Unsaved Scrivenings text kept across a restart is never saved on a
  guess: the refusal offers Copy to New Editor, Compare and Revert Scrivenings.
- A Scrivenings save that only moves text between two neighbouring scribbles (a
  marker moved up or down) says which text moved where.
- Open Scribble at Cursor opens the scribble under the cursor of a Scrivenings
  view at the same place. Split commands in Scrivenings open the scribble
  instead of splitting there. The status bar counts the whole view, and the
  outline follows the scribble under the cursor (not edits).
- Import Markdown… (palette, the outline's title bar menu) and Import Markdown
  Here… (section and scribble context menus) turn markdown files and folders
  into scribbles: folders become scribbles with their contents as children
  (`index.md`, `README.md` or `_index.md` as their text), in natural order by
  name, with titles from the first heading, the front matter or the file name; a
  title added to front matter is one new line, the rest left byte for byte. A
  preview counts what will happen and Show Plan opens a list of every scribble,
  skipped file and warning, with the question in a notification so the plan can
  be read first; reading and planning a large folder shows its progress and can
  be cancelled. Files from outside the project are copied and never changed;
  notes already in the project folder can be moved instead, so git keeps their
  history. One Undo takes the whole import back. Links are not followed, hidden
  folders, `node_modules` and other Scribbles projects (folders with their own
  `scribbles.yaml`) are left out, and a pick that holds too many or too large
  files stops with a message. So does a file with unsaved changes, also when its
  editor reaches it through a link, or a file that changed after it was read.
- Import Markdown Folder… in the welcome view (and the palette) creates a
  project and imports a folder's files and subfolders into Draft in one step,
  without the empty first scribble. Notes already in the workspace folder can be
  moved into the project.

### Security

- Git runs without the `GIT_*` variables of VS Code's environment (only the ones
  that choose an ssh client are kept), so a `GIT_DIR`, `GIT_INDEX_FILE` or
  `GIT_CONFIG_*` inherited from a terminal can't point it elsewhere.

- Section folders whose name starts with a dot (`.git`, `.vscode`) are refused
  in `scribbles.yaml`, and Scribbles refuses any write that a linked section
  folder would carry outside the project folder.

- Names, titles and links from imported files are made safe before they reach a
  notification, the output channel or the import plan: control characters, line
  breaks and invisible direction marks show as `�`, and brackets are escaped, so
  a crafted file name can't forge a line of the plan or a `command:` link.
