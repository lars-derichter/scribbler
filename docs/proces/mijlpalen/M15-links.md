# M15: Links

## Aanleiding

Na M14 vroeg Lars om twee functies uit de backlog vóór de release van v0.2.0:

> Close PR3.
>
> Before releasing v0.2 I want you to implement the wikilinks (with a mechanism
> to update them when a scribble is renamed or moved) and the criticmarkup.
>
> Same workflow as before: ask me questions, make a plan: use agents to do the
> development and qc and you are in charge as general manager.

Het ontwerp voor wikilinks stond al als beslist in de backlog. CriticMarkup was
nog een idee met open vragen. De manager liet twee Explore-agents (alleen lezen)
de code in kaart brengen: de hernoemings- en verplaatsingspaden, en de editor-
en exportkant. Daarna stelde hij Lars zeven vragen in twee rondes, en testte hij
met de lokale Pandoc 3.14 wat een Word-bestand overleeft.

## Interview

Ronde 1, letterlijk (vraag, opties, antwoord):

1. "Title wikilinks [[Title]] keep working when a scribble moves, because they
   don't hold a path. Ordinary relative links (e.g. [see](other-scene.md) or
   ../research/notes.md) do break: when a scribble moves to another section (its
   file changes folder, Trash included), and when a rename changes its file
   name. Should Scribbler fix those too?" Opties: "Yes, both kinds
   (Recommended)", "Wikilinks only". Lars: **"Yes, both kinds (Recommended)"**
2. "In heading mode, typing a new title heading and saving renames the scribble.
   When that happens and other scribbles link to the old title, what should
   Scribbler do?" Opties: "Rewrite, then report (Recommended)", "Ask first",
   "Setting, default rewrite". Lars: **"Rewrite, then report (Recommended)"**
3. "Which CriticMarkup parts belong in this milestone? Every option below
   includes the core: coloured marks in the editor and the Scroll, a Comment
   command, Accept and Reject (one change, a scribble, a selection), and word
   counts that skip comments and deletions. Pandoc 3.14 handles the Word round
   trip; I tested it here." Opties (meer dan één mogelijk): "Word export
   (Recommended)", "Comments list view (Recommended)", "Word re-import",
   "Revision colours". Lars: **"Word export (Recommended), Comments list view
   (Recommended), Word re-import"**
4. "What should an export do with CriticMarkup by default, when a preset doesn't
   say?" Opties: "Accept all, warn (Recommended)", "Keep marks", "Refuse while
   open". Lars, in eigen woorden: **"Give the choice."**

De manager had re-import afgeraden als groot en riskant. De probe gaf de
volgende vraag richting: Pandoc schrijft wijzigingen en opmerkingen correct naar
Word en leest ze terug, maar heading-ids, bladwijzers en eigen metadata komen
niet terug. Een re-import kan scribbles dus niet via verborgen merktekens
terugvinden, wel door de tekst uit te lijnen met een bewaard record van de
export.

Ronde 2, letterlijk:

1. "You answered "give the choice" for what an export does with CriticMarkup. I
   read it like this: each preset gets a `critic` option (accept / reject / keep
   / Word); when a preset doesn't set it and the export holds open marks,
   Scribbler asks at export time. Is that what you meant?" Opties: "Ask, offer
   to save (Recommended)", "Ask every time", "Preset setting only". Lars:
   **"Ask, offer to save (Recommended)"**
2. "When a marked-up .docx comes back, what should re-import bring into the
   scribbles?" Opties: "Tracked and plain edits (Recommended)", "Tracked changes
   only". Lars: **"Tracked and plain edits (Recommended)"**
3. "If a scribble changed after the export the editor worked on, what should
   re-import do with the editor's changes there?" Opties: "Place what fits, list
   rest (Recommended)", "Refuse that scribble". Lars: **"Place what fits, list
   rest (Recommended)"**

Het plan dat Lars goedkeurde: drie mijlpalen, M15 (links), M16 (CriticMarkup) en
M17 (Word-re-import), elk met een implementatie-agent, een QC-agent en een
fixronde. De manager sloot PR #3 en zette de mijlpalen in `docs/plan.md`
(fb95ce0); de twee backlogitems werden verwijzingen.

## Opdracht

De manager vulde de open details uit de backlog zelf in: hoe titels vergeleken
worden, dat een dubbelzinnige link een quick fix krijgt om een kandidaat te
hernoemen (de syntax kan niet naar één van twee gelijke titels wijzen), dat de
instelling alleen de editorhulp uitzet, en dat het bijwerken van links een
WorkspaceEdit ná de operatie is die de operatie nooit tegenhoudt.

