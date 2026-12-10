# Manual test checklist

What the automated tests can't see: how things look, feel and sound, real
dialogs and notifications, real git servers, and real restarts. Work through it
in one or two writing sessions; tick what works, note what doesn't.

## Setup

1. Copy the fixture projects, never test on the originals:
   `mkdir -p ~/scribbler-try && command cp -R test/e2e/fixtures/* ~/scribbler-try/`
2. Get the released VSIX:
   `gh release download v0.2.0 -R lars-derichter/scribbler -p '*.vsix' -D ~/scribbler-try`
3. Make a shortcut for a VS Code with its own settings and extensions, so yours
   stay out of it (and the test install stays out of yours):
   `alias scode='code --user-data-dir ~/scribbler-try/user --extensions-dir ~/scribbler-try/ext'`
4. Install the VSIX there:
   `scode --install-extension ~/scribbler-try/scribbler-0.2.0.vsix`
5. Open a fixture: `scode ~/scribbler-try/basic`

To test the code in the repository instead of the release:
`npm run build && code --extensionDevelopmentPath=. ~/scribbler-try/basic`.

Fixtures: `basic` (small project), `metadata` (statuses and labels), `split`
(long chapter), `composite` (chapters for the Scroll), `export` ("The
Lighthouse", presets with pandoc), `import-notes` (a folder of loose notes). For
git and an empty project use a new folder, e.g. `~/scribbler-try/novel`.

## 1. First run

- [ ] Open an empty folder: the Scribbler icon is in the activity bar; the
      welcome view offers Create Scribbler Project and Import Markdown Folder….
- [ ] Palette "Welcome: Open Walkthrough…" → "Get Started with Scribbler": click
      through all 7 steps. Each button does what it says. A step gets its tick
      when you do it, also when you do it another way (from the outline instead
      of the button). The Inspector step does not tick on its own.
- [ ] Create Scribbler Project → Draft, Notes, Trash and a first scribble, open
      and ready to type.
- [ ] Icon in the Extensions view and on the details page, in a light, a dark
      and a high-contrast theme.

## 2. The Scribbler view

- [ ] Drag and drop, one and several scribbles: dropping on a scribble places
      before it; dropping on a section appends. VS Code shows no before/after
      line: does the rule feel right?
- [ ] Alt+Up/Down moves, Alt+Right/Left indents and outdents; focus stays on the
      moved item.
- [ ] Cmd+N with the Scribbler view focused → new scribble; Cmd+N in an editor →
      VS Code's own new file. Cmd+Alt+N in the outline → new child scribble.
- [ ] Delete (fn+Delete) or Cmd+Delete moves to the Trash. In the Trash, Delete
      Permanently, then press Delete again with nothing selected: nothing
      happens to the scribble in your editor (it says "Select …").
- [ ] Change a title heading and save: the file renames, the outline follows.
- [ ] Delete a scribble's file in Finder: warning icon, Locate File… works. Drop
      an .md into `draft/` in Finder: it appears under Unlisted, Add to Project
      works.
- [ ] The context menu reads well and is grouped sensibly; Move is not offered
      in the Trash.
- [ ] With the Scribbler view hidden, palette Move to Trash acts on the scribble
      in the editor. With a section selected in the outline, the palette doesn't
      offer Move to Trash, Indent or New Child Scribble.

## 3. Metadata, Inspector, word counts (`metadata`)

- [ ] The Inspector looks like the Settings editor; focus rings visible; Tab
      order sensible.
- [ ] Synopsis: type, wait about a second → front matter updated. Type and close
      the sidebar at once → text kept.
- [ ] Word target: 1.000, 1,000 and 1 000 all become 1000; 2.5 shows an error;
      Escape restores.
- [ ] The + button next to Label opens New Label…; the new label is applied.
- [ ] Select 3 scenes: fields show Mixed; setting a status changes all three.
- [ ] Status bar: words in a scribble, hidden elsewhere; click focuses the
      Inspector; the session count (+n) continues after a restart the same day.
- [ ] The outline doesn't jump while you type with a section selected.
- [ ] Type `status: wip` in front matter → warning squiggle; the quick fix adds
      the status to the project.

## 4. Split and merge (`split`)

- [ ] Cmd+Alt+K splits at the cursor. Check it doesn't clash with your own
      extensions (Bookmarks uses the same keys).
- [ ] Moved text starting with `## Heading` → that becomes the title, no prompt;
      otherwise the prompt is prefilled with the first words.
- [ ] The new scribble opens with the cursor at the start of its text and is
      selected in the outline.
- [ ] Split with Selection as Title: on a word, on a heading line, on a
      triple-clicked line.
- [ ] Split by Headings… on a long file: level counts, children or siblings.
- [ ] Merge Scribbles… on 3 scenes (Cmd-click): keep or drop titles; the merged
      files go to the Trash; children keep their place.
- [ ] The Undo button on the notification restores files and outline exactly.
      Edit a file first → Undo is refused with an explanation.
- [ ] Split a file with mixed line endings (edited on Windows): other lines
      unchanged.

## 5. Scroll (`composite`)

- [ ] Right-click a chapter → Open as Scroll: tab title reads well; markers
      dimmed with title, status and label; hovering a marker offers Open
      scribble; segments fold.
- [ ] Edit two scenes, Cmd+S → only those two files change (`git diff` or Finder
      dates); front matter intact.
- [ ] Delete a marker line → red squiggle and a Problems entry; the light bulb
      offers Restore marker and Revert Scroll; Cmd+S is refused, nothing
      written.
- [ ] Backspace at the start of a scene heading (joins it onto the marker) →
      Restore marker puts the heading back on its own line, nothing lost.
- [ ] Change a scene in its own tab without saving, edit it in the Scroll and
      save → refused ("Save or revert … first").
- [ ] Change a scene on disk while the view is clean → it reloads; while dirty →
      VS Code's "file is newer" dialog; Overwrite is refused if the scene was
      edited in both.
- [ ] Edit, save, Cmd+Z, save → the undone text is on disk.
- [ ] Alt+Up on a marker line twice, save → "Moved text from 'A' to 'B'".
- [ ] Quit with unsaved Scroll changes, restart, Cmd+S → explanation; Copy to
      New Editor keeps your text.
- [ ] Open Scribble at Cursor lands on the same line; Cmd+Alt+K in the view
      explains it splits in the scribble itself.
- [ ] With `files.autoSave: afterDelay`, change a heading in the view → the file
      renames only on Cmd+S.
- [ ] Decorations readable in light, dark and high contrast.

## 6. Export (`export`)

- [ ] Export… from the Scribbler view's title bar: presets with their output
      path, Export Selection…, sections, Run Last Export Again.
- [ ] Open the generated file: headings follow the outline depth; no front
      matter, no markers; one blank line between scribbles.
- [ ] Save as Preset… offers Markdown only, Word, EPUB, PDF; the preset appears
      in `scribbler.yaml`.
- [ ] An output path inside `draft/` is refused.
- [ ] A preset with pandoc to .docx: progress with Cancel; in Word or Pages the
      headings use Heading 1/2/3; an image next to a scene shows up; a quoted
      heading (`> # Epigraph`) stays at the scene's level.
- [ ] A wrong `scribbler.pandoc.path` → "Pandoc was not found…" with Open
      pandoc.org and Open Settings.
- [ ] Restricted Mode (untrusted folder): export works, the pandoc step is
      refused with a clear message.

## 7. Save points (new folder `novel`)

- [ ] Before they're on, the status bar says "No save points"; clicking it turns
      them on.
- [ ] Without a git name and email: quit VS Code, rename your config
      (`command mv ~/.gitconfig ~/.gitconfig.bak`), open `novel`. Turn On Save
      Points asks for both; pick "Only this project" →
      `git config --local --list` in `novel` shows them and no new
      `~/.gitconfig` exists. Put yours back afterwards
      (`command mv ~/.gitconfig.bak ~/.gitconfig`). Scribbler ignores
      `GIT_CONFIG_GLOBAL` and other `GIT_*` variables, so faking it with an
      environment variable doesn't work.
- [ ] Create Save Point… (status bar or view title): name and description; the
      autosaves below it disappear. `git log` shows one commit.
- [ ] Set `intervalMinutes: 1` in `scribbler.yaml`, edit, wait → a muted
      autosave entry.
- [ ] Click a save point → multi-file diff; tooltips list changed files; word
      change in the description.
- [ ] Restore Project to This Save Point: modal wording, files change, a new
      entry. Go Back to Previous Save Point → back again.
- [ ] Show Earlier Versions… on a scribble → diff; Restore This Version → a
      notification with Save.
- [ ] Delete Permanently with save points on: the confirmation says the text
      stays in the history; restore the autosave before the delete → the text is
      back.
- [ ] A real remote (GitHub) with `pushOnSavePoint: true` → pushes; wrong
      credentials → clear message, no hang. Messages say "github.com", never
      "origin".
- [ ] `pullOnOpen: true` after pushing from another clone → fast-forwards;
      diverged → explanation, nothing changed.
- [ ] With the Source Control panel open, make save points quickly: no
      index.lock errors.
- [ ] Restricted Mode: the view says save points are off; trusting the folder
      turns them on without reload.
- [ ] A project folder inside a larger repository: asked once whether to keep
      the history there. Yes → the identity choice reads "Only the repository in
      '…'".
- [ ] An ignored file in the way of a restore → refused, the file is named,
      nothing changed.

### Connecting to a server (a real GitHub account; a throwaway repository)

- [ ] Connect to GitHub… on `novel`: VS Code's sign-in in the browser, the name
      suggested from the title, a private repository on github.com with the
      project in it; `scribbler.yaml` has `pushOnSavePoint` and `pullOnOpen` on;
      Open on GitHub opens it.
- [ ] A new save point arrives on github.com without any credential helper set
      up (try with `git config --global --unset credential.helper` on a test
      account, or a machine without one).
- [ ] Open Project from Server… → From GitHub in a second window: the list shows
      the repository; the copy opens; edit, Send Save Points; Get Latest Changes
      in the first window brings it in.
- [ ] Connect to a Server… with a GitLab or Codeberg address of an empty
      repository (credential helper or SSH key set up): connects and sends. With
      a README in the repository: refused, nothing changed.
- [ ] **Token safety (before a release ships this):** set the Scribbler output
      to Trace and search it for the token (`gho_`): not there. `.git/config`
      has the plain `https://github.com/…` address and `scribbler.signIn`,
      nothing else new. During a send, `ps eww` shows the token only in git's
      own processes. A `pre-push` hook in the connected repository does not run
      for Scribbler's sends. Rename the repository on github.com: sends still
      work. Sign out of GitHub in VS Code (Accounts menu): the next send fails
      with Sign In to GitHub, no hang, and signing in sends.

## 8. Import (`import-notes`)

- [ ] Import Markdown… (the Scribbler view's … menu): pick a folder with
      subfolders, an image and a hidden folder. The preview counts make sense;
      Show Plan opens a readable plan, then a non-modal "Import N files into
      Draft?"; closing it writes nothing.
- [ ] Import → scribbles in Draft, first one selected; Undo and Show Details in
      the notification. The originals are untouched (Finder dates).
- [ ] Import Markdown Here… on a scribble → they become its children.
- [ ] Open the notes folder itself without a project → Import Markdown Folder…
      on that folder → Move or Copy; Move → files go into `draft/`, open editors
      follow; Undo → back where they were.
- [ ] Undo after editing an imported scribble → refused with an explanation.
- [ ] Titles: `01-opening.md` → "Opening", `2024-05-03-meeting.md` → "2024-05-03
      meeting", `1984 notes.md` stays; a `# Heading` or a front matter `title:`
      wins.
- [ ] An Obsidian note with only properties: front matter byte for byte, plus
      one `title:` line (frontmatter mode) or a heading below it (heading mode).
- [ ] A subfolder with its own `scribbler.yaml` is listed as "another Scribbler
      project"; picking it directly is refused.
- [ ] A big folder (thousands of notes): progress with Cancel; Cancel writes
      nothing.
- [ ] A file name with `[brackets]` shows as `\[brackets\]` in notifications
      (intended).

## 9. Links (`basic`)

- [ ] Type `[[` in a scribble: the titles are suggested with section and parent;
      Cmd+click on a link opens it; hover shows synopsis, status and words.
- [ ] A link to an unknown title, a shared title and a trashed scribble each get
      a warning with a quick fix.
- [ ] Rename a scribble from the outline, the Inspector, its heading and the
      Scroll: links to it follow, the message counts them, Undo takes them back.
- [ ] Drag a scribble with a relative link `[x](other.md)` to another section:
      the link still opens the right file.
- [ ] The Inspector's "Linked from" lists the scribbles that link here.

## 10. Revising and commenting (`basic`)

- [ ] Select text, Cmd+Alt+M: a comment; Suggest Insertion…, Deletion and
      Replacement… from the editor's Review menu; the colours read well in a
      light, a dark and a high-contrast theme.
- [ ] Accept and Reject at the cursor (light bulb) and Accept All Changes on a
      selection; Cmd+Z undoes it.
- [ ] The Review view lists changes and comments per scribble; a click selects
      the mark; Accept All on several scribbles from the outline, then Undo.
- [ ] A comment on a title heading, then save: the scribble keeps its title.

## 11. Word round trip (`export`, needs Microsoft Word)

Export to Word, then play the editor in Word with Track Changes on.

- [ ] Export with `--citeproc --bibliography` and `--number-sections`, send the
      .docx back unchanged: "nothing to add".
- [ ] Accept and reject some of your own `critic: word` marks, make a tracked
      change, an untracked edit, a comment, a reply and a point comment at the
      end of a paragraph: placement and authors are right, the plan counts the
      marks decided in Word.
- [ ] Type two new paragraphs with tracking off and delete a whole paragraph:
      the new ones stay separate, the deleted one leaves no stray word.
- [ ] Delete a word before a period and add a comma: `{-- word--}.` and
      `{++,++}`; Accept All gives clean text.
- [ ] Smart quotes and a non-breaking hyphen (Cmd+Shift+-) in a straight-quoted
      scribble: quotes come back straight, the hyphen is no change.
- [ ] Split and join a paragraph with tracking on: reported, not placed.
- [ ] Edit a rendered citation, a bibliography entry and a heading number:
      listed as generated.
- [ ] Remove personal information (File > Info > Inspect Document) on a
      `critic: word` export: your own comments are not added again.
- [ ] Read the same file back twice: the warning, and nothing doubled.
- [ ] Resolve a comment in Word: it comes back open (known).
- [ ] An edit inside a code block is listed, not placed.
- [ ] Moved text (cut and paste with tracking), threaded replies, a comment
      across two paragraphs, a table of contents field.
- [ ] A long manuscript with several records: progress shows, Cancel works, the
      best record is marked.
- [ ] A scribble edited and one moved to the Trash after the export: placed
      where it fits, the rest in the report.

## 12. Accessibility

- [ ] VoiceOver (Cmd+F5) on the outline: each item reads title, status, label
      and words.
- [ ] VoiceOver in the Inspector: fields and the New label button are announced.
- [ ] High-contrast theme: outline, Inspector, Scroll markers, status bar.

## 13. Before going public

- [ ] Make the 6 screenshots from `docs/images/SHOTLIST.md` and uncomment the
      image lines in `README.md`.
- [ ] Run `npm run test:e2e` five times in a row while not using the Mac (the
      focus-dependent tests fail when another app is in front).
