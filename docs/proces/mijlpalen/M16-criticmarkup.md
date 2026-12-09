# M16: CriticMarkup

## Aanleiding

CriticMarkup was de tweede functie die Lars vóór v0.2.0 wou (zie
[M15-links.md](M15-links.md)). Het interview voor M15 legde de grote lijnen al
vast: markeringen in de editor en de Scroll, commando's om te becommentariëren
en wijzigingen voor te stellen, een Review-view, en een export naar Word met
bijgehouden wijzigingen en opmerkingen (B140). Een export met open markeringen
vraagt wat ermee moet als de preset het niet zegt (B141). De re-import uit Word
kreeg een eigen mijlpaal, M17.

## Opdracht

De manager vulde de open details zelf in: wat precies een markering is (niet
over een lege regel, niet genest, een kapotte markering blijft tekst met een
waarschuwing), dat een opmerking die met `@Naam:` begint haar auteur noemt (de
re-import in M17 schrijft opmerkingen zo), dat Accept All en Reject All alleen
wijzigingen behandelen en opmerkingen laten staan, en hoe witruimte na het
weghalen van tekst opgeruimd wordt zonder ooit alinea's samen te voegen. De les
uit M15 kwam er letterlijk in: wie wijzigingen plant uit tekst die eerder
gelezen werd, moet vlak voor het toepassen opnieuw plannen.

Brief aan de implementatie-agent (Opus), letterlijk:

