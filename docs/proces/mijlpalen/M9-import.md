# M9: Import

## Opdracht

Een schrijver begint zelden van nul: er is een map met notities of een
kladversie verspreid over bestanden. Import zet die in één stap om naar
scribbles, zonder de originelen te beschadigen. De regel boven alle andere: een
origineel wordt nooit gewijzigd of verloren, tenzij de schrijver uitdrukkelijk
koos om bestanden die al in het project staan te verplaatsen, en elke import is
in één stap ongedaan te maken.

De brief dateerde van vóór M7 en M8. De startprompt bracht hem bij met wat die
mijlpalen toevoegden, en met een extra veiligheidsregel: geïmporteerde tekst en
bestandsnamen komen van buiten en zijn dus niet te vertrouwen. Startprompt,
letterlijk:

```text
Read your full brief at /private/tmp/claude-501/s/702723154598/scratchpad/brief-M9.md and follow it exactly. It is your task: implementing milestone M9 (import) of the Scribbles VS Code extension in /Users/lars/-work/programming/vscode-scribbles. M8 (Scrivenings) is finished; HEAD is ff75b98 and the tree is clean.

Notes from M5 to M8 that matter for you:
- **Logging and errors.** The shared "Scribbles" output channel is `Services.log`. `UserError(message, actions, level)` takes level 'warning' | 'error'; message buttons run through `guard`.
- **Writes.** `writeTextAtomic(uri, text, root)` and `writeNewFile` take a required project root and refuse targets that leave the project through a link (`assertInsideProject`, `isInsideReally` and `realPathOf` in src/extension/fsUtil.ts). Every write, and every move target, goes through that path.
- **Section folders** starting with `.` are refused by the manifest parser.
- **Transactions.** `project.run` with `applyEdit` transactions rolls back on failure. A failed rollback keeps files and raises an error-level UserError: keep that rule.
- **Untrusted sources.** Imported text and file names come from outside and are untrusted:
  - Never follow symbolic links to folders while reading the picked tree (loops, and reading outside what the writer picked); report linked folders as skipped.
  - Refuse or sanitize names that would produce file names starting with `.` or containing path separators. The slug helpers should already guarantee that: verify it with a test.
  - Cap what you read: give a clear message above a size or count limit, instead of reading 10 GB.
- **Composite markers.** Scrivenings (M8) refuses to show a scribble whose text contains a line with `<!-- scribble` anywhere, or `scribble:<id>` for an id in the view (src/core/composite.ts `isMarkerLike`). Imported files with such lines are still imported unchanged, but add a warning naming them ("can't be shown in Scrivenings until that line is changed").
- **Git (M7).** Autosave commits whatever is on disk, so an import needs nothing extra. Move mode inside a repository should keep history: `WorkspaceEdit.renameFile` is fine, so don't call git yourself.
- **Undo.** The split/merge undo snapshot store is src/extension/project/undo.ts. If you generalize it, do that in its own commit and keep the existing split/merge undo e2e tests green.
- **E2E flakes.** The suite has occasional VS Code selection drops when views reopen; see the reselect pattern in test/e2e/suite/merge.test.ts. Never just raise a timeout to hide a flake. Dialogs: e2e can't drive a real open dialog, so use the existing prompter/test-API pattern (see how export and the other commands queue answers).

Run nothing else in parallel with the e2e suite. Do not push, do not install dependencies (if you think you need one, stop and report), do not touch docs/proces/. Finish with the report described in the brief: commits, verification including a 5-run e2e tally, decisions the brief left open with reasons, and anything fragile or not verified in a real UI.
```

Brief aan de implementatie-agent (Opus), letterlijk:

