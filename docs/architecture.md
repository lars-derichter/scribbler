# Architecture

Scribbler has two layers. `src/core/` holds pure logic: no `vscode` import
(ESLint enforces it), no UI, and unit tests next to every module.
`src/extension/` is the VS Code glue: views, commands, file watchers and
providers. The extension layer reads files, hands their text to core functions,
and writes back what they return. Core functions take values and return new
values; they do not touch the file system.

Names in code are older than names in the UI: "composite" in code is the Scroll
in the UI. The Outline view was called the Scribbler view until 1.0.2; its id
stays `scribbler.outline`.

## Core modules

**`manifest/`** owns `scribbler.yaml`. `parseManifest` validates the file and
returns either a typed `Manifest` plus the `yaml` `Document` it came from, or a
list of friendly errors with line numbers. Missing optional keys get defaults,
unknown top-level keys are kept. `updateManifestDocument` writes a changed
manifest back into that document, touching only the values that changed, so the
user's comments and key order survive. `createManifest` writes the manifest for
a new project. The schema is described in
[agents/manifest-schema.md](agents/manifest-schema.md).

**`frontmatter.ts`** splits a scribble into its YAML front matter and body
(`splitFrontMatter`, which never throws) and edits front matter keys in place
(`setFrontMatter`), keeping comments, other keys, the body and the line endings.
`readScribbleMeta` picks the known keys (title, synopsis, status, label,
include, target) out of the parsed data.

**`cascade.ts`** resolves the cascading keys `status`, `label` and `include` for
one node from its own front matter, its ancestors, its section defaults, the
project defaults and the built-in fallbacks. Each value comes with its source,
for the inspector. `isExported` applies the include exception: an excluded
ancestor excludes its whole subtree.

**`slug.ts`** and **`ids.ts`** name things. `slugify` and `uniqueFileName` turn
a title into a free file name (`the-storm.md`, `the-storm-2.md`); `newId` makes
the short stable ids that the manifest, composite markers and trash restore
refer to.

**`tree.ts`** holds the outline operations on the manifest's sections: find,
walk, insert, remove, move (multi-select safe), move up and down, indent,
outdent, trash and restore. They never mutate their input, and return the input
itself when nothing changes, so callers can skip a write. `sectionChanges` lists
the nodes that moved to another section, whose files have to move to another
folder.

**`markdown.ts`** works on headings, with block structure from `markdown-it` so
that `#` in code blocks is ignored and setext headings count. It finds headings
and the title heading, sets or removes the title, shifts heading levels for
export, and derives a scribble's title per title mode.

**`split.ts`** splits a scribble's text at an offset (`splitAt`), refusing
offsets in the front matter or the title heading, and builds the text of the new
scribble: a heading that opens the moved text becomes its title, and it gets the
original's own status, label and include. `splitByHeadings` cuts a body at the
headings of one level and shifts the deeper headings in each part.

**`merge.ts`** joins scribble texts (`mergeBodies`, `mergeTexts`): titles kept
as headings one level below the target's title, or dropped. `mergeNodes` is the
outline side: the children of a merged scribble nested in the target (or in
another merged scribble) take its place, the other merged scribbles' children
move to the end of the target, and the merged scribbles go to the trash.