Brief aan de implementatie-agent (Opus), letterlijk:

```text
You are the implementation agent for milestone M15 of Scribbler, a VS Code extension in /Users/lars/-work/programming/vscode-scribbles: a Scrivener-style outliner for plain markdown files, with split/merge, metadata, an editable composite view (the Scroll), export to pandoc-ready markdown, and git save points. M15 adds wikilinks (`[[Title]]`, `[[Title|shown]]`) and keeps links correct when a scribble is renamed or its file moves. M16 (CriticMarkup) and M17 (Word re-import) follow; then v0.2.0.

Read AGENTS.md, docs/agents/testing.md, docs/agents/ux-conventions.md and docs/agents/manifest-schema.md first, then the M15 section of docs/plan.md ("After v0.1.0"). The original backlog entry with the full design is in git: `git show b045c30:docs/backlog.md` (section "Wikilinks for internal links").

## The owner's decisions (settled, don't reopen)

- Syntax `[[Title]]` and `[[Title|shown text]]`, resolved by title within the project. Id-based links and `[[Title#Heading]]` are out.
- Renaming a title rewrites links to it across the project, on every rename path, and then reports "Updated N links in M scribbles" with an Undo button. No question first.
- When a scribble's file moves (another section, Trash, Restore) or is renamed (rename command, auto-rename), relative markdown links in that file and relative links to it in other scribbles are fixed too.
- Export default `crossref`; option `text`. `scribbler.wikilinks.enabled` (default true) exists to avoid duplicate suggestions next to Foam and similar extensions.
- _Create Scribble 'X'_ creates a sibling of the scribble holding the link.

## Decisions the manager filled in

- **Title matching:** NFKC, Unicode lower case, whitespace runs collapsed and trimmed, curly quotes and apostrophes (‘ ’ “ ” ‚ „ and the like) read as straight ones. All other punctuation counts. One function, used by resolution, completion, diagnostics, rewriting and export.
- **What is a link:** `[[` … `]]` on one line, target not empty, outside code spans, fenced and indented code, and HTML. `![[…]]` (Obsidian embeds) is not a Scribbler link: never resolved, warned about or rewritten. A backslash-escaped `\[[` is not a link. Titles containing `|`, `[[`, `]]` or a newline can't be linked: completion leaves them out.
- **Ambiguous links:** two scribbles with the same (normalised) title. The syntax can't point at one of them, so the quick fix offers _Rename 'X' in <section>…_ per candidate (running the normal rename flow), not "choose the target".
- **`scribbler.wikilinks.enabled: false`** turns off the editor features only: completion, document links, hover, diagnostics. Rename rewriting, relative link upkeep, backlinks in the Inspector and the export transform keep working, since the text still holds the links.
- **Where link updates apply:** all scribbles in the project, the Trash included (so a restored scribble keeps working links). Not unlisted files, not files outside section folders.
- **How updates are applied:** as a follow-up `vscode.WorkspaceEdit` after the rename or move transaction has committed, never inside `applyEdit` (its disk rewrites refuse unsaved editors and would block the move). An update failing never undoes or blocks the operation itself; it is reported.
  - A document that was clean before the update is saved after it; one with unsaved edits gets the edit and stays unsaved.
  - Report: "Updated N links in M scribbles" with an Undo button (sentence case, no "!"). Undo applies the inverse edit only where the text at each range is still what the update wrote; what it can't undo, it says. A rename that also renames the file (wikilinks plus relative links) gives one report and one Undo. No links touched: no message.
  - An open Scroll whose text has unsaved edits and contains a scribble that would be changed: leave that scribble's file alone and say so in the report (the Scroll would otherwise conflict on its next save). A clean open Scroll reloads from disk as it does today; verify that.
  - Links whose destination `rebaseLinks` can't place exactly (`unlocated`) are counted in the report as not updated.
- **Rename rules:**
  - Only links that resolved uniquely to the renamed scribble before the rename are rewritten. Links that were ambiguous stay as they are.
  - `[[old title|shown]]` becomes `[[New Title|shown]]`; `[[old title]]` becomes `[[New Title]]` (the new title as written).
  - If the new title is now shared with another scribble, the report adds that those links are ambiguous.
  - Rename paths to hook (verify there are no others): `renameScribbleTo` (src/extension/commands/scribbleCommands.ts:303, also used by the Inspector), `TitleTracker.renameAfterSave` (:509; heading typed and saved, and front-matter `title` edited by hand if that path covers it), the Scroll save's rename closure (src/extension/composite/compositeFileSystem.ts:723), and any metadata command that sets a title.
  - Merge: links to a scribble merged away are rewritten to the surviving scribble's title, through the same hook.
  - Never on outside changes: pull, restore, Go Back, undo of split/merge/import, edits by other programs.
- **Relative link rules:** for each moved or renamed file (old URI to new URI, all moves of one plan known together, so a link between two files that move together ends up right):
  - outgoing: rebase the moved file's relative link, image and reference destinations to its new folder (`rebaseLinks`, src/core/links.ts:99; `isRelativeDestination`, `relativePath`);
  - incoming: in every other scribble, relative destinations that resolved to the old path now point at the new one, `#fragment` and `?query` kept.
  - Absolute URLs, `#only` anchors and anything with a scheme are untouched (the existing helpers already decide this).
  - Import already rebases links of files it brings in (src/core/import.ts uses links.ts): make sure nothing is rebased twice.
- **Export (`crossref`):**
  - `[[Title|shown]]` becomes `[shown](#id)`; `[[Title]]` becomes `[Title as typed](#id)`.
  - The target heading gets an explicit `{#id}`, only on emitted headings that are link targets, in both title modes (heading in the body, or generated from front matter).
  - The id is a slug of the title, unique within the compiled document, using the existing slug helper.
  - Plain text (the shown text) when the target is unknown, ambiguous, in the Trash, not in this export, or exported without a heading (`emit: false` at its depth). The export details list how many links became plain text and why, like the other export warnings.
  - `text`: `[[Title|shown]]` becomes `shown`, `[[Title]]` becomes `Title` as typed.
  - Code is untouched. Brackets in shown text are escaped so the link stays a link.
- **Diagnostics:** severity Warning, source `Scribbler`, codes per kind (unknown, ambiguous, trash), in scribbles (not those in the Trash) and in open Scrolls. They update when titles change elsewhere in the project, not only when the document itself changes.
- **Import:** the import warning "uses wiki links ([[...]]), which stay as plain text" (src/core/import.ts:346) is no longer true. Replace it with a warning only for wikilinks whose target matches no title in the project after the import, and update docs/import.md:149 and the e2e fixture expectations (test/e2e/fixtures/import-notes/wiki.md).

## Commit points

Each commit carries its tests (unit in src/core, e2e where VS Code is involved) and the docs for what it adds. A new page docs/links.md for wikilinks and link upkeep is expected, linked from the README's documentation list; also update docs/outliner.md (rename, moves), docs/export-and-pandoc.md (`links`), docs/manifest-reference.md and docs/agents/manifest-schema.md (the preset field and the setting), the Inspector docs where they live, docs/scroll.md if the Scroll gets links, docs/architecture.md (new modules, context keys) and CHANGELOG.md `[Unreleased]`.

1. `Parse wikilinks and match them to titles`: new src/core/wikilinks.ts. Finding links with ranges (reuse the markdown-it token walk of src/core/links.ts / src/core/wordcount.ts to skip code and HTML), title normalisation, resolution against the project's scribbles (unique, ambiguous, missing, trash), rewriting old to new title. Pure, fully unit-tested (CRLF, BOM, front matter, code, escaped, embeds, odd titles).
2. `Keep an index of wikilinks per project`: extension side, fed by `Project.refreshFiles` change sets and open documents (Project doesn't keep bodies: src/extension/project/project.ts:375). No full reread on keystrokes; bounded read concurrency (reuse the helper M13 added for Scroll refreshes). Gives links per scribble and backlinks per target.
3. `Complete, open and preview wikilinks`: completion after `[[` (titles not in the Trash, detail: section and parent; works with auto-closed `]]`), `DocumentLinkProvider` (opens the target), hover (synopsis, status, label, words), for `file` scribbles and `scribbler-scroll` documents; setting `scribbler.wikilinks.enabled`.
4. `Warn about unknown, ambiguous and trashed link targets`: diagnostics plus quick fixes (_Create Scribble 'X'_ as sibling, _Rename 'X' in <section>…_), following src/extension/metadata/metaDiagnostics.ts.
5. `Warn at import only about wikilinks without a target` (the import change above).
6. `Update wikilinks when a scribble's title changes`: the shared update-and-report service (WorkspaceEdit, save the clean ones, report, Undo) and the rename hooks, merge included.
7. `Fix relative links when a scribble's file moves or is renamed`: hook in after transactions with moves (the `moves` of the `EditPlan`, src/extension/project/transaction.ts), and after the auto-rename and Scroll-save renames; section moves, Trash, Restore, drag and drop, Locate File, merge.
8. `Show backlinks in the Inspector`: optional field on `ScribblesState` (src/core/inspectorProtocol.ts), a "Linked from" block in src/webview/inspector.ts, an `openScribble` message validated in src/core/inspectorMessages.ts.
9. `Turn wikilinks into links on export`: preset option `links: crossref | text` in src/core/manifest/{types,parse,serialize}.ts and src/core/exportPresets.ts, applied in `render()` (src/core/compile.ts:441); ad hoc exports use `crossref`.
10. `Document wikilinks in the README`: overview line, docs list.

Split a commit further if it grows two concerns; keep the order unless a later one needs an earlier change.

## Tests that must exist (besides unit tests)

E2E (new suites under test/e2e/suite/, fixture projects as needed):
- rename by command, by typing the heading and saving, from the Inspector, and in the Scroll: links in other scribbles rewritten; a linking scribble with unsaved edits keeps them and gets the edit; Undo restores the links; an open dirty Scroll is skipped and reported;
- a move to another section, to the Trash and back, and an auto-rename: relative links in the moved file and to it are fixed both ways, `#fragment` kept;
- completion, document link and hover return what they should; diagnostics for unknown, ambiguous and trashed targets, and _Create Scribble_ makes a sibling;
- backlinks in the Inspector state;
- a `crossref` export, also run through Pandoc to HTML, whose anchors resolve (Pandoc is on every CI runner; skip with a clear reason when it's missing locally only if the existing export tests do the same).

## Rules

- Commit messages: imperative subject ≤ 72 chars, no trailing period, body when the why isn't obvious, one concern per commit, ending with:

  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
- Stage files by explicit path only. Never `git add -A`, `git add .` or `git add -u`.
- Do not push, tag, create releases or touch pull requests; the manager does that.
- Do not install anything without asking the manager first. If a permission is denied, stop and report it instead of working around it.
- Don't touch docs/proces/ or docs/backlog.md.
- Markdown through `npx prettier --write <file>` from inside the repo (never on whole directories).
- No em-dashes in docs or UI strings. UI strings follow docs/agents/ux-conventions.md.
- Code that must work on Windows too: CI runs unit and e2e on Windows. Compare URIs with the existing helpers (src/core/uriCompare.ts: `uriInside`, `comparableUri`), never with raw `toString()`; paths in links are posix.
- Before starting an e2e run, check that none is running with a pattern that can't match its own command line (e.g. `pgrep -f "vscode-test/"`); never leave wait loops running when you report.
- After every commit: lint, format:check, typecheck, unit tests and build; macOS e2e for the suites touched. The full e2e suite (both configurations) before the final report.
- If something needs a decision that this brief doesn't settle (a behaviour change elsewhere, a new dependency, a new setting beyond the one named), stop and ask the manager.

## Report back

The commit list; per commit what it does and how it is tested; deviations from this brief with reasons; anything left undone or found but not fixed (the manager decides whether it goes to the backlog); the local verification tally (unit count, e2e passing/pending per configuration).
```

## Resultaat

Tien commits, in de volgorde van de brief:

- 03a2ff4 Parse wikilinks and match them to titles
- 7812eb7 Keep an index of wikilinks per project
- 5d25c29 Complete, open and preview wikilinks
- b942ff1 Warn about unknown, ambiguous and trashed link targets
- 3bf068a Warn at import only about wikilinks without a target
- b2553d8 Update wikilinks when a scribble's title changes
- 20efbc9 Fix relative links when a scribble's file moves or is renamed
- 489147f Show backlinks in the Inspector
- a86c425 Turn wikilinks into links on export
- 2435b38 Document wikilinks in the README

Lokaal: 1125 unit tests, coverage van `src/core` 98,5% van de regels; e2e 335
geslaagd en 0 overgeslagen, Restricted Mode 4. De eerste CI-run (48119277358)
was groen op alle vier de jobs.

De agent week op zes punten af van de brief: een titel die ook in de Trash
voorkomt, maakte een link dubbelzinnig; een uitgestelde auto-save onthoudt de
titel niet meer als `autoRenameFiles` uit staat; tekst bewaren die Restore This
Version terugzette, telt als hernoeming; een bestemming die nog werkt, blijft
zoals ze geschreven is; verplaatsingen bij een import krijgen geen bijwerking
(import herschreef relatieve links nooit, het waarschuwde alleen); Locate File
en het neerzetten van bestanden uit de Explorer werken wel links bij.

## Review

QC (Opus, alleen lezen) kreeg deze brief, letterlijk:

```text
You are the QC reviewer for milestone M15 of Scribbler, a VS Code extension in /Users/lars/-work/programming/vscode-scribbles (a Scrivener-style outliner for plain markdown files). M15 adds wikilinks and keeps links correct when a scribble is renamed or its file moves. The implementation is the 10 commits fb95ce0..2435b38 on main (`git log fb95ce0..2435b38`, `git diff fb95ce0..2435b38`).

You are read-only: do not edit, commit, stage, install or push anything, and don't start e2e runs (the manager's CI does that). You may run read-only commands, unit tests (`npm test`, `npx vitest run <file>`), and scratch probes in /private/tmp/claude-501/s/702723154598/scratchpad/qc-m15/ (create it). Never write inside the repository.

Read first: the implementation brief (/private/tmp/claude-501/s/702723154598/scratchpad/m15log/brief.md: it states the owner's decisions and the manager's), AGENTS.md, docs/agents/ux-conventions.md, docs/agents/testing.md. The agent's report, summarised by the manager:

- Deviations the agent made: (a) a title shared with a scribble in the Trash makes links ambiguous, not "trash"; (b) in `TitleTracker` the dirty/delayed check now runs before the `autoRenameFiles`-off branch, so a delayed auto-save no longer records the title; (c) Restore This Version followed by a save counts as a rename and rewrites links; (d) after a move and back, a destination that still resolves is left as written (`../draft/calm.md#after` instead of `calm.md#after`); (e) import moves get no link upkeep (import never rebased links, it only warns); (f) Locate File and dropping unlisted project files are hooked too.
- Known and not fixed: rename prefilter misses links written by other programs before the watcher loads them; undoing a merge leaves relative links pointing at the Trash; merged text from another folder isn't rebased (pre-existing); an explicit `{#id}` could clash with a pandoc auto id of another heading; moves read every scribble (text prefilter, no index).

## What to check

1. **Brief compliance.** Every decision in the brief is implemented as stated, on every path it names (all rename paths, all move paths, merge). Judge each deviation (a)–(f): acceptable, or a defect? (c) needs care: the brief says link rewriting never runs on restore; decide whether a writer saving restored text is a "restore" or a deliberate title change, and what a writer would expect.
2. **Never lose text.** The link updates are WorkspaceEdits applied after the operation. Look hard at:
   - documents not open in an editor: does applying the edit leave hidden dirty documents or open editors behind? are they saved, and only when they were clean before?
   - a document the writer types in while the update runs (between edit and save);
   - Undo: does it only revert ranges still holding the update's text, and does it ever touch text the writer changed since? a second rename before Undo?
   - the Scroll: a dirty Scroll skipped, a clean one reloaded; a Scroll save that renames and rewrites links in members of the same Scroll;
   - failures halfway (a file deleted meanwhile, a save refused): reported, nothing half-written that the report hides.
3. **Correctness of the core.** src/core/wikilinks.ts and the new parts of src/core/links.ts (`linkEdits`, `relinkEdits`): code spans, fences, HTML, escapes, embeds, CRLF, BOM, front matter, tables, nested brackets, links that move together, `#fragment`/`?query`, `<...>` destinations, reference definitions, percent-encoded paths, case on case-insensitive file systems. Probe with unit-level scripts where useful.
4. **Export.** `links: crossref | text` in parse/serialize/presets; ids only on emitted target headings, unique; the `{#id}` clash the agent raised: is it real with pandoc 3.14 (test it), and how bad? Fallbacks to plain text with warnings; brackets escaped; title-mode frontmatter; `emit: false`; section titles; ad hoc exports.
5. **Editor features.** Completion with auto-closed `]]`, document links, hover (MarkdownString trust: any `command:` links enabled? any untrusted text rendered as markdown/HTML?), diagnostics refresh when titles change elsewhere, quick fixes (Create as sibling, Rename per candidate), setting off. Inspector backlinks: the `openScribble` message validated; webview escaping of titles.
6. **Windows.** URI and path comparisons via src/core/uriCompare.ts, posix paths in links, case-insensitive drive letters, CRLF.
7. **Performance.** Keystrokes: no project-wide work per keystroke; the index refresh and diagnostics debounced; moves reading every scribble: acceptable for a book of a few thousand scribbles?
8. **UX and docs.** Messages per ux-conventions (sentence case, single-quoted titles, no "!", buttons); docs/links.md and the other docs match the behaviour exactly; CHANGELOG; README.
9. **Tests.** Would the tests fail without the fix they claim to cover? Waits that depend on timing rather than a product signal; anything likely to be flaky on slow Windows runners.

## Report

Findings ranked by severity (blocker / should fix / nit), each with: file:line, what's wrong, a concrete scenario or probe output that shows it, and a suggested fix. Then your verdict on deviations (a)–(f) and on each "known, not fixed" item (fix now, backlog, or fine as is). Keep it factual; no praise section.
```

QC vond één blokkerend punt en acht punten om op te lossen, plus een reeks
kleinere:

- **Blokkerend:** de wijzigingen werden berekend op de tekst zoals die gelezen
  werd. Daarna las de code nog elke andere scribble, één voor één, voor de
  WorkspaceEdit toegepast werd. Wie in die tijd typte in een document met een
  link, kreeg de vervanging op de verkeerde plaats. Bij een verplaatsing in een
  boek van drieduizend scènes ging het om meer dan een halve seconde.
- Links naar bestandsnamen met een percent-escape met letters (`caf%C3%A9.md`)
  werden stil overgeslagen.
- Een kop met een attribuutblok (`# Appendix {.unnumbered}`) kreeg er een tweede
  achter, waarna Pandoc het blok als tekst toonde.
- Een expliciete `{#id}` kon botsen met de id die Pandoc zelf aan een andere kop
  geeft; QC bevestigde het met Pandoc 3.14.
- De afwijking over de Trash noemde QC een fout vanuit de schrijver: wie de oude
  "Chapter 1" weggooit en een nieuwe schrijft, ziet elke link als dubbelzinnig.
- Verplaatsingen lazen alle scribbles na elkaar, binnen de projectlock.
- Undo negeerde Scrolls met onbewaarde wijzigingen.
- De documentatie klopte op vier plaatsen niet, en één afwijking had geen test.

De andere vijf afwijkingen vond QC aanvaardbaar. De manager besliste zelf over
de Trash: één levende scribble wint van de Trash (B149). Vier punten gingen naar
de backlog. Al de rest ging terug naar de agent, letterlijk:

```text
M15 fix round: the QC review of fb95ce0..2435b38 is in; please fix the items below. CI on 2435b38 was green on all four jobs (run 48119277358). Same rules as your brief (stage by path, no push, no installs, don't touch docs/proces or docs/backlog, one concern per commit, tests with each fix, pgrep before e2e). Commit on top of 2435b38; never amend or rewrite: everything up to 2435b38 is pushed.

## Must fix

1. **Link edits computed from stale text.** linkUpkeep.ts plans edits from `document.getText()`/disk text, then awaits writability checks and reads of every other scribble before `workspace.applyEdit` (:111-155 vs :373-379; same in `undo`, :328-357). Keystrokes in between shift the text and the old ranges land on the wrong characters. Record `document.version` (or the text) per planned file, and right before `applyEdit`, with no await in between, recompute the edits synchronously for every file whose document changed or was opened since (findWikilinks, retitleEdits and relinkEdits are synchronous). Same in `undo`. Add a test that types into a linking document between planning and applying (an injectable hook or a pause point for tests is fine).

## Should fix

2. **Percent-encoded names with hex letters skipped silently.** links.ts:317 `mentionsAny` lower-cases the text but compares it with `encodePath(name, true)`, which keeps upper-case hex: `caf%C3%A9.md`, `%c3%a9`, `%5B` never rewritten and not counted as unlocated. Compare case-insensitively on the encoded form, or on decoded text. Unit test both hex cases.
3. **Export: `{#id}` after an existing attribute block.** compile.ts:817-838 `withAnchor` turns `# Appendix {.unnumbered}` into `# Appendix {.unnumbered} {#appendix-unnumbered}`, which pandoc 3.14 renders as literal text. If the heading already ends in an attribute block (`{...}`, `{-}`), put `#id` inside it (and keep an existing `#id` if there is one, as you already do). Golden test plus the pandoc HTML e2e check.
4. **`{#id}` clash with pandoc auto ids.** compile.ts:350 only reserves explicit ids and earlier slugs; pandoc gives an earlier heading without an id the auto id `the-storm` and then the link target's explicit `#the-storm` is a duplicate (pandoc warns, link goes to the first). Before choosing slugs, reserve the pandoc-style auto id of every emitted heading without an id of its own (pandoc's `auto_identifiers` rule: remove formatting, lower case, keep letters/digits/`_-.`, spaces to hyphens, strip up to the first letter, `section` if empty; plus pandoc's own `-1`, `-2` suffixing for repeats). Test with "The Storm!" and "The Storm" and a subheading.
5. **A title shared with a scribble in the Trash.** Manager's decision (it reads the owner's design as "two scribbles in the project", and the Trash is not where a writer looks): exactly one live scribble wins over any number in the Trash; only Trash matches gives `trash`; two or more live ones give `ambiguous`. This applies everywhere the resolver is used (diagnostics, rename rewriting, export, backlinks). Update docs/links.md.
6. **Moves read every scribble one at a time while holding the project lock** (linkUpkeep.ts:111-127). Read with the existing `mapLimited`, and run `assertWritable` (and the realpaths) only for files that actually get edits. This also narrows the window in 1.
7. **Undo ignores dirty Scrolls** (linkUpkeep.ts:323-365). Apply the same `heldByScrolls` check in Undo and report what it left alone.
8. **Docs out of step** (docs/links.md and where relevant):
   - with `afterDelay` auto-save, links follow on the next save you make yourself (deviation b);
   - "Changes from outside … Restore": say Restore Project to Save Point, and that saving text restored with Restore This Version counts as a title change (deviation c);
   - a scribble in the Trash doesn't make a link ambiguous (item 5);
   - the unlocated reasons: code spans, links split over lines, links in table cells (always unlocated now: `| [c](calm.md) |`), and the cases in item 11;
   - dropping unlisted project files from the Explorer counts as a move (deviation f).
9. **Deviation (b) has no test.** Add one: `autoRenameFiles` off plus a delayed auto-save, then a save you make yourself updates the links. Also close the gap QC found: if the document is closed and reopened before that save, `remember()` overwrites the old title and the link update is lost. Keep the last saved title across close/reopen (or decide it from disk) so the update still happens.

## Nits to fix too

10. **Case on macOS.** `foldCase` is on only for win32 (linkUpkeep.ts:101); on default APFS (case-insensitive) a working `[c](Calm.md)` isn't updated when calm.md moves. Fold case on darwin as well (match the platform's default; a case-sensitive APFS volume is rare and folding only widens matching to a link that would otherwise break).
11. **Silent skips in `relinkEdits` must be counted as unlocated, not dropped:** a footnote that starts with a link (`[^1]: [c](calm.md)`, read as a reference definition) and a destination with escaped parentheses (`calm\(1\).md`). If you can locate them correctly instead, better.
12. **Export edge cases:** shown text ending in `\` (`[[B|a \]]` gives `[a \](#b)]`) must stay a valid link; a wikilink inside a markdown link's text (`[see [[A]]](foo.md)`) exports as plain text, not a nested link; `[[A]](foo.md)` is a CommonMark link with text `[A]`, not a wikilink: don't resolve, warn about or rewrite it.
13. **Unlinkable new title.** `retargetEdits` (wikilinks.ts:466) silently leaves links alone when the new title can't be linked (contains `|`, `[[`, `]]`). Say so in the report.
14. **Save failure message** "Could not save draft/calm.md: the change is in the editor, unsaved." Name the scribble by its title in single quotes, and give an Open button (the document is often hidden, with no editor).
15. **Undo message repeats itself** ("Nothing to undo: the links changed since. 2 links changed since, so …"). One clear sentence.
16. **Problems panel noise.** Hidden documents opened by the WorkspaceEdit get link diagnostics. Diagnose only documents shown in an editor tab (and Scrolls), and clear diagnostics when a document's last tab closes, if that matches how metaDiagnostics behaves; if metaDiagnostics does the same thing, fix both or neither, and say which.
17. **Windows URI comparison** in src/extension/project/undo.ts:139: use the uriCompare helpers instead of `uri.toString()`.
18. **Import warning flood.** One warning per file with unknown wikilinks; past three files, combine into one line with a count and the first few names.
19. **Angle-bracket destinations** keep their style: `<my note.md>` becomes `<../notes/my note.md>`, not percent-encoded.
20. **Completion range.** Replace up to the closing `]]` (or the `|`) after the cursor, so picking inside `[[The St|orm]]` doesn't give `...Stormorm]]`.
21. **E2E tests:** "Not in a scribble in the Trash" (wikilinks.test.ts:354-356) must wait for a product signal that diagnostics were computed, not pass however late they come; the setting-off test also checks completion and diagnostics.

Left out on purpose (the manager puts these in the backlog): undo of a merge leaving relative links at the Trash; merged text from another folder not rebased; a wikilink inside inline math (`$[[B]]$`); the rename prefilter missing links written by another program before the watcher reads them.

Report as before: commits, what each fixes and how it's tested, anything you didn't fix and why, local tally (unit, coverage, full e2e both configurations).
```

Tweeëntwintig fix-commits:

- 3f66ae2 Let one live scribble win a title over the Trash
- d9240cc Find moved files linked with lower-case percent escapes
- 9e01428 Fix links in footnotes and with escaped parentheses
- 033fcda Keep angle-bracket link destinations readable when they move
- 9a14fd2 Match moved files whatever their case on macOS too
- 4914bcb Read scribbles a few at a time when links follow a move
- 65bc955 Plan link edits again on text typed into since it was read
- f9daa8d Leave a dirty Scroll's scribbles alone when undoing a link update
- a442b47 Say in one sentence why a link Undo did nothing
- 71a3aea Say so when a new title cannot be linked to
- 932a061 Name an unsaved scribble by title and offer to open it
- 332c0c7 Keep a waiting title change when its document is reopened
- a284315 Put a heading's id into the attribute block it has already
- f721513 Keep export ids clear of the ids pandoc makes up for headings
- f17f916 Export wikilinks next to markdown links as pandoc reads them
- 1182265 Match refreshed undo files by comparable URI
- 150a787 Sum up unknown wikilinks in one warning past three imported files
- f036085 Replace the rest of a title when a link completion is picked inside it
- acbdbf9 Warn about links only in documents shown in an editor tab
- 2123d5a Wait for link warnings to be worked out before checking there are none
- cbac0a5 Bring the links documentation in step with what link upkeep does
- 9e00465 Name table cells among the reasons a link was left as written

De CI-run daarna (48138613603) faalde op één e2e-test op Linux. De agent vond de
oorzaak: de test leunde op een bestand dat een eerdere test achterliet, met een
link `Calm.md` naar `calm.md`. Op macOS en Windows maakt hoofdletter of kleine
letter niet uit en werd die link bijgewerkt; op Linux wijst hij nergens naar en
bleef hij terecht staan. Het product deed het goed, de test niet. Dezelfde test
werd op Windows zonder reden overgeslagen. Lars pauzeerde het werk op dat
moment; de agent stopte vóór hij iets veranderde. Na "continue" volgde één
commit:

- f3046c7 Make the unsaved-file link test independent of test order and platform

De laatste CI-run (48167017694, f3046c7) was groen op alle vier de jobs: Linux
342 e2e-tests geslaagd en 1 overgeslagen, Windows 341 geslaagd en 2 overgeslagen
(dezelfde twee exporttests als na M14), Restricted Mode op beide 4 geslaagd.
Unit tests: 1141, coverage van `src/core` 98,3% van de regels.

## Beslissingen

Zie B137 tot B152 in [beslissingen.md](../beslissingen.md). B140 tot B144 gelden
voor M16 en M17, maar vielen in hetzelfde interview.

## Reflectie

- Het ontwerp in de backlog liet open details over, en de manager vulde ze in de
  brief in. Eén ervan bleek bij de bouw niet te kloppen met wat de schrijver
  verwacht: de backlog sprak van "de link kiezen" bij twee gelijke titels, maar
  de syntax kan dat niet uitdrukken. Een brief die zo'n detail beslist in plaats
  van het open te laten, voorkomt dat een agent zelf iets verzint.
- De blokkerende fout zat niet in de logica maar in de tijd ertussen. Alle
  functies waren correct en getest; het probleem was een `await` tussen lezen en
  schrijven. QC vond het door te vragen wat er gebeurt als de schrijver typt
  terwijl de update loopt. Dat soort vraag hoort in elke QC-brief voor code die
  tekst van de schrijver wijzigt.
- De agent maakte op eigen houtje een productbeslissing (de Trash) en meldde het
  netjes als afwijking. QC zag dat het voor de schrijver verkeerd uitpakte.
  Melden werkt; het oordeel blijft bij de manager en Lars.
- De falende Linux-test toont waarom drie platformen in CI nodig zijn: twee van
  de drie negeren hoofdletters in bestandsnamen. Een test die op macOS slaagt,
  kan steunen op een gedrag dat Linux niet heeft.
- Lars pauzeerde midden in een ronde. Omdat de agent alleen gecommit werk mag
  achterlaten of de werkboom schoon houdt, kon het werk zonder verlies stoppen
  en later weer verder.
