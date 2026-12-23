# Technical details

How Scribbler works inside, and why some things work the way they do. You don't
need any of this to write with it: the other pages cover that.

If you want to read or change the code, [architecture.md](architecture.md)
describes it module by module.

Scribbler is a VS Code extension in TypeScript, in two layers. The core reads
and changes text: the outline, splitting, links, export, the Word round trip. It
knows nothing of VS Code, so it can be tested without starting it. The layer
around it connects that core to VS Code's views, commands and files, and is
tested in a real VS Code on Linux and Windows.

## Plain files

Every scribble is one `.md` file. `scribbler.yaml` holds the order and the
nesting. The alternatives were numbered file names, or one big file. With a
separate list, reordering forty scenes changes one small file and renames
nothing, which also keeps a git history readable.

**Folders are flat.** A section is one folder; nesting exists only in
`scribbler.yaml`. Dragging a scene to another chapter therefore never moves its
file. Only a move to another section does.

**Every scribble has a fixed id**, such as `k3f9`. File names follow titles, so
they change. The Scroll, export presets, save points and the Word import find a
scribble by its id instead, and renaming one never breaks them.

**File names follow titles, unless you chose them.** A file is renamed on save
only while its name still matches its old title, so `01-opening.md` stays. Saves
that VS Code makes at a pause in typing don't rename, or you would get
`the-s.md`, `the-sto.md` and so on. Names that Windows reserves for devices
(`con`, `aux`, `nul` and others) get `-1`, on every system, so a project made on
a Mac opens on Windows too.

**Renaming a section changes its title, not its folder.** A cosmetic change
shouldn't move every file in it.

**Your formatting in `scribbler.yaml` stays.** Scribbler changes only the values
that changed and writes the rest back as it was, comments, key order and unknown
keys included. Front matter is treated the same way.

## Never losing text

When Scribbler can't be sure, it refuses and says why. A refusal costs a minute;
a wrong guess can cost a paragraph, and you might not notice for weeks.

**All or nothing.** Split, merge, import, a save in the Scroll and accepting
changes in several scribbles each touch several files. They run as one
transaction: new files first, then rewrites, then moves, then `scribbler.yaml`,
with deletions last. If a step fails, the earlier ones are undone. If that fails
too, for example because another program changed a file meanwhile, Scribbler
leaves the new files in place and names every file to check.

**An Undo of its own.** VS Code's Undo works inside one editor, and these
operations change several files. Scribbler keeps the old versions of the last
one, and a fingerprint of each file it touched. Undo first checks that nothing
changed since, so it never throws away newer work. The links a merge changed in
other scribbles go back one by one, after the files: a link that changed since
stays, and the rest of those scribbles doesn't block the Undo.

**UTF-8 only.** Rewriting a file in another encoding would garble its special
characters, and guessing the encoding goes wrong now and then. Scribbler reads
such a file but doesn't rewrite it. An export does include it, with a warning,
since the export is a new file and the original isn't at risk. Characters that
could not be read show as `�` there.

**A copy before deleting.** With save points on, a permanent delete first puts
the project in the history as `Before deleting '<title>'`. It is a kind of entry
of its own, not a save point: a save point would count for Go Back and stand
between the ones you made yourself. If git refuses the copy, nothing is deleted.

**Import has limits.** It skips files over 10 MB and stops at 5,000 markdown
files, 200 MB of them, 50,000 files and folders, or 32 levels of nesting, so
picking your home folder by accident doesn't hang VS Code. It follows no links
(symlinks), which can lead outside what you picked, and skips folders that are a
Scribbler project themselves, so a move never empties another project.

## The outline

**A heading's attribute block is no part of its title.** `# Appendix {-}` asks
pandoc for an unnumbered heading, and the title is `Appendix`. A new title
written into the heading (a rename) keeps the block; one that brings its own
block replaces it. A link written while titles still held the block,
`[[Appendix {-}]]`, still leads to the scribble, and its export shows
`Appendix`.

