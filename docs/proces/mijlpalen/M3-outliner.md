# M3: Outliner

## Opdracht

Vanaf deze mijlpaal stond de brief in een bestand; de agent kreeg alleen de
opdracht dat bestand te lezen en te volgen. Zo is wat hieronder staat exact wat
de agent las. De brief bevat ook de API-samenvatting uit M2 en de
API-wijzigingen na de QC-ronde, zodat de agent de kern niet opnieuw hoefde te
verkennen.

```text
You are the implementation agent for milestone M3 (outliner) of "Scribbles", a VS Code extension in /Users/lars/-work/programming/vscode-scribbles. Read AGENTS.md, docs/plan.md ("UX outline", "Key semantics"), docs/architecture.md, docs/agents/ux-conventions.md (mandatory: follow it), docs/agents/testing.md and docs/agents/manifest-schema.md first. M1 built the scaffold; M2 built the pure core in `src/core/` (API summary below). This milestone delivers the first thing a writer actually sees: the Scribbles sidebar with a working outline. It must feel native and obvious to someone who has never read the docs.

## M2 core API (from the M2 report)

- `src/core/manifest/` (index re-exports): types `Manifest {version, title, titleMode, metadata, defaults, statuses, labels, sections, exports, git, extra}`, `Section`, `ScribbleNode`, `TrashOrigin`, `StatusDef`, `LabelDef`, `ExportPreset`, `ExportHeadings`, `GitSettings`, `CascadingMeta`, `TitleMode`; `DEFAULT_STATUSES`, `DEFAULT_GIT_SETTINGS`, `MANIFEST_VERSION`. `parseManifest(text) → {ok:true, manifest, document} | {ok:false, errors:{message, line?}[]}` (1-based lines). `updateManifestDocument(document, manifest): string` (mutates `document`; byte-identical when nothing changed). `createManifest({title}): string`.
- `src/core/frontmatter.ts`: `splitFrontMatter(text) → {data, body, raw, bodyOffsetLines, error?}` (never throws); `setFrontMatter(text, changes)` (`undefined` removes; returns same text when unchanged; throws on malformed front matter); `readScribbleMeta(data) → {title?, synopsis?, status?, label?, include?, target?}`.
- `src/core/cascade.ts`: `resolveMeta({statuses?, project?, section?, ancestors?: {id, meta}[], self?, selfId?}) → {status, label, include}` each `{value, source:{kind, nodeId?}}`, plus `exported` and `excludedBy?`; `isExported(input)`.
- `src/core/slug.ts`, `src/core/ids.ts`: `slugify(title)`, `uniqueFileName(slug, taken)` (case-insensitive), `newId(taken, random?)`.
- `src/core/tree.ts`: `NodeLocation {node, sectionId, parentId, index, depth, path}` (path = depth-1 ancestor … node); `InsertTarget {sectionId, parentId, index}` (index clamped, `Infinity` appends); `TreeResult = {ok:true, sections} | {ok:false, error}`. Queries: `findSection`, `trashSection`, `findNode`, `walk` (return false skips children), `flatten`, `ancestors` (root first), `subtreeIds` (incl. self), `collectIds` (for `newId`), `sectionFiles(section)` (for `uniqueFileName`), `sectionChanges(before, after)` (nodes whose file must move to another folder). TreeResult ops: `insertNodes`, `moveNodes`, `trashNodes`, `restoreNodes`. Plain `Section[]` ops: `updateNode(sections, id, fn)`, `moveUp`, `moveDown`, `indent`, `outdent` (all take `ids: string[]`). `removeNodes → {sections, removed}`. No-ops return the same array (`result === sections` → skip the write).
- `src/core/markdown.ts`: `getHeadings(body) → {level, text, startLine, endLine, kind}[]` (0-based, endLine inclusive), `getTitleHeading`, `setTitle`, `shiftHeadings(body, delta, {skipLines?})`, `setHeadingLevel`, `deriveTitle({titleMode, body, data, fileName})`, `titleFromFileName`.
- `src/core/wordcount.ts`: `countWords(markdown)`. `src/core/util.ts`: `deepEqual`, `isPlainObject`, `detectEol`. `src/core/yamlText.ts`: `stringifyYaml(document)`.

API changes after the M2 QC round (these override the summary above):
- `TreeResult` success is `{ok: true, sections, changes: SectionChange[]}`; `SectionChange = {id, from, to, fromFile, toFile}` (section ids, file names). `changes` is the complete list of files to move or rename on disk after a tree edit; apply exactly these. `sectionChanges(before, after)` computes the same list.
- `moveNodes`, `trashNodes`, `restoreNodes` take an optional `MoveOptions {extraTaken?: (sectionId) => ReadonlySet<string>}`: pass the files actually present in each section folder (including unlisted ones) so collisions get `-2`, `-3`. `insertNodes` does not rename: pick names with `uniqueFileName(slug, taken)` where `taken` = `sectionFiles(section)` merged with the folder listing on disk. Never overwrite an existing file.
- `freeFileName(fileName, taken)` keeps an arbitrary extension.
- `resolveMeta` also returns `excludedVia?: MetaSource`.
- `markdown.ts` exports `escapeHeadingText` and `removeTitleHeading`; `getTitleHeading` skips leading HTML comments.
- `yamlText.ts`: `parseYaml` + `stringifyYaml` print unchanged scalars verbatim; use them for any YAML you write.
- Known gap: there is no helper yet that builds a cascade input from the manifest plus file metadata. Add one in core this milestone (e.g. `src/core/project.ts`: given manifest, a map of node id → own `ScribbleMeta`, and a node id, return the `resolveMeta` input), with unit tests.

## Scope

### Project service (`src/extension/project/`)
- One project per workspace folder that contains `scribbles.yaml` (multi-root: several projects). Load the manifest via `parseManifest`, then read every scribble file (front matter + body) to derive title, own metadata and word count. Keep this in an in-memory model; expose `onDidChange`.
- Use `vscode.workspace.fs` for all file IO. Manifest writes are atomic (temp file + rename) and go through `updateManifestDocument` so user comments survive.
- Suppress watcher echoes of the extension's own writes.
- Manifest parse errors: keep the last good model, show one error notification with an "Open Manifest" button, and a problem marker (DiagnosticCollection) on the manifest at the reported line.
- Context key `scribbles.hasProject`.
- All file moves and renames (trash, restore, drag-and-drop, auto-rename, section changes) go through `WorkspaceEdit.renameFile` so open editors, including ones with unsaved changes, follow the file. Never move or delete a file while losing unsaved editor content. Apply the manifest write and the file moves so that a failure halfway leaves a consistent state (moves first, manifest last, roll back the moves that succeeded if a later one fails) and report the failure.

### Sidebar
- An activity-bar view container `scribbles` (title "Scribbles", custom monochrome SVG icon in `media/`, 24×24, works in light and dark) with a tree view `scribbles.outline` (name "Outline"). Leave room for an Inspector view in M4.
- Welcome content (`viewsWelcome`) when there is no project: one sentence on what Scribbles is, a "Create Scribbles Project" button, a link to the docs. When there is no folder open: "Open Folder" button.
- Tree: single project → its sections at the root; multi-root → project nodes, then sections. Sections show a folder-style codicon (Trash shows `trash`), collapsed state remembered (use stable `id`s). Scribbles: label = title, `resourceUri` set to the file (so VS Code shows git/problem decorations), icon = codicon `file-text` for now (M4 adds status icons), description = word count (e.g. "1,234 words", locale formatting; hide for 0), tooltip = MarkdownString with title, file name and word count. Children expandable if present. Clicking opens the file in a normal (non-preview when double-clicked, standard VS Code behaviour) editor.
- Missing files: label with a `warning` icon and a tooltip explaining the file is missing, context actions "Locate File…" and "Remove from Outline".
- Unlisted files (`.md` files in a section folder but not in the manifest): a collapsible "Unlisted files" node at the end of the section, items with an inline "Add to Outline" action.
- The outline follows the active editor (`reveal` without stealing focus) when the active file is a scribble. Setting `scribbles.outline.followActiveEditor` (default true).

### Commands (palette titles per ux-conventions, `category: "Scribbles"`)
- `Create Project`: in the chosen workspace folder; asks for the project title (default: folder name); writes `scribbles.yaml` via `createManifest`, creates section folders and a first scribble "Untitled" in Draft, opens it.
- `New Scribble` (inline `+` on sections and scribbles; context menu): inserts after the selected scribble as a sibling, or at the end of the selected section, or at the end of Draft when nothing is selected. `New Child Scribble`: last child of the selected scribble. Both ask for a title in an input box (default "Untitled"), create the file with a unique slug name (title as `# Title` in heading mode, front matter in frontmatter mode), select it in the tree and open it with the cursor below the title.
- `Rename` (F2 when the outline is focused): input box prefilled with the title; updates the title heading or front matter, then renames the file to the new slug.
- Auto-rename: when a scribble is saved and its derived title changed, rename the file to the new slug (WorkspaceEdit `renameFile`, so open editors follow) and update the manifest. Setting `scribbles.autoRenameFiles` (default true). Never rename while the document is dirty.
- `Move to Trash` (Delete / Cmd+Backspace in the outline, multi-select): uses `trashNodes`, moves files to the trash folder; no confirmation (recoverable). Show a status bar message "Moved 2 scribbles to Trash" with no modal.
- In Trash: `Restore`, `Delete Permanently` (modal confirm, lists the count), `Empty Trash` (inline on the Trash section, modal confirm).
- Reordering: `Move Up` / `Move Down` (Alt+Up/Down), `Indent` / `Outdent` (Alt+Right/Left; Tab/Shift+Tab are not reliable in tree views, verify and document what you chose), all scoped to `focusedView == scribbles.outline`, multi-select aware.
- Drag and drop (`TreeDragAndDropController`, `canSelectMany`): dropping scribbles on a scribble places them before it as siblings; dropping on a section appends to it. The drop event carries no modifier-key information, so do not invent one; indenting is done with the keyboard command afterwards. Dropping into or out of Trash trashes/restores. Also accept `.md` files dragged from the Explorer: files inside the project folder are moved into the target section folder and added; files outside are copied.
- Sections: `Add Section` (title → folder slug), `Rename Section` (changes the title; decide whether the folder is renamed too, and document your choice), `Delete Section` (only when empty, else an explanatory message), `Move Section Up/Down`. Trash cannot be renamed, moved or deleted.
- `Refresh Outline` (view title bar), `Reveal in Outline` (editor context menu for scribble files).

