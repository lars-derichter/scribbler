# M6: Export

## Opdracht

Deze mijlpaal is de reden waarom het project bestaat: een outline van scribbles
omzetten naar één markdown-document dat pandoc verder omzet naar docx, pdf of
epub, met de juiste headingniveaus.

Brief aan de implementatie-agent (Opus), letterlijk:

```text
You are the implementation agent for milestone M6 (export) of "Scribbles", a VS Code extension in /Users/lars/-work/programming/vscode-scribbles. Read AGENTS.md, docs/plan.md ("Key semantics": heading levels on export, include exception), docs/architecture.md, docs/agents/ux-conventions.md (mandatory), docs/agents/testing.md, docs/agents/manifest-schema.md (ExportPreset), docs/metadata.md first. Then read the code you build on: src/core/markdown.ts (`getHeadings`, `shiftHeadings`, `setHeadingLevel`, `removeTitleHeading`, `escapeHeadingText`, `deriveTitle`), src/core/frontmatter.ts, src/core/cascade.ts (`exported`), src/core/project.ts, src/core/tree.ts, src/core/manifest/, src/extension/project/, src/extension/outline/outlineView.ts and the existing commands.

This milestone is the reason the project exists: turning an outline of scribbles into one markdown document that pandoc turns into docx, pdf or epub. Correct heading levels are the core requirement ("automatic tracking of heading levels for the output").

## Core: `src/core/compile.ts` (pure, golden-file tests)
`compile(input)` takes the manifest, a map node id → {text (full file text), exists}, the selection (`string[]` of section ids and/or node ids) and options (from a preset or ad hoc), and returns `{markdown, stats: {scribbles, words, skipped: {id, reason}[]}, warnings: string[]}`.

- **Selection:** each selected item contributes itself and its subtree, in outline order; duplicates (a node and its ancestor both selected) are emitted once. A selected section contributes its children. Order of the output = outline order, not selection order.
- **Inclusion:** skip scribbles whose resolved `exported` is false, together with their subtrees (the include exception). Missing files are skipped with a warning. Record skipped ids with the reason.
- **Depth:** depth is relative to the selection root: a selected section's children are depth 1; a selected scribble is depth 1 and its children depth 2. Optional `headings.sectionTitles: true` emits the section title as a heading at `baseLevel` and pushes everything below it down one level.
- **Heading levels:** a scribble at depth d gets title level `L = baseLevel + d - 1` (`baseLevel` default 1). Heading mode: the title heading is rewritten to level L; if the file has no title heading, one is generated from the derived title. Frontmatter mode: a heading `L` is generated from the front matter title (escaped with `escapeHeadingText`). Body headings shift so they stay below the title: heading mode by `L - titleLevel`, frontmatter mode by `L - 1`. Levels above 6 clamp to 6 and add one warning per scribble ("Headings in 'X' deeper than level 6 were flattened").
- **emit:** `headings.emit[d] === false` drops the title heading at depth d (scenes without headings); the body is still shifted as if the title were there.
- **Text:** front matter removed. Scrivenings markers (`<!-- scribble:... -->`) removed; other HTML comments kept. Each scribble's text trimmed of leading/trailing blank lines; scribbles separated by exactly one blank line; file ends with one newline. Line endings normalized to `\n`.
- **YAML header:** when the manifest has `metadata` (or a preset adds `metadata` overrides, merged shallowly), emit a pandoc YAML metadata block at the top, with `title` defaulting to the project title when absent. Serialize with the `yaml` package, safe for any string (quotes, colons, multi-line). Option `yamlHeader: false` suppresses it.
- Extend `ExportPreset` in the manifest schema as needed (`headings.sectionTitles`, `yamlHeader`, `metadata`), with parse/serialize tests and docs/agents/manifest-schema.md updates. Unknown preset keys are kept (existing round-trip behaviour).

## Extension
- `Export…` command (palette and an icon in the outline's title bar). Quick pick:
  - each preset (label = name, description = output path, detail = what it selects),
  - "Export Selection" (when the outline has a selection; also in the scribble/section context menu as `Export Selection…`),
  - "Export Sections…" (multi-select pick of sections, Draft preselected),
  - "Run Last Export Again" at the top when there is one this session.
  Ad hoc exports ask for the output path with a save dialog (default `build/<project-slug>.md` in the project folder). After an ad hoc export, the result notification offers `Save as Preset…` (asks for a name, writes to `exports` in the manifest via the existing serializer).
- Writing: read the current text of every scribble (unsaved editor text counts; say so in the docs), compile, write the output atomically, creating folders. Refuse an output path inside a section folder (it would show up as an unlisted scribble) or equal to a scribble file. Overwriting a previous export is fine (it is generated).
- Result: notification "Exported 12 scribbles (4,321 words) to build/novel.md" with `Open` and `Reveal in Explorer`; warnings and skipped scribbles go to an output channel "Scribbles", and the notification gets a `Show Details` button when there are any.
- `Edit Export Presets` opens the manifest revealing `exports:`.

## Pandoc step
- When a preset has `pandoc: {args: [...]}`, run pandoc after writing the markdown: executable from setting `scribbles.pandoc.path` (default `pandoc`), arguments `[<output.md>, ...args]`, cwd = project folder, via `child_process.execFile` (no shell; never build a command string). Show progress (`withProgress`, cancellable: kill the process on cancel). Log the full command line and stderr to the output channel.
- Pandoc not found: message "Pandoc was not found. Install it or set scribbles.pandoc.path." with buttons `Open pandoc.org` and `Open Settings`. Non-zero exit: error with `Show Output`. Success: the result notification names the pandoc output when it can be read from `-o`/`--output`.
- Pandoc runs only from presets in the project's own manifest; document that a preset can run pandoc with any arguments (pandoc filters can execute code), so opening an untrusted project and running its export preset is like running its build script. Respect workspace trust: in an untrusted workspace, the pandoc step is disabled with a clear message (declare `capabilities.untrustedWorkspaces` as `limited` with a description).

## Tests
- Golden tests for compile: a fixture project with nested parts/chapters/scenes in heading mode and one in frontmatter mode; presets with baseLevel 1 and 2, emit false at depth 3, sectionTitles on, selection of a single chapter, selection of a chapter plus one of its scenes (emitted once), excluded parent with an included child, missing file, clamping beyond 6, code fences with `#`, setext headings, YAML header with tricky strings, yamlHeader false.
- E2E: export via preset → output equals a golden file; Export Selection; Save as Preset writes the manifest; output path inside a section folder is refused; pandoc step produces a .docx when pandoc is available (skip with a clear message otherwise); pandoc missing path → the not-found message; untrusted workspace message if testable (else a unit test of the gate).
- CI: install pandoc on the ubuntu job (`sudo apt-get install -y pandoc`) so the docx test runs there.