**`compile.ts`** is export: `compile` turns a selection of sections and
scribbles, with the text of their files, into one markdown document. It walks
the selection in outline order, skips what is not exported (the include
exception) and missing files, removes front matter and Scroll markers, and sets
every title and body heading to the level its depth in the outline asks for. It
first lists what goes in (`Item`s), so `planLinks` knows which scribbles the
export holds before any text is written: wikilinks become links to their
target's title heading, which gets a unique `{#id}` (`links: crossref`), or
plain text, counted per reason in the warnings. `uniqueFootnotes`
(`footnoteLabels.ts`) gives a footnote name that an earlier scribble uses a
suffix, since pandoc keeps one note per name. Before that, `criticPass` counts
the CriticMarkup of each exported body (`stats.critic`) and, for
`critic: accept` or `reject`, replaces the body with the text the marks leave,
so links and headings are read from what is exported. For `critic: word` the
marks stay through links and headings, and each scribble's rendered text then
gets the pandoc spans of Word tracked changes and comments (`wordMarks` in
`critic.ts`, comment ids numbered through the export, author and date from
`CompileInput.review`, which the exporter fills from `scribbler.review.author`
or git's `user.name`): a link in a mark is already a link, and a span's brackets
are never read as a wikilink or a citation. The extension passes the project's
titles (`CompileInput.titles`) so links resolve as in the editor. A pandoc YAML
metadata block from the manifest's `metadata` opens the document. It returns the
markdown, what it counted and skipped, and warnings, and where each scribble's
text went (`parts`, with the body it was made from) and, for `critic: word`,
each tracked change and comment (`spans`, from `wordMarkSpans`).
**`exportRecord.ts`** turns those into the record a Word export keeps
(`buildRecord`, with the Word document's own words as `baselineOf` makes them),
names, reads (`parseRecord`) and prunes the records (`recordsToRemove`, ten per
document). **`docxReview.ts`** reads a reviewed Word document from pandoc's JSON
(`pandoc -f docx --track-changes=all -t json`) into words, each with its block
and whether the reviewer inserted or deleted it (a word changed inside becomes
the word as it was, deleted, and as it is, inserted), plus the comments with the
words they cover. Formatting is read as plain text, a footnote's paragraphs come
where its reference is, and nodes it does not know are searched for text, since
the AST differs between pandoc versions (`id` or `comment-id` on comments).
**`markdownWords.ts`** reads markdown into the same kind of words, each with the
characters it came from, skipping markup, front matter and attribute blocks, and
notes the constructs a mark must not cut through (code, links, citations,
wikilinks, existing marks). **`wordDiff.ts`** lines up two lists of words (exact
below a size, anchored on words found once in both above it), after
`normalizeWord` makes quotes, dashes and ellipses equal. **`reviewAlign.ts`**
uses both: the document as it was before the reviewer's tracked changes against
the record's `baseline`, the same document's words as read back at the export
(where they differ, the reviewer changed text without tracking; `diffBlocks`
drops the stray matches that tie a paragraph to the wrong one). Old records and
failed read-backs have no baseline; the exported markdown stands in and the
report says so. `lineUpBaseline` maps the baseline onto the exported markdown's
words: exact matches, then gaps of equal size whose words agree once punctuation
is set aside (math, super- and subscript), never into a citation or link.
Baseline words left unmapped are text pandoc made (rendered citations, the
bibliography, captions, section numbers); a change in or next to them is listed
as `generated`. Then each scribble's part goes against the scribble's text as
the export read it. What comes out are edits and comments in words of that
recorded text, plus what fits no scribble (a paragraph split or joined, a change
to a title the export or pandoc made). For a `critic: word` export it skips the
export's own marks coming back and counts those accepted or rejected in Word.
Code blocks are not words: `docxReview` keeps them apart (`DocCode`, with the
index of the word after each), the baseline keeps them as `code`, and
`codeChanges` compares them whole, each one that differs listed with the reason
`code` in the scribble of the words around it. **`docxCode.ts`** counts what
pandoc drops from code blocks, tracked changes and comments, from the .docx's
XML (`zipTexts` of `docxResolved.ts`). `alignSteps` is `alignReview` in steps,
stopping between its phases and per scribble; the import drives it, so Cancel
works and the progress says what it is doing. **`reviewPlace.ts`** lines those
words up with the scribble as it is now (a third alignment) and writes
CriticMarkup: insertions next to words still side by side, deletions and
substitutions over words still there in a row, comments as highlights or at a
point (a reply right after the comment it answers). A mark is kept out of code,
links and existing marks, widened to formatting it cuts when that takes in no
other words, or listed with a reason (`Unplaced`). Before anything is given
back, rejecting the new marks as `findMarks` reads them must give the scribble's
text byte for byte, with no mark broken that wasn't; otherwise nothing in the
scribble is placed. **`reviewReport.ts`** turns the outcome into the report and
the message. **`exportPaths.ts`** decides where an export may write: in the
`exports` folder (`EXPORTS_FOLDER`) and, links resolved, not over the manifest
or a scribble and not into a section folder. **`exportPresets.ts`** turns a
preset from the manifest into compile options and back, describes what a preset
selects, adds a preset to the manifest and points older presets at `exports/`
(`movePresetsToExports`); `PANDOC_FORMATS` and `formatStep` are the Word, EPUB
and PDF steps that Save as Preset offers.

**`composite.ts`** is the Scroll: `serializeComposite` turns scribble bodies
into one text with a marker line (`<!-- scribble:<id> -->`) per scribble (the
exact layout is documented in the module), `parseComposite` turns an edited text
back into bodies or lists every damaged marker with its line,
`planCompositeSave` decides three-way (the bodies as read, as edited, as on disk
now) what to write, and `restoreFile` puts a body back into its file with the
front matter, byte order mark, line endings and final line break kept.

**`import.ts`** is import: `planImport` takes the files and folders the writer
picked, as a tree of `ImportEntry`s with their text, and returns the scribbles
to create (ids, titles, file names unique in the target folder, text with the
title made explicit), what is skipped and why, and warnings (relative links,
wikilinks to titles no scribble has, lines that look like Scroll markers).
`describeImport` and `planDocument` turn a plan into the preview message and the
Show Plan document; `IMPORT_LIMITS` caps what the extension reads.

**`wordcount.ts`** counts words in markdown prose. Text with nothing that
markdown-it could read differently (no `<`, `&`, backtick, `[`, backslash, `|`,
`{`, `~~~`, indented line or numbered line) takes a fast path that only drops
the markers at the start of a line; a test compares it with the markdown-it path
(`countWordsParsed`) over generated documents. Otherwise markdown-it parses the
blocks, and the inline markup only of paragraphs that can hold some.
CriticMarkup is read with the rule from `critic.ts` and counts as the text reads
with its changes accepted. `ScrollWordCount` (in `composite.ts`) counts a Scroll
as the sum of its scribbles and counts again only those that changed.
**`words.ts`** adds them up over subtrees and sections, formats counts and
progress, and builds the accessible name a screenreader reads for an outline
item (`scribbleAccessibleLabel`: title, status, label, words, excluded).

**`wikilinks.ts`** reads wikilinks (`[[Title]]`, `[[Title|shown]]`) with their
lines and columns, through markdown-it with an inline rule of its own, so code,
HTML, front matter, embeds (`![[...]]`) and escaped brackets hold none.
`normalizeTitle` is the one way titles are compared (NFKC, lower case,
whitespace collapsed, curly quotes as straight ones); `TitleIndex` resolves a
target to one scribble, one in the Trash, several (ambiguous) or none.
`retargetEdits` gives the edits that point links at a new title.
**`inlineSource.ts`** is what wikilinks and CriticMarkup share: it walks
markdown-it's inline blocks and maps an offset of a block's inline text back to
a line and column of the file (past `> ` and list markers, a heading's `#`s and
a table cell's escaped pipes).

**`critic.ts`** reads [CriticMarkup](https://criticmarkup.com) the same way,
with an inline rule of its own: `findMarks` gives every insertion, deletion,
substitution, highlight and comment with the offsets of its parts, and every
opening that is no mark (not closed in its block, holding another mark, a
substitution without `~>`) for a warning. `parseNote` and `formatNote` are the
one place a comment's `@Name:` author is read and written. `actionResult` says
what a mark becomes when it is accepted, rejected or resolved; `applyMarks`
applies that to a text and tidies the space where a mark went, and `markChanges`
gives the same as small, separate replacements for an editor. `newMarkChange`
writes a new mark and checks, by reading the text again, that it is one.

**`git/`** is the git core. It never spawns a process: every command goes
through an injected runner (`GitRunner` in `runner.ts`), which the extension
implements with `execFile` (`src/extension/git/runner.ts`) and the unit tests
with a Node runner on temporary repositories (`testkit.ts`). `parse.ts` reads
git's output (`log` with NUL-separated fields and trailers,
`status --porcelain=v2 -z`, `cat-file --batch`) and builds commit messages.
`project.ts` (`GitProject`) is git for one Scribbler project: it finds the
repository around the project folder, checks the preconditions of every write,
and builds every commit with plumbing in a temporary index (`read-tree`,
`add -A -- .`, `write-tree`, `commit-tree`), then moves the branch with
`update-ref` and the old value, so a branch that moved meanwhile refuses the
change instead of losing a commit. The user's own index is only brought in line
for the project's paths, and files outside the project folder are never touched.
`init` and `setIdentity` write the name and email git needs, globally or for the
repository only, as the writer chooses. `history.ts` turns the commits into the
history the Save Points view shows.

**`metadata.ts`** and **`choices.ts`** are the metadata UI's logic: unknown
status and label ids, the cascade over a whole project (`MetaResolver`), phrases
that say where an inherited value comes from, and what the metadata pickers
offer.

## Commands, selection and context keys

A command run from a menu gets its target as an argument; the outline's keys
pass `outlineKey` and act on the visible selection. The outline's title bar has
commands of its own (`scribbler.outline.*`, hidden from the palette) that pass
`outlineToolbar`: the visible selection, else the active editor's scribble; a
view/title command would get no argument and follow the palette rule. All three
count as using the outline. Run from the palette without an argument,
`OutlineView.targets()` acts on the surface the writer used last: the outline (a
selection change, an outline key, a context menu) or a text editor on a project
file or a Scroll (a new active editor that is not the selected scribble, a
cursor moved by keyboard or mouse). In a Scroll the editor's scribble is the one
under the cursor (`segmentUnderCursor`); with the cursor above the first marker
there is none, and the palette acts on nothing rather than on the outline. The
outline's selection counts only while the outline is visible, so a command never
acts on a selection the writer cannot see; with only one of the two available,
that one counts. The `scribbler.selection.*` context keys follow the same rule:
they describe the visible selection, or nothing while the palette acts on the
editor's scribble. `scribbler.outlineSelection.*` always describe the visible
selection, for the outline's keybindings and context menu.

Context keys the extension sets, for `when` clauses in `package.json`:
`scribbler.ready` (activated), `scribbler.hasProject`, `scribbler.canUndo` (an
open project has a split, merge, import or review to undo; set by
`registerCanUndoContext`), `scribbler.activeEditorIsScribble`,
`scribbler.activeEditorInTrash`, `scribbler.scribbleFiles` (every scribble's
uri, for `resource in scribbler.scribbleFiles` in editor tab menus),
`scribbler.selection.*` (what the palette's outline target holds;
`scribbler.selection.any` when anything is selected),
`scribbler.outlineSelection.*` (what the visible outline selection holds),
`scribbler.git.state` and `scribbler.git.ready` (save points),
`scribbler.versionDiff` (an earlier version is open in a diff),
`scribbler.typewriter` (typewriter scrolling is on in every project of the
window). A palette clause counts the active editor only when nothing is selected
(`!scribbler.selection.any && scribbler.activeEditorIsScribble`), as `targets()`
does. The palette shows a command only where it can work; see
[agents/ux-conventions.md](agents/ux-conventions.md).

Messages go through `src/extension/notify.ts`: a `UserError` thrown by a command
becomes a message with buttons, and `saveAction` adds Save or Save All when
unsaved changes block an edit. Save points need a git identity first:
`src/extension/git/identity.ts` asks for the name and email and whether they are
for all projects or this one, then retries the command.

## Wikilinks in editors

`src/extension/links/` holds the wikilink features. `linkDocuments.ts` says
which documents they work in (a scribble's file or a Scroll, with its project)
and reads their links; `wikilinkProviders.ts` registers completion after `[[`,
the document links Cmd/Ctrl+click follows, and the hover. They resolve through
`Project.titleIndex` and check `scribbler.wikilinks.enabled` on every call.
`linkDiagnostics.ts` warns about unknown, ambiguous and trashed targets in open
documents (a moment after typing, and again on every project change, since a
title elsewhere decides) and offers the quick fixes: `createScribble` in
`scribbleCommands.ts` behind the hidden `scribbler.createLinkedScribble`, and
`scribbler.renameScribble` for each candidate.

`linkUpkeep.ts` (`LinkUpkeep`, `Services.links`) updates links after an
operation has committed, never inside `applyEdit`, whose disk rewrites refuse
files with unsaved changes. It handles title changes (wikilinks, with
`retitleEdits`) and file moves (relative links, with `relinkEdits` in
`src/core/links.ts`, every move of the operation known at once; callers get the
moves from `applyEditWithMoves`). It reads every scribble (its editor's text,
else the file), not only those the model says link there: a link another program
wrote, or one typed within the typing delay, is not in the model yet. It plans
line edits, the wikilinks against the titles as they were before, and applies
them as one `vscode.WorkspaceEdit`: unsaved editors keep their state, files that
were clean are saved. Just before applying, the files it read from disk are
opened as documents, and a file whose text is no longer what was read (typed
into, or changed on disk) gets its edits planned again on its text now; VS Code
refuses the edit if a document changes after that. A clean document whose file
was written outside VS Code (by a merge or a split) is waited for, two seconds
at most, until VS Code has reloaded it: saving it before that fails. Undo does
the same. Scribbles shown by an open Scroll with unsaved changes are left alone
and named in the report. The report carries an Undo that applies `inverseEdits`
only where the text is still what the update wrote. It never throws. The rename
and move paths call it: `renameScribbleTo` (also the Inspector's),
`TitleTracker.renameAfterSave`, the Scroll's save, Move to Trash and Restore,
drag and drop, Locate File, and merge. `update` returns a `LinkUpdate` whose
`undo` is the report's Undo (each runs once); merge hands it to its undo
snapshot (`UndoStore.refresh`), which takes the files it changed as the merge's
result and, after undoing the merge, calls `undo` for the files the snapshot did
not rewrite, at the place each moved back to. Before merging, text from a
scribble in another folder gets its relative links rebased onto the target's
folder (`rebaseFileText`, `relinkEdits` with no moves).

## CriticMarkup in editors

`src/extension/review/` holds the editor side of CriticMarkup
([review.md](review.md)). It works in the documents the wikilink features do
(`linkProject`: a scribble's file or a Scroll). `criticDecorations.ts` draws the
marks of visible editors, a moment after typing and again on every project
change, with one decoration type per look (insertion, deletion with a
strikethrough, highlight, comment, the dimmed mark characters) and colours of
its own (`contributes.colors`, `scribbler.critic.*`, defaulting to the diff
editor's and the find highlight's). Its `looks(uri)` is what the e2e tests read.

`src/extension/commands/reviewCommands.ts` holds the review commands. Add
Comment and the three Suggest commands write one mark at the active editor's
selection or cursor through `newMarkChange`, which refuses a mark that would not
be one, or would change the text around it, and apply it as a `WorkspaceEdit`,
so the editor's Undo takes it back; the selection is read again after the input
box closes. Accept Change, Reject Change and Resolve Comment act on the mark at
the cursor, or at the offset a code action passes (`reviewCodeActions.ts`, the
light bulb on a mark). Accept All Changes, Reject All Changes and Resolve All
Comments act on the editor's selection or whole text, through `markChanges` as
one `WorkspaceEdit`. From the outline (or the palette when the outline was used
last, see `OutlineView.targets()`) they act on the files of the selected
scribbles and sections instead: `reviewScribbles` reads and plans each file
inside one `applyEdit` transaction, refuses scribbles with unsaved changes (with
`saveAction`) or shown by a dirty Scroll, and records an `UndoStore` snapshot of
kind `review`, which the Undo button and **Undo Last Split, Merge, Import or
Review** take back. `reviewHooks.beforeApply` lets a test type between planning
and writing. In `package.json` the commands sit in the `scribbler.review`
submenu (**Review**) of the editor context menu, for scribbles and Scrolls, and
in `scribbler.reviewScribbles` of the outline's.

`reviewView.ts` is the Review view (`scribbler.review`). It reads only the
model: `ScribbleFile.marks` holds a `MarkSummary` per mark (kind, position,
excerpt, note, author), worked out with the words and links and, like them, from
unsaved text, so a change in marks fires `onDidChangeWords` and the view
redraws. It groups the scribbles that have marks in outline order, the Trash
left out, under a project level only when more than one project is open. A
group's context value is `reviewScribble` (or `reviewProject`) followed by
`changes` and `comments` for what it holds, so its menu offers only the commands
that apply; an item's is `reviewChange` or `reviewComment`. A click runs the
hidden `scribbler.openMark`, and the item commands get the view's element: the
review commands find its mark again in the document with `locateMark` (by
position, else by index and kind), apply it as a `WorkspaceEdit`, and save the
document when it had no unsaved changes before. The All commands on a group go
through `reviewScribbles`.

The warnings about marks that are not closed come from the same
`LinkDiagnostics` as the link warnings (`CRITIC_CODES`, `brokenMessage`), so
they follow the same rules: documents shown in a tab, not in the Trash, a moment
after typing.

## The Inspector webview

`src/extension/inspector/` holds the Inspector view. The extension computes an
`InspectorState` from the outline selection and the model and posts it to the
webview; the webview (`src/webview/`, bundled separately for the browser)
renders it and posts edits back. The messages are typed in
`src/core/inspectorProtocol.ts`. The extension trusts no message: it checks each
with `parseWebviewMessage` (`src/core/inspectorMessages.ts`), which allows only
known types, fields and targets, positive whole word targets, and the project's
own status and label ids, and opens only scribbles the project has. The **Linked
from** list comes from `Project.backlinks`. A refused message is logged to the
**Scribbler** output channel and changes nothing. The webview keeps no state of
its own: after every edit, and on every change to the model, the extension
pushes the state again.

## The writing environment

Everything that sets VS Code up for writing goes into the project's own files,
never into user settings. Settings go through
`src/extension/settings/folderSettings.ts`, which writes to the folder's
`.vscode/settings.json` (or, with the folder open on its own, the workspace
target that is the same file) and says whether window-scoped settings apply:
they don't in a multi-root window, where VS Code reads them only from the
`.code-workspace` file.

`src/extension/focus/` holds the Zen mode and typewriter scrolling toggles; what
Zen puts back on leaving is `src/core/zenExtras.ts`, and the top padding
typewriter scrolling takes over from the writing setup is
`src/core/typewriter.ts`. `src/extension/setup/writingSetup.ts` holds Set Up
Writing Environment, Change Font, Remove Writing Setup and the offer of a
project's missing font; the values come from `src/core/writingSetup.ts`, pure
data that also tells Remove which values the setup could have written. The
project files are pure text functions in `src/core/`: `editorConfig.ts`,
`prettierConfig.ts`, `spellingConfig.ts` (`cspell.json`),
`markdownlintConfig.ts` and `recommendations.ts` (`.vscode/extensions.json`, the
one settings file Scribbler writes itself, see `settingsWriteProblem`).
`src/core/fonts.ts` is the font catalogue, with pinned URLs and checksums;
`src/extension/fonts/fontInstaller.ts` downloads and installs a font in the
user's font folder, and tests replace its network and folders through
`fontHooks`.

## Data flow

A typical edit, such as dragging scribbles in the outline, goes like this: the
extension parses `scribbler.yaml` with `parseManifest`, applies a `tree.ts`
operation to `manifest.sections`, moves files for any `sectionChanges`, and
writes the result with `updateManifestDocument`. Titles and metadata come from
each file: `splitFrontMatter`, then `deriveTitle` and `readScribbleMeta`, then
`resolveMeta` with the ancestors' metadata for what the tree and inspector show.

Split and merge go through the same transaction (`applyEdit` in
`src/extension/project/transaction.ts`), which can also rewrite existing files:
new files, rewrites, moves and the manifest are written in that order and undone
on failure. Each split, merge or import records an `UndoSnapshot`
(`src/extension/project/undo.ts`): the manifest and rewritten files as they
were, and a hash of every file it touched, so that undo can check nothing
changed since before it puts the old versions back.

`ProjectManager.onDidChange` fires when a project changed and every view
redraws. Typing in a scribble counts its unsaved text a moment after the last
keystroke; when only the word count changed, `onDidChangeWords` fires instead,
and only the views that show counts update (the scribble's outline items with
their ancestors and section, the status bar, the Inspector). Node locations are
computed once per manifest version (`Project.locate`), and the metadata warnings
are rebuilt only for files whose status, label or key lines changed.

Each `ScribbleFile` also holds the normalised targets of its wikilinks, read
with its words (unsaved text included) from the text `refreshFiles` reads
anyway, at most eight files at a time. A change to links alone is a words-only
change. `Project.titleIndex` (titles to scribbles) and `Project.backlinks` are
computed from them on demand and dropped when titles or links change, so no file
is read again for them.

Export (`src/extension/export/exporter.ts`, commands in
`src/extension/commands/exportCommands.ts`) reads the manifest and the text of
every scribble in the sections the selection touches, unsaved editor text first,
in one `project.run`, so an outline edit can't land between the two. Exports
that write one file (by real path), as their Markdown output or through their
pandoc step (`-o`, `--log`, `--extract-media`, defaults files read), publish one
at a time, in the order they started (`queueFor`). Each hands its snapshot to
`compile` and writes the result with `writeTextAtomic`. Warnings go to the
**Scribbler** output channel, which `activate` creates once and passes to every
feature through `Services.log`. A preset's pandoc step (`src/core/pandoc.ts`
decides whether it runs, `src/extension/export/pandoc.ts` runs it) goes through
`execFile` without a shell, in the project folder, only in a trusted workspace.
Before it runs, `checkPandocWrites` (`src/extension/export/pandocPaths.ts`)
checks every file it writes: `pandocArgWrites` parses the arguments the way
pandoc's getopt does (abbreviated long options, bundled short ones),
`defaultsFileWrites` reads `-d` defaults files, and each path goes through the
preset output rules and `checkWrite` in `follow` mode. A step that `formatStep`
made (`builtInFormat`) writes to a temporary file that `renameOver` moves into
place. When the step wrote a `.docx`, `keepRecord` reads it back with `readDocx`
(`src/extension/export/docxRead.ts`, shared with Import Reviewed Word File) for
the record's `baseline`, the document's own words, then writes the record into
`.scribbler/exports` (`src/extension/export/exportRecords.ts`): the one place
Scribbler writes in a folder whose name starts with a dot, checked by
`assertRecordWritable` (`recordWriteProblem` in `src/core/writePolicy.ts`: a
JSON file right in that folder, no link on the way). A record that can't be
written is a line in the output channel, never a failed export. The record also
keeps the SHA-256 of the document as written (`written`): before the next export
to that file, `askReplace` in `exporter.ts` compares the file with it
(`documentState`) and asks when someone changed the document since.

The Exports view (`src/extension/export/exportsView.ts`, `scribbler.exports`)
lists what is on disk in `exports/`, whoever put it there: a file watcher,
debounced, reads the folder again. `ExportsView.show` reads it at once, so the
message after an export can select a file the watcher has not reported yet.
`src/extension/export/openers.ts` opens a file in its own program or in Word,
which `src/core/wordApp.ts` finds (the Applications folders or Spotlight on
macOS, App Paths in the registry on Windows) once per session, for the context
key `scribbler.word.available`; tests replace `openerHooks`, so they never start
a program.

Import Reviewed Word File (`src/extension/commands/wordReviewCommands.ts`) runs
pandoc through the same `runPandoc` (with `capture`, for the JSON on standard
output; refused in an untrusted workspace), scores the project's records with
`matchScore` for the quick pick (skipped when the command runs on an exported
file whose newest record matches best), then aligns (`alignReview`) and places
(`placeReview`) per scribble, read from disk after refusing unsaved scribbles.
It writes without asking, since a mark changes nothing until it is accepted, and
then shows the first scribble that got any in the Review view
(`ReviewView.show`). `reviewReport.ts` writes the report, a markdown preview of
a read-only `scribbler-word-review` document, which opens by itself when
something could not be placed. The write is one `applyEdit` transaction recorded
for Undo (kind `review`); inside it each file is read again, and one that
differs from what was planned stops the whole write.

The Scroll (`src/extension/composite/`) is a `FileSystemProvider` for the
`scribbler-scroll` scheme, so VS Code handles the view as a file: dirty state,
auto-save, hot exit and its conflict check on save. A view's uri holds the
project and the selected ids. `readFile` builds the text from the files on disk;
`stat` reports a new mtime only when that text changes, so a clean view reloads
after a change on disk and a dirty one gets VS Code's "file is newer" check,
while metadata changes leave it alone. The provider remembers the segments of
every text it served or saved, and takes as the base of the next save the newest
one, once the editor holds it without unsaved changes (an undo back to an older
text never makes that the base). That state is per view; it is dropped 30
seconds after no tab shows the view and VS Code no longer holds its document,
and changes on disk are passed on only to views still open, and only to the
views they concern: a change to `scribbler.yaml`, to the file of one of the
view's scribbles or to a folder holding one. `render` reads at most eight files
at a time (`mapLimited`). `writeFile` parses, plans and writes only the changed
scribbles in one `applyEdit` transaction inside `project.run`; every refusal is
a `UserError` with buttons, and VS Code keeps the editor dirty.
`compositeDecorations.ts` draws the markers (dimmed, with the title and metadata
after them) and provides their hover and folding. `compositeGuard.ts` parses a
view while you type (debounced) against the segments `writeFile` would use as
its base, turns the parse errors into diagnostics, and offers their `fix` as a
Restore marker quick fix. A view without a known base (unsaved text restored by
hot exit) is refused before parsing, with a way to copy its text out.
`segmentUnderCursor` in `compositeCommands.ts` maps a cursor to a scribble with
`segmentAt` (only the ids the view shows); Open Scribble at Cursor, the split
redirect in `splitCommands.ts`, and the outline follow in `openCommands.ts` use
it. The follow remembers, per view, the scribble and document version at the
last cursor move, so a cursor moved by an edit never moves the outline
selection.

Import (`src/extension/commands/importCommands.ts`) reads the picked files with
`readSources` (`src/extension/import/reader.ts`), which never follows links,
skips hidden folders and section folders of the project, refuses files with
unsaved changes and stops past `IMPORT_LIMITS`. Core plans the import for the
preview; the write plans it again on the fresh manifest inside `project.run` and
goes through one `applyEdit` transaction: new files for copies, or for moves the
original renamed through `WorkspaceEdit.renameFile` (its title added first),
then the manifest. A moved file that changed since it was read stops the import.
The import is recorded in the same `UndoStore` as split and merge.

Save points live in `src/extension/git/`. `GitFeature` keeps a `ProjectGit` per
project, refreshes its `GitState` (the history from `GitProject.history`, the
number of changed files, why autosave is paused) after saves, file changes,
window focus and settings changes, and runs no git at all when
`scribbler.git.enabled` is off or the workspace is untrusted (`gitGate` in
`src/core/git/history.ts`). Every write goes through `ProjectGit.write`, inside
`project.run`, so it serializes with outline edits and reloads the project after
a restore. The autosave timer is a `setInterval` per project. The Save Points
view (`savePointsView.ts`) and the status bar item (`gitStatusBar.ts`) redraw on
`GitFeature.onDidChange`; old versions are served read-only from git by a
`TextDocumentContentProvider` for the `scribbler-git` scheme (`versions.ts`),
which the diff and multi-file changes editors use. Push and pull
(`src/extension/commands/remoteCommands.ts`) run in the background with progress
in the status bar, never block activation, and turn git's errors into plain
messages; `GIT_TERMINAL_PROMPT=0` makes a missing credential an error instead of
a hanging prompt.

Connecting and copying live next to them: `connectCommands.ts` (Connect to a
Server, Connect to GitHub, through `GitProject.probe` and `GitProject.connect`)
and `cloneCommands.ts` (Open Project from Server, through `GitProject.clone`).
GitHub goes through a `GitHubClient` in `Services`
(`src/extension/git/github.ts`; `FakeGitHub` in tests): VS Code's `github`
authentication provider with the `repo` scope, and `fetch` for the REST calls.
The token reaches git only through the runner: the core marks a network command
with `signIn: 'github'` when the repository has `scribbler.signIn=github` and
its addresses are `https://github.com/`, and `signInEnv` (`src/core/git/env.ts`)
turns that into `GIT_CONFIG_*` variables, an `Authorization` header scoped to
github.com plus `core.hooksPath` pointed at an empty folder, for `push`,
`fetch`, `ls-remote` and `clone` only, with git 2.31 or newer. The token is
never in argv, a config file or the log.

## Walkthrough, packaging and release

The walkthrough is `contributes.walkthroughs` in `package.json`, with a markdown
page per step in `media/walkthrough/`; an e2e test checks that every command it
names exists. `npm run package` builds the VSIX from the allowlist in
`.vscodeignore`, and `npm run icon` renders `media/icon.png` from
`media/icon.svg`. CI packages on every push to main;
`.github/workflows/release.yml` releases a `v*.*.*` tag with the CHANGELOG
section that `scripts/changelog-section.mjs` extracts. Details in
[agents/release.md](agents/release.md).