### Test API
In `ExtensionMode.Test`, `activate` returns an object exposing the project model and the tree provider's `getChildren` results in a plain form, for e2e assertions.

## Tests
- Unit tests for any new pure logic (put it in `src/core/` where possible: e.g. drop-target → `moveNodes` target mapping, unlisted-file detection, auto-rename decision).
- E2E suites (copy fixtures to a temp dir first): create project in an empty folder; new scribble + child; rename (file renamed, manifest updated, editor still open); auto-rename on save; move up/down/indent/outdent; trash + restore + empty trash; manifest edited externally → tree updates; missing and unlisted files appear; manifest syntax error → diagnostic, last good tree kept.

## Commit points (on main, in order)
1. `Add project detection and creation`
2. `Add outline tree view`
3. `Open scribbles from the outline`
4. `Add create, rename and trash commands`
5. `Add drag-and-drop and keyboard reordering`
6. `Add section management`
7. `Watch files and show missing and unlisted scribbles`

E2E tests land in the commit of the feature they test. Each commit leaves everything green. Trailer: blank line + `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do NOT push.

## Docs
- `docs/getting-started.md` and `docs/outliner.md` (English, task-oriented: "Create a project", "Reorder scribbles", "Recover deleted scribbles", keyboard shortcut table).
- README: a short "Features" and "Quick start" section pointing to docs (keep Development section).
- `CHANGELOG.md` Unreleased entries.

## Done means
Full chain green (`lint`, `format:check`, `typecheck`, `test`, `build`, `test:e2e`), coverage ≥ 90% on `src/core/`, `git status` clean. Make sure the e2e suite runs every command at least once.

## Report back
Commits; verification summary; any UX decision the brief left open (drop semantics, indent keys, section folder renames) with your reasoning; anything fragile.
```

