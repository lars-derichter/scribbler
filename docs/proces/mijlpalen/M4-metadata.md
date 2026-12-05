# M4: Metadata zichtbaar en bewerkbaar

## Opdracht

Lars gaf groen licht met:

> Go for M4, then pause again.

Brief aan de implementatie-agent (Opus), letterlijk:

```text
You are the implementation agent for milestone M4 (metadata UX) of "Scribbles", a VS Code extension in /Users/lars/-work/programming/vscode-scribbles. Read AGENTS.md, docs/plan.md ("UX outline", "Key semantics"), docs/architecture.md, docs/agents/ux-conventions.md (mandatory), docs/agents/testing.md, docs/agents/manifest-schema.md and docs/outliner.md first. Then read the M3 extension code you will extend: src/extension/project/ (Project, ProjectManager, transaction.ts with `applyEdit`/`project.run`), src/extension/outline/outlineProvider.ts, src/extension/commands/, src/extension/testApi.ts, and src/core/cascade.ts, src/core/project.ts (`cascadeInputFor`), src/core/frontmatter.ts, src/core/textEdit.ts, src/core/wordcount.ts.

M1 to M3 delivered the scaffold, the pure core and the outliner (tree, commands, drag-and-drop, watchers). This milestone makes metadata visible and editable: status, label, synopsis, include-in-export and word targets. A writer must be able to see at a glance where each scene stands and change it in one or two clicks, without ever typing YAML.

## Scope

### 1. Status and label rendering in the outline
- Scribble icon = the status's codicon (`StatusDef.icon`), tinted with the label's `ThemeColor` when a label is set (otherwise default colour). Use the *resolved* (cascaded) values.
- Excluded scribbles (`resolveMeta(...).exported === false`): icon tinted `disabledForeground` (overrides the label colour) and the description gets a trailing `· excluded`. Do not use a FileDecorationProvider for this: it would also grey the files in the Explorer.
- Tooltip (MarkdownString): title, synopsis (if any, as a quote), status label, label name, word count (and target progress), and for inherited values where they come from ("Status: Draft, inherited from *Chapter 1*"; "Excluded from export by *Part 2*" / "by the section defaults"). Use `excludedBy`/`excludedVia`.
- Unknown status or label ids in front matter (not in the manifest lists): fall back as the cascade does, show a `warning`-coloured icon hint in the tooltip, and a Warning diagnostic on that line of the file's front matter with a quick fix "Add status 'x' to the project" / "Remove".

### 2. Metadata commands and writing front matter
- Commands (palette + scribble context menu submenu "Metadata", multi-select aware where noted): `Set Status…` (multi), `Set Label…` (multi), `Toggle Include in Export` (multi; when the selection is mixed, set all to excluded first), `Edit Synopsis…`, `Set Word Target…`.
- Quick picks show every option with its icon/colour, mark the current value, and offer "Inherit (currently: Draft from Chapter 1)" which removes the key. For labels also "No label", stored as `label: none`; make `none` a reserved label id in the core: it explicitly clears an inherited label (update cascade.ts, manifest validation to reject a user label with id `none`, tests, manifest-schema.md).
- Writing: one shared helper that changes front matter keys of a scribble through `setFrontMatter`. If the file is open in an editor, apply a minimal `WorkspaceEdit` to the document (use textEdit.ts) and save it only if it was not dirty before; if it was dirty, leave it dirty with the change applied. If not open, write the file atomically. Run inside `project.run` so it serializes with other edits and watcher reloads. Malformed front matter: refuse with a clear message and an "Open File" button; never overwrite.
- `New Label…`: asks for a name, then a colour from a quick pick of the `charts.*` theme colours (each shown with a tinted icon), adds it to the manifest's `labels`. `Edit Statuses and Labels` opens `scribbles.yaml` revealing the `statuses:` key.
- Project-level targets: add an optional `targets: {project?: number, session?: number}` to the manifest schema (core parse/serialize + tests + manifest-schema.md).

### 3. Inspector view
- A `webviewView` `scribbles.inspector` ("Inspector") in the Scribbles container, below the outline, shown when `scribbles.hasProject`.
- Shows the selected scribble (outline selection; if the outline has no selection, the active editor's scribble). Fields: title (text; committing it runs the existing rename logic), synopsis (textarea, auto-grows, saved on blur and after 600 ms idle), status (select with "Inherit (…)" entry), label (select with colour swatches, "Inherit (…)", "No label"), include in export (three-state: Inherit / Include / Exclude, showing the inherited value), word target (number). Under each inherited field a muted line says where the value comes from. Read-only: words in this scribble, words incl. children, a progress bar toward the target.
- With multiple scribbles selected: show the shared values; fields with mixed values show "Mixed"; editing applies to all; title is disabled.
- With nothing selected: a project overview: project title, total words of all non-trash sections, project target progress, session words and session target progress.
- Design: it must look like part of VS Code. Plain HTML, no framework, no deprecated webview UI toolkit. Style only with VS Code CSS variables (`--vscode-input-background`, `--vscode-settings-*`, `--vscode-descriptionForeground`, focus border, etc.), like the Settings editor. Codicons via `@vscode/codicons` (copy the CSS/font into `dist/` or `media/` at build time; include it in the VSIX). Strict CSP with a nonce, `localResourceRoots` limited. Fully keyboard-accessible, real `<label for>` elements, visible focus, works in light/dark/high-contrast. Persist nothing sensitive; `retainContextWhenHidden` off (re-render from state).
- Messages between webview and extension are typed (a shared `src/extension/inspector/protocol.ts`). The extension is the source of truth: after every write, it pushes the fresh state.
- Edits made elsewhere (outline commands, typing front matter by hand, external changes) update the inspector live.

### 4. Word counts and targets
- Counts update live from unsaved document text (debounced ~300 ms), not only on save.
- Outline description: own words (`1,234 words`); with a target `350 / 1,000 words`; a scribble with children appends the subtree total: `1,234 words · 5,600 total`. Sections show their total. Keep the existing `· excluded` suffix last. Hide zero counts as before.
- Put the formatting and aggregation logic in `src/core/` (pure, unit-tested): subtree totals, progress fractions, description strings (locale passed in).

### 5. Status bar
- A right-aligned item while the active editor is a scribble: `$(pencil) 1,234 words`, or `$(pencil) 350 / 1,000` with a target. Tooltip (MarkdownString): this scribble, project total and target progress, session words and session target progress. Click focuses the Inspector.
- Session words = net words added to this project today: baseline per project per calendar day, stored in `workspaceState`, so restarting VS Code the same day continues the count. Can be negative; show it signed (`+345`, `−20`).
- Hidden when the active editor is not a scribble. Setting `scribbles.statusBar.enabled` (default true).

## Tests
- Unit tests for all new core logic (cascade `none`, targets schema, aggregation and formatting, session arithmetic, quick-pick item building if pure).
- E2E: set status/label/include/synopsis/target via commands (single and multi-select) and assert front matter on disk and tree items (icon id, colour id, description, tooltip text); `Inherit` removes the key; editing an open dirty document keeps it dirty with the change applied; open clean document is saved after the change; malformed front matter is refused; unknown status produces a diagnostic and the quick fix works; inspector: drive it through the test API (expose a way to post messages as the webview would and to read the last state pushed to it) for single, multi and empty selection; status bar text for a scribble with and without target; live word count update while typing.

## Commit points (on main, in order, each green)
1. `Show status and label in the outline`
2. `Add metadata commands`
3. `Add inspector view`
4. `Add word counts and targets`
5. `Add status bar word count`

Trailer: blank line + `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do NOT push. Do not touch docs/proces/.

