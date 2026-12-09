# M17: Word-re-import

## Aanleiding

Lars koos in het interview voor M15 om ook de terugweg uit Word vóór v0.2.0 te
bouwen, tegen het advies in om ze naar de backlog te schuiven (B140). Een
redacteur krijgt een Word-bestand, werkt erin met bijgehouden wijzigingen en
opmerkingen, en stuurt het terug; Scribbler zet dat om in CriticMarkup in de
scribbles. Lars wou ook bewerkingen zonder bijhouden terugzien (B142), en in
scribbles die sinds de export veranderden plaatsen wat nog past (B143).

Een probe met Pandoc 3.14 vóór het plan toonde dat ids, bladwijzers en eigen
metadata een rondgang door Word niet overleven. Re-import moet scribbles dus
terugvinden door de tekst uit te lijnen met een bewaard record van de export
(B144).

## Opdracht

De manager besliste in de brief waar het record staat (`.scribbler/exports/`,
mee in de bewaarpunten, tien per Word-bestand), hoe tekst vergeleken wordt (drie
uitlijningen met één woorddiff zonder nieuwe dependency), en welke regel alles
bewaakt: alle nieuwe markeringen verwerpen moet de huidige tekst byte per byte
teruggeven, anders krijgt die scribble niets. Na M16 kwam er een blok bij met
wat die mijlpaal leerde: de oudere Pandoc op de Linux-runner, de auteur
`Unknown`, de titelregel B155, en dat QC zijn blokkerende punten vond waar twee
functies elkaar raken.

Brief aan de implementatie-agent (Opus), letterlijk:

```text
You are the implementation agent for milestone M17 of Scribbler, a VS Code extension in /Users/lars/-work/programming/vscode-scribbles: a Scrivener-style outliner for plain markdown files, with split/merge, metadata, an editable composite view (the Scroll), export to pandoc-ready markdown, git save points, wikilinks with link upkeep (M15) and CriticMarkup revising and commenting with Word export (M16). M17 is the last milestone before v0.2.0: a .docx that an editor marked up in Word comes back into the scribbles as CriticMarkup.

Read AGENTS.md, docs/agents/testing.md, docs/agents/ux-conventions.md and docs/agents/manifest-schema.md first, then the M17 section of docs/plan.md ("After v0.1.0"), docs/review.md and docs/export-and-pandoc.md. M16 is the code you build on: src/core/critic.ts (marks, `@Name:` authors, applying marks), src/core/inlineSource.ts (markdown-it text back to source offsets), the `critic: word` path in src/core/compile.ts, src/extension/export/exporter.ts, the multi-scribble transaction and UndoStore kind `review` (src/extension/project/transaction.ts, src/extension/project/undo.ts), and src/core/import.ts for the existing import flow with its plan preview (`markdownSafe` in src/core/util.ts).

## The owner's decisions (settled, don't reopen)

- What comes back: tracked changes and comments from Word, plus edits the editor made without tracking, found by comparing the document with what was exported. All of it becomes CriticMarkup in the scribbles; nothing is applied silently.
- A scribble that changed since the export: changes whose surrounding text is still there are placed; the rest is listed in a report.
- Applying is one transaction with Undo.
- The owner will do a real round trip through Microsoft Word after this milestone; your tests can only fake Word with Pandoc-made files, so be defensive about what real Word writes (see "Word is not Pandoc" below).

## What M16 taught that matters here

- CI's Linux runner has pandoc 3.7.0.2 (apt); macOS and Windows have 3.14. They differ in ways that hit you directly: 3.7's markdown reader trims spaces at the edges of a bracketed span (M16 now writes edge spaces as `&#32;`), and comment spans read back carry `id=` in 3.7 but `comment-id=` in 3.14. Expect more such differences in the JSON AST (`pandoc-api-version` differs too); read both.
- A Word export without an author writes `author="Unknown"` (`UNKNOWN_AUTHOR` in src/core/critic.ts). Read that author back as no author: no `@Unknown:` prefix.
- A title is read from its heading with changes rejected and comments dropped (decision B155), so marks M17 adds to a title heading never rename a scribble until accepted. Keep it that way.
- Footnotes are read through src/core/footnotes.ts by critic, wikilinks and word counts; use it when you read the compiled markdown as words.
- M16's QC found its two blockers where two features meet (marks with wikilinks and citations, marks in title headings). Test re-import against marks that contain wikilinks, citations, footnotes and headings.
- The walkthrough has a step "Revise and comment" (media/walkthrough/review.md). Add a sentence there about reading a reviewed Word file back.

## What was found before this brief (Pandoc 3.14 probes)

- `insertion`, `deletion`, `comment-start`/`comment-end` spans go to docx and come back from `pandoc -f docx --track-changes=all` as the same spans, with author and date.
- Heading ids, bookmark spans and custom YAML metadata do not survive the trip through docx (custom metadata is written to docProps/custom.xml, but the docx reader ignores it). So re-import cannot find scribbles by hidden markers: it lines the document's text up with a stored record of the export.

## Decisions the manager filled in