```text
You are the implementation agent for milestone M9 (import) of "Scribbles", a VS Code extension in /Users/lars/-work/programming/vscode-scribbles. Read AGENTS.md, docs/plan.md, docs/architecture.md, docs/agents/ux-conventions.md (mandatory), docs/agents/testing.md, docs/getting-started.md, docs/outliner.md, docs/split-and-merge.md. Then read the code you build on: src/core/slug.ts, src/core/naming.ts, src/core/markdown.ts (`deriveTitle`, `getTitleHeading`), src/core/frontmatter.ts, src/core/encoding.ts, src/core/project.ts (`newScribbleText`), src/core/tree.ts, src/extension/project/ (`project.run`, `applyEdit`), the project creation command and welcome view, the unlisted-files handling from M3, and the split/merge undo snapshot infrastructure from M5.

Writers rarely start from zero: they have a folder of markdown notes or a draft split over files. Import turns those into scribbles in one step, without damaging the originals. The overriding rule: never modify or lose an original file unless the writer explicitly chose to move files that are already inside the project, and every import can be undone in one step.

## Core: `src/core/import.ts` (pure, unit tests)
`planImport(entries, options)` where `entries` is a tree of `{name, path, kind: 'file' | 'folder', text?: string, encodingError?: true, children?}` (read by the extension) and `options` has `titleMode`, the target (section, parent node or none, position), the existing file names in the target section folder and `mode: 'copy' | 'move'`. Returns the plan: the nodes to add (tree), per node the file name to create and its full text, the skipped entries with a reason, and warnings.
- Markdown files: `.md` and `.markdown` (case-insensitive). Everything else is skipped and reported. Hidden files and folders (`.git`, `.obsidian`, `.DS_Store`, anything starting with `.`) and `node_modules` are skipped silently but counted.
- Order: natural sort by name (`2-x` before `10-x`), folders and files mixed in that order.
- A folder becomes a scribble whose children are its contents. Its text comes from an `index.md`, `README.md` or `_index.md` inside it (that file is then not a separate child); otherwise it is a new scribble with only a title. Empty folders (no markdown inside, recursively) are skipped.
- Titles: in heading mode, the file's own title heading when it has one (per `deriveTitle`/`getTitleHeading` rules); otherwise a title derived from the file or folder name (strip a numeric prefix like `01-`, `01_`, `1. `; dashes and underscores to spaces; first letter capitalized) and a title heading is added at the top. In frontmatter mode: an existing front matter `title` wins, then the first heading, then the name; the title is written to the front matter. Existing front matter keys are kept as they are.
- File names: slug of the title, unique against the existing names and each other (`-2`), via the existing helpers.
- Text: kept byte for byte apart from the added title (BOM and line endings preserved). Non-UTF-8 files are skipped with the reason "not UTF-8".
- Warnings: files with relative links or images (`](images/x.png)`, `](../other.md)`) whose targets will not resolve from the section folder; wiki links (`[[...]]`) stay as text (mention once).

## Extension
1. **Import Markdown…** (palette, outline title bar overflow, section and scribble context menus as `Import Markdown Here…`): an open dialog that accepts files and folders, multiple. Target: from the context menu, the section (append) or scribble (as children); from the palette, a quick pick of the sections, Draft first.
2. **Preview before writing**: a modal message with the counts ("Import 23 files into Draft as 4 scribbles with 19 children. 2 files will be skipped.") and buttons `Import`, `Show Plan`. `Show Plan` opens a read-only virtual document with the planned tree (titles, new file names, skipped files with reasons, warnings) and the modal comes back. More than 500 files: say so in the message.
3. **Copy** is the mode for files outside the project folder: originals are never touched. **Move** is offered only when every picked entry is inside the project folder but outside the section folders (a writer who opened their notes folder): a quick pick "Move into the project (keeps git history)" / "Copy". Moves use `WorkspaceEdit.renameFile` (so open editors and git follow) plus the content change for an added title, and their originals' folders are left in place even when empty.
4. **Writing**: everything inside `project.run` in one `applyEdit` transaction with rollback. Afterwards the new scribbles are selected and revealed in the outline, and a notification "Imported 21 scribbles into Draft." offers `Undo` and, when there are warnings or skipped files, `Show Details` (output channel "Scribbles").
5. **Undo**: reuse the M5 snapshot undo (one level per project, refused when anything touched changed since): created files are deleted, moved files moved back, the manifest restored. If the M5 infrastructure needs a small generalization, make it in its own commit.
6. **New project from a folder**: the welcome view (no project yet) gets `Import Markdown Folder…`: picks a folder, creates the project in the workspace folder (existing create logic), then runs the import into Draft, as one step from the writer's point of view. When the picked folder is the workspace folder itself (notes already there), it offers Move as above.

## Tests
- Unit: natural order; index/README as folder text; empty folders skipped; title from heading, from front matter, from name with numeric prefixes; title heading added in heading mode, front matter title in frontmatter mode, other front matter kept; BOM and CRLF preserved; unique slugs against existing names and each other; skipped kinds with reasons; non-UTF-8; relative link and wiki link warnings.
- E2E: import a fixture folder (nested, with an index.md, a non-markdown file, a hidden folder, a CRLF file) by copy → manifest tree and file contents equal golden; originals unchanged (byte compare); import as children of a scribble; move mode for files inside the project (originals gone, contents correct, open editor follows); Undo restores exactly (byte compare manifest and files, created files gone, moved files back); Show Plan document content; the welcome-view flow creates the project and imports.

## Commit points (on main, in order, each green)
1. `Add markdown import planner`
2. `Add import command` (copy and move, preview, undo, outline integration)
3. `Import a markdown folder from the welcome view`

Trailer: blank line + `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do NOT push. Do not touch docs/proces/. Do not install dependencies; if you think you need one, stop and report.