## Docs
- New `docs/metadata.md` (task-oriented: set a status, use labels for POV characters, exclude notes from export and why a scene is excluded, targets and session count, the Inspector). Update `docs/outliner.md` (icons and descriptions), `docs/agents/manifest-schema.md` (`targets`, `label: none`), README features, CHANGELOG.

## Done means
Full chain green (`lint`, `format:check`, `typecheck`, `test`, `build`, `test:e2e`), coverage ≥ 90% on `src/core/`, the e2e suite green 5 times in a row (shell loop; report the tally), `npm run package` produces a VSIX that contains the codicon assets, `git status` clean.

## Report back
Commits; verification (incl. the 5-run tally); UX decisions the brief left open, with reasons; anything fragile or not verified in a real UI.
```

## Resultaat

Vijf commits, volgens de commit points:

- `fe21d83` Show status and label in the outline
- `1e757ac` Add metadata commands
- `f540407` Add inspector view
- `33c0409` Add word counts and targets
- `0398a8b` Add status bar word count

540 unit tests, 89 e2e-tests (52 voor M4). De manager draaide de keten opnieuw
en de e2e-suite zes keer na elkaar: alles groen. CI ook.

Onderweg vond de agent zelf een bug uit M3: vlak na een verversing van de boom
is de selectie heel even leeg, waardoor de Inspector na elke bewerking zijn
selectie kwijt was. De agent onthoudt de selectie nu zelf.

## Tussenkomst: een geweigerde installatie

Halverwege stopte de agent. Hij moest `@vscode/codicons` installeren (het
icoonlettertype van VS Code, nodig om iconen in de Inspector te tonen), maar het
permissiesysteem van Claude Code weigerde dat commando. De agent probeerde er
niet omheen te werken en vroeg de manager om het zelf te doen.

De manager deed dat niet op eigen houtje. Een geweigerde permissie is een
beslissing van de gebruiker; een agent die een andere agent vraagt om iets te
doen wat hij zelf niet mocht, is _permission laundering_. De vraag ging dus naar
Lars:

> The M4 agent was denied permission to run
> `npm install --save-dev @vscode/codicons` (Microsoft's official icon font
> package, needed to show VS Code icons inside the Inspector webview; it's a dev
> dependency, bundled into dist/ at build time). How should I proceed?
>
> - **Approve the install:** I run `npm install --save-dev @vscode/codicons`
>   myself (you'll get the permission prompt), then resume the agent to finish
>   the Inspector, word counts and status bar as briefed.
> - **No new dependency:** The agent drops the codicon font from the webview and
>   shows status icons another way (e.g. small inline SVGs or text). Departs
>   from the brief; slightly less native look.

Antwoord: **Approve the install**.

Na de installatie zag de manager iets vreemds: de versie heette `0.0.46-24`, wat
op een prerelease lijkt. Navragen leerde dat Microsoft dit pakket zo nummert en
dat het de officiële `latest` is, maar dat het bereik `^0.0.46-24` ook de
experimentele `next`-builds zou toelaten. De manager zette de versie daarom
exact vast.

Achteraf meldde de agent nog iets dat niemand gevraagd had: het lettertype valt
onder CC-BY-4.0, en de VSIX leverde het mee zonder naamsvermelding.

## Review

De brief aan de QC-agent volgde hetzelfde patroon als bij M3, met extra nadruk
op de beveiliging van de webview. Letterlijk:

```text
You are the QC reviewer for milestone M4 (metadata UX) of "Scribbles", a VS Code extension in /Users/lars/-work/programming/vscode-scribbles. Read-only review: do not edit repo files, do not commit, do not install anything, and do NOT run the e2e suite (another process is running it in a loop; running it concurrently corrupts both). Unit tests and scratch scripts are fine; put scratch files only under /private/tmp/claude-501/s/702723154598/scratchpad/qc-m4/.