```text
You are the implementation agent for milestone M16 of Scribbler, a VS Code extension in /Users/lars/-work/programming/vscode-scribbles: a Scrivener-style outliner for plain markdown files, with split/merge, metadata, an editable composite view (the Scroll), export to pandoc-ready markdown, git save points, and (since M15) wikilinks with link upkeep. M16 adds revising and commenting with CriticMarkup (https://criticmarkup.com). M17 (re-importing a Word file an editor marked up) follows and builds on M16's Word export; then v0.2.0.

Read AGENTS.md, docs/agents/testing.md, docs/agents/ux-conventions.md and docs/agents/manifest-schema.md first, then the M16 section of docs/plan.md ("After v0.1.0"). M15 is the closest example of how a feature like this is wired: src/core/wikilinks.ts, src/extension/links/, `ScribbleFile.links` in src/extension/project/project.ts, and docs/links.md.

## The owner's decisions (settled, don't reopen)

- Format: CriticMarkup. Insertion `{++text++}`, deletion `{--text--}`, substitution `{~~old~>new~~}`, highlight with comment `{==text==}{>>note<<}`, comment at a point `{>>note<<}`.
- In scope: coloured marks in editors and the Scroll; a command to comment and commands to suggest changes; Accept and Reject for one change, a selection, a scribble, or several scribbles; word counts that skip comments and deletions; a view that lists open changes and comments; export to Word tracked changes and comments. Out of scope: revision colours per round (backlog), re-import (M17).
- Export: each preset gets an option for what happens to marks. When a preset doesn't set it and the export holds open marks, Scribbler asks at export time, and offers to save the choice in the preset so the next export doesn't ask. Exports without marks never ask.

## Decisions the manager filled in

- **What is a mark:** the five forms above, outside code spans, fenced and indented code, and HTML (comments included). A mark may span lines within one paragraph, heading, list item or table cell, but not a blank line and not a block boundary. Marks don't nest. A `{==…==}` without a following `{>>…<<}` is a plain highlight. An opening without a closing (or a mark that crosses a boundary or nests) is not a mark: it stays text, and gets a diagnostic. Escaped braces (`\{++`) are not marks.
- **Author in comments:** CriticMarkup has no author field. A comment whose text starts with `@Name:` (name up to 40 characters, no newline, no colon) names its author; the rest is the note. Scribbler's own commands write no author prefix. M17's re-import will write `{>>@Ed: note<<}`, so keep this in one core function.
- **Accept and reject:** insertion: accept keeps the text, reject removes it. Deletion: accept removes, reject keeps. Substitution: accept keeps the new side, reject the old. A comment is resolved (removed); resolving a highlight with a comment keeps the highlighted text. Accept All and Reject All handle changes only and leave comments; Resolve All Comments removes comments (keeping highlighted text). Removing text never leaves two spaces between words or a space before punctuation that wasn't there around the mark; a line that becomes empty because of it is removed only if it was not empty before (never join paragraphs).
- **Word counts:** count insertions, highlighted text and the new side of a substitution; leave out deletions, the old side of a substitution, and comments. This applies everywhere words are counted (src/core/wordcount.ts callers: outline, status bar, targets, Scroll word count, export stats, versions). Add `{` to the fast-path check `PLAIN_RISK`. Update docs/metadata.md.
- **Commands** (palette titles per ux-conventions; `…` only when they ask for input): Add Comment… (on a selection: highlight with comment; without: a comment at the cursor), Suggest Insertion… (at the cursor, asks the text), Suggest Deletion (wraps the selection), Suggest Replacement… (selection plus asked text); Accept Change, Reject Change, Resolve Comment (at the cursor, also as code actions/quick fixes on a mark); Accept All Changes, Reject All Changes, Resolve All Comments (the selection if there is one, else the active scribble; from the outline: the selected scribbles). In the editor context menu for scribbles and Scrolls, in a submenu "Review". The suggest commands work on text, so they also work in the Scroll. No keybindings unless one is clearly frequent (Add Comment): propose it in your report rather than adding several.
- **Applying changes:** in an editor (scribble or Scroll): a WorkspaceEdit on the document, so the editor's own Undo works. For several scribbles from the outline: one `applyEdit` transaction (src/extension/project/transaction.ts) with the usual handling of unsaved editors (`saveAction`), and an Undo button through `UndoStore` (src/extension/project/undo.ts) with a new kind, `review`, that M17 will reuse. Lesson from M15: any edit planned from text read earlier must be re-planned synchronously right before it is applied if the document changed meanwhile (see `editsStillApplying` and the stale-text fix in src/extension/links/linkUpkeep.ts).
- **Decorations:** insertions, deletions, substitution sides, highlights and comments each get their own look, with the mark characters (`{++`, `~>`, etc.) dimmed; follow src/extension/composite/compositeDecorations.ts (debounced, redraw on visible-editor changes). Colours via `contributes.colors` with defaults that reference existing theme colours (diff editor inserted/removed backgrounds and the like), and work in light, dark and high contrast. Deletions also get a strikethrough so the meaning doesn't rest on colour alone.
- **Diagnostics** for broken marks: severity Warning, source `Scribbler`, only in documents shown in an editor tab and in Scrolls, as M15 does for links (reuse that mechanism, don't build a second one).
- **Review view:** a tree `scribbler.review` in the Scribbler container (when a project is open), grouped per scribble in outline order, Trash left out. Each item shows the kind, a short excerpt and, for comments, the note (and author if any). Clicking opens the scribble and selects the mark. Context menu: Accept, Reject, Resolve; on a scribble group: Accept All, Reject All, Resolve All. An empty view uses `viewsWelcome`. Keep marks per scribble in the model alongside words and links (like `ScribbleFile.links`), read with the same pass, so the view doesn't read files on its own and follows unsaved text.
- **Export option:** preset field `critic: accept | reject | keep | word` in src/core/manifest/{types,parse,serialize}.ts and src/core/exportPresets.ts; applied in `render()` in src/core/compile.ts before the wikilink transform. `accept` and `reject` also drop comments and the highlight braces. `keep` leaves the text as written. Broken marks are left as text and counted in the export details. The export details always say how many changes and comments were open in what was exported.
  - Unset, and the export holds marks: ask with a quick pick (Accept all changes, Reject all changes, Keep the marks, and Word tracked changes only when the output is a .docx), then for a preset offer to save the choice in it (a manifest edit through the existing preset editing path, with the usual manifest checks). Cancel cancels the export. Ad hoc exports ask without the save step.
  - `word` is only valid for an export with a .docx output (a built-in docx format step, or Pandoc args that write a .docx): refused when the preset is saved or parsed with a clear message, and checked again before the export runs.
- **Word:** insertion → `[text]{.insertion author="…" date="…"}`; deletion → `.deletion`; substitution → deletion then insertion; highlight with comment → `[note]{.comment-start id="n" author="…" date="…"}text[]{.comment-end id="n"}`; comment at a point → a comment-start with an empty range right after it. Comment ids unique in the document. The date is the export time (ISO 8601, UTC). The author is the comment's `@Name:` if it has one, else the new setting `scribbler.review.author`, else git `user.name` (through the existing git wrapper), else no author attribute. Text inside the spans is escaped so brackets and braces can't end a span early. Verify the output against the local Pandoc 3.14 (pandoc to docx, then `pandoc --track-changes=all` back to markdown) and keep that as an e2e check (Pandoc is on every CI runner).
- **Wikilinks inside marks** stay links (in the editor and on export); a link inside a deletion that an `accept` export removes simply disappears.

## Commit points

Each commit carries its tests (unit in src/core, e2e where VS Code is involved) and the docs for what it adds. A new page docs/review.md ("Revising and commenting") is expected, linked from the README's documentation list; also update docs/export-and-pandoc.md (the `critic` option, Word), docs/manifest-reference.md and docs/agents/manifest-schema.md (the preset field and the setting), docs/metadata.md (word counts), docs/scroll.md, docs/architecture.md (new modules, view, context keys) and CHANGELOG.md `[Unreleased]`.

1. `Parse CriticMarkup`: new src/core/critic.ts. Finding marks with ranges (reuse the markdown-it token walk M15 uses to skip code and HTML), broken-mark detection, the `@Name:` author rule, and accept/reject/resolve transforms for one mark, a range, or all, with the whitespace rules above. Pure, fully unit-tested (CRLF, BOM, front matter, code, HTML, escapes, multi-line, lists, tables, headings, wikilinks inside marks).
2. `Leave comments and deletions out of word counts`.
3. `Colour CriticMarkup in editors and the Scroll` (decorations, `contributes.colors`).
4. `Warn about CriticMarkup that is not closed` (diagnostics).
5. `Add commands to comment and suggest changes`.
6. `Accept or reject changes` (single, selection, scribble, several scribbles; code actions; UndoStore kind `review`).
7. `Add a Review view of open changes and comments`.
8. `Add a CriticMarkup option to export presets` (`critic`, the ask-and-save flow, counts in the details).
9. `Export CriticMarkup as Word tracked changes and comments` (spans, author setting, docx validation).
10. `Document CriticMarkup in the README` (overview, settings row, docs list).

Split a commit further if it grows two concerns; keep the order unless a later one needs an earlier change.

## Tests that must exist (besides unit tests)

E2E (new suites under test/e2e/suite/, fixture project(s) as needed):
- decorations: the expected ranges per kind in a scribble and in the Scroll (through a test hook like `looks()` in compositeDecorations);
- each command in a scribble and in the Scroll; Accept/Reject/Resolve at the cursor and as code actions; Accept All on a selection and on a scribble; Accept All on several scribbles from the outline, one of them with unsaved edits (the save prompt), and Undo of that;
- text typed into a document between planning and applying an Accept All on several scribbles is not damaged;
- word counts with marks in the outline and status bar;
- the Review view's tree for a project with marks, clicking an item, and its context actions;
- the export quick pick (stubbed): each choice, Cancel, and Save in preset (the manifest then has `critic`); no question without marks; `word` refused without a .docx output;
- a Word export read back with `pandoc --track-changes=all` shows the expected insertion, deletion and comment spans with author and the comment text.

Tests must not depend on the order they run in or on the platform's file-name case rules (M15's Linux failure came from a test leaning on a file an earlier test changed). Waits wait on a product signal, never a fixed time.

## Rules

- Commit messages: imperative subject ≤ 72 chars, no trailing period, body when the why isn't obvious, one concern per commit, ending with:

  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
- Stage files by explicit path only. Never `git add -A`, `git add .` or `git add -u`.
- Do not push, tag, create releases or touch pull requests; the manager does that. Never amend a commit that is pushed; HEAD is 59d823a, pushed.
- Do not install anything without asking the manager first. If a permission is denied, stop and report it instead of working around it.
- Don't touch docs/proces/ or docs/backlog.md.
- Markdown through `npx prettier --write <file>` from inside the repo (never on whole directories).
- No em-dashes in docs or UI strings. UI strings follow docs/agents/ux-conventions.md.
- Code that must work on Windows too: CI runs unit and e2e on Windows. Compare URIs with the helpers in src/core/uriCompare.ts, never with raw `toString()`.
- Before starting an e2e run, check that none is running with a pattern that can't match its own command line (e.g. `pgrep -f "vscode-test/"`; another project's VS Code test may be running on this Mac: leave it alone and only make sure it isn't one of yours); never leave wait loops running when you report.
- After every commit: lint, format:check, typecheck, unit tests and build; macOS e2e for the suites touched. The full e2e suite (both configurations) before the final report.
- If something needs a decision that this brief doesn't settle (a behaviour change elsewhere, a new dependency, a setting beyond the one named), stop and ask the manager.
- If the owner pauses work, stop at a clean point: commit only finished and verified work, otherwise leave the tree as it is and report.

## Report back

The commit list; per commit what it does and how it is tested; deviations from this brief with reasons; anything left undone or found but not fixed (the manager decides whether it goes to the backlog); the local verification tally (unit count, coverage, e2e passing/pending per configuration).
```

## Resultaat

Tien commits, in de volgorde van de brief:

- dffc00e Parse CriticMarkup
- 71dc683 Leave comments and deletions out of word counts
- b214cab Colour CriticMarkup in editors and the Scroll
- a8b93d6 Warn about CriticMarkup that is not closed
- 187ca70 Add commands to comment and suggest changes
- 2387d25 Accept or reject changes
- 73883fc Add a Review view of open changes and comments
- 2d34107 Add a CriticMarkup option to export presets
- 82eba72 Export CriticMarkup as Word tracked changes and comments
- 5b3b4a1 Document CriticMarkup in the README

Lokaal: 1220 unit tests, coverage van `src/core` 98,3% van de regels; e2e 382
geslaagd en 0 overgeslagen, Restricted Mode 4. Een nieuwe pagina
`docs/review.md` beschrijft het geheel.

De agent week op een paar punten af van de brief. Het Undo-commando heet nu
"Undo Last Split, Merge, Import or Review". Accept All over meerdere scribbles
weigert een bestand dat intussen veranderde, in plaats van opnieuw te plannen.
Een nieuwe markering wordt ook getoetst op de blokstructuur, omdat een opmerking
op een markerregel van de Scroll de HTML-commentaar brak zonder dat de gewone
controle het zag. Twee voorstellen liet hij aan de manager: een sneltoets voor
Add Comment en een stap in de walkthrough.

## Review

De eerste CI-run (48185982316) faalde op één test op Linux, terwijl QC nog liep.
De Linux-runner installeert Pandoc 3.7 uit apt; macOS en Windows hebben 3.14.
Bij het teruglezen van de Word-export waren de spaties rond de bijgehouden
wijzigingen weg ("verydark"). De manager stuurde de agent meteen aan, met de
vraag om eerst uit te zoeken of dat aan de test lag of aan het product,
letterlijk:

```text
CI failed on Linux for 5b3b4a1 (pushed): e2e "Export CriticMarkup / Word tracked changes read back with pandoc" (test/e2e/suite/reviewExport.test.ts:183). The Linux runner installs pandoc 3.7.0.2 from apt (macOS and Windows use 3.14). Read back with 3.7, the spaces next to spans are gone: `The night was [very]{.insertion …}dark and [quite]{.deletion …}cold.` and `The sea lay still.[Add a scene here]{.comment-start …}`. Full Linux log: /private/tmp/claude-501/s/702723154598/scratchpad/m16log/ci-5b3b4a1-linux.log.

First find out whether this is the 3.7 reader dropping whitespace when reading back (the test's problem) or the 3.7 writer leaving the space out of the docx (a product problem: in Word the writer would see "verydark"). Check the document.xml that pandoc 3.7 writes, e.g. the xml:space="preserve" on runs with leading or trailing spaces. You can't install 3.7 locally without asking me. If you need it, tell me what, and reason from the pandoc changelog and source in the meantime. If the writer side is affected, change the span output so the text is right whatever pandoc version is used, for example by keeping leading and trailing whitespace outside the spans, with unit tests. Then make the e2e check version-independent where the difference is only how the reader prints it.

This is the start of the M16 fix round. The QC review is still running, and I'll send its findings when it reports. Commit this as its own commit(s) (same rules as your brief, nothing pushed), verify as before, and report when done. Then wait for the QC findings.
```

QC (Opus, alleen lezen) kreeg deze brief, letterlijk:

```text
You are the QC reviewer for milestone M16 of Scribbler, a VS Code extension in /Users/lars/-work/programming/vscode-scribbles (a Scrivener-style outliner for plain markdown files). M16 adds CriticMarkup: parsing, word counts, decorations, warnings, commands to comment and suggest, accept/reject/resolve, a Review view, and an export option `critic: accept | reject | keep | word`, where `word` turns marks into Pandoc spans that become Word tracked changes and comments. The implementation is the 10 commits 59d823a..5b3b4a1 on main (`git log 59d823a..5b3b4a1`, `git diff 59d823a..5b3b4a1`).

You are read-only: do not edit, commit, stage, install or push anything, and don't start e2e runs (the manager's CI does that). You may run read-only commands, unit tests (`npm test`, `npx vitest run <file>`), pandoc (3.14 is installed) and scratch probes in /private/tmp/claude-501/s/702723154598/scratchpad/qc-m16/ (create it). Never write inside the repository.

Read first: the implementation brief (/private/tmp/claude-501/s/702723154598/scratchpad/m16log/brief.md: it states the owner's decisions and the manager's), AGENTS.md, docs/agents/ux-conventions.md, docs/agents/testing.md. The agent's report, summarised by the manager:

- Deviations the agent made:
  (a) the undo command is renamed "Undo Last Split, Merge, Import or Review", with docs and e2e updated;
  (b) the multi-scribble Accept/Reject All transaction reads and plans inside `applyEdit` and refuses dirty files (with a save action) and files changed on disk, where the brief said to re-plan stale edits right before applying;
  (c) `newMarkChange` also compares a block-structure signature, because a comment on a Scroll marker line passed the re-parse check while breaking the HTML comment;
  (d) no separate substitution colour; the two sides reuse insertion and deletion colours;
  (e) `word` arrives only in commit 9;
  (f) choices not in the brief: Review view item actions open the scribble in a preview editor, apply a WorkspaceEdit and save afterwards if the file was clean; a project level in the view only with more than one project; group context values per content; Escape on the "save in preset" question cancels the export; ad hoc exports remember the answer for Run Last Export Again and Save as Preset…; in Word export a highlight without a comment keeps only its text; the question is asked after the export has read the project.
- Known and not fixed: the pre-export re-check of `word` without docx has no e2e (unreachable from the UI); `spanText` detects code spans roughly, so unusual backtick runs could leave a bracket unescaped; a Review view item action on a scribble that a dirty Scroll also shows is untested.
- Proposed, not done: a keybinding Cmd+Alt+M / Ctrl+Alt+M for Add Comment…; a walkthrough entry.

## What to check

1. **Brief compliance.** Every decision in the brief is implemented as stated. Judge each deviation (a)–(f): acceptable, or a defect? For (b): can text typed between planning and applying still be lost or misplaced on any path (single editor, selection, Scroll, outline multi-select, Review view item and group actions)?
2. **Never lose text.** Accept/reject/resolve on every path: open dirty editors, closed files, the Scroll (marks that span a Scroll marker? marks in a scribble shown in a dirty Scroll), Undo via UndoStore `review` (only where text still matches? after a second operation?), failures halfway. The whitespace tidy: never joins paragraphs, never eats text outside the mark, CRLF, marks at line start/end, at file start/end, adjacent marks, a mark that is a whole paragraph.
3. **Core correctness.** src/core/critic.ts and src/core/inlineSource.ts: offsets with BOM, CRLF, front matter, tables, lists, block quotes, headings, code spans and fences, HTML blocks and inline HTML, escapes, marks spanning lines, blank lines, nesting, `{~~a~>b~~}` with `~>` inside text, empty marks, marks next to wikilinks and links, `{==…==}{>>…<<}` pairing, `@Name:` parsing. The wikilinks refactor onto inlineSource.ts: any behaviour change for M15 (run its tests, and probe edge cases)? Word counts: substitution new side counted, old side and comments not; PLAIN_RISK fast path still right.
4. **Export.** `critic` in parse/serialize/presets; marks resolved before wikilinks and headings are read (a heading inside an insertion? a wikilink inside a deletion?); `stats.critic`; the quick pick flow and the save-in-preset path; ad hoc exports; `word` refused without docx at parse, save and run. Word spans: run real pandoc to docx and back with `--track-changes=all` on hostile input (brackets, quotes, backslashes, asterisks, markdown inside marks, marks across emphasis, a comment containing `<<` or `]`, multi-line marks, marks in headings, lists and tables). Comment ids unique; author resolution order; dates. Does unescaped text ever change the document outside the mark?
5. **Editor features.** Decorations debounced and correct after edits; diagnostics only in tabs (M15 mechanism); code actions only on a mark; commands on selection vs cursor; the Review view refreshes on unsaved edits and after file changes, Trash left out, viewsWelcome; any untrusted text rendered as markdown/HTML (hovers, tree tooltips)?
6. **Windows.** URI comparisons via src/core/uriCompare.ts, CRLF in all transforms.
7. **Performance.** Per keystroke: is anything project-wide (Review view rebuild, mark parse of all scribbles) run without debounce? Large books.
8. **UX and docs.** Messages per ux-conventions; docs/review.md and the other docs match behaviour exactly; CHANGELOG; README; package.json contributions (menus, when clauses, colors, settings).
9. **Tests.** Would the tests fail without the fix they claim to cover? Waits on timing rather than a product signal; anything likely flaky on slow Windows runners; order dependence between tests (an earlier test leaving files or settings behind: that bit us in M15).
10. **The proposals.** Should the Cmd+Alt+M keybinding go in (check conflicts with VS Code defaults on macOS, Windows and Linux)? Is a walkthrough entry worth it?

## Report

Findings ranked by severity (blocker / should fix / nit), each with: file:line, what's wrong, a concrete scenario or probe output that shows it, and a suggested fix. Then your verdict on deviations (a)–(f), each "known, not fixed" item (fix now, backlog, or fine as is) and the two proposals. Keep it factual; no praise section.
```

QC bundelde zijn probes met de esbuild van het project en las elke Word-export
terug met Pandoc 3.14. Twee blokkerende punten:

- Een markering waarvan de tekst met `[` begint, brak in een Word-export:
  `{++[[Scene Three]]++}` en `{++[@smith2020]++}` toonden in Word de ruwe
  attribuuttekst, en de bijgehouden wijziging was weg. De wikilinkstap las de
  span als link. De e2e-test had geen link of citaat in een markering.
- Een markering in een titelkop werd deel van de titel. Een opmerking op de kop
  `# Calm`, gevolgd door bewaren, hernoemde het bestand, en het bijwerken van
  links uit M15 herschreef elke `[[Calm]]` in het project naar de markup. De
  agent had zelf een test die precies dat deed (een opmerking op een kop in de
  Scroll), maar die keek niet naar de titel.

Verder vier punten om te herstellen (Word-opmerkingen met haakjes, markeringen
in voetnoten onzichtbaar, een lijst die na een aanvaarde schrapping een kop
werd, twee onbewaakte paden in de Review-view) en tien kleinere. Alle
afwijkingen vond QC aanvaardbaar. Over de sneltoets ging QC na dat VS Code 1.140
Cmd/Ctrl+Alt+M niet gebruikt.

De manager besliste over de titel: een titel leest de kop met de wijzigingen
verworpen en de opmerkingen weg (B155). Hij nam de sneltoets en de
walkthroughstap, en stuurde de rest terug, letterlijk:

```text
QC findings for M16: the fix round. Do these after the pandoc 3.7 fix, in commits of one concern each (same rules as your brief, nothing pushed). The probes that show each problem are in /private/tmp/claude-501/s/702723154598/scratchpad/qc-m16/probes/ (pN.ts, bundled with esbuild and run with node). Add a test for each fix that fails without it.

Fix now:

B1. `critic: word` breaks when a mark's text starts with `[`. `{++[[Scene Three]]++}` becomes `[[[Scene Three]]]{.insertion …}`, which the wikilink pass then misreads (p4: `On to \[Scene Three]{.insertion …} and gone]{.deletion …}`, a false "2 wikilinks lead to no scribble", and the target heading loses `{#scene-three}`). Citations break the same way (p13): `{++[@smith2020]++}` comes out as `@smith2020{.insertion author="A"}`, and Word shows the attribute text literally. Write the spans after the link transform, so links run on text where the marks are still marks or placeholders. A link inside a tracked insertion or deletion stays a link in Word. Add `{++[[X]]++}`, `{++[@key]++}` and `{~~[@a]~>[@b]~~}` to the unit tests and to the e2e Word round trip.

B2. A mark in a title heading becomes part of the scribble's title (p14): `# {==Calm==}{>>Better title?<<}` gives the title `{==Calm==}{>>Better title?<<}`. Saving then renames the file, and link upkeep rewrites every `[[Calm]]`. My decision: a scribble's title is its heading read with changes rejected and comments dropped, that is, the text as it stands before any suggestion. A pending suggestion or a comment never changes the title, never renames, and never triggers link upkeep. Accepting a change in the heading does change it, through the normal rename paths. Apply this wherever a title is derived from a heading: naming.ts, markdown.ts, the title index, TitleTracker and the Scroll save rename. Also apply it to the export's heading text and ids, which in an export follow the critic mode. Tests: unit tests, plus an e2e test where Add Comment on a heading and a save rename nothing and rewrite no links, while accepting a substitution in the heading and saving renames it and updates links. Document the rule in docs/review.md and docs/links.md.

S1. Word: the highlighted text between comment-start and comment-end isn't escaped (p11, p12). `{==see [1]==}{>>n<<}` writes `see [1][]{.comment-end …}`, which pandoc reads as a reference link, so the comment end is lost. `{==C:\dir\==}` shows literal text. Escape it with spanText, as QC checked: `[${spanText(text)}]{}` works.

S2. Marks in footnotes are invisible to critic.ts (p5): critic.ts:272 builds markdown-it without the footnote rule that wordcount.ts:33 has. `[^1]: {++x++}`, and indented footnote continuation paragraphs, give no marks, so the Review view, the commands, the diagnostics and accept/reject exports all miss them. Share the footnote rule. Fix wikilinks.ts the same way: M15 has the gap too, and it's the same helper.

S3. Accepting a deletion that is a whole list item's content can turn the line above into a setext heading (p1, p2). `Ingredients:\n- {--salt--}\n- pepper` becomes `Ingredients:\n-\n- pepper`, which renders as `<h2>Ingredients:</h2>`. In `tidy`, a line left as a bare list marker, a bare `#` heading marker or a bare `>` counts as emptied and is removed under the same rule as an empty line.

S4a. Review view item actions on a scribble that a dirty Scroll also shows: refuse them with the same `heldByScrolls` check and message the outline path uses.

S4b. `locateMark` falls back to "the mark at the same index, of the same kind" when the offset doesn't match, which can accept a different change after a quick edit. Require the mark's text to match too; otherwise refuse with the existing "is gone" message.

Nits to fix now:
- N1: media/walkthrough/import.md:11 still says "Undo Last Split, Merge or Import". Add the renamed undo command to CHANGELOG.
- N2: `isDirty` in reviewCommands.ts:545-549 and transaction.ts:362-365 compare `toString()`. Use the uriCompare helpers.
- N3: tidy treats `"` (and the curly opening quotes) as opening punctuation, and a non-breaking space as a space.
- N4: document in docs/review.md and docs/export-and-pandoc.md that a mark crossing emphasis puts literal asterisks in Word, and that comment notes are read as markdown.
- N6: cache `findMarks` per document version, shared by decorations, diagnostics and code actions (code actions run on every cursor move). ReviewProvider refreshes only when a scribble's marks actually changed.
- N7: Suggest Deletion on a selection that includes a block marker (list marker, `#`, `>`) shrinks the selection to the text after the marker. If nothing is left, refuse with a message.
- N8: the export details always log the mark counts (also zero, when the export ran the critic pass), or else make the docs match. Pick one and make docs and code agree.
- N9: reviewWarnings.test.ts reverts in teardown, so one failure doesn't cascade.
- N10: drop the unused `preferred` parameter in reviewCodeActions.ts:34.

Proposals, decided:
- Add the keybinding: Cmd+Alt+M on macOS and Ctrl+Alt+M on Windows and Linux for Add Comment…, with when `editorTextFocus && (scribbler.activeEditorIsScribble || resourceScheme == scribbler-scroll) && !editorReadonly`. In docs/review.md, say it matches Word and Google Docs and can be rebound. On Windows, Ctrl+Alt is AltGr, so on some layouts it takes over AltGr+M (µ on German).
- Add a walkthrough step "Revise and comment": Add Comment, Suggest, Accept and the Review view. Short, in the style of the existing steps. M17 will add re-import to it.

Leave for the backlog, not now: `spanText`'s rough code-span detection; `.mark` spans for plain highlights in Word (N5); askCritic compiling the export twice.

When done: full verification as before (unit, coverage, both e2e configurations, lint, format:check, typecheck, build), then report the new commit list, what each fixes and how it's tested, and the tallies.
```

Tweeëntwintig fix-commits:

- 842d1f8 Keep spaces at the edges of Word tracked changes
- 5885974 Check Word exports the same way on every pandoc version
- aeaf91e Write Word spans after the link transform
- fcd6c6e Escape the highlighted text of a Word comment
- 8cc7e53 Read titles from headings as they stand before suggestions
- c7cb98f Read footnotes the same way for marks, wikilinks and word counts
- 1a66ab7 Remove a line left with only its block markers after a mark goes
- b466e3b Refuse Review item actions on a scribble a dirty Scroll shows
- 4b8e407 Find a Review item's mark by place only when it holds the same text
- 90b451e Say in the docs that a dirty Scroll blocks Review item actions
- 896be08 Use the renamed undo command in the walkthrough and changelog
- b04758a Compare URIs with fileKey in the unsaved-changes checks
- 4875db1 Tidy around quotes and non-breaking spaces when a mark goes
- 7508fe8 Explain how Word shows markdown in notes and across a change
- dfa64e0 Drop the unused preferred flag from the review code actions
- 8a08118 Scan an open document's marks once per version
- 5a6b259 Redraw the Review view only when what it shows changed
- c064d7d Keep block markers out of a suggested deletion
- b04c016 Say that export details count marks only when there are some
- 3622cda Revert unsaved edits after each CriticMarkup warnings test
- 9d6f4fd Give Add Comment the shortcut Cmd+Alt+M (Ctrl+Alt+M)
- dd69283 Add a Revise and comment step to the walkthrough

De oorzaak van de Linux-fout kon de agent niet zelf testen zonder Pandoc 3.7 te
installeren, wat hij niet mocht zonder te vragen. Hij leidde uit de broncode af
dat de lezer van 3.7 spaties aan de rand van een span wegsnijdt, en schreef
spaties aan de rand voortaan als `&#32;`. Daarmee klopt de tekst ook in een
Word-bestand dat met 3.7 gemaakt is.

De agent meldde nog één punt zonder het te herstellen: een Word-opmerking zonder
auteur is ongeldig in OOXML, en Pandocs eigen lezer laat ze weg. De manager koos
een vaste naam, letterlijk:

```text
Decision on the authorless Word comment: when no author is found (no `@Name`, no `scribbler.review.author`, no git `user.name`), write `author="Unknown"`, on comments and also on insertion and deletion spans. OOXML requires w:author on w:ins and w:del too, so first check what pandoc writes there without an author. Keep the fallback name in one exported constant in core, so M17's re-import can read it back as "no author". Add a unit test, add the authorless case to the e2e readback, and say it in docs/review.md where the author order is described. Shortcut wording and walkthrough button: accepted as you did them. Commit as its own commit, verify (unit, lint, format:check, typecheck, build, and the review e2e suites), and report briefly.
```

- 88ccb63 Name an unknown author in a Word export that finds none

De laatste CI-run (48198840672, 88ccb63) was groen op alle vier de jobs: Linux
388 e2e-tests geslaagd en 1 overgeslagen, Windows 387 geslaagd en 2
overgeslagen, Restricted Mode op beide 4 geslaagd. Unit tests: 1238, coverage
van `src/core` 98,3% van de regels.

## Beslissingen

Zie B153 tot B160 in [beslissingen.md](../beslissingen.md).

## Reflectie

- De Linux-fout was dezelfde soort fout als in M15: een verschil tussen
  platformen dat op de Mac van de agent niet bestaat. Deze keer zat het niet in
  het bestandssysteem maar in de Pandoc-versie die de Linux-runner uit apt
  haalt. De manager had vooraf niet gezien dat de runners verschillende versies
  hebben; de brief voor M17 zegt het nu uitdrukkelijk.
- De vraag "is dit de test of het product?" bleek de juiste. Een test die de
  spaties niet meer controleert, was groen geworden en had een Word-document met
  "verydark" laten passeren voor wie een oudere Pandoc heeft.
- Beide blokkerende punten zaten op een kruispunt van twee mijlpalen:
  CriticMarkup met wikilinks, en CriticMarkup met het hernoemen uit M15. Elk
  deel apart was getest; de combinatie niet. QC vond ze door vijandige invoer te
  proberen die beide functies tegelijk raakt.
- De agent schreef zelf een test die een opmerking op een kop zette, en zag niet
  dat het bewaren daarna de titel veranderde. Een test die alleen naar de
  markering kijkt, mist wat er rond de markering gebeurt.