## Resultaat

De agent werkte ruim 40 minuten (98 tool-aanroepen) en leverde zeven commits,
volgens de afgesproken commit points:

- `3009990` Add project detection and creation
- `6f27fe5` Add outline tree view
- `c569247` Open scribbles from the outline
- `555589b` Add create, rename and trash commands
- `190119f` Add drag-and-drop and keyboard reordering
- `bef79bd` Add section management
- `b517cd6` Watch files and show missing and unlisted scribbles

459 unit tests, 46 e2e-tests, 25 commando's die elk minstens één keer in een
e2e-test draaien. Nieuwe pure logica (doelbepaling bij drag-and-drop,
hernoembeslissing, sectiebewerkingen, niet-opgenomen bestanden) kwam in
`src/core/`, met unit tests. Documentatie: `docs/getting-started.md`,
`docs/outliner.md`, README en CHANGELOG.

## UX-beslissingen van de agent

De brief liet een paar keuzes open. De agent koos en motiveerde:

- **Inspringen met Alt+Rechts/Links, niet met Tab.** In een boomweergave
  verplaatst Tab de focus uit de weergave; Tab overnemen sluit
  toetsenbordgebruikers op. Een toegankelijkheidsargument dat niet in de brief
  stond.
- **Sectie hernoemen wijzigt alleen de titel,** niet de map: anders verhuizen
  alle bestanden en breken links voor een cosmetische wijziging.
