# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.1.0] - 2026-12-23

### Added

- **Cmd+Alt+Z and Cmd+Alt+W on the Mac.** They turn Zen mode and typewriter
  scrolling on and off, next to Cmd+K Z and Cmd+K T. With a Find box open,
  Cmd+Alt+W stays VS Code's Match Whole Word.

### Changed

- **On Windows, the letter shortcuts use Alt instead of Ctrl+Alt.** On many
  Windows keyboards Ctrl+Alt is AltGr, which types characters: Polish AltGr+A is
  ą, and it ran Suggest Insertion instead. New Child Scribble is now Alt+N,
  Split at Cursor Alt+K, and the review commands Alt+M, Alt+A, Alt+X, Alt+Y and
  Alt+J. Mac and Linux keep theirs. If VS Code is in another language and a menu
  uses the same Alt+letter, the menu wins: Keyboard Shortcuts says how to change
  them. (#31)

### Fixed

- **A scribble's file name may not start with a dot.** The manifest refused such
  folders but not such files, and writes to them were refused in some places
  only. A project that lists one now shows a manifest error until the file is
  renamed. Hidden files (macOS `._` files, say) no longer show as unlisted, and
  Locate File and dropping files refuse them. (#31)

- **An export refuses a pandoc media folder that holds a link.** Scribbler
  checked the `--extract-media` folder itself but not what was already in it,
  and pandoc writes through a link there. (#31)

- **A scribble that is a link stays a link.** When its editor was closed, Set
  Status, Accept All, a Scroll save, a merge, a split and the other rewrites
  replaced the link with a regular file; when it was open, they wrote through
  it. They now always write through, and refuse a link that leads out of the
  project. (#31)

- **Temp folders left by save points are cleaned up.** When Windows kept one
  locked, or VS Code stopped during a save point, a `scribbler-index-*` folder
  stayed in the temp folder for good. Scribbler now removes such folders when
  they are a day old. (#31)

- **Letter case in file names no longer matters on macOS and Windows.** When
  `scribbler.yaml` spelled a folder or a file unlike the disk (`Draft` for
  `draft`), a scribble opened from the Explorer was not recognised, changes made
  outside VS Code were missed, and unsaved text could be passed over when
  Scribbler wrote the file. (#31)

- **Two presets that write one Word document take turns.** Exports waited for
  each other only when they shared the Markdown output, so two presets with
  their own Markdown files and the same `-o` could run pandoc at once over one
  document. (#31)

- **An export that asks about review marks compiles once.** It compiled the
  whole project a second time only to count the marks, even when the answer (or
  no marks at all) left the export as it was. (#31)

- **Code in a suggested change reaches Word without a stray backslash.** A code
  span with a run of backticks inside (`` `x``y [` ``) was read too short, so a
  bracket in it got a backslash that showed in the Word document. (#31)

- **A link written just before a rename is updated too.** Rename looked for
  links to the old title in what Scribbler had read of each scribble, so a link
  another program wrote a moment before, or one typed less than a moment before,
  kept the old title. (#31)

- **Link updates follow a file changed on disk meanwhile.** When another program
  changed a closed scribble while Scribbler updated its links, the edits were
  made on the old text and could land on the wrong words. They are now planned
  again on the text on disk, as they already were for text typed in an editor.
  (#31)

- **Text an editor types in Word stays text.** A `*`, `[`, `@` or a `#` at the
  start of a paragraph became italics, a link, a citation or a heading once you
  accepted the mark. Import Reviewed Word File now escapes such characters where
  markdown would act on them. (#27)

- **Edits inside an inline note come back in the note.** Changes the editor made
  in a note written as `^[…]` were listed in the report as outside every
  scribble, or placed with the wrong reason. They now go into the note, as
  changes to a `[^1]` footnote already did. (#27)

- **A code block the editor changed in Word is in the report.** Scribbler can't
  put a mark in code, so a change there was lost without a word. The report now
  lists the lines that changed, under their scribble, to make by hand. This
  works for Word files exported from this version on. (#27)

- **Tracked changes and comments inside a Word code block are counted.** Pandoc
  can't read them, so they were lost without a word. The message and the report
  now say how many there are, to look for in the Word file. (#27)

- **Cancel stops Import Reviewed Word File while it places the review.** Lining
  the document up with the export was one long step, which Cancel could only
  stop before or after. It now stops between its steps, and the progress message
  says which step it is on. (#27)

## [1.0.6] - 2026-12-23

### Added

- **Don't Ask Again for the repository around a project.** When a project sits
  inside another git repository, Scribbler asked in every new session whether to
  use it. **Turn On Save Points** offers that repository again. (#21)

### Fixed

- **Undo of a merge works after the links message's own Undo.** Once that Undo
  had put the links back, the merge could no longer be undone. (#31)
- **Comments resolved in Word stay out of an import.** They came back as open
  comments. The message says how many were left out. (#27)

## [1.0.5] - 2026-12-22

### Changed

- **Undo Last Split, Merge, Import or Review is in the Command Palette only when
  there is something to undo.** It used to be there all the time and then say
  there was nothing to undo. (#20)

### Fixed

- **Undo of a merge puts back the links that followed it.** Links in other
  scribbles kept pointing at the Trash and the merged scribble until you also
  clicked the Undo of the links message. Text merged from another section keeps
  its relative links and images working. (#26)
- **Pandoc is looked for on the `PATH` only, as git is.** On Windows a
  `pandoc.exe` in the project folder could run on export instead. A pandoc found
  only as a `.cmd` or `.bat` now gets the message that asks for `pandoc.exe`,
  not "Pandoc was not found". (#23)

## [1.0.4] - 2026-12-22

### Fixed

- **A heading's pandoc attribute block is no longer part of the title.** The
  title of `# Appendix {.unnumbered}` is "Appendix", in the outline, in links
  and in the file name a split gives. A rename keeps the block in the heading,
  and links that include it still work. (#24)
- **Commands from the Command Palette act on the scribble you're typing in, in
  the Scroll too.** With the Scroll active they acted on the Outline's
  selection, which could be another scribble. (#22)
- **Wikilinks in TeX math no longer break the export.** `$[[B]]$` became a link
  on export, which broke the math in pandoc; math now stays as written.
  `[[A]][ref]` is a reference link when `ref` is defined, as markdown reads it.
  (#25)

## [1.0.3] - 2026-12-22

### Changed

- **Updated dependencies**, among them markdown-it 15.2.0, which reads your
  scribbles for word counts, links and review marks. Nothing changes in how
  Scribbler works.

## [1.0.2] - 2026-12-22

### Added

- **Add Section to Word Count** and **Remove Section from Word Count**, in a
  section's context menu and the Command Palette, choose the sections in the
  project's word count.

### Changed

- **The Scribbler view is now called Outline**, so the sidebar no longer reads
  "Scribbler" twice. Its commands follow: **Reveal in Outline** and **Refresh
  Outline**.

### Fixed

- **The project's word count is the manuscript.** Words in Notes no longer count
  toward the project's total, its target, today's session or the word changes of
  save points. A new project counts its Draft section; `inWordCount` in
  `scribbler.yaml` lists the sections that count. A project without it counts
  the section with id `draft`. On the day you update, today's session changes
  once by the words that no longer count.

## [1.0.1] - 2026-12-16

### Fixed

- **Footnotes with the same name in two scribbles** no longer overwrite each
  other in an export. When both had a `[^1]`, the document showed one note twice
  and the other was lost. Importing the reviewed document now also puts changes
  to such notes in the right scribble.
- **Merging scribbles keeps their footnotes apart** in the same way: a second
  `[^1]` becomes `[^1-2]` in the merged scribble.

## [1.0.0] - 2026-12-16

Everything that changed since 0.3.1, the seven betas included.

**Coming from 0.3?** Exports now go into the `exports` folder. The first time
you run a preset that writes elsewhere, Scribbler offers to change all presets
in `scribbler.yaml`. Files you exported earlier stay where they are.

### Added

- **Writing setup.** Create Project offers to set VS Code up for prose, in the
  project's own files only: a typeface and its size, a quieter editor and
  window, Zen mode, format on save with Prettier, a theme, the spelling language
  and the extensions that go with it, which it can install for you. **Set Up
  Writing Environment…** does the same in a project that exists, and **Remove
  Writing Setup** takes it out again.
- **Fonts on demand.** A typeface that isn't installed can be downloaded and
  installed for your user account, after you agree. **Change Font…** switches
  between them.
- **Zen mode and typewriter scrolling.** Cmd+K Z shows nothing but the page, and
  Cmd+K T keeps the line you type on in the middle of the editor (Ctrl+K on
  Windows and Linux). Both can start with the project.
- **Wrap width.** A project has its own width, 76 columns to start with, which
  Prettier wraps at. **Set Wrap Width…** changes it.
- **Export to Word, EPUB or PDF straight away.** An export asks for the format,
  and pandoc makes the document next to the markdown. **New Export Preset…**
  saves an export before you run it.
- **An Exports view** in the Scribbler sidebar lists the files in `exports`. A
  click opens them, in Word if you like: **Open in Word** is there when Word is
  installed, on macOS and Windows.
- **Import Reviewed Word File…** is in the context menu of a Word document, in
  the Exports view and in VS Code's Explorer. It asks which export the document
  came from only when that isn't clear.
- **Shortcuts for every review command**: Cmd+Alt (Ctrl+Alt on Windows and
  Linux) with A, Backspace and X to suggest, and with Y and J to accept and
  reject.
- **New documentation pages**: the basics of markdown, all the keyboard
  shortcuts per system, and the technical details of how Scribbler works. The
  other pages are shorter and have screenshots.

### Changed

- **Every export goes into the `exports` folder** of the project, instead of
  `build` or wherever you saved it. A `.gitignore` that Scribbler wrote gets
  `exports/` added.
- **A reviewed Word file goes straight into your scribbles** as suggested
  changes and comments, shown in the Review view. There is no plan to read and
  apply first; **Undo** takes them all out again. A report opens only when
  something could not be placed. When the document is still open in Word, the
  message says that only what was saved there was read.
- **An export asks before it replaces a Word document that was changed** since
  Scribbler exported it, so a review made in that file is not lost. This works
  for documents exported from this version on.
- **An export to Word offers Word tracked changes first** when the text holds
  suggested changes or comments, and no longer offers to keep the marks, which
  Word showed as `{++…++}`.
- **Cmd+Alt+arrows (Ctrl+Alt+arrows) move and indent scribbles**, in the outline
  and while you type in a scribble. Alt+arrows still work in the outline.
- **The Scribbler view opens** the first time a project opens in a window.

### Fixed

- **A click in the outline leaves the focus there**, so the outline's keys act
  on the scribble you clicked. A double click, or Enter, puts the cursor in the
  scribble.
- **An export over a document that is open in Word** on Windows says so, instead
  of showing a system error. The previous document stays as it was.

## [1.0.0-beta.7] - 2026-12-16

The seventh beta of 1.0.0, on GitHub only, like the others. Install the VSIX
from the release.

### Added

- **An Exports view** in the Scribbler sidebar lists the files in `exports`,
  newest first. A click opens markdown in VS Code and a Word document, e-book or
  PDF in its own program; right-click to show a file in its folder. The message
  after an export has **Show in Exports View**.
- **Open in Word**, for a Word document in the Exports view or VS Code's
  Explorer, and in the message after an export. It is there when Word is
  installed, on macOS and Windows.

### Changed

- **Every export goes into the `exports` folder** of the project, instead of
  `build` or wherever you saved it. Export Selection and Export Sections ask for
  a name, no longer for a place, and New Export Preset… names the file after the
  preset. A preset that writes elsewhere is refused, with a button that changes
  all presets in `scribbler.yaml` to `exports/`. Files you exported earlier stay
  where they are. A `.gitignore` that Scribbler wrote gets `exports/` added.

### Fixed

- **An export over a document that is open in Word** on Windows says so, instead
  of showing a system error. The previous document stays as it was.

## [1.0.0-beta.6] - 2026-12-14

The sixth beta of 1.0.0, on GitHub only, like the others. Install the VSIX from
the release.

### Added

- **Export to Word, EPUB or PDF straight away.** Export Selection and Export
  Sections ask for the format first; pandoc makes the document next to the
  markdown. Save as Preset… keeps that format, and is now also offered after an
  export that ran pandoc.
- **New Export Preset…** in the Export list asks for a name, the sections, the
  markdown file and the format, saves the preset and runs it.

### Changed

- **Cmd+Alt+arrows (Ctrl+Alt+arrows) move and indent scribbles**, in the outline
  and while you type in a scribble, where they move that scribble. Alt+arrows
  still work in the outline.

### Fixed

- **An ad hoc export lands in `build/`** on macOS. When the project had no
  `build` folder yet, the save dialog opened elsewhere and the markdown ended up
  in the project folder. Scribbler now makes the folder before the dialog opens.

## [1.0.0-beta.5] - 2026-12-14

The fifth beta of 1.0.0, on GitHub only, like the others. Install the VSIX from
the release.

### Added

- **Shortcuts for every review command**, in scribbles and the Scroll, next to
  Add Comment's Cmd+Alt+M: Suggest Insertion… (Cmd+Alt+A), Suggest Deletion
  (Cmd+Alt+Backspace), Suggest Replacement… (Cmd+Alt+X), Accept Change
  (Cmd+Alt+Y) and Reject Change (Cmd+Alt+J). On Windows and Linux, Ctrl+Alt with
  the same key.

## [1.0.0-beta.4] - 2026-12-14

The fourth beta of 1.0.0, on GitHub only, like the others. Install the VSIX from
the release.

### Fixed

- **A click in the outline leaves the focus there.** A single click on a
  scribble opened it and moved the focus to its editor, so the outline's keys
  went to the text: Alt+Up and Alt+Down moved a line instead of the scribble.
  Like the Explorer, a single click now opens the scribble and keeps the focus
  in the outline; a double click, or Enter in the outline, puts the cursor in
  the scribble.

## [1.0.0-beta.3] - 2026-12-14

The third beta of 1.0.0, on GitHub only, like the others. Install the VSIX from
the release.

### Changed

- **Typewriter scrolling centres the first lines too.** While it's on, the top
  half of the editor stays blank above a scribble's first line, so the line you
  type on is in the middle from the start, even in an empty scribble. Before, it
  only reached the middle once a screenful of text was above it.

## [1.0.0-beta.2] - 2026-12-14

The second beta of 1.0.0, on GitHub only, like the first. Install the VSIX from
the release.

### Changed

- **The writing setup installs what it recommends.** When some of the
  recommended extensions you tick aren't installed, a seventh question offers to
  install them straight away (**Install now**, the default, or **Not now**).
  Scribbler Theme is among them. Before, VS Code only offered the extensions
  after a reload, and the theme offer was a notification that was easy to miss.

## [1.0.0-beta.1] - 2026-12-13

A beta of 1.0.0, on GitHub only: the Visual Studio Marketplace and Open VSX take
no beta versions. Install the VSIX from the release.

### Added

- **Writing setup.** Create Project offers to set VS Code up for prose, in the
  project's own files only: a typewriter, duospace or serif typeface, its size,
  a quieter editor and window, Zen mode settings, save when you leave the
  editor, format on save with Prettier, a theme, the spelling language for Code
  Spell Checker (`cspell.json`) and the extensions VS Code recommends to anyone
  who opens the project. **Set Up Writing Environment…** asks the same in a
  project that exists, and **Remove Writing Setup** takes it out again.
- **Fonts on demand.** A typeface the setup or **Change Font…** picks that isn't
  installed can be downloaded from the font's own repository, checked against a
  checksum and installed for your user account. A project that writes in such a
  font offers the download when it opens on a computer without it.
- **Wrap width.** `wrap` in `scribbler.yaml` (76 for a new project) goes to the
  project's `.editorconfig`, where Prettier reads it as its width. A project
  without a Prettier config gets a `.prettierrc` with `proseWrap: always`. **Set
  Wrap Width…** changes it.
- **Toggle Zen Mode** (Cmd+K Z, Ctrl+K Z on Windows and Linux) always ends in
  the state you asked for. In Zen, Scribbler hides the scrollbar, the overview
  ruler, the editor buttons and the lines beside the centred page, and puts them
  back when you leave. `scribbler.zen.onOpen` starts the project in Zen.
- **Toggle Typewriter Scrolling** (Cmd+K T, Ctrl+K T on Windows and Linux) keeps
  the line you type on in the middle of the editor, with
  `scribbler.typewriter.default` saying how it starts: off, on, or with Zen.
- The Scribbler view opens the first time a project opens in a window.
- Screenshots in the README and on each documentation page.

## [0.3.1] - 2026-12-11

### Added

- Scribbler is on
  [Open VSX](https://open-vsx.org/extension/lars-derichter/scribbler), for
  VSCodium and other editors that don't use the Visual Studio Marketplace.

## [0.3.0] - 2026-12-10

### Added

- **Connect to GitHub…**, in the Command Palette and the Save Points view's
  **…** menu: sign in with your GitHub account in VS Code, and Scribbler creates
  a private repository, sends the project there and keeps signing in with that
  account for sends and gets. No git setup needed.
- **Connect to a Server…**, in the Command Palette and the Save Points view's
  **…** menu: paste the address of an empty repository on GitHub, GitLab or a
  server of your own, and Scribbler sends the project there and turns on
  `pushOnSavePoint` and `pullOnOpen`. No more `git remote add`.
- **Open Project from Server…**, in the Command Palette and in the Scribbler
  view while no folder is open: copy a project from one of your GitHub
  repositories or from any address to a new folder, and open it. The second
  computer needs no `git clone`.
- **Send Save Points**, in the Command Palette and the Save Points view's **…**
  menu: sends the newest save point to the server by hand, also when
  `pushOnSavePoint` is off.

### Security

- Scribbler starts git by its full path, found on `PATH`, and never from the
  project folder. On Windows, a `git.exe` inside a project could otherwise run
  as soon as Scribbler used git there, for example right after Open Project from
  Server copied it.

## [0.2.1] - 2026-12-09

### Added

- A Sponsor link on the extension's page, to
  [Buy Me a Coffee](https://buymeacoffee.com/larsderichter).

### Changed

- The extension's homepage is now [scribbler.md](https://scribbler.md), with the
  documentation and news.
- A new icon: a typewriter S on paper, in the Extensions view and in the
  activity bar.

## [0.2.0] - 2026-12-09

### Added

- **Wikilinks.** Link scribbles by title with `[[Title]]` or
  `[[Title|shown text]]`. Typing `[[` suggests the project's titles,
  Cmd/Ctrl+click opens the scribble a link leads to, and a hover shows its
  synopsis, status, label and words, in scribbles and in the Scroll. Links to an
  unknown title, to a title two scribbles share or to a scribble in the Trash
  get a warning, with quick fixes to create the missing scribble or rename one
  of the two. `scribbler.wikilinks.enabled` turns this off next to Foam and
  similar extensions. See [Links](docs/links.md).
- **Links follow renamed scribbles.** However a title changes (Rename Scribble,
  the Inspector, a heading typed and saved, the Scroll, a merge), the wikilinks
  to it across the project get the new title, unsaved editors included, and a
  message says how many changed, with Undo.
- **Linked from** in the Inspector lists the scribbles whose wikilinks lead to
  the selected one, with their place in the outline. Click one to open it.
- **Wikilinks in an export** become links to the title heading of their
  scribble, which gets an id, so they work in what pandoc makes. Links to
  scribbles outside the export become plain text, counted in the details.
  `links: text` in a preset keeps only the text.
- **Relative links follow moved files.** When a scribble's file moves or gets a
  new name (a rename, a drag to another section, the Trash and back, a merge,
  Locate File, a project file dropped on the outline), relative markdown links
  and images in it and to it are rewritten to keep working, `#heading` included.
- **CriticMarkup.** Suggested changes and comments written as
  [CriticMarkup](https://criticmarkup.com) (`{++new++}`, `{--old--}`,
  `{~~old~>new~~}`, `{==text==}{>>note<<}`) are coloured in scribbles and the
  Scroll, deletions struck through. A mark that is not closed gets a warning.
  **Add Comment…** (Cmd+Alt+M, Ctrl+Alt+M), **Suggest Insertion…**, **Suggest
  Deletion** and **Suggest Replacement…** write the marks for you, from the
  Command Palette or the **Review** menu when you right-click the text. **Accept
  Change**, **Reject Change** and **Resolve Comment** act on the mark at the
  cursor (also from the light bulb), **Accept All Changes**, **Reject All
  Changes** and **Resolve All Comments** on a selection, a scribble, the Scroll,
  or several scribbles selected in the Scribbler view, with Undo. The **Review**
  view lists the open changes and comments per scribble: click one to go to it,
  or accept, reject or resolve it there. An export accepts or rejects every
  change, or keeps the marks, as the preset's `critic` says, and asks when it
  does not; a preset that makes a Word document can turn them into Word tracked
  changes and comments (`critic: word`, with your name from
  `scribbler.review.author`). A suggestion or comment in a title heading never
  changes the scribble's title. Word counts leave out deleted text and comments.
  See [Revising and commenting](docs/review.md).

- **A record of each Word export.** An export that makes a Word document keeps a
  record of what it exported in `.scribbler/exports`, the ten newest per
  document, so a reviewed copy can be read back. Save points include it. See
  [Export](docs/export-and-pandoc.md#a-record-of-each-word-export).

- **Import Reviewed Word File…** reads a Word document an editor reviewed back
  into the scribbles it was exported from: tracked changes, comments and
  replies, and edits made without tracking all become CriticMarkup to accept or
  reject. A plan shows what goes where before anything is written, renamed
  scribbles are found by id, changes whose text is gone are listed in a report,
  and Undo takes it all back. Untracked edits are found against the document's
  own words as the export read them back, so citations, section numbers and
  captions pandoc made don't show up as edits. See
  [Reading a reviewed Word file back](docs/review.md#reading-a-reviewed-word-file-back).

- **Show Older Save Points** at the end of the Save Points view when the history
  goes back further than the view reads at once (1000 commits). The status bar,
  autosave, Go Back and the Restore and Compare pickers find your save points
  however far back they are.
- **Delete Without a Copy.** When git refuses the copy Scribbler keeps before a
  permanent delete, the message says why and offers to delete anyway, after a
  second confirmation.

### Changed

- **Import** no longer says wikilinks stay plain text: they work. It warns only
  about wikilinks to a title that no scribble has after the import.

- **The copy before a permanent delete** is an entry of its own in the Save
  Points view, `Before deleting '<title>'`, with a trash icon and its own
  **Restore Project to This Copy**. No later save point replaces it. Nothing is
  written before you confirm the delete, and the confirmation says when no copy
  can be kept, and why.
- **Sending save points** sends the save point you made, not whatever the branch
  holds by then, to the push address the question showed. In a project inside a
  larger repository, Scribbler asks once more for each address and branch it
  sends to, including once after this update.
- **Links inside the project** are judged by where they lead. A section folder
  that links to `.git` or another hidden folder, or a `build` folder that links
  to a section folder, no longer carries a status change, rename, merge, Delete
  Section or export there. A link Scribbler can't follow (a loop) stops the
  change with a message.
- **Pandoc steps** are checked on every file they write: the output in every
  spelling pandoc accepts (`-so FILE`, `--out=FILE`), `--log`, `--extract-media`
  and the outputs of defaults files (`-d`), also through a link at the file
  itself. A defaults file Scribbler can't read stops the export. A step made by
  Save as Preset writes to a temporary file first and leaves the previous
  document when pandoc fails.
- **.markdown files** count as markdown everywhere: unlisted files, drag and
  drop, Locate File and rename.
- **Undo Last Split, Merge or Import** is now **Undo Last Split, Merge, Import
  or Review**: it also takes back an Accept All, Reject All or Resolve All on
  files.

### Fixed

- **On Windows**, Scribbler's writes to `scribbler.yaml`, scribbles and exports
  no longer fail with `EPERM` when another program (a virus scanner, the search
  indexer) has the file open for a moment: Scribbler tries again for about two
  seconds. A read-only file is reported at once.
- **On Windows**, a save point, restore or permanent delete no longer reports an
  error when only the temporary folder Scribbler used for git can't be removed
  yet; it is left in the temp folder.
- **On Windows**, a path spelled in another letter case than the workspace
  folder (`C:` and `c:`, `\\NAS` and `\\nas`, `Novel` and `novel`) or as a long
  path (`\\?\C:\...`) still counts as inside the project. A file dropped from
  inside the project folder, or picked with **Locate File…**, moves into the
  section instead of being copied, and the Scroll follows changes on disk to its
  scribbles.
- **A file dropped or picked with Locate File… through another name of the
  project folder** (a linked folder, or a short 8.3 name such as `RUNNER~1` on
  Windows) moves into the section instead of being copied.
- **On Windows**, a `scribbler.pandoc.path` that points to a `.cmd` or `.bat`
  file is refused with a message that asks for `pandoc.exe`, instead of failing
  with an unclear error. Scribbler runs pandoc without the command prompt, so
  its arguments are never read a second time.
- **On Windows**, a path that goes on below a file (`draft/scene.md/x.md`) is
  refused because it treats a file as a folder, as on macOS and Linux, instead
  of being checked as if the file were a folder.
- **On Windows**, messages that name a file outside the project (an import, a
  link Scribbler can't follow) show its path with single backslashes, not every
  `\` twice. A name with a `\` in it shows it once on every system.
- **The Import Plan** escapes `<` and `\` in names and titles as well as
  brackets, so a name like `<command:x>` can't form a link when the plan is
  shown as markdown.
- **Two exports to the same file** are published in the order you started them,
  also when the later one finishes its checks first.
- **The Inspector's selects** apply a value picked from the list that Space,
  Alt+Down or (on macOS) an arrow key opens right away, instead of only when you
  leave the select.
- **The Inspector's selects** drop a value you moved to with the keys but did
  not choose when the selection changes, instead of writing it to the newly
  selected scribbles when you leave the select.
- **Save as Preset…** checks the output as a run of the preset would, links
  resolved, so it no longer saves a preset that would be refused when it runs.
- **Delete Section** checks the links on the way to an empty section folder
  before it changes `scribbler.yaml`. When it may not delete the folder, the
  section stays, instead of leaving the folder behind without its section.
- **A path Scribbler can't follow** (links that loop, a file where a folder
  should be) in an import pick or an ad hoc export's output gives a message that
  says why in words, instead of a raw error code.
- **YAML that reads as a reference** (`title: *Storm*`) is reported as a front
  matter or `scribbler.yaml` error with a hint to quote it, instead of failing
  to load the project.
- **Exports that would hold nothing** write nothing and leave the previous
  output as it was, saying why. Preset exports leave scribbles in the Trash out.
- **Outline edits** stop when `scribbler.yaml` changed on disk meanwhile, a
  rollback leaves files alone that changed after Scribbler wrote them, and a
  file that appears where an edit creates one is left as it is.
- **Rename** stops when the new title cannot be saved, and the title goes below
  front matter that ends the file.
- **Import** checks unsaved sources again when you confirm, and asks again when
  the plan changed while you looked at it.
- **A failed restore** that cannot be rolled back completely says where things
  stand and which entry holds your text.
- **Getting the latest changes** stops before changing files when an editor got
  unsaved changes during the download, also on open, and when the branch moved
  during the download.
- **Save as Preset…** appears only for an export a preset can run again, so a
  saved preset no longer fails on its next run because of its output path.
- **The output channel** no longer holds the whole document when a pandoc step
  writes to standard output, only its size in bytes.
- **The Inspector** says which selected scribbles it leaves out (a missing file,
  another project) and counts them in its title. Across projects it changes
  nothing and says why, instead of editing the scribbles of the first project
  only.
- **The Inspector's pickers** no longer write every value the arrow keys pass on
  Windows and Linux. A keyboard choice applies on Enter or when you move on;
  Escape goes back.
- **Commands from the Command Palette** act where you worked last, the outline's
  selection or the scribble in the active editor, when the two differ (with
  `scribbler.outline.followActiveEditor` off). Move to Trash and the metadata
  commands no longer hit the outline's scribble while you work in another.
- **The outline's title bar buttons** (New Scribble…, Add Section…, Open Project
  File, Edit Export Presets) act on the outline's selection, also right after
  you worked in an editor.
- **An export** reads the outline and the scribbles at one moment, so an outline
  change while it runs no longer mixes the old outline with the new files.
- **Two exports to the same file** run one after the other, so the markdown and
  the document pandoc makes from it come from the same export.
- **Typing in a long Scroll** stays quick: checking its markers takes time in
  step with the number of scribbles, not with its square.
- **Open Scrolls** reload only when one of their own scribbles or
  `scribbler.yaml` changes on disk, not after every export or a change to
  another scribble.
- **Pandoc defaults files** given without an extension (`-d book`) are checked
  in the file pandoc reads: `book` when it exists, else `book.yaml`.
- **Word counts** count code as written: a `<!--` in a code span no longer hides
  the rest of the scribble, and comments and tags in code count. Markup written
  with entities or a backslash (`&lt;!--`) counts as the text it is, and a
  comment without its closing `-->` no longer hides the words after it, as
  pandoc shows them. Chinese, Japanese and Thai text is split into words instead
  of counting as one word per run.
- **Word counts** are quick again for plain prose, and the status bar of a long
  Scroll counts again only the scribbles you change while you type.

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