**A drop means "before this one".** VS Code's tree views show no insertion line
and don't tell an extension whether you held a modifier key. A drop can mean
only one thing, and "before" is the one that lets you reach every position.
Indenting with the keyboard covers the rest.

**Tab doesn't indent.** In a tree view, Tab moves the focus out. Taking it over
would trap anyone who works with the keyboard alone.

**Commands act where you worked last.** The outline can show one scribble while
you type in another. A command from the Command Palette goes to the outline's
selection if you last used the outline, and to the editor's scribble if you last
used that. In a Scroll, that is the scribble the cursor is in. A hidden outline
never counts, so you can't delete something you don't see. The outline's own
keys, buttons and menus always act on the outline.

## The Scroll

The Scroll is a virtual file: VS Code thinks it opens and saves one document,
while Scribbler builds it from the scribbles and takes it apart again. That way
saving, auto-save, search and your markdown extensions work as in any file.

The scribbles are separated by marker lines, `<!-- scribble:k3f9 -->`. They are
HTML comments because a preview hides those, and because a heading or a
horizontal line could also be part of your text.

On save, Scribbler compares three versions of each scribble: as the Scroll read
it, as you edited it, and as it is on disk now.

| You changed it | It changed on disk | What happens                         |
| -------------- | ------------------ | ------------------------------------ |
| no             | yes or no          | the file is not written              |
| yes            | no                 | your text is written                 |
| yes            | yes                | refused, unless both texts are equal |

A damaged marker, or one out of order, refuses the whole save: Scribbler would
have to guess which file the text belongs to. The remains of a marker count
anywhere on a line, or they would end up in your file and your export. The quick
fix that restores a marker never removes text. Moving a marker between its
neighbours is allowed, since cutting and pasting over the boundary gives the
same result, but a message reports it.

After a restart, VS Code restores unsaved text in a Scroll, but Scribbler no
longer knows which version of the files you made those changes on. It refuses
that save and offers to copy the text to a new editor.

## Links

Wikilinks go by title because a title is what you type and what Obsidian and
Foam use. The price is that links have to follow a rename. Scribbler rewrites
them at once and offers Undo, rather than asking each time.

- **Matching** ignores case, extra spaces, and the difference between curly and
  straight quotes. Other punctuation counts.
- **Two scribbles with one title** make a link ambiguous, and it then leads to
  neither. A scribble outside the Trash wins from those in it.
- **What is not a link**: text in code, TeX math (`$…$`, `$$…$$`), HTML and
  front matter, `![[…]]` (an embed in Obsidian), `\[[…]]`, `[[…]](file.md)` and
  `[[…]][label]` when `label` is defined.
- **Relative markdown links** are rewritten when a file moves, in the file and
  in the scribbles that point to it. A link that can't be located with certainty
  in the source, such as one in a table cell or split over two lines, stays as
  written and is reported.
- **Order**: the links are updated after the rename or move, as a separate step.
  If that can't reach a file, the rename still stands.
- **Outside changes don't rewrite links.** A title that git or another program
  changed arrives with its own version of the links.

`scribbler.wikilinks.enabled` turns off the help in the editor. Renames and
exports still handle links, because the links are still in your text.

## Suggested changes

CriticMarkup is plain text. It survives git, a sync folder and an email, and any
editor can show it. A mark counts only where markdown reads running text, and
ends within its paragraph, heading, list item or table cell. An opening without
a closing is ordinary text, with a warning.

**A title ignores suggestions.** It is read as if every change in the heading
were rejected. Otherwise proposing a new title would already rename the file and
rewrite links across the project. Accepting it does that.

**Accept All leaves comments alone.** After taking an editor's changes, you
usually still want to read their questions.

**Word counts read marks as accepted.** Comments and deleted text don't count,
inserted text does. Front matter, HTML comments, link addresses and markdown
syntax don't count either; link text, image descriptions and code do. Chinese,
Japanese and Thai are split into words with the system's dictionary, since those
scripts put no spaces between them.

