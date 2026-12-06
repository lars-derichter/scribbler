# M8: Scrivenings

## Opdracht

Scriveners bekendste functie: meerdere documenten selecteren en ze bewerken als
één doorlopende tekst. Lars koos bij de intake voor een bewerkbare samenvoeging
in v1, met HTML-commentaar als grens tussen de scribbles, wetende dat dit de
riskantste functie van het hele plan is. De regel boven alle andere: een opslag
vanuit de samenvoeging verliest of verplaatst nooit een woord. Bij twijfel
weigeren, niets wijzigen en een uitweg bieden.

Startprompt, letterlijk:

```text
Read your full brief at /private/tmp/claude-501/s/702723154598/scratchpad/brief-M8.md and follow it exactly. It is your task: implementing milestone M8 (Scrivenings, the editable composite view) of the Scribbles VS Code extension in /Users/lars/-work/programming/vscode-scribbles. M7 (git save points) is finished; HEAD is 56b6865 and the tree is clean.

Notes from M5 to M7 that matter for you:
- The shared "Scribbles" log output channel is `Services.log`. `UserError(message, actions, level)` takes level 'warning' | 'error'; message buttons run through `guard`.
- `writeTextAtomic(uri, text, root)` and `writeNewFile` take a required project root and refuse targets that leave the project through a link (`assertInsideProject` in src/extension/fsUtil.ts). Use the existing safe write path for every write. Non-UTF-8 files are refused on rewrite (`readTextToRewrite`, `decodeUtf8`).
- `project.run` with `applyEdit` transactions rolls back on failure. A failed rollback keeps files and raises an error-level UserError: keep that rule.
- The split/merge undo snapshot store (src/extension/project/undo.ts) uses hash checks. A composite save that changes a file must make a stale split/merge Undo refuse, which its hash checks should already do: verify it with a test.
- Git (M7, src/extension/git/): a restore or undo of a save point rewrites files on disk while a composite may be open. Your `onDidChangeFile` must make a clean composite reload. A dirty one must get the normal conflict handling and must never write over restored files with stale text: the three-way plan should already catch this, so add an e2e for it using the existing git test helpers.
- Autosave commits whatever is on disk, so nothing extra is needed there.
- Outline selection, `visibleSelection` and the follow-editor retry logic are in src/extension/outline/. The status bar word count is in src/extension/statusBar*.
- The e2e suite has occasional VS Code selection drops when views reopen. See test/e2e/suite/merge.test.ts for the reselect pattern. Never just raise a timeout to hide a flake.

Run nothing else in parallel with the e2e suite. Do not push, do not install dependencies (if you think you need one, stop and report), do not touch docs/proces/. Finish with the report described in the brief: commits, verification including a 5-run e2e tally, decisions the brief left open with reasons, and anything fragile or not verified in a real UI.
```

Brief aan de implementatie-agent (Opus), letterlijk:

