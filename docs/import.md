# Import markdown

Most writing does not start in Scribbler. You may have a folder of notes, a
draft split over a dozen files, or an Obsidian vault. Import turns those files
into scribbles in one step and leaves the originals alone.

![A folder of notes imported into Notes: its files nested as scribbles in the outline, and a notification with Undo](images/import.webp)

## Import a folder of notes

1. Run **Scribbler: Import Markdown…** from the Command Palette, or choose it
   from the `…` menu in the title bar of the Scribbler view. Pick the section to
   import into; Draft comes first.
2. Pick the files and folders to import. You can pick several at once. (On
   Windows and Linux, Scribbler first asks whether you want to pick files or
   folders: their dialogs cannot do both at once.)
3. Scribbler reads what you picked (a large folder shows its progress in a
   notification, where **Cancel** stops it) and asks for a last check: _Import
   23 files into Draft as 4 scribbles with 19 nested scribbles. 2 files will be
   skipped._ Click **Import** to go ahead, or **Show Plan** to see every
   scribble it will create, with its title and new file name, what it skips and
   why, and what you should check afterwards.
4. After **Show Plan**, the plan opens in an editor and a notification asks
   again: _Import 23 files into Draft?_ Read the plan, then click **Import** in
   the notification. Closing the notification cancels the import.

To import into a particular place, right-click a section or a scribble in the
outline and choose **Import Markdown Here…**. On a section, the new scribbles go
to its end; on a scribble, they become its last children.

Afterwards the outline selects the first new scribble, and a notification says
what happened: _Imported 21 scribbles into Draft._ Its **Undo** button takes the
whole import back. **Show Details** opens the plan in the **Scribbler** output
panel when files were skipped or something needs a look.

### Start a project from your notes