## Export

Export joins the text of the scribbles in outline order and recalculates every
heading. A title at depth _d_ gets level `baseLevel + d - 1`, and the other
headings in that file move by as many levels as the title did. A file without a
title heading gets one, from its front matter or file name. Markdown has six
levels, so anything deeper becomes level 6, with a warning. Headings in code
blocks are left alone.

**An excluded chapter takes its scenes along**, even scenes marked
`include: true`. The nearest value wins everywhere else; here that would put a
scene in the manuscript without its chapter.

**An empty export writes nothing.** A preset whose scribbles have all been
deleted would otherwise replace a good manuscript with an empty one.

**Wikilinks become links to headings.** The heading gets an id made from the
title, such as `{#the-storm}`. Only headings that a link points to get one, and
ids that pandoc would give to other headings are avoided. A heading with an id
of its own keeps it. A link to something outside the export becomes plain text.

**Footnotes get unique names.** Pandoc knows one list of notes per document, and
of two notes with the same name it keeps one. When a second scribble has a
`[^1]` too, its note becomes `[^1-2]` in the export. Your scribbles keep the
names you gave. Merging does the same, in the merged text. A reference without a
note in its own scribble takes the nearest one after it, because a split leaves
the notes at the end of a file behind in the next scribble.

**Every export goes to `exports`.** Scribbler refuses another folder, a folder
starting with a dot, and a path that a link (symlink) carries elsewhere. A
preset is part of a project you may have received from someone, and a preset
that could write anywhere could replace your text or change how git behaves.

### Pandoc

Pandoc is started directly, not through a command prompt: the exported file,
then `--resource-path` so it finds your images, then the `args` of the preset,
each as one argument. Spaces, quotes and `*` arrive as you wrote them. This is
also why Scribbler refuses a `.cmd` or `.bat` file as pandoc on Windows: those
run in the command prompt, which reads the arguments a second time.

Unless `scribbler.pandoc.path` names a folder, Scribbler looks for pandoc in the
folders on your `PATH`, as it does for git, and starts it by its full path.
Windows would otherwise look in the project folder first, so a `pandoc.exe`
inside a project would run on export. When the `PATH` has pandoc only as a
`.cmd` or `.bat` (as some package managers install it), the message asks for
`pandoc.exe`.

Before pandoc runs, Scribbler works out which files it will write, from `-o`,
`--log`, `--extract-media` and any defaults file. The document has to go into
`exports`. The log and the media folder may go elsewhere in the project, but not
over a scribble, into a section or into a hidden folder. Pandoc writes through a
link it meets, so a link already inside the media folder stops the export too. A
step Scribbler made itself writes to a temporary file first, so a failed run
leaves the previous document in place.

## The Word round trip

An editor gets a Word document and sends it back with changes. Scribbler has to
find out which scribble each change belongs to. Pandoc doesn't pass on hidden
marks in a Word document, such as bookmarks or custom properties, so there is
nothing to hide an id in. Instead, Scribbler keeps a record of each export and
compares.

**The record** is a JSON file in `.scribbler/exports`. It holds the exported
markdown, the text and place of each scribble, and the words of the document as
pandoc reads them right after the export. That last part matters: pandoc adds
citations, captions and section numbers that no scribble holds. Without it, they
would look like changes by the editor. The ten newest records of each document
are kept. They are in your save points, since a review can take weeks and may
come back on another computer. Restoring an old save point leaves them alone: a
document you sent stays sent.

**Reading it back** takes three comparisons, word by word:

1. The returned document, with its tracked changes undone, against the words of
   the original. Differences are edits made with tracking off.
2. The original's words against the exported markdown, to find the scribble and
   the place in it.
3. The exported text against the scribble as it is now, since you may have kept
   writing.

Of all records, Scribbler makes a quick estimate of the match, and compares only
the best two in full. A complete comparison of a long manuscript takes seconds.