```text
You are the implementation agent for milestone M8 (Scrivenings: the editable composite view) of "Scribbles", a VS Code extension in /Users/lars/-work/programming/vscode-scribbles. Read AGENTS.md, docs/plan.md ("Key semantics": Composite), docs/proces/01-intake.md questions 1.2 and 6.1 (the user's choices; read-only, never edit docs/proces/), docs/architecture.md, docs/agents/ux-conventions.md (mandatory), docs/agents/testing.md, docs/outliner.md, docs/split-and-merge.md, docs/export-and-pandoc.md. Then read the code you build on: src/core/frontmatter.ts, src/core/markdown.ts, src/core/encoding.ts, src/core/compile.ts (selection semantics, marker stripping), src/core/wordcount.ts (already skips `<!-- scribble:... -->` lines), src/extension/project/ (`project.run`, transaction.ts `applyEdit`), src/extension/metadata/frontMatterWriter.ts (safe reads/writes), the auto-rename-on-save logic, the split commands, src/extension/statusBar*, src/extension/outline/outlineView.ts.

Scrivener's signature feature: select several documents and edit them as one continuous text. The user chose an editable composite in v1 with HTML comment markers as boundaries, knowing it is the riskiest feature. The overriding rule: a save from the composite never loses or misplaces a word. When anything is ambiguous, refuse to save, explain in plain words, change nothing, and offer a way out.

## Core: `src/core/composite.ts` (pure, golden-file tests)
- `serializeComposite(segments: {id, title, text}[])`: for each scribble a marker line `<!-- scribble:<id> -->` followed by its body (front matter removed, line endings normalized to `\n`). Define the exact layout (blank lines between segments) so that an unedited composite parses back to byte-identical bodies, including bodies that are empty, that lack a trailing newline, or that end in several blank lines; document the layout in the module.
- A body that already contains a line that looks like a marker cannot be represented: return an error naming the scribble (the extension refuses to open the composite and says which file to fix). Markers inside fenced code blocks are not a special case: any marker-like line counts.
- `parseComposite(text, expectedIds)`: returns the segments or a precise error: marker removed, duplicated, reordered, edited (malformed marker text), unknown id, text before the first marker. Each error carries the line number and, where known, the scribble id, so the extension can show a diagnostic at the right place.
- `planCompositeSave(base, edited, current)`: three-way: `base` = the segment texts when the composite was read, `edited` = parsed segments, `current` = the files' bodies now. Unchanged segments are never written (even when the file changed on disk meanwhile). A segment changed in the composite whose file also changed since `base` is a conflict. Returns the writes (id → new body) or the conflicts.
- Restoring a file from a segment keeps its front matter, BOM and original line endings (CRLF stays CRLF), and its trailing-newline convention.

## Extension
1. **Open as Scrivenings** (outline context menu for scribbles and sections, palette, multi-select aware): a scribble contributes itself and its subtree, a section all its scribbles, a multi-selection the union, deduplicated, in outline order (reuse the compile selection logic). Trash is never included; excluded-from-export scribbles are included (this is editing, not export) and shown as such in the decoration.
2. **File system provider** for scheme `scribbles-composite`. URI: path `/<project folder name>/<label>.md` (label = the root's title or "N scribbles", so the tab reads well and the markdown language applies), the project key and the selection root ids in the query. `readFile` builds the text from the files on disk (state that the composite shows saved text; when an underlying file has unsaved changes in another editor, the composite opens anyway but shows an information message naming those files). `stat` mtime/size derive from the underlying files and the manifest so VS Code's own change detection works; `watch`/`onDidChangeFile` fire when an underlying file or the manifest changes, so a clean composite reloads and a dirty one gets VS Code's normal conflict handling. Keep, per open composite URI, the ids and segment texts it was last read with (the `base` for the three-way plan).
3. **Saving** (`writeFile`): parse, plan, then write only the changed segments inside `project.run` with one `applyEdit` transaction (rollback on failure) through the safe write path (non-UTF-8 files refused). Refuse the whole save, writing nothing, when: markers are damaged (message names the problem and the line), a changed segment's file has a conflict, a changed segment's file is dirty in another editor ("Save or revert 'The Storm' first"), a scribble in the composite was trashed or deleted since. Each refusal is a clear message with useful buttons (`Revert Scrivenings`, `Open 'The Storm'`, `Compare`). After a successful save, update `base`. Title changes in heading mode follow the same auto-rename rules as saving the file itself (reuse that logic, respect `autoRenameFiles` and its conditions).
4. **Marker decorations**: marker lines dimmed and not the focus of attention; the scribble's title (and status icon text or label colour if cheap) shown after the marker via a decoration; an excluded scribble says so. Hover on a marker: title, file name, a command link "Open scribble". Folding: each segment foldable from its marker.
5. **Guards while typing**: Error diagnostics on the composite as soon as a marker is damaged, at the right line ("The marker for 'The Storm' was changed. Restore it to save this view."), with quick fixes `Restore marker` (re-inserts the expected marker line at the position the parser identifies, only when unambiguous) and `Revert Scrivenings`. Typing a marker-like line yourself is reported the same way.
6. **Navigation and split**: `Open Scribble at Cursor` (composite editor context menu and palette) opens the underlying file at the same body position. Split commands invoked inside a composite do not split there: they open the scribble at the same position and say "Split in the scribble itself; Scrivenings shows it again after the split." (keep it simple and safe). The status bar word count shows the composite's total words while a composite is active.
7. The outline selection follows the segment under the cursor while a composite is active (respecting `followActiveEditor` and the M4 rule that edits never move the selection: only cursor movement into another segment does, debounced).

## Tests
- Unit/golden: serialize/parse round trip for bodies with no trailing newline, empty bodies, trailing blank lines, CRLF files, BOM, setext headings and code fences; marker-like line in a body refused; every parse error kind with its line; three-way plan (unchanged + disk changed → no write; changed + disk unchanged → write; both changed → conflict); restore keeps front matter, BOM, EOL.
- E2E: open a chapter as Scrivenings (content equals golden); an unedited save writes nothing (mtimes unchanged); edit one segment → only that file changes, front matter and CRLF kept; delete a marker → diagnostic, save refused, files untouched, `Restore marker` fixes it; underlying file changed on disk while the composite is clean → composite reloads; conflict refused; dirty underlying editor refused; trashed scribble refused; title change triggers auto-rename per setting; Open Scribble at Cursor lands at the right line; split inside a composite opens the scribble.

## Commit points (on main, in order, each green)
1. `Add composite document serializer` (core)
2. `Add composite file system provider` (open command, read, and safe save with all refusals: the provider never ships without them)
3. `Add composite marker decorations`
4. `Guard composite saves against marker edits` (live diagnostics, quick fixes, refusal buttons)
5. `Open the scribble at the cursor from Scrivenings` (navigation, split redirect, status bar total, outline follow)

Trailer: blank line + `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do NOT push. Do not touch docs/proces/. Do not install dependencies; if you think you need one, stop and report.

