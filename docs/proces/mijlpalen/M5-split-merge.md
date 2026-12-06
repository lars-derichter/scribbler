# M5: Splitsen en samenvoegen

## Opdracht

Na de afronding van M4 ging de manager zonder pauze verder, zoals Lars gevraagd
had:

> Resume and resume all agents that were running before the interruption. Finish
> M4 and then continue work on M5 and further.

Brief aan de implementatie-agent (Opus), letterlijk:

```text
You are the implementation agent for milestone M5 (split and merge) of "Scribbles", a VS Code extension in /Users/lars/-work/programming/vscode-scribbles. Read AGENTS.md, docs/plan.md, docs/architecture.md, docs/agents/ux-conventions.md (mandatory), docs/agents/testing.md, docs/outliner.md and docs/metadata.md first. Then read the code you will build on: src/core/markdown.ts, src/core/frontmatter.ts, src/core/tree.ts, src/core/slug.ts, src/core/project.ts, src/extension/project/ (`project.run`, `applyEdit` in transaction.ts), src/extension/metadata/frontMatterWriter.ts (safe reads: non-UTF-8 files are refused), src/extension/commands/scribbleCommands.ts (new scribble, rename, trash), src/extension/outline/outlineView.ts (selection) and src/core/selection.ts (selection context keys).

M1 to M4 delivered the scaffold, core, outliner and metadata UX. This milestone adds Scrivener's split and merge: the operations writers use to restructure a draft. They rewrite text in several files at once, so the overriding rule is: never lose a word. Every operation either completes fully or leaves every file and the manifest as they were, and every operation can be undone in one step.

## Core (pure, `src/core/split.ts`, `src/core/merge.ts`, golden-file tests in `src/core/__fixtures__/`)
- `splitAt(text, offset, {titleMode})`: splits a scribble's full text (front matter + body) at a character offset in the body. Returns the remaining text for the original and the body for the new scribble (leading blank lines trimmed, trailing newline normalized). Refuses (error result, no throw) when the offset is inside front matter or inside the title heading, or when nothing but whitespace follows.
- `splitByHeadings(body, level)`: returns the intro (text before the first heading of that level) and parts `{title, body}`. Each part's own heading is removed from its body; deeper headings inside a part are shifted so the split level becomes the title level (via `shiftHeadings`). Headings inside code fences are ignored (use `getHeadings`). Also report the heading levels present with counts, for the picker.
- `mergeBodies(target, others, {keepTitles, titleMode})`: target body followed by each other body; with `keepTitles`, each other scribble's title becomes a heading one level below the target's title level and its own headings shift by the same delta (clamped at 6); without, title headings are dropped. Bodies are separated by exactly one blank line. Front matter of the others is dropped; the target keeps its own.
- `newScribbleText(...)` already exists in project.ts: reuse it for new files (title heading in heading mode, front matter title in frontmatter mode).

## Commands
Editor commands are enabled when the active editor is a scribble (add a context key `scribbles.editorIsScribble`); outline commands use the selection context keys (add `scribbles.selection.multipleScribbles` for merge).

1. `Split at Cursor` (editor context menu "Scribbles" group and palette; keybinding: pick one that does not conflict with VS Code defaults on macOS/Windows/Linux, scoped to `editorTextFocus && scribbles.editorIsScribble`; Cmd/Ctrl+K is a chord prefix in VS Code, so not that; document the choice). The text after the cursor becomes a new sibling right after the current scribble. Title: in heading mode, if the moved text starts with a heading, that heading becomes the title (normalized to level 1); otherwise ask for a title in an input box, prefilled with the first few words of the moved text. In frontmatter mode always ask. Children stay with the original. The new scribble copies the original's *own* `status`, `label` and `include` keys (not synopsis or target), as Scrivener does. After the split, the new scribble opens with the cursor at the start of its body, and is selected in the outline when the outline is visible.
2. `Split with Selection as Title` (editor context menu + palette, enabled only with a single-line, non-empty selection). Split point = start of the selection's line. If that line is a heading, it becomes the new scribble's title heading (level normalized). Otherwise the selected text becomes the title, and the line stays as the first body line of the new scribble.
3. `Split by Headings…` (editor and outline context menus + palette). Quick pick of the heading levels present ("Level 2 · 5 headings"), then a quick pick "As children of <title>" / "As siblings after <title>". The intro stays in the original. Creates one scribble per part, in order, with unique slug file names.
4. `Merge Scribbles` (outline context menu when 2+ scribbles are selected, palette with the same `when`). Order = outline order; the first becomes the target. Quick pick: "Keep titles as headings" / "Discard titles". The others' bodies are appended to the target; the merged scribbles move to the Trash (with `trashedFrom`, so their original text stays recoverable); their children (except nodes that are themselves being merged) become children of the target, appended in outline order. Refuse with a clear message for trashed, missing or unlisted items in the selection, or a selection spanning projects.

## Safety and undo
- Before any split or merge, every involved document with unsaved changes is saved (structural operations work on saved text; say so in the docs). If a save fails, abort without changes.
- All file writes use the safe read/write path (refuse non-UTF-8, keep BOM/EOL). Apply everything inside `project.run` through one `applyEdit` transaction: new files, rewritten files, manifest; roll back on failure.
- Undo: each split/merge records a snapshot (manifest text before, each touched file's text before, and a hash of each file's text after). A status bar message / notification "Split 'The Storm' into 2 scribbles" (and "Merged 3 scribbles into 'The Storm'") offers an `Undo` button, and a command `Undo Last Split or Merge` (palette) does the same. Undo restores the snapshot only if every touched file still has its after-hash and the manifest is unchanged since; otherwise it refuses and explains what changed. One level of undo per project, cleared by any later structural operation. Files created by the operation are deleted on undo (they are verified unchanged first).

## Tests
- Unit/golden tests for splitAt (cursor at start/middle/end of body, inside front matter, inside title heading, CRLF, no title heading, frontmatter mode), splitByHeadings (code fences with `#`, setext headings, no headings of the level, intro empty), mergeBodies (keepTitles on/off, deep heading clamping, heading-mode vs frontmatter-mode titles, empty bodies).
- E2E: split at cursor (file contents, manifest order, metadata copied, editor opened, outline selection), split with selection as title (heading line and plain text cases), split by headings as children and as siblings, merge (text, trash, children reparented, keepTitles off), dirty documents are saved first, undo restores exactly (byte-compare files and manifest), undo refuses after a later edit, refusal messages for invalid selections.