When the folder you opened has no Scribbler project yet, the Scribbler view
offers **Import Markdown Folder…**. Pick the folder with your notes: Scribbler
asks for the project's title, shows the same preview, then creates the project
and imports the folder's files and subfolders into Draft. Nothing is written
until you click **Import**. The project starts without the empty `Untitled`
scribble that **Create Project…** adds. It gets the same `.editorconfig` and,
when needed, `.prettierrc` (see [Wrap width](writing-setup.md#wrap-width)), but
Scribbler doesn't ask about the writing setup here: run **Scribbler: Set Up
Writing Environment…** afterwards if you want it.

## What becomes a scribble

- **Markdown files** (`.md` and `.markdown`) become scribbles. Other files, such
  as images and PDFs, are skipped and listed in the plan.
- **Folders** become scribbles too, with their contents as children. When a
  folder holds an `index.md`, `README.md` or `_index.md` (in that order of
  preference), that file is the folder's own text. Otherwise the folder's
  scribble only has a title. A folder without any markdown inside, at any depth,
  is skipped.
- **Hidden files and folders** (names that start with a dot, such as `.git`,
  `.obsidian` and `.DS_Store`) and `node_modules` are left out. The plan says
  how many. A hidden file or folder you pick yourself, such as `~/.notes`, is
  imported; what is hidden inside it is still left out.
- **Order** follows the names, with numbers in their natural order: `2-scene.md`
  comes before `10-scene.md`. Files and folders are sorted together. Numbering
  your files is the easiest way to get the order you want.
- Files that are not UTF-8 (older Windows files, for example) are skipped:
  Scribbler never rewrites text it cannot read without loss. Convert them to
  UTF-8 and import them again.
- Scribbler does not follow links (symlinks or aliases) to files or folders, and
  skips files larger than 10 MB. It stops with a message, before it imports
  anything, when what you picked holds more than 5,000 markdown files or 200 MB
  of them, more than 50,000 files and folders in all, or folders nested more
  than 32 levels deep. Pick a smaller folder.
- Files with unsaved changes in an editor stop the import: save them first. This
  holds when the editor opened the file under another path, through a link (a
  workspace folder opened as `~/novel` that links to `/Volumes/work/novel`).
- A file that changes after Scribbler read it, before you click **Import**,
  stops the import as well: Scribbler only imports the text the plan was made
  from. Import again to get the new text. The same goes for a file you edit but
  don't save while the plan is open: Scribbler checks for unsaved changes again
  when you click **Import**.
- When the plan itself changed by the time you click **Import** (a file name is
  taken now, or a section's folder now holds the files, so they can only be
  copied), Scribbler writes nothing and shows the new plan, to confirm again.
- **Other Scribbler projects** are not imported: a folder with its own
  `scribbler.yaml` is skipped and listed in the plan. Picking such a folder, or
  a folder inside another project within your project folder, stops the import
  with a message, so a move never takes another project's files.
- A name or title with line breaks, control characters or invisible direction
  marks shows each of them as `�` in the plan and in messages, and brackets show
  with a backslash (`\[draft\]`), so a name can't pass for a line of the plan or
  a link. In the plan, a markdown document, `\` and `<` get a backslash too. The
  files keep their text.

## How titles are chosen

In a project with the default `titleMode: heading`:

- A file that opens with a heading keeps it, and the heading is its title.
- A file without one takes the `title` in its front matter, if it has one, and
  otherwise a title from its file name. That title is written as a level 1
  heading at the top (below the front matter, which stays as it is). For the
  file name, Scribbler drops a number at the start of the name (`01-`, `01_`,
  `1. `, and `01 ` when it starts with a zero), turns dashes and underscores
  into spaces and capitalizes the first letter: `01-the-storm.md` becomes _The
  storm_. A date at the start stays whole (`2024-05-03-meeting.md` becomes
  _2024-05-03 meeting_), and so does a number that is part of the title
  (`1984 notes.md`, `100 days.md`).

In a project with `titleMode: frontmatter`, a `title` in the file's front matter
wins, then a heading that opens the file, then the file name. When the front
matter has no title yet, Scribbler adds a `title:` line at its end (or a new
front matter block at the top); the rest of the front matter stays exactly as
you wrote it, spacing and comments included. The heading stays in the text;
delete it if you do not want the title twice in an export. Other front matter
keys (tags, dates, aliases) stay as they are, in both modes.

Apart from that added title, the text stays exactly as it was, line endings and
byte order mark included.

The new file names follow the titles (_The storm_ becomes `the-storm.md`), with
`-2` added when a name is taken in the section's folder.

## Copy or move

Files from outside the project folder are **copied**. The originals are never
changed, renamed or deleted.

When everything you picked is inside the project folder, but outside its section
folders (you opened your notes folder and created the project in it), Scribbler
asks: **Move into the project (keeps git history)** or **Copy**. Moving renames
the files into the section's folder, so git sees a rename and keeps their
history, and open editors follow their file. The folders they came from stay,
even when they are empty: delete them yourself when you no longer need them.

Files that are already in a section folder are not imported again. When they are
not in the outline, they show under **Unlisted files** in their section, where
**Add to Project** adds them.

## Undo an import

The notification's **Undo** button, or **Scribbler: Undo Last Split, Merge,
Import or Review** in the Command Palette, takes the last import back: the files
it created are deleted, moved files go back where they were with their old text,
and the outline is as it was. Scribbler remembers one split, merge or import per
project, the last one. Undo refuses, and changes nothing, when one of the
imported files or the outline changed since: undo those changes first.

## What to check afterwards

- **Images and links.** A link or image with a relative path, such as
  `![Map](images/map.png)` or `[see](../other.md)`, points from the file's new
  place in the section folder, where the target usually is not. The plan lists
  every file with such links. Copy the images into the project and fix the
  paths, or use paths relative to the section folder.
- **Wikilinks** (`[[Other note]]`), as Obsidian and Foam write them, work in
  Scribbler as they are: they lead to the scribble with that title (see
  [Links](links.md)). The plan names the files with a wikilink to a title that
  no scribble has, neither one already in the project nor one the import brings
  in; past three such files, one line counts them and names the first few.
- **Long files.** A file that holds a whole draft can become one scribble per
  chapter or scene: right-click it and choose
  [Split by Headings…](split-and-merge.md#split-by-headings).
- **Scroll markers.** A file with a line that looks like a Scroll marker
  (`<!-- scribble...`) cannot be shown in the [Scroll](scroll.md) until that
  line is changed. The plan names those files and lines.