## Docs
New `docs/scrivenings.md` (task-oriented: open a chapter as one text, what the markers are and why not to touch them, what happens on save, conflicts and how to resolve them, what Scrivenings does not do). README features, CHANGELOG, docs/architecture.md.

## Done means
Full chain green (`lint`, `format:check`, `typecheck`, `test`, `build`, `test:e2e`), coverage ≥ 90% on `src/core/`, e2e green 5 times in a row (report the tally), `git status` clean.

## Report back
Commits; verification incl. the tally; decisions the brief left open (composite layout, URI scheme details, refusal wording), with reasons; anything fragile or not verified in a real UI.
```

## Tussenkomst: pauze en hervatting

Na drie van de vijf commit points vroeg Lars om een pauze:

> Pause when you have the opportunity to do so cleanly. Send this to running
> agents as well

Bericht van de manager aan de agent, letterlijk:

```text
The user asks to pause. Stop at the next clean point. If you are partway through a commit point and can finish it soon, finish it, make sure lint, typecheck and unit tests are green, and commit it. Otherwise leave the work uncommitted, but in a state you can describe. Either way, do not start the next commit point. Do not leave any e2e run or other background process running. Then report: which commits landed, what is uncommitted (files and how far along), whether `git status` is clean, and exactly where you would pick up again. Do not push.
```

De agent stopte na zijn derde commit, met een schone werkboom en een precieze
beschrijving van waar hij zou hernemen. De manager gaf Lars de stand van zaken
en twee punten uit het rapport die hij als zwak zag: twee meldingen bij een
geweigerde opslag, en niet-opgeslagen tekst na een herstart van VS Code die niet
meer op te slaan was.

Lars hervatte met één woord:

> Resumé

De manager hervatte dezelfde agent, die zijn context nog had, en gaf de twee
zwakke punten mee als extra opdracht. Bericht, letterlijk:

```text
The user says resume. Continue M8 where you stopped: HEAD is 5ab15c2, the tree is clean, and nothing ran in between. Do commit point 4 (`Guard composite saves against marker edits`), then commit point 5 (`Open the scribble at the cursor from Scrivenings`), as you described. Then run the 5-in-a-row e2e tally and send the final report described in the brief: all commits, verification, decisions left open by the brief, and anything fragile or not verified in a real UI. Same rules as before: run nothing in parallel with e2e, do not push, no dependency installs, do not touch docs/proces/.

