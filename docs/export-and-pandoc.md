# Export

Export turns the outline, or part of it, into one markdown file that pandoc
turns into a Word document, a PDF or an e-book. The headings follow the outline:
a chapter inside a part becomes a level 2 heading, whatever level it has in its
own file.

![The Export… quick pick with three presets and the Exports view with the exported files, beside the first page of the Word document the Manuscript (Word) preset made](images/export.webp)

## Export something

1. Run **Scribbler: Export…** from the Command Palette, or click the export icon
   in the outline's title bar.
2. Choose what to export: a saved preset, the selection in the outline (**Export
   Selection…**), or one or more sections (**Export Sections…**). **Run Last
   Export Again** repeats the last export of this session.
3. Choose a format: **Markdown only**, **Word document**, **EPUB e-book** or
   **PDF**. All but the first need [pandoc](installation.md), and PDF also needs
   LaTeX.
4. Give the file a name. A preset has its own and skips these two steps.

The files go into the project's `exports` folder: the markdown, and the Word
document, e-book or PDF next to it. An export replaces the previous one of the
same name. Unsaved changes in your editors are included.

The message afterwards says how many scribbles and words went in. **Save as
Preset…** in it keeps the export, so that next time it is one click. **Show
Details** appears when something was left out or needs a look.

### The Exports view

The **Exports** view in the Scribbler sidebar lists the files in `exports`,
newest first. Click a markdown file to open it in VS Code, or any other file to
open it in its own program. Right-click a file for more:

- **Show Export in Folder**;
- **Open in Word**, for a Word document, when Word is installed (macOS and
  Windows);
- **Import Reviewed Word File…**, for a Word document, to bring an editor's
  changes [into your scribbles](review.md#reading-a-reviewed-word-file-back).

When a Word document was changed since you exported it, the next export to it
asks first. **Import Review First** brings the changes into your scribbles and
leaves the document alone, **Replace** overwrites it. Saving the document in
Word counts as a change, even if the text is the same.

On Windows, close a document in Word before you export to it again.

## What goes in

- **Order.** The export follows the outline. A selected scribble brings
  everything below it along.
- **Excluded scribbles** stay out, with everything below them. See
  [Metadata](metadata.md#exclude-notes-from-export).
- **The Trash** stays out, unless you select the Trash section itself.
- **Front matter** and the Scroll's markers are removed.
- **Links between scribbles** (`[[The Storm]]`) become working links in the
  document. A link to a scribble outside the export becomes plain text.
- **Images and relative links** are rewritten so they work from the `exports`
  folder.
- **Suggested changes and comments** are accepted, rejected, kept, or turned
  into [Word tracked changes](#word-tracked-changes). The export asks which, and
  can save your answer in the preset.

An export without any text writes nothing and leaves the previous file alone.

## Heading levels

A title gets the heading level of its depth in the outline. The headings inside
a scribble move along, so they stay below its title. Take this outline:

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

A scribble without a title gets a heading made from its file name. A preset can
start at another level, or leave out the titles of scenes: see below.

## Presets

A preset is a saved export. Make one with **Save as Preset…** after an export,
or with **New Export Preset…** in the Export list. Presets live in
`scribbler.yaml`, and **Scribbler: Edit Export Presets** opens it there. This
one has every option except pandoc:

```yaml
exports:
  - name: Manuscript # shown in the Export… list; unique
    select: [draft] # ids of sections and scribbles in this file
    output: exports/manuscript.md # in the exports folder
    headings:
      baseLevel: 1 # level of the highest titles (1 to 6)
      emit: { 3: false } # leave out the titles at depth 3
      sectionTitles: false # a heading for each selected section
    yamlHeader: true # true: always, false: never, unset: when there is metadata
    links: crossref # links between scribbles: crossref (the default) or text
    critic: accept # suggestions: accept, reject, keep or word; unset: ask
    metadata: # added to the project's metadata
      subtitle: Second draft
```

Only `name`, `select` and `output` are required.

### Author, language and other document properties

Put them under `metadata` in `scribbler.yaml`, and every export passes them to
pandoc. The title is the project's title, unless you set one here.

```yaml
metadata:
  author: Anna O'Brien
  lang: en-GB
```

The pandoc manual lists
[what you can set](https://pandoc.org/MANUAL.html#metadata-variables).

## Run pandoc after the export

A preset with a `pandoc` step turns the markdown into another format right away.
**Save as Preset…** writes it for you, and you can add any
[pandoc option](https://pandoc.org/MANUAL.html) to `args`, one per list item:

```yaml
exports:
  - name: Manuscript (Word)
    select: [draft]
    output: exports/manuscript.md
    pandoc:
      args: [-o, exports/manuscript.docx]
```

Paths are relative to the project folder, and the document has to go into
`exports`. Pandoc's messages are in the **Scribbler** output channel.

If Scribbler can't find pandoc, set `scribbler.pandoc.path` to the program, such
as `/opt/local/bin/pandoc` or `C:\Program Files\Pandoc\pandoc.exe`.

Some recipes for `args`:

**A Word document with your own styles.** Run
`pandoc -o styles/reference.docx --print-default-data-file reference.docx`,
change the styles of that document in Word, and refer to it:

```yaml
args: [-o, exports/novel.docx, --reference-doc=styles/reference.docx]
```

**A PDF in A5**, through LaTeX:

```yaml
args: [-o, exports/novel.pdf, --pdf-engine=xelatex, -V, geometry:a5paper]
```

**An e-book with a cover and a table of contents:**

```yaml
args: [-o, exports/novel.epub, --epub-cover-image=cover.jpg, --toc]
```

For a book, add `--top-level-division=chapter`: every level 1 heading then
starts a new chapter.

### Word tracked changes

Choose **Word tracked changes** when the export asks, or set `critic: word` in
the preset. [Suggested changes and comments](review.md) then become Word's own,
and your editor can accept, reject or answer them there.

They carry your name: the one in the `scribbler.review.author` setting, or else
the name on your save points. A comment that starts with `@Name:` carries that
name instead.

Put a change inside italics or around them, not across their edge, or Word shows
the asterisks.

### A record of each Word export

Scribbler keeps a record of each Word export in `.scribbler/exports`, so that it
can [read the document back](review.md#reading-a-reviewed-word-file-back) after
an editor worked in it. It keeps the ten newest for each document. Leave this
folder in place while a document is out for review.

### Trust

A pandoc step can run other programs, so treat a preset from someone else like
any program you download. Pandoc runs only in a
[workspace you trust](https://code.visualstudio.com/docs/editing/workspaces/workspace-trust).
In one you don't, an export only writes its markdown.

[Technical details](technical-details.md#export) has the exact rules for
headings, links and pandoc.