**Everything comes back as a mark.** Nothing is applied for you, and you review
an editor's changes the same way as your own. Scribbler writes the marks without
asking first, because a mark changes nothing until you accept it.

**Typed text stays text.** Pandoc gives the words the editor typed as plain
text, so Scribbler escapes what markdown would act on once the mark is accepted
(`escapeTyped` in `src/core/critic.ts`): a backslash, a backtick,
`* [ ] < $ ^ ~`, `_` at the edge of a word, `@` at the start of one, `&` before
an entity, and where the text starts a line also `#`, `-` and `+` before a
space, `1.`, `>`, `|`, `:` and a line of `-` or `=`. Ordinary prose gets no
backslashes. A second import of the same document finds the escaped marks it
wrote.

**Not everything can be placed.** A change is listed in the report, with its
text, when the words around it are gone from your scribble, when it would cut
through a link, a citation, code or another mark, when a paragraph was split or
joined, or when it is about text that pandoc made. Accepting a change to a
rendered citation, for example, would replace the citation key with its output.

**Code blocks are compared whole.** A mark can't go into code, and pandoc reads
a code block as text only. So Scribbler compares each code block of the document
with the same block as the export wrote it, which the record keeps next to the
words, and lists the lines that changed. Records written before version 1.1.0
have no copy of the code blocks: there, changes in code are not found. Of a
tracked change inside a code block pandoc keeps neither the deleted nor the
inserted text, and a comment there is gone. Scribbler counts them from the Word
file's own XML (`src/core/docxCode.ts`): the paragraphs in pandoc's code style,
`Source Code` or a style based on it, in the text and the notes.

As a last check, Scribbler rejects all the new marks in a copy. If that doesn't
give back the scribble byte for byte, it places nothing in that scribble.

**The export asks before replacing an edited document.** The record holds a
fingerprint (SHA-256) of the document as Scribbler wrote it. A different
fingerprint at the next export means someone saved the document since.

**Tracked changes in an export** are pandoc spans such as
`[new]{.insertion author="Anna"}`, which pandoc turns into Word's own. Word
needs an author on each, so a change without one gets `Unknown`. A space at the
edge is written as `&#32;`, because some pandoc versions trim it. Keeping the
raw marks isn't offered for Word, where nobody wants to read `{++…++}`; a preset
with `critic: keep` still does it, for a pandoc filter that reads them.

## Save points and git

A save point is a git commit, made by the git on your computer. Scribbler uses
the git program instead of the git support in VS Code, which can't replace
autosaves.

**Autosaves are temporary.** They protect you between save points, and the next
save point replaces them, so your history reads as the steps you named. Only
autosaves that Scribbler made, that were never sent, and that touch nothing
outside the project are replaced.

**Sent history never changes.** Scribbler doesn't force a push and doesn't
rewrite what went to a server. Going back or restoring adds a new commit with
the old text, after keeping the current text in an autosave. It also never
merges two histories: getting changes works only when this computer has nothing
the server lacks.

**It stays in the project folder.** A project can live inside a larger
repository, such as a website's. Commits, restores and incoming changes are then
limited to the project folder, and changes you staged for other files stay
staged. Scribbler asks before using such a repository, because running git there
also runs its hooks. It finds earlier save points by the folder's path, so it
can't follow a project that moved inside the repository.

**Ignored files stop a restore.** Git replaces an ignored file without asking,
and its text is in no save point. Scribbler stops and names the file instead.

### For git users

Commits carry a trailer with the project's path: `Scribbler-Save-Point`,
`Scribbler-Autosave` or `Scribbler-Before-Delete`. They are built in a temporary
index (`read-tree`, `add -A`, `write-tree`, `commit-tree`) in a
`scribbler-index-*` folder in the system's temp folder. When one can't be
removed (Windows can keep a file in it locked for a moment), the next session
removes it once it is a day old. The branch moves with `update-ref` and its
expected old value. A branch that moved meanwhile refuses the write, and your
own index is reset only for the project's paths. Scribbler refuses to write
during a merge, rebase or cherry-pick, and on a detached HEAD.