Two things to look at while you're in this area, which may become QC findings otherwise:
- (a) A refused save shows two notifications. If VS Code's own error can carry the useful text, so Scribbles only shows its message with buttons when the save is explicit, do that. If it can't, keep it as is and explain why in the report.
- (b) After a restart with hot-exit unsaved text, the save is refused because the base is unknown. Make that refusal explain itself and offer a way out that keeps the writer's text. For example, a `Compare` showing the files' current text against the unsaved view, plus copying the view's text into the clipboard or a new untitled editor, so nothing typed is lost. Never guess a base.
```

## Resultaat

Vijf commits, volgens de commit points:

- `3f31b57` Add composite document serializer
- `2a61584` Add composite file system provider
- `5ab15c2` Add composite marker decorations
- `fb6bbc4` Guard composite saves against marker edits
- `c1fdfbc` Open the scribble at the cursor from Scrivenings

865 unit tests, 215 e2e-tests, coverage van `src/core/` 99,1%. De manager las de
kern van het opslaan zelf na: een segment dat niet gewijzigd is, wordt nooit
geschreven, en een gewijzigd segment waarvan het bestand intussen op schijf
veranderde, is een conflict. Daarna de keten en vijf e2e-runs na elkaar: vijf
keer groen.

De twee punten van de hervatting:

- **Twee meldingen bij een geweigerde opslag.** VS Code toont altijd zijn eigen
  melding als een file system provider een opslag weigert, en die kan geen
  knoppen dragen. De agent liet de fout van de provider de volledige uitleg
  meegeven, zodat ook die melding begrijpelijk is. Bij een expliciete opslag
  blijft de eigen melding met knoppen erbij; bij auto-save alleen als de reden
  nieuw is.
- **Na een herstart.** De opslag blijft geweigerd, want Scribbles weet niet op
  welke tekst de wijzigingen gemaakt zijn, en gokken is uitgesloten. De melding
  legt dat nu uit en biedt _Copy to New Editor_ en _Compare_, zodat geen getypt
  woord verloren gaat.

## Review

QC-brief, letterlijk:

```text
You are the QC reviewer for milestone M8 (Scrivenings: the editable composite view) of "Scribbles", a VS Code extension in /Users/lars/-work/programming/vscode-scribbles. Read-only review: do not edit repo files, do not commit, do not push, do not install anything, and do NOT run the e2e suite (another process is running it in a loop; running it concurrently corrupts both). Unit tests (`npx vitest run src/core`) and scratch scripts are fine; put scratch files only under /private/tmp/claude-501/s/702723154598/scratchpad/qc-m8/.

Read AGENTS.md, docs/agents/ux-conventions.md, docs/plan.md ("Key semantics": Composite), the implementation brief at /private/tmp/claude-501/s/702723154598/scratchpad/brief-M8.md, docs/scrivenings.md, then review the M8 diff: `git diff 56b6865..c1fdfbc -- src/ test/ package.json`. The core requirement: a save from the composite never loses, duplicates or misplaces a word, in any file, and never writes over newer text. When anything is ambiguous it must refuse, change nothing, and offer a way out.

865 unit tests and 215 e2e tests pass, so don't report coverage in general. Decisions already accepted (don't report unless they cause a concrete bug):
- A refused explicit save shows two notifications (VS Code's own can't carry buttons).
- After a hot-exit restart the save is refused, with Copy to New Editor, Compare and Revert.
- Split commands redirect to the scribble.
- Scribbles with missing files are left out of the view with a warning.
- Restore, undo save point and Get Latest Changes first save dirty Scrivenings views.
- stat's mtime changes only when the view text changes.
- Hot exit and the Overwrite dialog are only simulated in e2e.

Look for what the tests miss, in this priority order:
1. DATA LOSS / WRONG WRITE. Prove each finding with a scratch script against the real core functions (serializeComposite, parseComposite, planCompositeSave, restoreFile, segmentAt), or with a precise trace through the provider code.
   - Round trip: bodies that contain `<!--` comments, a marker of another id, marker-like lines inside code fences, `-->` alone, trailing whitespace, only blank lines, a body that is exactly `\n`, `\r` alone (old Mac), mixed EOL, BOM plus front matter, front matter without a body, a body starting with `---` or with a setext underline right after the marker, NUL characters, very long lines.
   - Edits at segment boundaries: typing right after a marker on the same line, deleting the layout line break, joining two segments, pasting a whole marker block, undo/redo in the editor across a save, multi-cursor edits touching two markers.
   - Restoring into a file: front matter changed on disk while the body is unchanged (must not be lost); the file renamed by auto-rename during the save; the same scribble appearing twice; a scribble in two open composites saved one after the other (the second must refuse or merge, never overwrite); a composite saved while its scribble's own editor is open and clean (the editor must reload, not later save stale text over it).
   - The base: when is it captured and cleared; can a stale base ever make a changed file look unchanged; VS Code event ordering; reload while dirty; save right after a reload.
   - Auto-rename on title change from a composite: collisions, and the composite's state after the rename.
   - Transaction rollback with several files, one failing midway.