- **The export record.** Every export that produces a .docx (any preset or ad hoc export whose pandoc step writes a .docx, whatever its `critic` value: the usual case is a clean copy sent to an editor) writes a record:
  - Where: `.scribbler/exports/` in the project folder, one JSON file per export, named by export time and the docx file name (e.g. `2026-12-09T14-03-22Z-book.json`). The `.scribbler/` folder is outside the section folders, so it never shows as an unlisted scribble; make sure nothing in the outline, import, unlisted-file detection, file watchers or link upkeep picks it up. Records are part of the project: save points include them (a round trip can take weeks and may cross a restore or a second machine). Keep the 10 newest records per docx output path and delete older ones when a new record is written.
  - What: a format version, the export time, the preset name (or ad hoc), the docx path, the `critic` mode, the compiled markdown exactly as it was handed to pandoc, and per exported scribble its id, relative path, title, the source body as it was read for the export, and the range its content occupies in the compiled markdown. For `critic: word`, also enough to recognise the marks that were exported as Word changes and comments (their kind, text and position).
  - Writing the record never fails the export: if it can't be written, the export details say so in one line.
  - docs: a short section in docs/export-and-pandoc.md and docs/review.md, and a line in docs/git-save-points.md.
- **Reading the Word file (core, pure).** Run `pandoc -f docx --track-changes=all -t json` (through the existing pandoc runner, which handles workspace trust and a missing pandoc) and turn the JSON AST into a stream of words, each with its block index and annotations: inserted (author, date), deleted (author, date), inside comment n; plus the comments themselves (id, author, date, text, the range they cover or a point). Formatting (emphasis, strong, links, styles) is read as plain text. Footnotes, tables, lists and block quotes are walked in document order. Handle the pandoc API versions found on CI (Linux installs pandoc from apt, which is older than 3.14; macOS and Windows use 3.14): read the AST defensively, and don't depend on fields a version may lack. Unit tests use committed JSON fixtures; keep them small.
- **Lining up (core, pure).** A word-level diff aligns the document's "original" view (deletions kept, insertions left out) with the record's compiled markdown read as words (markdown-it plus inlineSource, so each word keeps its source offset; skip markup, front matter, heading attribute blocks, the export's own section headings if they are not scribble text). Normalise before comparing: Unicode NFKC, case kept, curly and straight quotes and apostrophes equal, `--`/`---` and en/em dashes equal, `...` and the ellipsis character equal, whitespace collapsed. Differences between the two are the untracked edits. Tracked changes and comments are carried through the same alignment. Then each change is mapped from the compiled markdown into the scribble's recorded source body (a second alignment, since the export transforms text: heading levels, wikilinks, resolved marks), and from there into the current file (a third alignment: recorded body against the file as it is now, open unsaved editors included). Write the diff once in core (no new dependency: a word-level Myers or patience diff you write and test; ask the manager before adding any package) and use it for all three.
- **What a change becomes.**
  - A tracked insertion → `{++text++}`, a tracked deletion → `{--text--}`, a deletion directly followed by an insertion at the same place → `{~~old~>new~~}`.
  - An untracked edit becomes the same marks.
  - A comment over a range → `{==text==}{>>@Author: note<<}`; a comment at a point → `{>>@Author: note<<}`; no author → no prefix. Use M16's one core function for the `@Name:` rule. Replies (Word comments that answer another comment) become separate comments after the one they answer.
  - Authors of tracked changes are not representable in CriticMarkup: leave them out of the marks; the plan preview and the report name who made which changes.
  - Marks never cross a block boundary and never nest (M16's rules). A change that spans paragraphs becomes one mark per paragraph; a whole inserted paragraph becomes its own paragraph with `{++…++}` in it; a whole deleted paragraph becomes `{--…--}` around its text, with the blank lines left as they were. A join or split of paragraphs that can't be expressed this way is listed as unplaced.
  - Marks are placed so the markdown around them keeps its meaning: never inside a code span, link destination, HTML, an attribute block, front matter or a wikilink's brackets; a change that cuts through inline markup (`*a b*` with only `b*` deleted) is widened to whole words and to whole constructs, or else listed as unplaced.
  - The invariant, checked in tests and at run time before applying: rejecting all newly added marks in a scribble gives back its current text byte for byte (re-import only adds marks), and `findMarks` reports no broken marks in the result. A scribble that fails the check gets no edits; its changes are listed as unplaced.
- **Marks that were already in the source.**
  - A change that overlaps an existing mark in the scribble is unplaced (no nesting).
  - For a `critic: word` export, a Word change or comment that matches one of the exported marks unchanged is that mark coming back, not a new one: skip it. An exported mark that is gone from the document (the editor accepted or rejected it in Word) is reported per scribble ("2 of your changes were accepted or rejected in Word; they are still open here"), not applied.
- **Scribbles.** A docx region that lines up with no exported scribble (text the export added, such as a title page, or text the editor added between scribbles) is attached to the nearest scribble before it as an insertion when it is clearly new text, otherwise listed. A scribble that has since been deleted, moved to the Trash or can't be found by id is listed. A scribble whose file was renamed or moved is found by id.
- **The command.** "Import Reviewed Word File…" in the palette (Scribbler category) and in the Scribbler view's title menu next to the export commands, enabled when a project is open; requires a trusted workspace (pandoc) and says so otherwise, the same way export does.
  1. Pick the .docx with an open dialog.
  2. Pick the export record: a quick pick of the project's records (time, preset, docx name), newest first, with the best text match preselected and marked; with no records, say that a Word file can only be read back after Scribbler has exported it, and stop. A record that matches the document badly (say, less than half its words line up) gets a warning before going on.
  3. Show the plan in a markdown preview (built with `markdownSafe`, like import's plan): per scribble the number of insertions, deletions, substitutions and comments with their authors, and the unplaced items with the reason and the text around them; plus the totals. Buttons: Apply, Cancel.
  4. Apply in one `applyEdit` transaction with UndoStore kind `review` (title shown in the Undo command as M16 renamed it), the usual handling of unsaved editors, and a refusal if a file changed on disk since the plan (as M16's multi-scribble Accept All does). Text typed after the plan was made must not be damaged: re-plan or refuse, as M16 does.
  5. Report: "Added N changes and M comments to K scribbles." with an Undo button, plus "Open Report" when items were unplaced; the report is a markdown preview listing every unplaced item with the scribble, the reason, the editor's text and the text around it, so the writer can apply it by hand.
- **Word is not Pandoc.** Real Word files have runs split at random places, smart quotes, non-breaking spaces, soft hyphens, field codes, `w:moveFrom`/`w:moveTo` for moved text, and comments whose ranges start and end in different paragraphs. Pandoc absorbs most of this, but your normalisation and the block-crossing rules must not assume tidy input. Make at least one fixture by hand-editing a Pandoc-made docx's XML (split runs, a comment across two paragraphs, a non-breaking space, a move) to show it doesn't break.

## Commit points

Each commit carries its tests (unit in src/core, e2e where VS Code is involved) and the docs for what it adds. Docs: a new section "Reading a reviewed Word file back" in docs/review.md, plus docs/export-and-pandoc.md, docs/git-save-points.md, docs/architecture.md, docs/manifest-reference.md (only if a setting or field is added: none is expected) and CHANGELOG.md `[Unreleased]`; README overview and docs list at the end.

1. `Keep a record of each Word export`
2. `Read a reviewed Word file into changes and comments` (core)
3. `Line up a reviewed document with its export` (core: the word diff and the first two alignments, untracked edits, tracked changes and comments mapped into recorded source bodies)
4. `Place review changes in scribbles that changed since the export` (core: the third alignment, placement rules, the invariant, unplaced reasons)
5. `Add the Import Reviewed Word File command`
6. `Document reading Word files back in the README`

Split a commit further if it grows two concerns; keep the order unless a later one needs an earlier change.

## Tests that must exist (besides unit tests)

E2E (new suite(s) under test/e2e/suite/, fixture project(s) as needed; Pandoc is on every CI runner):
- an export to docx writes a record with the expected scribbles and ranges, and old records beyond 10 per output are removed; an export without a .docx writes none;
- a round trip: export to docx, then fake an editor with a Pandoc-made docx (built from edited markdown with insertion, deletion and comment spans, plus an untracked edit and a comment reply), import it through the command with the dialogs stubbed, and check the CriticMarkup in the files byte for byte, the Undo, and the report;
- the same with one scribble edited after the export and one renamed: placed changes land, the unplaced one is in the report, the renamed scribble is found;
- a `critic: word` export whose marks come back unchanged adds nothing for them;
- one scribble open with unsaved edits during the import (the save prompt or the re-plan), and text typed between plan and apply is not damaged;
- no records: the message; Cancel at each step changes nothing.

Tests must not depend on the order they run in or on the platform's file-name case rules; waits wait on a product signal, never a fixed time. The Linux runner's pandoc is older than 3.14: if a test's expected output depends on the pandoc version, find out (run the e2e under the apt pandoc's behaviour by reasoning from its changelog, or make the check version-independent) rather than leaving it to CI.

## Rules

- Commit messages: imperative subject ≤ 72 chars, no trailing period, body when the why isn't obvious, one concern per commit, ending with:

  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
- Stage files by explicit path only. Never `git add -A`, `git add .` or `git add -u`.
- Do not push, tag, create releases or touch pull requests; the manager does that. Never amend a commit that is pushed; HEAD at your start is pushed.
- Do not install anything without asking the manager first. If a permission is denied, stop and report it instead of working around it.
- Don't touch docs/proces/ or docs/backlog.md.
- Markdown through `npx prettier --write <file>` from inside the repo (never on whole directories).
- No em-dashes in docs or UI strings. UI strings follow docs/agents/ux-conventions.md.
- Code that must work on Windows too: CI runs unit and e2e on Windows. Compare URIs with the helpers in src/core/uriCompare.ts, never with raw `toString()`. Paths in records are posix and relative to the project folder.
- Before starting an e2e run, check that none is running with a pattern that can't match its own command line (e.g. `pgrep -f "vscode-test/"`; another project's VS Code test may be running on this Mac: leave it alone and only make sure it isn't one of yours); never leave wait loops running when you report.
- After every commit: lint, format:check, typecheck, unit tests and build; macOS e2e for the suites touched. The full e2e suite (both configurations) before the final report.
- If something needs a decision that this brief doesn't settle (a behaviour change elsewhere, a new dependency, a setting), stop and ask the manager.
- If the owner pauses work, stop at a clean point: commit only finished and verified work, otherwise leave the tree as it is and report.

## Report back

The commit list; per commit what it does and how it is tested; deviations from this brief with reasons; anything left undone or found but not fixed (the manager decides whether it goes to the backlog); what a real Word round trip should check that your tests could not (a short list for the owner's manual test); the local verification tally (unit count, coverage, e2e passing/pending per configuration).
```

## Resultaat

Zeven commits:

- 367ed6c Keep a record of each Word export
- fe57e2e Read a reviewed Word file into changes and comments
- 85f8e58 Line up a reviewed document with its export
- 7b16b35 Write the soft hyphen in a docx reading test as an escape
- a4dfe0b Place review changes in scribbles that changed since the export
- 4f2e20e Add the Import Reviewed Word File command
- e83ef5c Document reading Word files back in the README

Lokaal: 1320 unit tests, coverage van `src/core` 97,5% van de regels; e2e 400
geslaagd, Restricted Mode 5. De eerste CI-run (48213034036) was groen op alle
vier de jobs, ook op Linux met Pandoc 3.7.

De agent week op negen punten af. Bijvoorbeeld: een editor met onbewaarde
wijzigingen wordt geweigerd met een Save-knop en het plan leest van schijf;
antwoorden op een opmerking worden geraden (een opmerking op dezelfde woorden);
tekst die de redacteur typt, wordt als markdown gelezen en niet ge-escaped. Hij
gaf een lijst mee van wat een echte rondgang door Word moet nagaan.

## Review

QC (Opus, alleen lezen) kreeg deze brief, letterlijk:

```text
You are the QC reviewer for milestone M17 of Scribbler, a VS Code extension in /Users/lars/-work/programming/vscode-scribbles (a Scrivener-style outliner for plain markdown files). M17 reads a .docx that an editor marked up in Word back into the scribbles as CriticMarkup: every docx export keeps a record, and the new command Import Reviewed Word File… lines the document up with that record, turns tracked changes, comments and untracked edits into marks, and places them in the scribbles, also in scribbles that changed since the export. The implementation is the 7 commits 99b76fe..e83ef5c on main (`git log 99b76fe..e83ef5c`, `git diff 99b76fe..e83ef5c`). This is the last milestone before the v0.2.0 release.

You are read-only: do not edit, commit, stage, install or push anything, and don't start e2e runs (the manager's CI does that). You may run read-only commands, unit tests (`npm test`, `npx vitest run <file>`), pandoc (3.14 is installed; CI's Linux runner has 3.7.0.2) and scratch probes in /private/tmp/claude-501/s/702723154598/scratchpad/qc-m17/ (create it). Never write inside the repository. You may build docx files with pandoc and hand-edit their XML (unzip/zip in your scratch folder) to imitate what real Word writes.

Read first: the implementation brief (/private/tmp/claude-501/s/702723154598/scratchpad/m17log/brief.md: it states the owner's decisions and the manager's), AGENTS.md, docs/agents/ux-conventions.md, docs/agents/testing.md, docs/review.md. The agent's report, summarised by the manager:

- New modules: src/core/exportRecord.ts, docxReview.ts (pandoc JSON to words, blocks and comments), markdownWords.ts, wordDiff.ts (Myers below a size, anchored on unique words above), reviewAlign.ts, reviewPlace.ts, reviewReport.ts; extension command in src/extension (find it via `scribbler.importReviewedWord`); `runPandoc` gained a `capture` option; fixtures under src/core/__fixtures__/.
- Deviations: (a) open editors with unsaved edits are refused with a Save button and the plan reads from disk; at Apply each file is read again and nothing is written if it differs or is dirty; (b) the menu entry sits in the view title overflow group next to Import Markdown; (c) "no broken marks" means no new broken marks; (d) replies are guessed: a comment on the same words as an earlier one; (e) a comment across paragraphs is trimmed to its first paragraph; (f) a change that cuts through formatting and can't be widened without taking other words goes to the report (reason `markup`), never split; (g) inserted text is not markdown-escaped (an editor typing `*` or `[` gets markdown); soft hyphens and zero-width characters removed, whitespace collapsed; (h) no records: refused before the file dialog; (i) title page and metadata are not read back.
- Known and not fixed: code blocks skipped on both sides, so edits inside them go unnoticed silently; two overlapping changes in one review: the later one gets reason `mark`, no own unit test; match scores computed for every record against the document, not measured for big records; Windows paths not checked end to end.

## What to check

1. **Brief compliance.** Every decision in the brief is implemented as stated. Judge each deviation (a)–(i). For (g): can unescaped inserted text break the scribble's markdown (a `#` at the start of a paragraph, `[[`, `{++`, `<!--`, a backtick, a `|` in a table, `---` on its own line)? Does the run-time invariant catch it, or does it silently change the document's structure?
2. **Never lose text.** The run-time invariant (reject all new marks gives back the current text byte for byte) is the safety net: is it actually checked before every write, on every path, against the text that is written? The Apply transaction: dirty files, files changed on disk, text typed between plan and apply, a scribble deleted or moved meanwhile, Undo kind `review` (only where text still matches; a second import before Undo). Can a failure halfway leave some scribbles changed and the report silent about it?
3. **Correctness of placement.** Probe hard with real docx files built by pandoc from edited markdown and with hand-edited XML: insertions at paragraph start and end, at scribble start and end, between scribbles; deletions of whole paragraphs and whole scribbles; substitutions over punctuation; comments on one word, on a heading, across paragraphs, at a point, replies; changes inside emphasis, links, wikilinks, footnotes, citations, lists, tables, block quotes, headings (a mark in a title heading must not rename: decision B155); repeated words and repeated paragraphs (alignment ambiguity: does a change land on the wrong copy?); smart quotes and dashes typed in Word; the scribble edited since the export (a change near the edit, a change in a removed paragraph); a renamed scribble; a scribble moved to the Trash since; `critic: word` exports with marks accepted or rejected in Word. Is anything placed in the wrong spot rather than reported?
4. **Reading Word.** docxReview.ts on what real Word writes: split runs, `w:moveFrom`/`w:moveTo`, comments spanning paragraphs, nested comments, NBSP, soft hyphens, field codes (TOC, page numbers), tracked changes inside tables and footnotes, a tracked paragraph mark (deleted paragraph break), images and captions. Pandoc 3.7 versus 3.14 JSON differences (Linux CI uses 3.7): does anything depend on 3.14 only?
5. **The record.** Written on every docx export, never on others; never fails the export; pruning per docx path (10); paths posix and relative; nothing in the outline, unlisted-file detection, file watchers, link upkeep, search or import picks up `.scribbler/`; save points include it as the brief says. Record size for a large book; what happens with records written by a future version (format version check)?
6. **Performance.** The word diff on a book-length manuscript (say 150k words) with scattered edits: time and memory; Myers' worst case; the anchored fallback quality. The match scoring of every record before the quick pick. Probe with a generated large document.
7. **UX and docs.** Messages per ux-conventions; the plan preview and report (built with `markdownSafe`: is every piece of editor-supplied text escaped? a comment containing markdown, HTML or a `command:` link?); docs/review.md, export-and-pandoc.md, git-save-points.md, architecture.md, README, CHANGELOG and the walkthrough match the behaviour exactly.
8. **Windows.** URI comparisons via src/core/uriCompare.ts, posix record paths, CRLF scribbles (offsets in placement and the invariant with CRLF files), BOM.
9. **Tests.** Would the tests fail without what they claim to cover? Fixtures that only pass with pandoc 3.14; waits on timing rather than product signals; order dependence between tests.

## Report

Findings ranked by severity (blocker / should fix / nit), each with: file:line, what's wrong, a concrete scenario or probe output that shows it, and a suggested fix. Then your verdict on deviations (a)–(i) and on each "known, not fixed" item (fix now, backlog, or fine as is). Finally: is this ready to release as v0.2.0 after the fixes you list, in your judgement? Keep it factual; no praise section.
```

QC bouwde de hele keten na in probes: compileren, record, Pandoc naar docx,
terug naar JSON, uitlijnen, plaatsen. Niets kon tekst verliezen: de controle, de
transactie en Undo hielden stand. Maar QC vond één blokkerend punt. Ook een
Word-bestand dat niemand had aangeraakt, kwam terug vol "bewerkingen zonder
bijhouden", overal waar Pandoc de markdown anders leest dan markdown-it:
citaties met citeproc (de sleutel vervangen door "(Smith 2020, 4)", de
bibliografie ingevoegd), bijschriften, wiskunde, super- en subscript, divs,
inline voetnoten, genummerde secties. Voor een academische schrijver is dat elke
rondgang. Daarnaast liepen zeven andere punten fout op gewone bewerkingen:
alinea's die over blokgrenzen gekoppeld werden, 31 nieuwe alinea's die tot één
substitutie samenvielen, tweemaal inlezen dat alles verdubbelde, 25 tot 30
seconden zonder voortgang op een boek van 150.000 woorden, en een restore die
records wiste. QC oordeelde: niet klaar voor v0.2.0.

De manager besliste over de basis: elke export leest het eigen Word-bestand
meteen terug en bewaart die woorden in het record. Re-import vergelijkt dan met
wat Pandoc echt schreef, niet met de markdown (B162). En een restore laat de
records staan (B163). De rest ging terug naar de agent, letterlijk:

```text
QC findings for M17: the fix round. CI on e83ef5c is green on all four jobs (run 48213034036). QC found nothing that loses text: the invariant, the Apply transaction and Undo hold. But untracked-edit detection places wrong marks, and Accept All would then corrupt the source, so this does not ship until the items below are fixed. The probes are in /private/tmp/claude-501/s/702723154598/scratchpad/qc-m17/src/ (p1–p20, perf*.ts, fuzz.ts). Run one with `/private/tmp/claude-501/s/702723154598/scratchpad/qc-m17/build.sh src/<file>.ts`; each runs the real pipeline through pandoc 3.14. Same rules as your brief: one concern per commit, a test with each fix that fails without it, stage by path, nothing pushed (everything up to e83ef5c is pushed: never amend).

## Blocker

1. Untracked edits are invented wherever pandoc and markdown-it read the markdown differently, even on an unchanged round trip (reviewAlign.ts:212-223 compares the document with `markdownWords(record.markdown)`). p6, p15 and p18 with an unchanged docx give: `--citeproc` citations replaced by rendered text, and the bibliography inserted as paragraphs; a figure caption inserted; `{~~$x^2$~>x^{2}~~}`; super- and subscript; fenced div markers deleted; an inline note mangled; a definition list's `:` deleted; `--number-sections` numbers inserted into headings. For a writer who uses citeproc this is the normal case.
   Fix, decided: take the baseline from the docx itself. At export time, after pandoc writes the .docx, read it back with the same reader (`-f docx --track-changes=all -t json`, through the same code as the import) and keep that word stream in the record. Untracked edits are the difference between the reviewed document's original view and that baseline. Map the baseline onto the compiled markdown with the existing alignment. Baseline words that map to nothing (rendered citations, bibliography, captions, section numbers) are `generated`: a change inside or touching generated text is not placed but listed with a reason that says so. Words that differ only because pandoc renders them (math, super/subscript) count as matched where the alignment pairs them. If reading the docx back at export time fails, the record says so, and import falls back to today's comparison with a warning in the plan. Old records without a baseline also fall back (bump the record format version and keep reading version 1).
   Tests: an unchanged round trip of a `critic: accept` export with citations (citeproc with a small bib), a figure with caption, a fenced div with custom-style, math, super/subscript, an inline note, a definition list and `--number-sections` adds nothing (unit, with committed fixtures, plus one e2e). The same document with one tracked and one untracked edit places exactly those.

## Should fix

2. Untracked paragraph deletions are matched across paragraph boundaries (reviewAlign.ts:220; p3, p4): an orphan "The" is left in its own paragraph, plus a bogus `join` item. Make the diff block-aware, either by diffing paragraph to paragraph first or with a cleanup that drops short matches whose neighbours are unmatched and in other blocks. Pick the one that is more robust and say why.
3. New paragraphs typed without tracking collapse into one substitution, and paragraph breaks are lost silently (reviewAlign.ts:545-560, `sameDocBlock` true when `last.d` is undefined; p14, p13 collapsed 31 paragraphs into one). Pair a deletion only with the inserted words of one document block; the remaining blocks become paragraph insertions, or a split is reported.
4. A point comment at the end of a paragraph lands after a new paragraph inserted at the same spot (reviewPlace.ts:543-553; p17). At the same offset, sort inline pieces before pieces that bring their own `\n\n`.
5. Deletions next to punctuation (reviewPlace.ts:385, 401; p5): " slowly" before a period gives `stairs {~~slowly.~>.~~}`; inserting a comma gives `{~~pears~>pears,~~}`; deleting the last word in emphasis before a comma goes to the report as `markup`. Trim the common character prefix and suffix and let a side become empty (then it's a pure deletion or insertion: `stairs{-- slowly--}.`, `pears{++,++}`). A deletion that ends at punctuation takes the space before it.
6. Reading the same docx twice duplicates content (p17). Skip an insertion or comment when an identical mark already sits at its target, and list it in the plan as already there. Also remember the SHA-256 of docx files read back (in the record) and warn before planning when the same file comes back again.
7. Scoring and alignment block the extension host with no progress (wordReviewCommands.ts:151, 356-361, 160, 199). Measured on 150k words: 8 s per unrelated record of the same size, and 25–30 s against a wrong record. Run reading, scoring and planning inside `withProgress` (cancellable), rank records with a cheap prefilter (e.g. shared word-shingle hashes) and run the full diff only for the best one or two. Fold in nit 19: Myers must not give up silently past 1000 steps; fall back to anchors.
8. Restore Project to Save Point and Go Back delete records written after that save point (src/core/git/project.ts:1034-1036 replaces the whole tree), contrary to docs/git-save-points.md:102. Decision: a restore or go-back leaves `.scribbler/exports/` exactly as it is on disk. Records are not manuscript text, and an export sent to an editor stays sent whatever you restore. Unit test in the git tests; fix the docs.

## Nits to fix now

9. exporter.ts:289: normalize the record's docx path (`normalizeOutput(target) ?? target`), so `./build/x.docx` and `build\x.docx` give the same posix path, stem, dialog folder and pruning group.
10. New paragraphs in CRLF files use `\r\n\r\n` (reviewPlace.ts:302, 313).
11. exportRecord.ts:137: when records exist but all have a newer format version, say they were written by a newer Scribbler. Reject `version: 0` and other invalid versions.
12. docs/review.md: a sentence saying that text the editor types is taken as markdown (so `*`, `[`, `#` at a paragraph start count), plus a sentence saying that edits inside code blocks are not read back. Escaping goes to the backlog.
13. reviewReport.ts:164 grammar ("1 item can't be placed: it is listed"); escape `*` and `_` in titles and authors with markdownSafe or the right helper.
14. reviewAlign.ts:373: match exported comments by text and position, with the author only as a tie-breaker, so Word's "remove personal information" (every author "Author") doesn't make them come back as new.
15. wordDiff.ts normalisation: U+2010, U+2011, U+2212 count as `-`.
16. Write the record as compact JSON (no pretty print).
17. Inserted text follows the scribble's quote style. If the scribble around the change uses straight quotes, Word's curly quotes become straight. Deleting a word mid-sentence leaves no double space after Accept. Reuse M16's tidy rules if they fit.
18. The report's "In the document" for a substitution shows the deleted and the inserted words separately.
- Add the missing unit test for two overlapping changes in one review (reason `mark`), unit tests for untracked paragraph deletion, insertion and split, and an e2e for a scribble moved to the Trash after the export.
- Pandoc 3.7 and `paragraph-insertion`/`paragraph-deletion`: find out from the pandoc changelog and source whether 3.7 emits them. If it doesn't, make sure a tracked split or join still ends up in the report on 3.7, not silently dropped.

For the backlog, not now: escaping inserted markdown (12), code blocks, comments resolved in Word (`w15:done`) coming back as open comments (I'll add it to the owner's manual test).

When done: full verification (unit, coverage, both e2e configurations, lint, format:check, typecheck, build). Report the new commits, what each fixes and how it is tested, the tallies, and an updated list of what the owner's real Word round trip should check.
```

Vijfentwintig fix-commits:

- 946fd0f Leave export records alone on restore and Go Back
- 6457106 Name the document of an export record one way
- 7421dd0 Write export records as compact JSON
- 4e0cec1 Refuse invalid record versions and name newer ones
- dd65770 Keep the Word document's own words in each export record
- 202025a Find untracked edits against the Word document's own words
- 140e3af Keep untracked edits from matching words across paragraphs
- 1a3e14b Keep new untracked paragraphs apart from the words they replace
- 4a50cd4 Keep a comment at a paragraph's end in front of a new paragraph
- e93716c Write a new paragraph's blank lines in the scribble's line endings
- caaa5f3 Mark only what differs when a change sits next to punctuation
- 460ef56 Write the editor's quotes in the scribble's quote style
- 34ab03e Test that accepting a placed deletion leaves one space
- 3f1974c Leave out insertions and comments a review already added
- 0dce122 Ask before reading the same reviewed file back twice
- 0a1bc50 Fall back on anchors where the exact word diff gives up
- af781fa Read Unicode hyphens and the minus sign as a plain hyphen
- df13dfc Read a reviewed file back without blocking on every record
- ea88811 Escape emphasis marks in names shown in plans and reports
- a80fd4a Say "it is listed" when one item of a review can't be placed
- 5d919f8 Show a substitution's two sides apart in the report's context
- ec08efc Know a Word export's own comments by text and place, not author
- 726ade3 Say that typed text is read as markdown and code is not read back
- 7547059 Test that the second of two overlapping review changes is listed
- cf29545 Test reading back changes to a scribble moved to the Trash since

De CI-run daarna (48229504806) was groen. Omdat de ronde zo groot was, liet de
manager dezelfde QC-agent, met zijn probes nog bij de hand, de ronde nakijken,
letterlijk:

```text
Please re-check the M17 fix round, still read-only. The 25 commits e83ef5c..cf29545 are on main and pushed: `git log e83ef5c..cf29545`. My fix list is /private/tmp/claude-501/s/702723154598/scratchpad/m17log/msg-fix.txt. In short:
- The baseline is now the docx read back at export time (record v2), with `generated` for pandoc-only words and a fallback for old records.
- `diffBlocks` cleans up matches across paragraphs; a deletion pairs with one document paragraph only.
- Changes next to punctuation are trimmed at character level.
- Changes already present are skipped, and a docx read twice is detected by SHA-256.
- `quickScore` prefilters with three-word runs, the full score runs for the top 2, all inside withProgress; Myers falls back to anchors.
- Restore and Go Back leave `.scribbler/exports/` alone.
- Also the nits.

The agent reports fuzz `{bad: 0, subopt: 0}` and expected output on p3, p5, p13, p14 and p17. It notes that your perf probe's random generator repeats, so quickScore scores the "wrong" book at about 90%.

Check:
1. Your blocker and items 2–8: really fixed, including the probes you didn't name above (p6, p15, p18, the perf probes with a proper generator).
2. New regressions from the fixes, especially in the safety net (invariant, Apply, Undo), in the baseline mapping (could `lineUpBaseline` pair words wrongly and place a mark on the wrong text?), in `diffBlocks` on repeated paragraphs, in the duplicate skipping (could it skip a genuinely new identical insertion?), and in restore keeping `.scribbler/exports` (any path where a restore now leaves the tree in a state git save points then misreport?).
3. Anything still in the way of releasing v0.2.0.

Report as before, but short: only findings, ranked, and your release verdict.
```

QC schreef er een property test bij: willekeurige bewerkingen op alinea's met
herhaalde woorden en herhaalde alinea's, daarna Accept All vergeleken met de
bewerkte tekst. 2800 gevallen, nul fout. Het blokkerende punt en de zeven andere
waren hersteld. Maar de fixes brachten twee nieuwe fouten mee: een emoji naast
een wijziging liet de import crashen, en een woord uit een gerenderde citatie
("Doe and Roe") kon gekoppeld worden aan hetzelfde woord in het proza, zodat een
wijziging op het verkeerde woord terechtkwam. De manager stuurde een tweede
ronde, letterlijk:

```text
M17 fix round 2: QC re-checked e83ef5c..cf29545. Your blocker and items 2–8 are fixed: a property test with 2800 random untracked edits gave 0 wrong results, and restore keeps the records with git status clean. CI on cf29545 is green on all four jobs (run 48229504806). The fix round brought in two new problems that block the release, plus a few smaller ones. QC's new probes are q1.ts–q5.ts and prop.ts in /private/tmp/claude-501/s/702723154598/scratchpad/qc-m17/src/ (same build.sh). Same rules: one concern per commit, a test that fails without the fix, stage by path, nothing pushed, no amending (cf29545 is pushed).

## Must fix

1. The import crashes on characters outside the BMP. In src/core/markdownWords.ts, `whole()` pushes one Char per code point while word text counts UTF-16 units, so `trimCommon` (reviewPlace.ts) reads past the end of `spans`.
   - Repro q3.ts: the scribble `See [[Harbour|the shore 🎉]]! Then more.`, where the editor changes `!` to `?`, gives `TypeError: Cannot read properties of undefined`.
   - q2.ts: an HTML entity `&#x1F389;` in a replaced range crashes the same way.
   - With a longer range, the shift can put a mark on the wrong characters while the invariant still passes.
   - Fix: push one Char per UTF-16 unit, and check the other places that build Char arrays for the same mistake. Unit tests with emoji in wikilinks, plain text and entities.
2. `lineUpBaseline` (reviewAlign.ts) can pair a word of a rendered citation with the same word in the prose. Repro q4.ts: the source `As @doe2019 and others agree` renders as `As Doe and Roe (2019) and others agree`, and the citation's "and" is matched to the prose's "and".
   - The editor's change to the real "and" is then listed as `generated`.
   - An edit to the rendered citation is placed on the prose: `@doe2019 {~~and~>&~~} others`, so Accept changes the wrong word.
   - Fix: where baseline words lie between source words that map to an unmatched atomic construct (citation, link, wikilink, math), break ties so the unmatched baseline words stay together at that construct, and prefer matching the later equal word in the prose. Or refuse a match whose neighbour on that side is an unmatched atomic construct when an equal word follows it. Pick the more robust option. Unit tests: q4, the same with "and" before the citation, and two citations in a row.

## Fix too (decided)

3. A change that touches words pandoc renders differently substitutes the rendered text (q5.ts, q1.ts). Deleting the comma after `H~2~O,` gives `{~~H~2~O,~>H2O~~}`, and Accept drops the subscript markup; the same happens with `$x^2$` and `x^2^`. Decision: for words paired only by the punctuation-blind (`bare`) match, list the change with reason `markup` and don't place it. A safe report beats a wrong Accept.
4. The duplicate skip is too wide. An insertion at the start of a paragraph is skipped when the same text is a mark at the end of the previous paragraph. Require the existing mark to be in the same block as the target.
5. `readBack` after Undo: when the import is undone, remove its hash from the record, so a later import doesn't ask "read back before". `rewriteRecord` must not recreate a record that was pruned while the plan was open, and it must write atomically (temp file, then rename, as the other writes do).

For the backlog, not now: record size with the baseline (about 3.1 MB per 150k words); about 4 s extra on a 150k-word export; edits inside an inline note `^[…]` listed as outside every scribble.

When done: full verification (unit, coverage, both e2e configurations, lint, format:check, typecheck, build). Report the commits briefly.
```

Zes commits:

- 34153dc Map each UTF-16 unit of a word to the source, emoji included
- f12826f Keep the words a citation renders to together at the citation
- 92bc6c1 List changes to words pandoc renders without their markup
- 0f796bb Skip an insertion as already there only in its own paragraph
- a59acf5 Rewrite a record atomically, and never bring a pruned one back
- d156e22 Forget a read-back when its import is undone

De manager draaide de probes van QC zelf op de nieuwe HEAD: de emoji-gevallen
worden geplaatst, de wijziging aan de citatie gaat als `generated` naar het
rapport, die aan `H~2~O` als `markup`; de property test (400 gevallen) en de
fuzz van de woorddiff gaven nul fouten.

Daarna liep CI op Windows mis, drie keer na elkaar en telkens in een andere
test: twee keer een linktest uit M15, één keer het opruimen van een tijdelijke
map in een oudere suite (EPERM). Linux en de unit tests bleven groen. Lars
pauzeerde het werk in die fase en liet daarna verdergaan. De manager bracht het
probleem stap voor stap terug tot iets meetbaars:

- de Windows-job was tien pushes op rij groen geweest tot cf29545, en de
  runner-image was ongewijzigd;
- een herhaling van cf29545 werd opnieuw groen, wat op een regressie in ronde 2
  wees;
- de agent ontdekte dat mocha de suites in omgekeerd alfabetische volgorde
  draait, dus de M17-suite eerst, en las de twee nieuwe tests daarin na: ze
  lieten niets achter;
- een tak met alleen die twee tests uitgeschakeld (draft-PR #4, nooit gemerged)
  werd groen, maar één run bewijst weinig.

Intussen voegde de agent diagnose toe aan de wachtende tests, en stelde hij twee
aanpassingen voor die alleen de tests raken: wachten tot de kopie die VS Code
van een bestand vasthoudt overeenkomt met de schijf (want dat leest het
bijwerken van links), en de gelinkte map na de suite laten staan in plaats van
ze te verwijderen terwijl VS Code ze misschien nog bekijkt. Met die twee commits
werd main drie keer na elkaar groen op Windows, mét de twee verdachte tests. De
oorzaak zat dus in die races, niet in ronde 2; het patroon groen-ervoor,
rood-erna was toeval.

- 9107cc7 Say what VS Code holds for a file when a link test fails
- 23ca416 Wait until VS Code's copy of a file matches the disk in link tests
- a693635 Leave the linked-out folder in the temp folder after its suite

De laatste CI-run (48257092280, a693635) was groen op alle vier de jobs, en de
Windows-job daarna nog twee keer: telkens 406 e2e-tests geslaagd en 3
overgeslagen, Restricted Mode 5. Linux 408 geslaagd en 1 overgeslagen. Unit
tests: 1351, coverage van `src/core` 97,5% van de regels.

## Beslissingen

Zie B161 tot B170 in [beslissingen.md](../beslissingen.md).

## Reflectie

- Het blokkerende punt zat in een aanname die de manager zelf in de brief
  schreef: vergelijk het Word-bestand met de gecompileerde markdown. Dat is
  alleen juist als Pandoc niets toevoegt of anders schrijft, en dat doet het
  wel, zeker met citeproc. De agent volgde de brief trouw. QC vond het door een
  rondgang zonder enige wijziging te proberen: de eenvoudigste test die er is,
  en die ontbrak.
- Een fix-ronde van vijfentwintig commits is zelf een nieuw stuk code. De
  hercontrole vond twee nieuwe fouten, één ervan een crash. Na een grote ronde
  hoort een tweede, kortere review.
- De property test van QC bewees meer dan alle voorbeeldtests samen: hij
  vergelijkt het resultaat van Accept All met wat de redacteur echt schreef,
  over duizenden willekeurige gevallen. Bij code die tekst uitlijnt, is dat de
  vraag die telt.
- Wat de tests niet kunnen nagaan, is hoe echte Word schrijft. Lars test dat na
  de release met de lijst uit het rapport van de agent.
- Drie rode Windows-runs in drie verschillende tests zagen eruit als een
  regressie, en de cijfers (tien keer groen ervoor, drie keer rood erna)
  ondersteunden dat. Het bleken oude races in tests die op Windows zelden
  toesloegen. De manager weigerde de timeouts op te trekken of tests opnieuw te
  laten proberen; de tests wachten nu op wat het product leest. Drie groene runs
  na elkaar was de drempel om te releasen, niet één.