## Docs
New `docs/import.md` (task-oriented: import a folder of notes, how titles and order are chosen, copy vs move, what to check afterwards: images and links, then Split by Headings for long files). Update docs/getting-started.md (start from existing files), README features, CHANGELOG, docs/architecture.md.

## Done means
Full chain green (`lint`, `format:check`, `typecheck`, `test`, `build`, `test:e2e`), coverage ≥ 90% on `src/core/`, e2e green 5 times in a row (report the tally), `git status` clean.

## Report back
Commits; verification incl. the tally; decisions the brief left open, with reasons; anything fragile or not verified in a real UI.
```

## Resultaat

Vier commits: de drie commit points en één aparte commit voor de veralgemening
van de undo uit M5, zoals de brief vroeg.

- `82064fe` Add markdown import planner
- `8d2b9e3` Let the split and merge undo take back imports too
- `cddddd9` Add import command
- `2d335e8` Import a markdown folder from the welcome view

901 unit tests, 229 e2e-tests, coverage van `src/core/` 99,1%. De manager
draaide de keten en de e2e-suite vijf keer na elkaar: vijf keer groen.

Beslissingen van de agent die de manager overnam:

- **Elke symbolische link wordt overgeslagen**, niet alleen links naar mappen:
  ook een link naar een bestand kan buiten wat de schrijver koos wijzen.
- **Grenzen:** een bestand groter dan 10 MB wordt overgeslagen; meer dan 5.000
  markdown-bestanden, 200 MB in totaal of 32 niveaus diep stopt de import met
  een melding, voor er iets geschreven is.
- **Bestanden met niet-opgeslagen wijzigingen stoppen de import**, in plaats van
  stilletjes de versie op schijf te importeren.
- **Eén undo voor splitsen, samenvoegen en importeren**, één niveau per project.

## Tussenkomst: de verbruikslimiet

Tijdens de QC-review van M9 bereikte de sessie de verbruikslimiet van vijf uur.
De reviewer stopte midden in zijn werk. De e2e-lus van de manager liep nog uit
(groen). Na de reset om 23 uur gaf Lars één woord:

> Resume

De manager hervatte dezelfde reviewer, die verderging waar hij gestopt was.

## Review

QC-brief, letterlijk:

```text
You are the QC reviewer for milestone M9 (import) of "Scribbles", a VS Code extension in /Users/lars/-work/programming/vscode-scribbles. This is a read-only review:
- Do not edit repo files, commit, push or install anything.
- Do NOT run the e2e suite. Another process is running it in a loop, and running it concurrently corrupts both.
- Unit tests (`npx vitest run src/core`) and scratch scripts are fine. Put scratch files and test folders only under /private/tmp/claude-501/s/702723154598/scratchpad/qc-m9/.