- **Definitief verwijderen** weigert bestanden met niet-opgeslagen wijzigingen.
- **Volgorde van schrijven:** eerst bestanden verplaatsen, dan het manifest, met
  rollback bij een fout. Verwijderen gebeurt pas na het manifest, omdat het niet
  terug te draaien is: een mislukte verwijdering laat een niet-opgenomen bestand
  achter in plaats van een ontbrekende scribble.
- **Dubbelklik:** boomweergaven melden geen dubbelklik, dus twee klikken binnen
  500 ms openen een vastgezette editor, één klik een preview (zoals de
  Explorer).

Eén keuze legt de agent expliciet bij Lars: `Rename Scribble` hernoemt het
bestand altijd; de instelling `autoRenameFiles` geldt alleen voor hernoemen bij
opslaan. De andere lezing (de instelling geldt voor beide) is ook verdedigbaar.

## Review

De manager draaide de volledige keten opnieuw. Unit tests, lint, typecheck en
format check: groen. De e2e-suite faalde bij de eerste run op één test, terwijl
de agent 46 van 46 groen meldde. Vier volgende runs waren groen, CI ook. Er zit
dus een _flaky test_ in de suite: een test die soms faalt zonder dat de code
verandert. Welke, is niet bekend: de uitvoer van de mislukte run was niet
bewaard. Dat staat als eerste open punt voor M4.