## Commit points (on main, in order, each green)
1. `Add compile engine with heading control`
2. `Add pandoc YAML header to export`
3. `Add export presets` (schema + manifest round-trip + Save as Preset plumbing in core)
4. `Add export command and UI`
5. `Add optional pandoc step` (incl. CI change)

Trailer: blank line + `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do NOT push. Do not touch docs/proces/. Do not install dependencies; if you think you need one, stop and report.

## Docs
New `docs/export-and-pandoc.md`: how heading levels are computed (with a worked example: outline → output), presets with a full annotated YAML example, common pandoc recipes (docx with a reference doc, pdf, epub), the trust note. README features, CHANGELOG, docs/architecture.md.

## Done means
Full chain green, coverage ≥ 90% on `src/core/`, e2e green 5 times in a row (report the tally), `git status` clean.

## Report back
Commits; verification incl. the tally; decisions the brief left open, with reasons; anything fragile.
```

## Tussenkomst: de verbruikslimiet, opnieuw

Na twee van de vijf commit points stopte de agent op de verbruikslimiet van vijf
uur. De volgende ochtend las de manager eerst het onafgewerkte werk na: het
systeem markeert het werk van een agent die midden in een taak stopt als
ongecontroleerd. Daarna hervatte hij dezelfde agent met een korte stand van
zaken.

## Resultaat

Vijf commits, volgens de commit points:

- `e31eb0e` Add compile engine with heading control
- `16f45c6` Add pandoc YAML header to export
- `70e12bd` Add export presets
- `233959d` Add export command and UI
- `90df706` Add optional pandoc step

679 unit tests, 140 e2e-tests, waaronder één die pandoc echt een .docx laat
maken. De manager draaide de e2e-suite vijf keer na elkaar (groen) en keek na
dat de docx-test ook in CI echt liep en niet stilletjes werd overgeslagen.

De manager las zelf de gouden uitvoer van de compiler na. Een deel met
`include: false` liet terecht ook zijn hoofdstuk weg, zelfs al zei dat hoofdstuk
`include: true`: de uitzondering uit het plan, die Lars bij de intake als advies
meekreeg.

Beslissingen van de agent die de manager overnam: een ontbrekend bestand slaat
alleen zichzelf over (de kinderen blijven op hun diepte, met een waarschuwing),
bronbestanden die geen UTF-8 zijn worden geëxporteerd met een waarschuwing in
plaats van geweigerd (de export is gegenereerd, de bron loopt geen risico), en
een ad-hocexport mag buiten het project, want de schrijver kiest het pad zelf in
een dialoogvenster.

