# Export

Export turns the outline, or part of it, into one markdown file that pandoc
turns into a Word document, a PDF or an e-book. Scribbler writes the headings
for you: a chapter's title becomes a level 2 heading because it sits below a
part, whatever level it has in its own file.

![The Export… quick pick with three presets and the Exports view with the exported files, beside the first page of the Word document the Manuscript (Word) preset made](images/export.webp)

## Export something

Run **Scribbler: Export…** from the Command Palette, or click the export icon in
the outline's title bar. The list offers:

- **Run Last Export Again**, at the top once you exported something in this
  session.
- Every **preset** of the project, with its output file and what it selects. A
  preset is a saved export; see [Presets](#presets).
- **Export Selection…**, when scribbles or sections are selected in the outline.
  Right-click them and choose **Export Selection…** for the same.
- **Export Sections…**, to pick one or more sections. The Draft section is
  picked to start with.
- **New Export Preset…**, to save an export under a name before you run it. It
  asks for the name, the sections and the format, saves the preset in
  `scribbler.yaml` and runs it. The file is named after the preset.

Export Selection and Export Sections first ask for the format: **Markdown
only**, **Word document**, **EPUB e-book** or **PDF** (which needs a LaTeX
installation such as TeX Live). For any format but markdown, pandoc turns the
markdown into it right after the export, next to it: `exports/novel.md` gives
`exports/novel.docx`. Pandoc has to be installed for that.

Then they ask for a name, with the project's title filled in. Type it without a
folder: every export goes into the `exports` folder of the project, which
Scribbler makes when it is not there. When a file of that name is there already,
the box says that this export replaces it. When the export is done, a
notification says how many scribbles and words went in, with buttons to open the
file or show it in the Exports view.

**Save as Preset…** in that notification saves what you just did as a preset, so
that next time it is one click. The preset keeps the format you chose; after a
Markdown only export, it asks again whether pandoc should also make a format. A
format adds a [pandoc step](#run-pandoc-after-the-export) to the preset. When
you press the button, Scribbler checks the file as a run of the preset would,
and saves nothing if a link now leads the file somewhere an export may not go.

### The Exports view

The **Exports** view in the Scribbler sidebar lists the files in the `exports`
folder, newest first, with the time they were written. Click its title to expand
it. A click on a markdown file opens it in VS Code; a Word document, an e-book
or a PDF opens in the program your system uses for such files. Right-click a
file to show it in its folder. The export icon in the view's title bar starts a
new export.

When Microsoft Word is installed (on macOS or Windows), right-clicking a Word
document also offers **Open in Word**, which opens it in Word whatever program
your system uses for such files. The same is in the Explorer's context menu, and
on the first button of the message after an export to Word. Scribbler looks for
Word once, when it starts: after installing Word, reload the window. On Linux
there is no Word; **Open Export** opens the document in LibreOffice or whatever
you use.

When someone has reviewed a Word document, right-click it and choose **Import
Reviewed Word File…** to bring the changes and comments into your scribbles: see
[Reading a reviewed Word file back](review.md#reading-a-reviewed-word-file-back).

An export replaces the previous one of the same name. When a Word document was
changed since Scribbler exported it, because someone reviewed or edited it
there, the export asks first: **Import Review First** brings the review into
your scribbles and leaves the document as it is, **Replace** overwrites it, and
**Cancel** stops the export. Saving the document in Word counts as a change,
even when nothing in the text is different. Scribbler can't tell for documents
exported before version 1.0.0-beta.8, and replaces those without asking.

On Windows, Word keeps a document locked while it is open. Close it there before
you export to it again: the export otherwise says that it could not replace the
document, and leaves the previous one as it was.

The same actions are in the Command Palette: **Scribbler: Open Export**,
**Scribbler: Open in Word** and **Scribbler: Show Export in Folder** ask which
file. In a window connected to another computer (SSH, WSL) the files are on that
computer: VS Code opens them as well as it can, and the other two are not there.

### Presets from before version 1.0

Exports used to go to a `build` folder, or wherever a preset said. Such a preset
no longer runs as it is: the export says where it writes and offers **Use
exports/ for All Presets**. That changes `output`, and the `-o` of the pandoc
step, of every preset in `scribbler.yaml` (`build/novel.md` becomes
`exports/novel.md`), then runs the export. The files in `build` stay where they
are; delete them when you no longer need them. If Scribbler wrote your
`.gitignore`, the first export adds `exports/` to it.

Export uses the text as it is in your editors: unsaved changes go into the
export, without saving them. It reads the outline and the scribbles at one
moment, so an outline change while an export runs goes into the next export, not
half into this one. Two exports to the same file run one after the other, pandoc
step included: the one you started last is the one you get. That goes by the
markdown file: two presets with different markdown files whose pandoc steps
write one file through a hand-written `-o` are not kept apart.

The output file is generated: an export overwrites the previous one. A section
can't have `exports` as its folder: a new section called "Exports" gets
`exports-2`.

An export that would hold none of its scribbles writes nothing, and leaves the
previous output (and what pandoc made from it) as it was: when every scribble or
section a preset names is gone from the outline, when none of its scribbles'
files could be read, when everything it names is in the Trash, when every
scribble in it is excluded from export, or when it names only an empty section
or an empty Trash. The message says which, and when there is more than one cause
it counts each (one scribble gone from the outline and one in the Trash, say),
with **Edit Export Presets** for a preset and **Show Details** for the warnings.

## What goes in

- A selected section brings all its scribbles; a selected scribble brings itself
  and everything below it. The output follows the outline order, whatever order
  you selected things in, and a scene selected along with its chapter is in it
  once.
- Scribbles excluded from export (**Toggle Include in Export**, see
  [Metadata](metadata.md#exclude-notes-from-export)) are left out, with
  everything below them.
- A scribble whose file is missing is left out with a warning; the scribbles
  below it are not.
- A scribble in the Trash is left out, with everything below it and a warning
  that names its file, even when a preset names it: a scene you moved to the
  Trash after saving the preset stays out of the manuscript. Select the Trash
  section itself to export what is in it.
- Front matter that Scribbler cannot read never makes text disappear quietly:
  without a closing `---` line, the whole file is exported as text; prose
  between two `---` lines at the top (no `key: value` pairs) is exported with
  the lines as scene breaks (`* * *`); YAML with a mistake in it is left out.
  Each case gets a warning that names the file.
- Relative links and images are rewritten to work from the export's folder:
  `![Map](img/map.png)` in a scribble in `draft/` becomes
  `![Map](../draft/img/map.png)` in `exports/manuscript.md`. This covers inline
  links and images and reference definitions (`[map]: img/map.png`). Links with
  a scheme (`https:`, `mailto:`), anchors (`#part`), absolute paths and anything
  in code stay as written. A destination Scribbler cannot tell apart in the text
  (the same text in a code span, a link in a table) stays as written too, with a
  warning.
- [Wikilinks](links.md) become links to the title heading of the scribble they
  lead to: `[[The Storm]]` becomes `[The Storm](#the-storm)` and
  `[[The Storm|that night]]` becomes `[that night](#the-storm)`, and that title
  heading gets the id: `## The Storm {#the-storm}`. Pandoc turns these into
  working links in HTML, EPUB and PDF, and in Word documents. The id is made
  from the title (two scenes called "Scene" get `scene` and `scene-2`), and
  never one pandoc gives another heading of its own accord (with a heading "The
  Storm!" above it, the scene gets `the-storm-2`). A title heading that has an
  id already (`# The Storm {#storm}`) keeps it; one with other attributes gets
  the id among them (`# Appendix {.unnumbered #appendix}`). A link becomes plain
  text, its shown text or the title as typed, when its scribble is not in this
  export, is exported without its title heading, is in the Trash, or when no
  scribble or several have that title. The details say how many links became
  plain text and why. A wikilink in the text of a markdown link
  (`[see [[The Storm]]](notes.md)`) becomes plain text as well, since a link
  cannot hold another. Wikilinks in code stay as written. With `links: text` in
  a preset, every wikilink becomes plain text and no heading gets an id.
- [CriticMarkup](review.md) (suggested changes and comments) becomes what the
  preset's `critic` says: `accept` exports the text as if you had accepted every
  change, `reject` as if you had rejected every change, and both leave out the
  comments and keep highlighted text; `keep` exports the marks as written;
  `word` makes them tracked changes and comments in a Word document (see
  [Word tracked changes](#word-tracked-changes)). When a preset does not say and
  the exported text holds marks, the export asks, then offers to save your
  answer in the preset (**Save in the preset**) or to ask again next time
  (**Only this time**). For a Word document the question offers tracked changes,
  accepting or rejecting, not keeping the marks. Pressing Escape at either
  question cancels the export. An export without a preset asks too, and keeps
  the answer for **Run Last Export Again** and **Save as Preset…**. An export
  without marks never asks. When the exported text holds marks, the details say
  how many changes and comments it held and what became of them; they say
  nothing of marks when there are none. They also warn about marks that are not
  closed, which are exported as written. Wikilinks in a mark the export keeps
  stay links.
- Front matter and Scroll markers are removed. Other HTML comments stay (pandoc
  leaves them out of most formats).
- Each scribble is separated from the next by one blank line, and every heading
  gets a blank line above it, as pandoc needs.

Warnings, and the scribbles that were left out, go to the **Scribbler** output
channel; the notification then has a **Show Details** button.

## Heading levels

A scribble's title gets the heading level of its depth in the outline: depth 1
(a scribble directly in the selected section, or a selected scribble itself) is
level 1, its children level 2, and so on. The headings in a scribble's text move
along, so they stay below its title.

Take this outline, in a project whose titles come from headings:

```text
Draft
└─ Part One          part-one.md:   # Part One
   ├─ Arrival        arrival.md:    # Arrival     … ## The harbour
   │  └─ The Boat    the-boat.md:   # The Boat
   └─ The Storm      the-storm.md:  ### The Storm
```

Exporting the Draft section gives:

```markdown
# Part One

## Arrival

### The harbour

### The Boat

## The Storm
```

Arrival is at depth 2, so its title becomes level 2 and its own `## The harbour`
moves one level down with it, to level 3. The Storm was written as a level 3
heading, but it is at depth 2, so it becomes level 2.

The rules in full:

- The title of a scribble at depth _d_ gets level `baseLevel + d - 1`;
  `baseLevel` is 1 unless a preset says otherwise.
- When titles come from headings (`titleMode: heading`), the title heading is
  moved to that level, and every other heading in the file by the same number of
  levels. A file without a title heading gets one, made from its derived title
  (the file name), and its headings move as if the title had been level 1.
- When titles come from front matter (`titleMode: frontmatter`), a heading is
  made from the `title` in the front matter, and the headings in the text move
  down as if the title had been level 1.
- The export warns about a file that has headings but does not open with one
  (often a paragraph above the title heading), and about headings above the
  title's level, which cannot nest under it.
- Markdown has six heading levels. A heading that would go deeper stays at level
  6, and the export warns about it.
- Headings in block quotes and lists move along with the others; headings inside
  code blocks are left alone.
- With `emit: { 3: false }` in a preset, the titles at depth 3 are left out, for
  scenes without headings. Their text moves as if the title were there.
- With `sectionTitles: true`, a selected section's title is a heading at
  `baseLevel`, and everything below it moves down one level. A section that
  exports nothing gets no heading.

## The YAML header

When `scribbler.yaml` has `metadata`, the export starts with a pandoc YAML
metadata block:

```yaml
metadata:
  author: Anna O'Brien
  lang: en-GB
```

becomes

```markdown
---
title: "The Lighthouse: A Novel"
author: Anna O'Brien
lang: en-GB
---
```

`title` is the project title unless the metadata sets one. Pandoc uses these
values for the document's title page, language and properties; see
[pandoc's metadata variables](https://pandoc.org/MANUAL.html#metadata-variables).

## Presets

Presets live under `exports` in `scribbler.yaml`. **Scribbler: Edit Export
Presets** opens the file there. A preset with every option:

```yaml
exports:
  - name: Manuscript # shown in the Export… list; unique
    select: [draft] # section and scribble ids, each with its subtree
    output: exports/manuscript.md # relative to the project folder
    headings:
      baseLevel: 1 # level of the depth 1 titles (1 to 6)
      emit: { 3: false } # leave out the titles at depth 3
      sectionTitles: false # a heading for each selected section
    yamlHeader: true # true: always, false: never, unset: when there is metadata
    links: crossref # wikilinks: crossref (the default) or text
    critic: accept # CriticMarkup: accept, reject, keep or word; unset: ask
    metadata: # merged over the project's metadata, for this preset
      subtitle: Second draft
```

Only `name`, `select` and `output` are required. The ids in `select` are the
`id`s in the outline part of `scribbler.yaml`; a preset you made with **New
Export Preset…** or **Save as Preset…** has them filled in. The output must be a
markdown file (`.md` or `.markdown`) in the `exports` folder, or in a folder
inside it, and no folder on the way may start with a dot; see [Trust](#trust).

## Run pandoc after the export

A preset with a `pandoc` step runs [pandoc](https://pandoc.org) on the markdown
right after writing it:

```yaml
exports:
  - name: Manuscript (Word)
    select: [draft]
    output: exports/manuscript.md
    pandoc:
      args: [-o, exports/manuscript.docx]
```

Scribbler runs
`pandoc ./exports/manuscript.md --resource-path=exports:. -o exports/manuscript.docx`
in the project folder: the exported file first, then the `args` as written, each
list item one argument. No shell is involved, so spaces, quotes and `*` in an
argument reach pandoc as they are. A notification shows the progress; cancel it
to stop pandoc. The full command line and pandoc's messages go to the
**Scribbler** output channel. A step without `-o` makes pandoc write the
document to its standard output; the output channel then says only how many
bytes it wrote, so your text never ends up in the log.

Before pandoc runs, Scribbler checks every file and folder the arguments make it
write:

- the output: `-o` or `--output`, in every spelling pandoc accepts (`-o FILE`,
  `-oFILE`, bundled as in `-so FILE`, `--output FILE`, `--output=FILE`, and
  abbreviations such as `--out=FILE`);
- the log file of `--log` and the media folder of `--extract-media`;
- the `output-file`, `log-file` and `extract-media` of every defaults file (`-d`
  or `--defaults`), and of the defaults files those pull in. Scribbler reads
  them from the project folder the way pandoc does: `-d book` reads `book` when
  there is such a file, else `book.yaml`. A defaults file it can't read there
  (one that pandoc would find in its user data folder, say) stops the export.

The output has to go into `exports`, like the markdown, with any file type. The
log file and the media folder may go elsewhere in the project folder, but not
under a folder whose name starts with a dot, not over a scribble or
`scribbler.yaml`, and not into a section folder. The same holds for where the
path leads once links are resolved, the file itself included: pandoc writes
through a link there. Scribbler refuses the export before writing anything
otherwise.

A pandoc step made by **Save as Preset…** (only `-o` and the file next to the
markdown) writes to a temporary file in the same folder first. Scribbler moves
it into place when pandoc succeeds, so a failed or cancelled run leaves the
previous document as it was.

Pandoc looks for images relative to its working directory, so Scribbler adds
`--resource-path=exports:.` (the export's folder, then the project folder; `;`
instead of `:` on Windows) to the arguments; set `--resource-path` in `args` to
choose your own.

When pandoc is not on your `PATH`, or you want another one, set
`scribbler.pandoc.path` to the executable, for example `/opt/local/bin/pandoc`.
On Windows, point it at `pandoc.exe` itself (for example
`C:\Program Files\Pandoc\pandoc.exe`), not at a `.cmd` or `.bat` file that
starts pandoc: Scribbler runs pandoc without the command prompt, so its
arguments are never read a second time, and refuses such a file with a message.

Paths in the arguments are relative to the project folder, like `output`. Some
recipes for the `pandoc` key of a preset:

A Word document styled after a reference document of your own (make one with
`pandoc -o styles/reference.docx --print-default-data-file reference.docx` and
change its styles in Word):

```yaml
pandoc:
  args: [-o, exports/novel.docx, --reference-doc=styles/reference.docx]
```

A PDF, through LaTeX (needs a TeX distribution such as TeX Live):

```yaml
pandoc:
  args: [-o, exports/novel.pdf, --pdf-engine=xelatex, -V, geometry:a5paper]
```

An EPUB with a cover and a table of contents:

```yaml
pandoc:
  args: [-o, exports/novel.epub, --epub-cover-image=cover.jpg, --toc]
```

For a book, add `--top-level-division=chapter`: pandoc then starts a new chapter
at every level 1 heading, in Word, PDF and EPUB alike.

### Word tracked changes

With `critic: word`, a preset that makes a Word document turns
[CriticMarkup](review.md) into Word's own tracked changes and comments: open the
document in Word and accept, reject or answer them in the review pane, as with
changes made in Word.

```yaml
exports:
  - name: Manuscript for the editor
    select: [draft]
    output: exports/manuscript.md
    critic: word
    pandoc:
      args: [-o, exports/manuscript.docx]
```

An insertion, a deletion and both sides of a substitution become tracked
changes, a comment becomes a Word comment on the highlighted text (or at its
place, without a highlight). A highlight without a comment keeps only its text.
Each change and comment is dated with the time of the export and carries an
author: a comment's own `@Name` (`{>>@Ed: Cut this?<<}`), else the
`scribbler.review.author` setting, else the name git writes on your save points
(`user.name`), else `Unknown`, since Word needs an author on every change and
comment. In the markdown, pandoc reads them from spans such as
`[new]{.insertion author="Anna" date="2026-12-08T21:30:00Z"}`. A space at the
start or end of a change is written there as `&#32;`, so that pandoc versions
that trim spaces at the edges of a span (such as 3.7) keep it.

Pandoc reads the text of a change and the note of a comment as markdown: a
comment `{>>Use *this* word<<}` shows _this_ in italics in Word. Emphasis can't
run across the edge of a change, though. In `*dark {++and* cold++}` the
asterisks open on one side of the edge and close on the other, so Word shows
them as literal asterisks. Keep a change inside the emphasis
(`*dark {++and++}* cold`) or around all of it (`{++*dark and*++}`).

`critic: word` needs a pandoc step that writes a `.docx` file: a preset without
one is an error in `scribbler.yaml`. The export question offers **Word tracked
changes** for any export that makes a Word document, with or without a preset,
and leaves out **Keep the marks**, which would show them as `{++…++}` in Word.
Write `critic: keep` in the preset yourself when a pandoc filter reads them. In
a workspace you have not trusted the pandoc step does not run, and the markdown
keeps the spans.

### A record of each Word export

Every export whose pandoc step writes a Word document (`.docx`) also keeps a
record of what it exported, so that a copy an editor reviewed in Word can be
[read back into the scribbles](review.md#reading-a-reviewed-word-file-back).
This works whatever the preset's `critic` says: the usual case is a clean copy
for an editor. Word keeps none of the markers Scribbler could hide in the
document, so the record is how Scribbler finds out later which text came from
which scribble.

The record is a JSON file in the `.scribbler/exports` folder of the project,
named after the time of the export and the document, such as
`.scribbler/exports/2026-12-09T14-03-22Z-manuscript.json`. It holds the markdown
handed to pandoc and, for each scribble in it, its file, title and text as they
were. Right after pandoc writes the document, Scribbler reads it back with
pandoc and keeps its words too: what pandoc renders, such as citations with
`--citeproc`, section numbers or captions, is then in the record as the editor
will see it. It also keeps a fingerprint of the document (its SHA-256), to
notice when someone changed it before the next export replaces it. When reading
it back fails, the export still succeeds and the record says why. Each reviewed
copy read back against the record adds a fingerprint of the file (its SHA-256),
so the same file coming back is noticed. Scribbler keeps the ten newest records
of each Word document and deletes older ones when it writes a new one. An export
without a Word document, or whose pandoc step does not run, keeps no record.
When a record can't be written (a full disk, a file in the way), the export
still succeeds and the output channel says so; that document can't be read back
then.

The folder is outside the section folders, so its files never show up as
unlisted scribbles. Save points include it: a review can take weeks, and the
record has to travel with the project. Delete the folder whenever you like; you
lose only the ability to read back the documents exported before.

**Import Reviewed Word File…** reads a reviewed document back against one of
these records and adds the editor's tracked changes, comments and untracked
edits to the scribbles as CriticMarkup. See
[Reading a reviewed Word file back](review.md#reading-a-reviewed-word-file-back).

### Trust

A preset can run pandoc with any arguments, and pandoc filters (`--filter`,
`--lua-filter`), a PDF engine and its options (`--pdf-engine-opt`) run code that
can write anywhere. Scribbler checks the outputs listed above, but it can't
confine what a filter or another program does: a pandoc step is a build step you
trust. Running the export preset of a project you got from someone else is like
running its build script. Scribbler therefore runs pandoc steps only from
presets in the project's own `scribbler.yaml`, and only in a workspace you trust
(VS Code's
[Workspace Trust](https://code.visualstudio.com/docs/editing/workspaces/workspace-trust)).
What a preset can do without trust is limited to writing its markdown file, and
only where an export belongs: a `.md` or `.markdown` file in the `exports`
folder, not in a folder or file whose name starts with a dot. The same rules
hold for where the path leads once links are resolved: an `exports` folder that
links out of the project, or to `draft`, does not carry the export there. A link
at the output file itself is replaced by the export, not followed. Scribbler
checks this for every preset, trusted or not. In restricted mode the export
writes that file, says that the pandoc step did not run, and offers to manage
workspace trust; `scribbler.pandoc.path` from the workspace's settings is
ignored there too.