Eerlijkheidshalve: de agent meldde zelf welke onderdelen niet in een echte UI
getest zijn (drag-and-drop met de muis, de sneltoetsen, het icoon in lichte,
donkere en high-contrast thema's). Die moeten door een mens bekeken worden.

De QC-review volgde na de pauze; zie verderop.

## Tussenkomst: pauze om verbruik

Tijdens M3 vroeg Lars twee keer het verbruik op (`/usage`) en gaf daarna deze
instructie:

> Pause after M3 is finished

De sessie zat op 74% van het verbruiksvenster. De manager besliste om M3 nog te
verifiëren, te pushen en te loggen, maar de QC-review van M3 uit te stellen tot
na de pauze: een QC-run kost een volledige Opus-agent. Lars kreeg die keuze
meteen te zien.

## Open punten voor na de pauze

1. QC-review van M3 (zelfde aanpak als bij M2).
2. De flaky e2e-test opsporen en oplossen (testen herhalen met bewaarde
   uitvoer).
3. `docs/agents/testing.md` aanvullen met de nieuwe e2e-hulpmiddelen
   (`copyFixture`, `addFolder`, de test-API, `QueuedPrompter`); de agent meldde
   dat zelf.
4. Beslissing van Lars: geldt `autoRenameFiles` ook voor `Rename Scribble`?
5. Handmatige rooktest in VS Code: drag-and-drop, sneltoetsen, icoon in de
   thema's.

## Reflectie

- Een agent die "46 passing" meldt, heeft gelijk over zijn eigen run. Eén keer
  opnieuw draaien door de manager toonde dat het resultaat niet stabiel is.
  Verifiëren betekent zelf draaien, en liefst meer dan één keer.
- De beste UX-beslissing in deze mijlpaal (geen Tab in de boom) kwam van de
  agent, niet uit de brief. Omdat de brief vroeg om open keuzes te melden, werd
  die keuze zichtbaar en controleerbaar in plaats van verstopt in de code.
- Het verbruik is een echte projectbeperking. Lars hield het zelf in het oog en
  stuurde bij. De manager kan het verbruik niet zelf opvragen; een mens die
  meekijkt op kosten hoort bij het proces.
- Een brief in een bestand in plaats van in het bericht aan de agent maakt het
  verslag eenvoudiger en exacter: wat in het logboek staat is letterlijk wat de
  agent las.

## QC-ronde na de pauze

### Twee sporen tegelijk

De manager liet twee dingen parallel lopen: een QC-agent (Opus, alleen-lezen) en
een eenvoudige shell-lus die de e2e-suite twaalf keer na elkaar draaide en elke
uitvoer bewaarde. De QC-agent kreeg de opdracht de e2e-suite zelf niet te
draaien, omdat twee gelijktijdige runs elkaar verstoren.

De brief aan de reviewer, letterlijk:

```text
You are the QC reviewer for milestone M3 (outliner) of "Scribbles", a VS Code extension in /Users/lars/-work/programming/vscode-scribbles. Read-only review: do not edit repo files, do not commit, and do NOT run the e2e suite (another process is running it in a loop; running it concurrently corrupts both). Unit tests and scratch scripts are fine; put scratch files only under /private/tmp/claude-501/s/702723154598/scratchpad/qc-m3/.

Read AGENTS.md, docs/agents/ux-conventions.md, docs/plan.md ("UX outline"), the implementation brief at /private/tmp/claude-501/s/702723154598/scratchpad/brief-M3.md, docs/outliner.md, then review the M3 diff: `git diff d1583bd..b517cd6 -- src/ test/ package.json .vscode-test.mjs`.

459 unit tests and 46 e2e tests pass, so don't report coverage in general. Look for what the tests miss, in this priority order:

1. DATA-LOSS: any path where a writer's text or a file can be lost or overwritten: trash/restore/delete, drag-and-drop (including Explorer files dropped in), auto-rename on save (dirty documents, two editors, a title that slugifies to an existing file, case-only renames on macOS), rollback when a move fails halfway, manifest written while the user has it open with unsaved edits, watcher echoes causing a reload over fresh state.
2. BUG: wrong behaviour for realistic use (multi-root, multi-select, nested children, empty sections, unlisted/missing files, a manifest with errors).
3. UX: violations of docs/agents/ux-conventions.md, confusing messages, commands visible where they make no sense (check `when` clauses and `menus` in package.json), keybinding conflicts with VS Code defaults on macOS.
4. ROBUSTNESS: races (concurrent commands, rapid saves), unhandled promise rejections, disposables not disposed.
5. Also look specifically for causes of e2e flakiness in test/e2e (fixed timeouts, shared state between tests, order dependence, not awaiting the watcher/debounce, reveal retries). One e2e test failed once in five runs; which one is unknown.

Report at most 12 findings, most severe first. For each: file:line, label (DATA-LOSS, BUG, UX, ROBUSTNESS, FLAKY, NIT), the concrete scenario → actual vs expected, and a suggested fix in one or two sentences. Skip style preferences. If something is fine, don't list it.
```

### Wat de lus vond

Twee mislukte runs op twaalf, beide in dezelfde test (_Empty Trash deletes
everything in the Trash_), met dezelfde melding: het project was even verdwenen.
De manager las de code en kwam tot een hypothese: het "atomisch" wegschrijven
van het manifest gebruikt `workspace.fs.rename` met `overwrite`, en VS Code
verwijdert in dat geval eerst het doelbestand. `scribbles.yaml` bestaat dus heel
even niet. Als de file watcher net op dat moment kijkt, concludeert de extensie
dat het project weg is, en toont de zijbalk een fractie van een seconde het
welkomstscherm. Geen testprobleem dus, maar een echte bug die een gebruiker ook
zou zien.

### Wat de reviewer vond

Twaalf bevindingen, waaronder één met risico op dataverlies (een bestand uit de
Explorer slepen dat al in de outline staat, gaf twee nodes voor hetzelfde
bestand; de "dubbele" definitief verwijderen wist de enige kopie), een reeks
bugs rond automatisch hernoemen, en een paar UX-punten. Twee ontwerpvragen
beantwoordde de manager zelf:

- **Automatisch hernoemen alleen voor bestanden die Scribbles zelf een naam
  gaf.** Anders verliest een geïmporteerd project met `01-opening.md` zijn
  nummering bij de eerste titelwijziging.
- **Niet hernoemen bij `files.autoSave: afterDelay`.** Anders wordt een bestand
  bij elke typpauze hernoemd: `the-s.md`, `the-sto.md`, enzovoort.

De reviewer gokte dat de flaky test door de dubbelkliktiming kwam. Dat bleek
niet zo: de lus wees een andere test en een andere oorzaak aan, die de reviewer
niet zag.

### Fixes

De bevindingen gingen terug naar de implementatie-agent van M3, die de code al
kende. Halverwege liep het verbruiksvenster vol: de agent stopte met een
foutmelding (_"You've hit your 5-hour limit"_) voor hij één commit had gemaakt.
Lars vroeg na de reset:

> Pick up where you were blocked. Try to revive agents where they got stoped.

De manager controleerde eerst de toestand van de repo (geen halve commits, geen
gewijzigde code) en liet daarna dezelfde agent verdergaan met zijn bewaarde
context, in plaats van een nieuwe agent te starten die alles opnieuw moest
verkennen.

Resultaat: veertien commits, één per bevinding plus de flaky test en de
testdocumentatie. 477 unit tests en 52 e2e-tests. De agent draaide de e2e-suite
tien keer na elkaar (10 op 10 groen), de manager daarna nog zes keer (6 op 6).

De agent bevestigde de diagnose van de manager, met één correctie: het
verwijderen gebeurt niet in de schijfprovider maar een laag hoger, in de
`FileService` van VS Code. De oplossing heeft twee delen: lokale bestanden
worden nu met de echte, atomische `rename` van Node vervangen, en de watcher
controleert drie keer met tussenpozen of het manifest echt weg is voor hij het
project laat vallen.

Eerlijk gemeld door de agent: de nieuwe e2e-regressietest reproduceert de oude
fout niet (hij slaagde ook met de fix teruggedraaid). Hij blijft als vangnet,
maar het echte bewijs zijn de unit test van de herhaalde controle, het
bronnenonderzoek en de herhaalde runs.

### Reflectie bij de QC-ronde

- Code lezen en code draaien vinden verschillende fouten. De reviewer vond
  twaalf problemen door te lezen, maar niet de oorzaak van de flaky test. Een
  domme lus die twaalf keer dezelfde tests draait, vond die wel, en kostte bijna
  niets. Herhaald draaien is een goedkope en onderschatte vorm van testen.
- Een flaky test is een symptoom, geen ergernis. Hier wees hij een bug aan die
  gebruikers zouden zien (het welkomstscherm dat even opflitst). Een test
  "opnieuw proberen tot hij slaagt" had die bug verstopt.
- De beslissingen over automatisch hernoemen gaan over hoe schrijvers werken,
  niet over code. Daar moet een mens (of een manager met die mens in het
  achterhoofd) knopen doorhakken; de reviewer kon het probleem aanwijzen maar
  niet beslissen wat de juiste verwachting is.
- Een verbruikslimiet midden in het werk is geen ramp als het werk in kleine
  commits gebeurt en de agent zijn context bewaart. Eerst de toestand
  controleren, dan hervatten: dezelfde discipline als na een crash.
- De agent meldde uit zichzelf dat zijn regressietest niets bewijst. Dat soort
  eerlijkheid is waardevoller dan een extra groene test, en het is precies wat
  de brief vraagt ("report anything fragile").