Read AGENTS.md, docs/agents/ux-conventions.md, the implementation brief at /private/tmp/claude-501/s/702723154598/scratchpad/brief-M9.md, docs/import.md and docs/getting-started.md. Then review the M9 diff: `git diff ff75b98..2d335e8 -- src/ test/ package.json`.

The core requirement: import never modifies or loses an original file unless the writer explicitly chose move mode for files already in the project. Every import can be undone in one step, leaving every byte as it was. Imported text arrives byte for byte, apart from the added title.

901 unit tests and 229 e2e tests pass, so don't report coverage in general.

Decisions already accepted (don't report them unless they cause a concrete bug):
- one shared undo store for split, merge and import;
- every symlink is skipped;
- size and count limits;
- files with unsaved changes stop the import;
- section folders are never imported;
- in frontmatter mode the opening heading stays in the text;
- the welcome flow imports the folder's contents as top-level scribbles and leaves the empty project behind if the import fails;
- only the first new scribble gets selected.

Look for what the tests miss, in this priority order:

1. **DATA LOSS / WRONG WRITE.** Prove each finding with a scratch script against the real core (planImport and the helpers it uses), or with a precise trace through the extension code.
   - **Move mode:** a moved file open and dirty in an editor; a moved file that is also a scribble's file, or the manifest; moving a folder that contains the project's own scribbles.yaml; case-only collisions on macOS (`Notes.md` vs `notes.md` in the target section folder); two picked files with the same slug; unicode normalization (NFD vs NFC names).
   - **Rollback:** a move whose rename fails halfway; rollback after some renames succeeded.
   - **Undo:** undo after the writer edited one imported file (must refuse); undo after a git restore or autosave; undo after a split; undo when a moved file's original folder was deleted meanwhile.
   - **Title insertion:** BOM, CRLF, front matter with a BOM before it, a file that starts with a setext heading, a file whose first line is `---` but isn't front matter, a file that is only front matter, an empty file.
   - **Text identity:** files containing NUL bytes or invalid UTF-8 sequences, and lone surrogates in names.
   - **Copy mode:** can it ever write outside the target section folder (names with `..`, `/`, `\`, reserved Windows names like `con.md`, trailing dots or spaces, names that slug to empty)?
2. **SECURITY.** Untrusted source trees:
   - symlinked files (not only folders);
   - hard links;
   - a picked folder that is an ancestor of the project (importing the project into itself);
   - a picked folder inside `.git`;
   - very deep trees;
   - huge files just under the limit;
   - names with control characters or newlines reaching messages, the output channel or the Show Plan document (markdown or command injection in the virtual document).
3. **BUG.**
   - The preview counts and wording.
   - Natural sort edge cases: leading zeros, unicode digits, case.
   - Index file precedence when a folder has both `index.md` and `README.md`.
   - Empty folders.
   - The import target from each entry point.
   - The welcome flow: in a multi-root workspace; on a folder that already has a project; cancelling at each step.
   - Move mode detection by real paths, including symlinked workspace folders.
   - Watchers: unlisted files flashing up during an import.
4. **UX.** Evaluate these three points, which the implementer raised, and say what you'd do:
   - (a) the modal preview returns right after Show Plan, so the plan can't be scrolled;
   - (b) in heading mode a front matter `title` (Hugo, Obsidian) is ignored in favour of the file name;
   - (c) date-prefixed names (`2024-05-03-meeting.md`) get the title "05 03 meeting".
   Beyond those, report ux-conventions violations and confusing messages.
5. **ROBUSTNESS.** 5,000 files, unhandled rejections, cancellation.

Report at most 12 findings, most severe first. For each finding give:
- file:line;
- a label: DATA-LOSS, WRONG-WRITE, SECURITY, BUG, UX, ROBUSTNESS or NIT;
- the concrete scenario as steps, then actual vs expected, with the proof;
- a suggested fix in one or two sentences.

Skip style preferences.
```

Bericht bij het hervatten, letterlijk:

```text
The usage limit has reset. Continue your M9 QC review from where you stopped, with the same brief and rules (read-only, no e2e, scratch files only under qc-m9/). The tree is unchanged (HEAD 2d335e8). Finish with the report as specified: at most 12 findings, most severe first, each with proof.
```

Twaalf bevindingen. De kern hield grotendeels stand: originelen bleven
onaangeroerd, undo herstelde elke byte, bestandsnamen konden niet buiten de
sectiemap uitkomen. De ernstigste problemen:

- **Front matter kapot bij het toevoegen van een titel.** Een notitie die alleen
  uit front matter bestaat zonder regeleinde op het einde, zoals Obsidian ze
  schrijft, kreeg de titel direct achter de afsluitende `---`. Dezelfde fout als
  in M8, in een andere functie.
- **De front matter werd herschreven.** In frontmatter-modus zette de import de
  titel via een functie die de hele YAML opnieuw opbouwt: spaties, inspringing
  en regeleindes van andere sleutels veranderden. De brief beloofde "byte voor
  byte, op de titel na".
- **Verplaatsen kon een ander Scribbles-project leegmaken.** Wie een map met een
  eigen `scribbles.yaml` koos, kreeg "verplaatsen" aangeboden, en de bestanden
  van dat andere project verhuisden.
- **Een workspace via een symbolische link** maakte de controle op
  niet-opgeslagen wijzigingen blind.
- **Traag:** het plan werd twee à drie keer berekend, zonder voortgang. Bij de
  grens van 200 MB kon dat minuten duren.

De drie UX-punten die de implementatie-agent zelf aankaartte, nam de reviewer
mee en de manager nam ze over: het plan moet leesbaar zijn voor de schrijver
beslist, een `title` in front matter (Hugo, Obsidian) telt mee, en een datum
vooraan een bestandsnaam blijft heel.

## Fixronde

Fixbrief, letterlijk:

```text
M9 fix round. A QC reviewer found the issues below. I re-ran the proof for #1 and confirmed it. Proof scripts are in /private/tmp/claude-501/s/702723154598/scratchpad/qc-m9/ (t1.ts to t4.ts); read them, but don't write there.

Rules as before:
- One concern per commit, imperative subjects, Co-Authored-By trailer.
- A regression test for each fix that fails without it.
- Update docs/import.md and the CHANGELOG.
- Do not push, do not install anything, do not touch docs/proces/.
- After each fix run lint, format, typecheck and unit; at the end run the full e2e 5 times in a row. Nothing else is running now, so the e2e slot is yours.
- Report per finding: commit, change, test.

1. WRONG-WRITE. withTitleHeading (import.ts:435-447): a file that is only front matter, without a final newline (`---\ntags: [a]\n---`, the way Obsidian writes property-only notes), gets `# My note` glued onto the closing fence, which destroys the front matter. The CRLF and `...` variants break too. Insert the file's line ending when the prefix doesn't end in one.
2. WRONG-WRITE. Frontmatter mode calls setFrontMatter, which re-stringifies the YAML and changes spacing, indentation and CR line endings of keys it shouldn't touch. For import, insert a properly YAML-quoted `title: …` line as text before the closing fence, in the file's line ending, leaving every other byte alone. Test it with odd spacing, 4-space indents, comments, CR-only files and a title that needs quoting.
3. WRONG-WRITE. Move mode can move another Scribbles project's files: a picked folder, or a nested folder, containing its own `scribbles.yaml`. The reader must skip any folder with a `scribbles.yaml` as "another Scribbles project", reported in the plan. If the top-level pick is such a folder, refuse with a clear message. Never offer Move for it.
4. BUG. With a symlinked workspace folder, the unsaved-changes check compares `uri.toString()`, so an open file with unsaved changes isn't detected. Move then renames the file under the editor, and copy silently imports the text on disk. Compare open documents with picked files by real path (`realPathOf`), or map picked URIs onto the workspace folder's spelling before reading. Test it with a symlinked folder if the e2e harness allows; otherwise unit-test the comparison helper.
5. ROBUSTNESS. The plan is computed 2 to 3 times on the extension host, with no progress shown: 5,000 files of 4 KB take 6.8 s per plan, and 200 MB takes about 61 s. Plan once, caching the per-file scan results (title, links, marker check) across the copy plan, the move plan and the write, and redo only names and ids at write time. Wrap the planning in `withProgress` with cancellation. Also make uniqueFileName avoid rebuilding its lowercase set on every call (O(n²)). Add a unit test asserting each file is scanned once, e.g. with a counter hook.
6. UX. Keep the first modal (Import / Show Plan). Show Plan opens the plan document and then shows a non-modal notification instead of the modal again, "Import 23 files into Draft?" with an `Import` button; dismissing it cancels. A delayed Import is safe because the write plans again and hash-checks moved files; verify that in a test (change a picked file between Show Plan and Import, which must refuse).
7. UX. In heading mode, use the title from the title heading, then a front matter `title`, then the file name. Write the heading from that and leave the front matter key as it is.
8. UX. Keep an ISO date prefix whole: `2024-05-03-meeting.md` becomes "2024-05-03 meeting". Treat a numeric prefix with a leading zero followed by a space (`01 Intro`) like `01-`. Keep `1984 notes` and `100 days` as they are. Add unit tests.
9. UX. A hidden folder picked explicitly (`~/.notes`) is not read, and the message says "nothing to import". Don't apply isIgnoredName to the top-level picks themselves.
10. NIT. "with N children" counts all descendants. Say "with N nested scribbles", or count direct children; pick one and make the wording match.
11. NIT. Reserved Windows device names (con, aux, nul, prn, com1-9, lpt1-9) as slugs: in slugify, add a suffix (`con-1`), with a test. Check that this doesn't change existing slugs for normal titles.
12. SECURITY (low). Strip or replace control characters and newlines in source names, and escape `[` and `]`, before they go into notifications, the output channel and the Show Plan document. Make sure a crafted name can't forge plan lines or produce `command:` links. Put it in one helper and test it.

Order: 1, 2, 3, 4 first, then 12, 5, 6, 7, 8, 9, 10, 11.
```

Dertien fix-commits door dezelfde agent: één per bevinding, plus één extra. Bij
bevinding 6 zag de agent dat alleen te verplaatsen bestanden gecontroleerd
werden op wijzigingen sinds het lezen; een kopie nam stilletjes de nieuwere
versie. Elke regressietest faalde met de fix weggezet (`git stash`).

- `7d9f478` Keep front matter intact when an imported title heading follows it
- `e125c51` Add an imported title to front matter without reformatting it
- `8cc3d43` Leave other Scribbles projects out of an import
- `951cb00` Compare real paths when checking imported files for unsaved changes
- `ee272cf` Make names from imported files safe to show
- `aebe77c` Scan imported files once, with progress that can be cancelled
- `2ab268a` Refuse to copy imported files that changed since they were read
- `4e39f9e` Ask for the import in a notification after Show Plan
- `df5e52d` Title imported files from front matter before their file name
- `5c44752` Keep date prefixes whole in titles from imported file names
- `f2d7b28` Import a hidden folder that was picked on purpose
- `cd1db49` Say "nested scribbles" in the import preview
- `4e972fe` Keep Windows device names out of slugs

De belangrijkste:

- **Front matter blijft byte voor byte gelijk.** De titel komt er als één regel
  bij, in het regeleinde van het blok. Daarna leest de import het resultaat
  opnieuw in en controleert dat alleen de titel erbij kwam. Lukt dat niet zonder
  twijfel, dan herschrijft Scribbles het blok zoals vroeger.
- **Andere projecten blijven buiten schot.** Een map met een eigen
  `scribbles.yaml` wordt overgeslagen en in het plan vermeld. Wie zo'n map zelf
  kiest, of een map erin, krijgt een weigering. Verplaatsen wordt daardoor nooit
  aangeboden.
- **Namen van buiten** gaan door één functie (`displaySafe`) voor ze in een
  melding, het logvenster of het plan komen. Stuurtekens, regeleindes en
  bidi-tekens worden U+FFFD, haakjes worden geëscapet. De agent las de regex
  waarmee VS Code links in meldingen herkent en zag dat die backslashes negeert.
  Daarom wordt ook elke `](` gebroken: anders kon een bestandsnaam alsnog een
  klikbare `command:`-link vormen.
- **Snelheid:** elk bestand wordt één keer gelezen en gescand, met een
  voortgangsmelding die de schrijver kan annuleren. Op de grootste testmap ging
  dat van 6,9 seconden per plan naar 1,2 seconden scannen en daarna 30
  milliseconden per plan.
- **Na Show Plan** vraagt een gewone, niet-modale melding "Import N files into
  Draft?". Het plan blijft zo leesbaar terwijl de schrijver beslist.

De manager las de fixes voor dataverlies en veiligheid (1 tot 4 en 12) zelf na.
Resultaat: 919 unit tests, 234 e2e-tests, coverage 98,9%.

In de eerste van tien e2e-runs van de agent faalden negen tests, allemaal buiten
import: splitsen, Scrivenings, samenvoegen, de Inspector en automatisch
hernoemen. De agent las het als timing van de editor en verhoogde geen enkele
time-out. De volgende negen runs waren groen. Omdat splitsen en hernoemen de
gewijzigde `uniqueFileName` gebruiken, nam de manager die uitleg niet op gezag
aan. Hij draaide de keten opnieuw en de e2e-suite vijf keer na elkaar: vijf keer
groen, telkens 234 tests.

## Reflectie

- De ernstigste bevinding was een oude bekende. Tekst die direct achter een
  afsluitende `---` zonder regeleinde belandt, was in M8 al gevonden en
  opgelost, in de functie die Scrivenings opslaat. De import schreef haar eigen
  versie van dezelfde stap en maakte dezelfde fout. Een fix herstelt één plek;
  de klasse fouten verdwijnt pas als alle code die na front matter schrijft door
  één functie gaat. Dat staat nu als idee in de backlog.
- De extra veiligheidsregel in de startprompt (namen en tekst uit geïmporteerde
  bestanden zijn niet te vertrouwen) leidde rechtstreeks tot bevinding 12. De
  reviewer zocht er gericht naar omdat de brief erom vroeg. De agent ging verder
  dan gevraagd: hij las de broncode van VS Code om te weten welke tekens een
  link in een melding vormen, in plaats van te gokken.
- Een fout die nergens mee te maken lijkt, mag niet op gezag als toeval worden
  afgedaan. De agent had een plausibele uitleg voor de negen falende tests, maar
  de gewijzigde code werd wel door die tests gebruikt. Vijf eigen runs van de
  manager waren goedkoop vergeleken met een verborgen fout in splitsen.
- De verbruikslimiet onderbrak voor de tweede keer een review. Dezelfde reviewer
  hervatten werkte opnieuw zonder verlies: hij wist welke bewijzen hij al had en
  welke niet.
- Wat de tests niet zien: de voortgangsmelding met annuleren en de niet-modale
  melding na Show Plan. E2E-tests beantwoorden meldingen via een nep-prompter.
  Die twee staan op de lijst met handmatige tests voor Lars.