2. BUG:
   - Diagnostics and quick fixes: does Restore marker put the marker in the right place in every case it offers it, and could it ever produce a valid-looking parse that assigns text to the wrong scribble?
   - Open Scribble at Cursor positions (front matter, BOM, CRLF, first and last line, marker line).
   - Outline follow and the M4 rule that edits never move the selection.
   - Status bar total; the split redirect; folding ranges; the `scribbles-composite-saved` scheme.
   - Tabs reopened after a VS Code restart (URI query decode, project not yet loaded).
   - Multi-root workspaces; a composite whose project is closed or removed.
3. SECURITY: the URI query carries a project key and ids. Can a crafted `scribbles-composite:` URI (from a link in a markdown preview, a command link in a hover, or another extension) read or write files outside the project, or outside the manifest's scribbles? Check the hover command link arguments too.
4. UX: violations of ux-conventions, confusing messages, wrong message levels, tab titles, decorations that hide text.
5. ROBUSTNESS: large composites (500 scribbles, 1 MB), performance of the per-keystroke parse, leaks of per-URI state when tabs close, unhandled rejections.

Report at most 12 findings, most severe first. For each give:
- file:line;
- a label (DATA-LOSS, WRONG-WRITE, SECURITY, BUG, UX, ROBUSTNESS, NIT);
- the concrete scenario as steps → actual vs expected, with the proof;
- a suggested fix in one or two sentences.

Skip style preferences.
```

Elf bevindingen, elk met een script tegen de echte kern of een precieze trace
door de provider. De manager draaide de bewijzen voor drie ervan zelf opnieuw.

- **Restore marker wiste tekst.** Wie aan het begin van een titel op Backspace
  drukt, plakt die titel achter de marker. De snelle fix "Restore marker"
  verving dan de hele regel door een nieuwe marker, en de titel was weg. Getypte
  tekst achter een marker verdween op dezelfde manier. De functie die de
  schrijver uit een probleem moest helpen, veroorzaakte er een erger.
- **Undo na een opslag kon tekst laten verdwijnen.** Na opslaan en Ctrl+Z kon de
  provider een oudere versie als basis aannemen. De volgende opslag schreef dan
  niets, de view laadde opnieuw, en de ongedaan gemaakte alinea was weg uit de
  view en van de schijf.
- **Front matter kapot.** Een bestand met alleen front matter en geen regeleinde
  op het einde kreeg de nieuwe tekst direct achter de afsluitende `---`. De
  metadata verdween daarmee uit de outline.
- **Restanten van een marker** (`<!-- scrib -->`, `scribble:b -->`) werden niet
  herkend. De fout verscheen op de verkeerde regel, en de fix liet het restant
  in de tekst staan, waarna het mee werd opgeslagen en geëxporteerd.
- Verder: een lege regel die verdween onder de cursor bij auto-save, automatisch
  hernoemen dat niet werkte met `files.autoSave: afterDelay`, Open Scribble at
  Cursor dat het verkeerde bestand opende bij een beschadigde marker, state die
  nooit werd opgeruimd, en twee kleinere randgevallen.

Eén bevinding nam de manager niet over zoals voorgesteld. Een verplaatste marker
(Alt+Pijl omhoog op de markerregel) verschuift tekst van de ene scène naar de
volgende. De reviewer stelde voor zo'n opslag te weigeren. Maar knippen aan het
einde van scène A en plakken aan het begin van scène B geeft exact hetzelfde
resultaat, en dat is een gewone bewerking in Scrivener. Weigeren zou die
blokkeren. De manager koos voor een melding na de opslag ("Moved text from 'A'
to 'B'") en een correctie van de documentatie, die beloofde dat zo'n opslag
geweigerd werd.

## Fixronde

Fixbrief, letterlijk:

```text
M8 fix round. A QC reviewer found the issues below. I re-ran the proofs for #1, #3 and #5 and confirmed them. Proof scripts are in /private/tmp/claude-501/s/702723154598/scratchpad/qc-m8/ (t1.ts to t7.ts); read them, but don't write there.

IMPORTANT: my own 5-run e2e loop on c1fdfbc is still finishing. Before you run e2e the first time, check that no test VS Code is running (`pgrep -f "\.vscode-test"` returns nothing) and wait if one is. After that the e2e slot is yours.