| In Scribbler              | In git                                                                                         |
| ------------------------- | ---------------------------------------------------------------------------------------------- |
| Turn On Save Points       | `git init`, a `.gitignore`, the first commit                                                   |
| Autosave                  | a commit of the project folder, when it changed                                                |
| Create Save Point…        | a commit that replaces the unpushed autosaves right below it                                   |
| Restore Project, Go Back  | an autosave, then a commit with the old project tree                                           |
| Delete Permanently        | a commit of the project folder before the delete, which no save point replaces                 |
| Show Earlier Versions…    | `git show <commit>:<file>`, the file found by its id in that commit's `scribbler.yaml`         |
| Connect to a Server…      | `git ls-remote` must list nothing, then `git remote add origin` and `git push --set-upstream`  |
| Connect to GitHub…        | a private repository through the GitHub API, then the same push                                |
| Open Project from Server… | `git clone --template= --no-checkout`, then a checkout, so no template hook runs               |
| Send Save Points          | `git push <remote> <save point>:<branch>`: the newest save point, never the autosaves after it |
| Get Latest Changes        | `git fetch`, then `git merge --ff-only`, when nothing outside the project would change         |

A commit you make yourself shows as "changed outside Scribbler", and is never
replaced.

## The writing environment

**Only project settings.** Typeface, theme and the rest go into the project's
own `.vscode/settings.json`, never your user settings, so other folders keep
looking like a code editor. **Remove Writing Setup** deletes each setting that
still has a value the setup could have written. It needs no list of what it
wrote, so it works on any computer, and keeps what you changed.

**Wrap width** goes to `.editorconfig`, which Prettier and many editors read.
Prettier rewraps prose only with `proseWrap: always`, which `.editorconfig`
can't express. Scribbler therefore adds a `.prettierrc` with that one option,
unless you have a Prettier config already.

**Typewriter scrolling** is an existing VS Code setting pushed to its limit:
`editor.cursorSurroundingLines` at 999 keeps the line you type on in the middle.
A top padding of 400 pixels makes that work from the first line. The number is
fixed because an extension can't ask how tall the editor is. It takes the place
of a top padding of your own.

**Zen mode** has one command in VS Code, which toggles it, and extensions can't
see whether it is on. Scribbler first leaves Zen, then toggles, so the result is
always what you asked for. It can't notice when you enter or leave Zen another
way, and the scrollbar and other details it hides then stay as they were.

**Fonts** have to be installed, since VS Code's editor draws only with fonts on
your system. They come from a fixed version in each font's own repository and
are checked against a checksum (SHA-256) built into Scribbler.

## Trust and security

Scribbler makes a network connection only when you ask for one: downloading a
font, installing extensions, or sending and getting save points, which includes
doing so automatically once you connected a project.

**Untrusted projects.** A repository can name programs in its git settings, and
a pandoc step can run filters and other programs. Opening someone else's folder
shouldn't run those. In a workspace you haven't trusted, save points are off,
pandoc doesn't run, and an export can only write its markdown file in `exports`.
Scribbler checks where pandoc itself writes, but can't confine a filter, so
treat a preset with a pandoc step like any program you run.

**Writing stays inside the project.** Scribbler refuses section folders that
start with a dot or lead outside the project through a link (symlink). Names and
text from files are cleaned before they appear in messages, so a file name can't
pose as a link or a button.

**Signing in to GitHub** uses the account in VS Code. Scribbler stores no
password or token. For each push, fetch or clone it passes the token to git in
an environment variable that applies only to `https://github.com/`, so it is
never on the command line, in an address, in a config file or in a log. Hooks
are switched off for those commands, since a hook could read it. This needs git
2.31 or newer, and applies only to repositories you connected with **Connect to
GitHub…** or opened with **From GitHub**. To stop it, run
`git config --unset scribbler.signIn` in the project.
