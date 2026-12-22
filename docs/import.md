# Import markdown

You may have a folder of notes, a draft split over a dozen files, or an Obsidian
vault. Import turns those files into scribbles in one step.

![A folder of notes imported into Notes: its files nested as scribbles in the outline, and a notification with Undo](images/import.webp)

## Import a folder of notes

1. Run **Scribbler: Import Markdown…** and pick the section to import into. To
   import into a particular place, right-click a section or scribble in the
   outline and choose **Import Markdown Here…** instead.
2. Pick the files and folders.
3. Scribbler says how many scribbles it will make. **Show Plan** lists them,
   with what is skipped and what to check afterwards.
4. Click **Import**.

**Undo** in the message afterwards takes the whole import back. So does
**Scribbler: Undo Last Split, Merge, Import or Review**, until you change one of
the imported files or the outline.

### Start a project from your notes

In a folder without a project, the Outline in the Scribbler sidebar offers
**Import Markdown Folder…**. It asks for a title, makes the project and imports
the folder into Draft.

## What becomes a scribble

- **Markdown files** (`.md` and `.markdown`) become scribbles. Other files are
  skipped.
- **Folders** become scribbles with their contents as children. An `index.md`,
  `README.md` or `_index.md` in the folder becomes the folder's own text.
- **The order** follows the names, and `2-scene.md` comes before `10-scene.md`.
- **Hidden files**, such as `.git` and `.obsidian`, are left out. So are files
  that aren't UTF-8 and very large files.

## How titles are chosen

A file that opens with a heading keeps that as its title. Otherwise the title
comes from `title` in the front matter, or from the file name: `01-the-storm.md`
becomes _The storm_. Scribbler adds that title to the text as a heading, and
leaves the rest of the text and the front matter as they are.

## Copy or move

Files from outside the project folder are **copied**, and the originals are
never changed. For files already inside the project folder, Scribbler asks
whether to move or copy them. Moving keeps their git history.

## What to check afterwards

The plan names the files that need a look:

- **Images and relative links** may point to the wrong place, because the text
  now lives in the section's folder. Copy the images into the project and fix
  the paths.
- **Wikilinks** (`[[Other note]]`) work as they are when a scribble has that
  title. See [Links](links.md).
- **A long file** can become one scribble per chapter: see
  [Split by headings](split-and-merge.md#split-by-headings).