Rules as before:
- One concern per commit, imperative subjects, Co-Authored-By trailer.
- A regression test for each fix that fails without it (unit tests against the real core; e2e where the bug is in the provider).
- Update docs/scrivenings.md and the CHANGELOG.
- Do not push, do not install anything, do not touch docs/proces/.
- After each fix run lint, format, typecheck and unit; at the end run the full e2e 5 times in a row.
- Report per finding: commit, change, test.

1. DATA-LOSS. Restore marker deletes text joined onto a marker line (composite.ts:267-272, compositeGuard.ts:156-157). Backspace at the start of `# B` gives `<!-- scribble:b --># B`. The `replace: true` fix drops `# B`, and typed text after a marker is lost the same way (t1.ts). The fix must never delete user text:
   - exact marker + rest → `marker\nrest`;
   - text + marker → `text\nmarker`;
   - when a line can't be split unambiguously, offer only Revert.
   Also check the diagnostic message for this case.
2. DATA-LOSS. adoptClean (compositeFileSystem.ts:141-143, 333-344) can adopt an older served text as base after an undo across a save. Trace: save T1→T2, Ctrl+Z back to T1, a change event still reports isDirty=false, base becomes S1. The save then writes nothing, the view reloads to T2, and the undone paragraph is gone from view and disk. From change events, adopt only the newest served text, or re-check isDirty/version asynchronously before adopting. Never adopt a base that differs from what is on disk now for a segment the editor shows differently. Add an e2e: edit, save, undo, save → the undone text is on disk.
3. WRONG-WRITE. restoreFile (composite.ts:490-512): a file `---\ntitle: T\n---` without a final newline plus new body "Hello" gives `---\ntitle: T\n---Hello`. The front matter is broken and the metadata leaves the outline (t2.ts fmOnlyNoNl). Insert the file's EOL between the prefix and a non-empty body when the prefix doesn't end in a line break.
4. Moved marker (Alt+Up on a marker line, or drag-moving a block with a marker) parses OK and moves text between files (t3.ts). DECISION: don't refuse. The same result comes from cutting text at the end of A and pasting it at the start of B, which is a legitimate Scrivener-style edit. But:
   - (a) fix docs/scrivenings.md, which promises that moved markers are refused (only a changed marker order is refused);
   - (b) when a save is a pure boundary shift between adjacent segments (A_new+B_new equals A_base+B_base as text), show an information message after the save, "Moved text from 'A' to 'B'.", so an accidental Alt+Up is noticed. Undo in the editor then restores it.
5. BUG/WRONG-WRITE. Marker debris (composite.ts:112 MARKER_LIKE is anchored at line start, removedFix:395): `<!-- scrib -->`, `<!-- -->`, `scribble:b -->` or `Hello<!-- scribble:b -->` is not seen as a damaged marker. The diagnostic lands on the next marker's line, and Restore marker inserts a fresh marker while the debris stays in A's text and gets saved (t6.ts). Treat any line containing `<!--\s*scribble` anywhere, or `scribble:<id>` for an expected id, as a damaged marker: the diagnostic goes on that line, and the fix follows rule #1. Make sure a line that legitimately mentions "scribble" in prose isn't flagged (match only those marker fragments).
6. BUG/UX. Enter at the end of a segment whose file has no final newline, then auto-save: restoreFile strips the newline, nothing is written, the bump reloads the clean view, and the user's new empty line disappears under the cursor (t7.ts). Keep the file's trailing-newline convention only when the segment's end is unedited, and honour a line break the user typed. In any case, never reload a view because of a difference that is only trailing line breaks.
7. BUG. Auto-rename with `files.autoSave: afterDelay` (compositeFileSystem.ts:615-656, 671-673): `titleSaved` records the new title for a deferred save, so the scribble's own rename never happens. Don't call titleSaved for a deferred title (match scribbleCommands.ts:522), and apply pending renames on any non-delayed save, not only for changed segments. Add an e2e with afterDelay.
8. BUG. Open Scribble at Cursor, outline follow and the split redirect use segmentAt, which skips damaged markers. With B's marker damaged and the cursor in B's text, A opens at a clamped line. Make segmentAt aware of the parse errors (a damaged marker that names an id counts), or refuse with a message when the cursor is in a damaged region.
9. ROBUSTNESS. Per-URI state is never pruned (compositeFileSystem.ts:118, 81, 99-100, 244-262, 376-381; CompositeDecorations.drawn). Drop the state a short grace period after the last tab for that key closes (window.tabGroups.onDidChangeTabs), and stop queueChange for closed views.
10. NIT. A body starting with U+FEFF after front matter is stripped in the view but not in the base (composite.ts:173 vs compositeFileSystem.ts:239), so an untouched segment counts as changed and is rewritten, or causes false conflicts. Build both from the same text.
11. NIT. planCompositeSave: a changed segment whose disk body already equals the edited text is a conflict. Make it a no-op.