## Review

QC-brief, letterlijk:

```text
You are the QC reviewer for milestone M6 (export) of "Scribbles", a VS Code extension in /Users/lars/-work/programming/vscode-scribbles. Read-only review: do not edit repo files, do not commit, do not install anything, and do NOT run the e2e suite (another process is running it in a loop; running it concurrently corrupts both). Unit tests, pandoc (/opt/local/bin/pandoc) and scratch scripts are fine; put scratch files only under /private/tmp/claude-501/s/702723154598/scratchpad/qc-m6/.

Read AGENTS.md, docs/agents/ux-conventions.md, docs/plan.md ("Key semantics": include exception, heading levels on export), the implementation brief at /private/tmp/claude-501/s/702723154598/scratchpad/brief-M6.md, docs/export-and-pandoc.md, then review the M6 diff: `git diff 98a6dfb..90df706 -- src/ test/ package.json .github/`. The core requirement of the whole project is correct heading levels in the exported document ("automatic tracking of heading levels for the output"), and the export must never contain wrong, missing or duplicated text.

679 unit tests and 140 e2e tests pass, so don't report coverage in general. Decisions already accepted (don't report unless they cause a concrete bug): missing file skips only itself, children keep their depth; an excluded scribble selected on purpose is still skipped; non-UTF-8 sources are exported with a lossy decode plus a warning; ad hoc exports may go outside the project; e2e workspace trust is disabled so the untrusted path is unit-tested only.

Look for what the tests miss, in this priority order:
1. WRONG OUTPUT: heading levels (heading vs frontmatter mode, files without a title heading, title heading not the first heading, setext titles, headings inside lists/blockquotes/HTML blocks/code fences, emit false, sectionTitles, baseLevel 2+, clamping), text dropped or duplicated (selection dedup, a node and its ancestor, sections plus scribbles, markers removal also removing user text, HTML comments, front matter edge cases, CRLF/BOM), YAML header serialization (strings that YAML would coerce: `yes`, `no`, `1.0`, dates, `null`, leading `@`/`*`/`&`, multi-line, unicode; metadata values that are lists/maps), output that pandoc misreads (e.g. a scribble ending without a newline before the next heading, a body starting with `---`, a scribble whose text is a horizontal rule `---` right after the YAML header). Prove each with a scratch script against the real core functions, and where relevant with a pandoc run (`pandoc -t native`).
2. SECURITY: the pandoc step: execFile only, argument injection via preset args or output paths starting with `-`, cwd, workspace trust gate correctness (can an untrusted workspace still run pandoc through any path, including Run Last Export Again or a workspace-level `scribbles.pandoc.path`?), path traversal in preset outputs (`..`, absolute, symlinks, Windows drive letters), overwriting files outside build (the manifest, a scribble, a file in another section folder, the folder itself).
3. BUG: Export Selection / Export Sections / Run Last Export Again semantics, Save as Preset manifest round-trip (comments and unknown keys kept), unsaved editor text counting, output folder creation and atomic write, cancellation killing pandoc, notification buttons.
4. UX: violations of ux-conventions, confusing labels or messages, the quick pick structure.
5. ROBUSTNESS: e2e order dependence (report only if it can produce false passes), unhandled rejections, large projects.

Report at most 12 findings, most severe first. For each: file:line, label (WRONG-OUTPUT, SECURITY, BUG, UX, ROBUSTNESS, NIT), the concrete scenario with input → actual vs expected (with the proof), and a suggested fix in one or two sentences. Skip style preferences.
```

Elf bevindingen. De ernstigste was een echt beveiligingslek:

- **Een exportpreset kon code laten uitvoeren, ook in een onvertrouwde map.** De
  manager had pandoc uitgeschakeld in _Restricted Mode_, want pandoc-filters
  kunnen code uitvoeren. Maar de export zelf schreef nog wel zijn markdown, naar
  het pad dat de preset opgaf. De reviewer bouwde een project met een preset die
  naar `.git/config` schrijft, en een scène waarvan de tekst een geldige
  git-configuratie is. Bij de volgende `git status` voerde git een commando uit.
  Via een symbolische link kon de preset ook buiten het project schrijven, tot
  in de thuismap. Wie een onbekend project van GitHub opent en op Export klikt,
  geeft het dus de sleutels.
- **Headings die tekst werden.** markdown-it laat een heading direct na een
  alineaonderbreking toe; pandoc vraagt een lege regel ervoor. Een verschoven
  heading zonder lege regel werd in het Word-document gewone tekst met `##`
  ervoor.