## Commit points (on main, in order, each green)
1. `Add split at cursor` (core splitAt + command + undo infrastructure)
2. `Add split with selection as title`
3. `Add split by headings`
4. `Add merge of selected scribbles`
5. `Add undo for split and merge` (if the infrastructure from commit 1 already covers everything, use this commit for the Undo button, command and its e2e tests)

Trailer: blank line + `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do NOT push. Do not touch docs/proces/. Do not install dependencies; if you think you need one, stop and report.

## Docs
New `docs/split-and-merge.md` (task-oriented, with the keybinding and the undo behaviour). README features, CHANGELOG, docs/architecture.md (new core modules).

## Done means
Full chain green (`lint`, `format:check`, `typecheck`, `test`, `build`, `test:e2e`), coverage ≥ 90% on `src/core/`, e2e green 5 times in a row (report the tally), `git status` clean.

## Report back
Commits; verification incl. the tally; UX decisions the brief left open (keybinding, title defaults, edge cases) with reasons; anything fragile or not verified in a real UI.
```

## Tussenkomst: een rode CI na M4

De push van M4 gaf een rode CI: één e2e-test ("the outline follows a scribble
whose file was renamed") faalde op de Ubuntu-runner, terwijl hij lokaal vijf
keer na elkaar slaagde. De test was nieuw rood sinds de fixronde van M4.

De manager zocht de oorzaak zelf en vond een vermoedelijke verklaring. Sinds de
fix "volg de editor alleen bij een editorwissel" kreeg een mislukte poging om de
scribble te selecteren nooit een tweede kans; vroeger herstelde elke
modelwijziging dat ongemerkt. Omdat de M5-agent al in dezelfde bestanden werkte,
ging de fix als extra opdracht naar die agent, als aparte commit, met de vraag
om de fout eerst te reproduceren.

De agent kon de test niet doen falen zoals hij was (25 keer groen), maar wel
door de selectie kunstmatig te laten terugspringen. Daarmee faalde de test
precies zoals in CI, en met de fix slaagde hij. Verderop in M5 maakten de nieuwe
suites een andere test flaky (1 op 4), met dezelfde familie van oorzaken: de
agent loste ook dat op, in een eigen commit.

## Resultaat

Zeven commits: de vijf commit points en twee fixes voor flaky tests.

- `faa6733` Retry following the editor until the selection holds (de CI-fix)
- `6f29564` Add split at cursor
- `713ed70` Add split with selection as title
- `a31ff4c` Add split by headings
- `2b5686f` Add merge of selected scribbles
- `0a1526a` Trust the tree's selection when a reveal selected the item
- `0d487d8` Add undo for split and merge

610 unit tests, 121 e2e-tests. De manager draaide de keten opnieuw en de
e2e-suite zes keer na elkaar: zes keer groen. CI ook, wat bevestigde dat de fix
van de rode test ook op de Ubuntu-runner werkt.

Beslissingen die de agent zelf nam en die de manager overnam:

- **Sneltoets** Cmd+Alt+K (macOS) of Ctrl+Alt+K. De agent controleerde de
  standaardtoetsen van VS Code op macOS door ze uit de testinstantie te halen;
  Windows en Linux zijn niet gecontroleerd. Bekende botsing: de extensie
  Bookmarks.
- **Splitsen schrijft naar schijf**, niet via de editor. Cmd+Z in de editor
  maakt een split dus niet ongedaan; daarvoor is er de knop Undo en een
  commando.
- **Split by Headings maakt de delen de eerste kinderen**, zodat de leesvolgorde
  klopt: tekst van de ouder, de delen, dan de bestaande kinderen.

## Review

De QC-brief volgde het patroon van M4, met "never lose a word" als eerste
toetssteen. Letterlijk:

```text
You are the QC reviewer for milestone M5 (split and merge) of "Scribbles", a VS Code extension in /Users/lars/-work/programming/vscode-scribbles. Read-only review: do not edit repo files, do not commit, do not install anything, and do NOT run the e2e suite (another process is running it in a loop; running it concurrently corrupts both). Unit tests and scratch scripts are fine; put scratch files only under /private/tmp/claude-501/s/702723154598/scratchpad/qc-m5/.

Read AGENTS.md, docs/agents/ux-conventions.md, the implementation brief at /private/tmp/claude-501/s/702723154598/scratchpad/brief-M5.md, docs/split-and-merge.md, then review the M5 diff: `git diff 4892819..0d487d8 -- src/ test/ package.json`. The overriding rule of this milestone is "never lose a word": every operation completes fully or leaves every file and the manifest as they were, and undo restores exactly.

610 unit tests and 121 e2e tests pass, so don't report coverage in general. Known and accepted (don't report): rewrites go to disk, so editor Cmd+Z does not undo a split (documented); the keybinding's Windows/Linux defaults are unverified.

Look for what the tests miss, in this priority order:
1. DATA-LOSS: text dropped or duplicated by splitAt / splitByHeadings / mergeBodies (offset maths with CRLF, BOM, surrogate pairs, tabs, trailing whitespace, setext headings, headings in code fences, front matter edge cases, empty bodies); transaction rollback in transaction.ts when a write fails halfway (files rewritten, new files created, manifest written: is every path restored?); undo in undo.ts (hash checks, files created by the op, a file renamed or edited since, two projects, an older Undo button); saving dirty documents first (a save that fails, a save that triggers auto-rename); merge with children, nested merged items, cross-section moves with -2 renames.
2. BUG: wrong placement (siblings/children order), metadata copy rules (own status/label/include only), selection and editor state after the operation, context keys and `when` clauses, refusals that should happen but don't (trashed, missing, unlisted, cross-project, non-UTF-8).
3. UX: violations of ux-conventions, unclear messages, title suggestion quality, menu placement.
4. ROBUSTNESS: races with the file watcher reloading during a transaction, unhandled rejections, the new follow-editor retry loop (faa6733, 0a1526a: can it loop forever or fight the user's own selection?).

Report at most 12 findings, most severe first. For each: file:line, label (DATA-LOSS, BUG, UX, ROBUSTNESS, NIT), the concrete scenario with input → actual vs expected (prove data-loss claims with a scratch script against the core functions where possible), and a suggested fix in one or two sentences. Skip style preferences.
```

Nieuw in deze brief: de reviewer moest beweringen over dataverlies bewijzen met
een script tegen de echte kernfuncties. Dat deed hij, onder meer met een
nagebootste `vscode`-module om de transactiecode buiten VS Code te laten lopen.

Twaalf bevindingen. De ernstigste:

- **Een mislukte rollback wiste de nieuwe scribble toch.** Als bij een split het
  manifest niet geschreven kon worden en het terugzetten van het originele
  bestand ook faalde (een volle schijf, een bestand dat een sync-client
  vasthoudt), werd het nieuwe bestand verwijderd. De verplaatste tekst stond dan
  nergens meer op schijf.
- **Samengevoegde tekst kon front matter worden.** Begon de samengevoegde tekst
  met een scènescheiding `---` en kwam er later nog een, dan las het programma
  dat stuk als metadata: de woorden verdwenen uit export en Scrivenings.
- **Inspringing ging verloren** als de cursor vooraan een ingesprongen regel
  stond (waar Home hem neerzet): een codeblok werd een gewone alinea.
- **Bestanden met gemengde regeleindes konden niet gesplitst worden.**
- **Samenvoegen vanuit het palet** werkte op een selectie die niet zichtbaar
  was, dezelfde soort fout als in M4.

Verder: een volledige regel selecteren met een driedubbele klik werd geweigerd,
een dubbele titel in frontmatter-modus, een retry-lus die een net verborgen
zijbalk kon heropenen, een leesvolgorde die veranderde bij het samenvoegen van
een ouder met zijn kind, en kleinere punten (regeleindes, titelsuggesties,
meldingen).

Bij de leesvolgorde koos de manager tegen zijn eigen brief in. De brief zei dat
kinderen van samengevoegde scribbles achteraan komen, "in outline order". De
reviewer toonde dat dat de leesvolgorde breekt wanneer je een ouder met zijn
kind samenvoegt. Nieuwe regel: de kinderen nemen de plaats in van de scribble
die opging in de samenvoeging.

## Fixronde

De bevindingen gingen terug naar dezelfde agent, met de bewijsscripts van de
reviewer erbij. Twaalf fix-commits, elk met een regressietest die de agent eerst
zonder fix liet falen.

- Een rollback die een bestand niet kan terugzetten, laat de nieuwe bestanden nu
  staan en zegt precies waar de tekst zit. Om dat te testen kreeg de
  testomgeving een haak die schrijfacties laat mislukken, alsof de schijf vol
  is.
- Een samenvoeging of split begint een bestand nooit met een `---`-regel zonder
  front matter: er komt een lege regel voor.
- De cursor in de inspringing telt als begin van de regel.
- Gemengde regeleindes: het vermoeden van de reviewer klopte. VS Code zet een
  bestand met gemengde regeleindes bij het openen om naar CRLF zonder het als
  gewijzigd te markeren. De split rekent nu via regel en kolom terug naar de
  tekst op schijf, zodat ongewijzigde regels hun bytes houden.
- Samenvoegen vanuit het palet werkt alleen op wat de outline toont; met een
  gesloten outline zegt de melding dat je ze moet openen.
- Kinderen van een samengevoegde scribble nemen haar plaats in.
- Verder: hele regels selecteren met Cmd+L of een driedubbele klik werkt, geen
  dubbele titel meer in frontmatter-modus, de retry-lus stopt als de zijbalk
  sluit, betere titelsuggesties en meldingen die zeggen wat er echt gebeurde.

Bij nalezing paste de manager zelf één ding aan. De melding na een mislukte
rollback verscheen als waarschuwing, omdat de code alle gebruikersfouten zo
toont. Maar "deze bestanden zijn niet teruggezet, kijk ze na" is geen
waarschuwing: de schrijver moet iets doen om geen werk te verliezen. Die melding
is nu een foutmelding.

Bij de titel in frontmatter-modus koos de agent voorzichtig: de heading
verdwijnt alleen uit de tekst als de schrijver ze als titel overneemt. Typt de
schrijver een andere titel, dan blijft de heading staan, zodat geen woorden
verdwijnen.

Resultaat: 621 unit tests, 129 e2e-tests, coverage op `src/core/` 99,6%. De
manager draaide de keten opnieuw, met zijn eigen aanpassing erbij, en de
e2e-suite vijf keer na elkaar: vijf keer groen.

## Reflectie

- Een test die lokaal altijd slaagt en in CI faalt, is meestal geen pech maar
  een timingprobleem dat lokaal toevallig verborgen blijft. De agent kon de fout
  niet zomaar reproduceren en dwong ze dan af door de timing te manipuleren. Pas
  daarna is een fix bewezen in plaats van geraden.
- De M4-fix "volg de editor alleen bij een editorwissel" loste een echt probleem
  op en haalde tegelijk een verborgen vangnet weg. Fixes hebben ook
  neveneffecten; de CI op een andere machine ving dit op.
- Bewijs vragen in de QC-brief werkte: elke bevinding over dataverlies kwam met
  een script dat het verlies aantoonde. Dat maakt de discussie kort en de
  regressietest bijna gratis.
- De reviewer twijfelde over één premisse (gemengde regeleindes) en zei dat ook.
  De manager liet de agent eerst de premisse controleren, en pas dan fixen. Een
  eerlijke "ik denk het, maar ik weet het niet zeker" is meer waard dan een
  zelfzeker fout antwoord.
- De manager wijzigde zijn eigen brief (leesvolgorde bij samenvoegen) toen de
  reviewer aantoonde dat die tegen het doel van de functie inging. Een brief is
  een middel, geen contract.