Order: 1, 2, 3, 5, 6 first (text safety), then 7, 8, 4, 10, 11, 9.
```

Elf fix-commits door dezelfde agent, elk met een regressietest. De agent
controleerde per test dat hij faalde met de fix weggezet (`git stash`), behalve
voor de twee bevindingen waarvan de test een nieuwe functie of melding aanroept.

- `0d07174` Keep text joined onto a marker line when restoring it
- `d1b6efc` Take only the newest served text as a composite's base
- `95ed74f` Start a body below front matter that ends without a line break
- `6ec7383` Treat marker remains anywhere on a line as a damaged marker
- `dabedbe` Save line breaks typed at the end of a scribble in Scrivenings
- `b91cdc2` Rename files for titles left waiting by a Scrivenings auto-save
- `072a2e7` Find the scribble at the cursor past damaged markers
- `a51b5fc` Say which text moved when a save moves a Scrivenings marker
- `507766c` Take a byte order mark after front matter out of the base too
- `52f40fe` Treat a Scrivenings change already on disk as no conflict
- `fdda786` Forget the state of Scrivenings views that are closed

De belangrijkste:

- **Restore marker** splitst tekst die op de markerregel terechtkwam naar een
  eigen regel, en wordt niet aangeboden als een beschadigde marker niet van
  tekst te onderscheiden valt. Dan blijft alleen _Revert_.
- **De basis** van een opslag is alleen nog de nieuwste tekst die de provider
  zelf leverde. Een undo naar een oudere versie telt zo altijd als wijziging.
- **Restanten van een marker** worden overal op een regel herkend. Gewoon proza
  met het woord "scribble" blijft ongemoeid.
- **Regeleindes:** een regeleinde dat de schrijver typt aan het einde van een
  scribble, wordt bewaard. De agent liet de oude regel ("houd de conventie van
  het bestand") volledig vallen in plaats van ze alleen te houden bij een
  onbewerkt einde: een onbewerkt einde is al gelijk aan het bestand.

De manager las de twee fixes voor dataverlies zelf na. Resultaat: 877 unit
tests, 220 e2e-tests, coverage 99,0%. De manager draaide de keten opnieuw en de
e2e-suite vijf keer na elkaar: vijf keer groen.

## Reflectie

- De riskantste functie had de meeste bevindingen met dataverlies, zoals het
  plan voorspelde. Opvallend: de ernstigste zat niet in het opslaan zelf, dat
  correct was, maar in de hulpfunctie die de schrijver uit een probleem moest
  halen. Een herstelactie verdient dezelfde argwaan als de actie die ze
  herstelt.
- De tweede fout (undo na opslaan) hing af van de volgorde waarin VS Code zijn
  events stuurt. De code bevatte zelf al een commentaar dat die volgorde
  onbetrouwbaar is, en toch vertrouwde de logica er half op. De reviewer las dat
  commentaar en trok de conclusie die de schrijver ervan niet trok.
- Een reviewer heeft niet altijd gelijk over de oplossing, ook als hij gelijk
  heeft over het probleem. De verplaatste marker was een echte observatie, maar
  weigeren zou een gewone bewerking blokkeren. De manager woog dat af tegen hoe
  Scrivener werkt en koos voor zichtbaar maken in plaats van verbieden.
- De pauze werkte zoals bedoeld: een agent die halverwege een mijlpaal stopt op
  een commit-grens, met een beschrijving van waar hij hervat, kan na uren verder
  alsof er niets gebeurde. Dezelfde agent hervatten in plaats van een nieuwe
  starten bespaarde het opnieuw lezen van de hele codebasis.
- Wat de tests niet zien: hoe de markers, de hover, het vouwen en de
  foutmeldingen er echt uitzien, en wat er gebeurt na een echte herstart van VS
  Code. Dat staat op de lijst met handmatige tests voor Lars.