Read AGENTS.md, docs/agents/ux-conventions.md, the implementation brief at /private/tmp/claude-501/s/702723154598/scratchpad/brief-M4.md, docs/metadata.md, then review the M4 diff: `git diff a789c4a..0398a8b -- src/ test/ package.json esbuild.mjs .vscodeignore`.

540 unit tests and 89 e2e tests pass, so don't report coverage in general. Already known and queued for fixing (don't report again): the outline follow-editor jumping while typing because live word counts fire model changes; the missing CC-BY-4.0 attribution for the codicons font.

Look for what the tests miss, in this priority order:
1. DATA-LOSS: the shared front matter writer (open clean / open dirty / closed files, undo, concurrent edits from the inspector's debounced synopsis save while the user types in the same file, malformed front matter, CRLF, BOM), quick fixes, multi-select writes partially failing.
2. SECURITY of the Inspector webview: CSP, nonce, localResourceRoots, HTML escaping of user content (titles, synopses, label names from the manifest), message validation on the extension side (never trust webview messages: unknown node ids, wrong types).
3. BUG: wrong cascade display ("inherited from"), wrong word totals or session arithmetic (day rollover, negative counts, multi-root), status bar with no project, stale inspector state after rename/trash/move, the remembered-selection change in OutlineView (stale ids after delete, multi-root).
4. UX: violations of ux-conventions, confusing labels, inaccessible inspector markup (labels, focus, keyboard, high contrast), palette/menu `when` clauses.
5. ROBUSTNESS/PERFORMANCE: work done on every keystroke (recounting a whole project, rebuilding the whole tree, re-rendering the webview), leaks, unhandled rejections.

Report at most 12 findings, most severe first. For each: file:line, label (DATA-LOSS, SECURITY, BUG, UX, PERF, ROBUSTNESS, NIT), the concrete scenario → actual vs expected, and a suggested fix in one or two sentences. Skip style preferences.
```

Elf bevindingen. De ernstigste:

- **Dataverlies bij niet-UTF-8-bestanden.** Een gesloten bestand in Windows-1252
  (bijvoorbeeld een oude export uit Word) werd bij de eerste statuswijziging
  ingelezen alsof het UTF-8 was en teruggeschreven: elk accent werd een
  vervangteken. Beslissing van de manager: zulke bestanden weigeren met een
  duidelijke melding, nooit herschrijven.
- **Front matter zonder afsluitende `---`** (bijvoorbeeld halverwege het typen)
  kreeg er een tweede blok bovenop; de oude metadata belandde als tekst in het
  manuscript.
- **De Inspector werkte op de verkeerde scribble** als de outline verborgen was:
  een synopsis typen kon scène 1 overschrijven terwijl je in scène 3 zat.
- **Een label met de naam "New"** opende de dialoog voor een nieuw label in
  plaats van het label te kiezen: interne code-ids botsten met echte namen.
- **Berichten uit de webview werden niet gecontroleerd.** Geen lek naar buiten
  (de weergave was correct beveiligd), maar een verkeerd bericht kon een
  ongeldig manifest wegschrijven.

Verder: tekst die verloren ging als je de Inspector sloot binnen 600 ms na het
typen, getalvelden die bij elke klik op het pijltje een schrijfactie deden,
onnodig veel werk bij elke typpauze, en `2.5` dat als doel 25 werd gelezen.

## Fixronde

De bevindingen gingen terug naar dezelfde implementatie-agent, samen met de twee
gekende problemen (de outline die verspringt tijdens het typen en de
licentievermelding). Halverwege stopte de agent op de verbruikslimiet; na de
reset hervatte de manager hem met een korte stand van zaken, zoals bij M3.

Zeventien fix-commits, één per bevinding, plus vier die de agent onderweg zelf
nodig vond:

- Bestanden die geen geldige UTF-8 zijn, worden geweigerd met een melding en een
  knop om het bestand te openen. De strikte decodering zit in de kern en geldt
  voor alle schrijfpaden: metadata, hernoemen en het manifest.
- Front matter zonder afsluitende `---` wordt geweigerd; de melding zegt welke
  regel ontbreekt.
- De Inspector en de commando's uit het palet werken op de zichtbare selectie,
  of anders op de scribble in de actieve editor. De selectie wordt bij elke
  wijziging opgeschoond.
- Interne picker-acties hebben ids die met `$` beginnen; het manifest weigert
  statussen en labels met zo'n id.
- Berichten uit de webview worden in de kern gecontroleerd tegen een whitelist
  en de lijsten van het project. Wat niet klopt, wordt gelogd en genegeerd.
- Een schrijfactie over meerdere scribbles gaat door bij een fout en meldt "N
  van M gewijzigd" met de namen van de bestanden die faalden.
- Een synopsis die je typt, wordt bewaard als de Inspector sluit.
- Getalvelden schrijven pas bij Enter of bij het verlaten van het veld, en `2.5`
  wordt geweigerd in plaats van als 25 gelezen.
- Woordtellingen hertekenen alleen wat een telling toont, niet het hele project.

De extra commits kwamen uit tests die de agent voor de bevindingen schreef: een
selectie die na het heropenen van de zijbalk verdween, twee `Uri`-objecten voor
hetzelfde bestand die nooit gelijk waren (waardoor elke eigen schrijfactie het
hele project hertekende), en twee flaky tests.

De manager las de risicovolle diffs zelf na: de strikte decodering, de
berichtvalidatie en de wijziging waarbij `refreshFiles` geen boolean meer
teruggeeft maar `'none'`, `'all'` of een lijst ids. Dat laatste is een klassieke
val: de string `'none'` is _truthy_, dus een oude aanroep als
`if (await refreshFiles())` zou stilletjes altijd waar zijn. De typecheck vangt
dat niet. Geen enkele aanroep gebruikte het resultaat nog zo.

Resultaat: 564 unit tests, coverage op `src/core/` 99,87%, 99 e2e-tests. De
manager draaide de volledige keten opnieuw en de e2e-suite vijf keer na elkaar:
vijf keer groen. De VSIX bevat de codicons met hun licentie.

Niet automatisch getest: het gedrag binnen de webview zelf (de DOM). De
e2e-tests kunnen de webview niet bereiken en een DOM-simulatie zoals jsdom zou
een nieuwe dependency zijn. De extensiekant is wel getest. Een handmatige blik
op de Inspector staat op de lijst voor Lars.

## Reflectie

- De installatieweigering is een klein moment met een grote les. Een agent die
  iets niet mag, en een andere agent die het dan "even" doet, omzeilt de
  controle die de gebruiker ingesteld heeft. De juiste route was de vraag bij
  Lars leggen, met de opties en hun gevolgen. Het kostte één klik.
- De versie `0.0.46-24` nakijken in plaats van aan te nemen dat het goed zat,
  leverde een echte verbetering op: zonder exacte versie had een volgende
  installatie een experimentele build kunnen binnenhalen.
- De licentiekwestie kwam van de agent, ongevraagd. Juridische details zoals
  naamsvermelding vallen buiten wat een brief meestal vraagt, maar een
  publicatie zonder die vermelding schendt de licentie.
- Het dataverlies bij niet-UTF-8-bestanden zat niet in de nieuwe code zelf maar
  in een hulpfunctie uit M3 die nu voor het eerst gebruikt werd om bestanden te
  herschrijven. Bestaande code wordt riskanter wanneer ze een nieuwe rol krijgt.
- Een webview is een klein stukje webapplicatie in de editor. De reviewer
  behandelde het ook zo (CSP, escaping, berichtvalidatie). Dat stond in de
  QC-brief; zonder die regel was het waarschijnlijk niet bekeken.
- Een returntype verbreden van `boolean` naar een unie met strings is een fout
  die de typecheck niet ziet: `'none'` is waar in een `if`. Wie een diff van een
  agent naleest, kijkt dus ook naar de aanroepers, niet alleen naar de
  gewijzigde functie.