- **Front matter-fouten werden genegeerd.** Een blok tussen `---`-lijnen dat
  geldige YAML is maar geen sleutel-waardelijst (gewoon proza tussen twee
  scènescheidingen) verdween uit de export, zonder melding.
- **Afbeeldingen verdwenen uit het Word-document**, omdat hun relatieve pad
  vanuit de exportmap niet meer klopte.
- **pandoc kon een scribble of het manifest overschrijven** via zijn eigen
  `-o`-argument, en een bestandsnaam die met `-` begint, werd als optie gelezen.

Verder: een lege sectietitel, headings in citaten en lijsten die hun niveau
hielden, stille headingproblemen, kleine UX-punten, een e2e-test die slaagde op
restanten van een vorige test, en een padvergelijking die hoofdlettergevoelig
was op macOS.

De manager trok de les uit het lek meteen breder. Ook de mappen van secties
komen uit het manifest, en dus uit een mogelijk onvertrouwd project: de parser
aanvaardde `.git` als sectiemap, en niets hield een sectiemap tegen die een
symbolische link naar buiten is. Daarom kwam er een twaalfde fix bij: elke
schrijfactie blijft binnen de projectmap.

## Fixronde

Twaalf fix-commits door dezelfde agent, elk met een regressietest die eerst
faalde.

- **Het lek.** De uitvoer van een preset moet een markdown-bestand zijn, geen
  map of bestand op het pad mag met een punt beginnen, en na het aanmaken van de
  mappen moet het echte pad (met symbolische links opgelost) binnen het project
  liggen. Hetzelfde geldt nu voor het `-o`-argument van pandoc.
- **Elke schrijfactie blijft binnen het project.** De parser weigert
  sectiemappen die met een punt beginnen, en de gedeelde schrijffuncties
  weigeren elk doel dat via een link buiten de projectmap uitkomt. Een nieuwe
  e2e-suite koppelt een sectiemap aan een map buiten het project en controleert
  dat status zetten, hernoemen, een nieuwe scribble en verplaatsen naar de
  prullenbak allemaal geweigerd worden.
- **Headings:** altijd een lege regel ervoor, ook in citaten en lijsten, waar ze
  nu mee verschuiven.
- **Front matter-fouten:** nooit stil woorden verliezen. Een blok dat geen
  sleutel-waardelijst is, blijft tekst (met scènescheidingen); een niet
  afgesloten blok blijft volledig in de tekst; elk geval geeft een waarschuwing.
  De regel staat in de compiler en niet in de parser, want de parser moet zo'n
  blok blijven weigeren als iemand er metadata in wil schrijven.
- **Afbeeldingen en links** krijgen een pad dat vanuit de exportmap klopt;
  pandoc krijgt een `--resource-path`. Wat niet eenduidig te herschrijven valt,
  blijft staan met een waarschuwing.
- Verder: geen lege sectietitels, waarschuwingen voor geraden titels, nette
  meldingen voor een map als uitvoer, en e2e-tests die niet meer op elkaars
  restanten kunnen slagen.

De manager las de twee beveiligingsfixes zelf regel per regel na: de padregels
en de controle op het echte pad. Resultaat: 711 unit tests, 151 e2e-tests,
coverage 99,6%. De manager draaide de keten opnieuw en de e2e-suite vijf keer na
elkaar: vijf keer groen.

## Reflectie

- Het lek zat in een gat tussen twee beslissingen die elk afzonderlijk klopten.
  pandoc uitschakelen in een onvertrouwde map was juist; de markdown nog wel
  schrijven leek onschuldig, want "het is maar tekst". Maar tekst op de juiste
  plaats (`.git/config`) is code. De brief van de manager zelf had dat gat
  gelaten; de reviewer vond het omdat de QC-brief expliciet naar padmanipulatie
  vroeg.
- Een goede bevinding verdient een bredere blik. De manager zocht na het lek
  naar dezelfde soort fout elders en vond ze in de sectiemappen, code uit M2 die
  twee reviews doorstaan had. Eén voorbeeld van een aanvalsvector maakt een hele
  klasse van fouten zichtbaar.
- De reviewer bewees het lek met een werkend voorbeeld in plaats van het te
  beschrijven. Voor beveiliging overtuigt dat meer dan elke uitleg, en het maakt
  de regressietest eenvoudig.
- Pandoc in CI echt laten draaien in plaats van te mocken betaalde zich uit: het
  verschil tussen hoe markdown-it en pandoc markdown lezen (een heading zonder
  lege regel ervoor) is precies het soort fout dat een mock niet ziet.
- Het lek stond kort op GitHub. Er was nog geen release en dus geen gebruikers,
  maar het toont waarom push per mijlpaal en een release pas aan het einde een
  goede volgorde is.
