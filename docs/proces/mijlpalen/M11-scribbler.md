# M11: Scribbler

## Aanleiding

Na de release van v0.1.0 legde de manager een open vraag voor: moet de outline
"Binder" heten, zoals in Scrivener, om verwarring met de Outline van VS Code te
vermijden? Lars stelde eerst een andere naam voor:

> Maybe call it Scribbles?

De manager zag één bezwaar: "Scribbles" zou dan drie dingen betekenen, de
extensie, de documenten en het paneel. Lars kwam daarna met een voorstel dat dat
bezwaar wegnam:

> I would like to rename the extension to scribbler (did some research). Maybe
> then the outline view could be renamed to scribbler? And scribble would mean
> one note. Then I am only missing a word for a composite scribble.

De manager stelde vier woorden voor de samengevoegde weergave voor (Scroll,
Sheaf, Run, Joined view) en raadde Scroll aan. Hij wees er ook op dat
"Scrivenings" de naam is die Scrivener zelf voor die functie gebruikt, en dus
best niet in een andere extensie staat. Lars:

> No fallback needed. The project is still private and there are no users. So do
> the renames now and rerelease as 0.1.0 or create a first release. Scroll is
> okay as word choice for composite scribbles.

Op de vraag of ook de GitHub-repository een nieuwe naam krijgt, koos Lars voor
`vscode-scribbler`.

## Plan

De manager schreef een plan in plan mode, met een tabel van oude en nieuwe namen
en zeven commit points. Lars keurde het goed. De kern:

| Was                                     | Wordt                                   |
| --------------------------------------- | --------------------------------------- |
| Scribbles (extensie, ids `scribbles.*`) | Scribbler (`scribbler.*`)               |
| de view "Outline"                       | de view "Scribbler"                     |
| `scribbles.yaml`                        | `scribbler.yaml`                        |
| Scrivenings                             | de Scroll                               |
| een scribble                            | een scribble (ongewijzigd: één notitie) |

Interne namen in de code (`composite`, `outline`) bleven, met één regel uitleg
in de architectuurdocumentatie. Het procesverslag bleef zoals het is: het is
geschiedenis.

Een detail uit de voorbereiding: de manager haalde de nog niet gecommitte
checklist voor handmatige tests tijdelijk uit de werkboom, zodat de
bulkvervanging van de agent hem niet kon meenemen of verminken. Lars merkte dat
het bestand ontbrak en vroeg ernaar; het bleef geparkeerd tot de agent klaar
was.

Brief aan de implementatie-agent (Opus), letterlijk:

```text
You are the implementation agent for milestone M11 of a VS Code extension in /Users/lars/-work/programming/vscode-scribbles, currently called "Scribbles": a Scrivener-style outliner for plain markdown files. M1 to M10 are done and v0.1.0 was released this morning. The owner has renamed the product. Your job is the rename, everywhere outside docs/proces/. The project is private and has no users: there is no fallback for old names, no migration, no compatibility code.

Read AGENTS.md, docs/agents/ux-conventions.md, docs/agents/testing.md and docs/agents/release.md first.

## Naming map

| Now | After |
| --- | --- |
| package.json `name: scribbles`, displayName Scribbles | `scribbler`, Scribbler (publisher `lars-derichter` stays) |
| ids `scribbles.*`: commands, settings, context keys, view and container ids, walkthrough id | `scribbler.*` |
| view container title "Scribbles", view `scribbles.outline` named "Outline" | container "Scribbler", view `scribbler.outline` named "Scribbler" (the id keeps "outline") |
| `scribbles.yaml` (the project file) | `scribbler.yaml` |
| Scrivenings: Open as Scrivenings, Revert Scrivenings, Compare Scrivenings with Saved, and every UI string, doc and message that says Scrivenings | the Scroll: Open as Scroll, Revert Scroll, Compare Scroll with Saved; "the Scroll" in prose |
| URI schemes `scribbles-composite`, `scribbles-composite-saved`, `scribbles-import` | `scribbler-scroll`, `scribbler-scroll-saved`, `scribbler-import` |
| commit trailers `Scribbles-Autosave`, `Scribbles-Save-Point` | `Scribbler-Autosave`, `Scribbler-Save-Point` |
| Reveal in Outline, Refresh Outline, Add to Outline, Remove from Outline | Reveal in Scribbler, Refresh, Add to Project, Remove from Project (its confirmation or detail must say the file stays on disk) |
| VSIX `scribbles-<version>.vsix`, CI artifact `scribbles-vsix` | `scribbler-<version>.vsix`, `scribbler-vsix` |
| repository URLs `github.com/lars-derichter/vscode-scribbles` | `github.com/lars-derichter/vscode-scribbler` (the manager renames the GitHub repository before the release; GitHub redirects the old URL meanwhile) |

What stays:
- The word "scribble" for one note and "scribbles" as its plural, in UI and docs.
- The markers `<!-- scribble:id -->` and the front matter keys.
- Internal module, class and function names (`src/core/composite.ts`, `CompositeFs…`, `OutlineView`, `isMarkerLike`, …). Don't rename internals; add one line to docs/architecture.md saying that "composite" in code is the Scroll in the UI and "outline" in code is the Scribbler view.
- docs/proces/ is the process log: do not touch it, not even to rename.
- "outline" as a common noun for the structure ("the outline follows the editor", "drag scribbles in the outline") may stay where it reads naturally; the panel itself is "the Scribbler view".

Pitfall: `scribbles.` also ends sentences ("…your scribbles."), and "scribbles" is a plural noun everywhere. Only id-shaped occurrences (`scribbles.someId`, `"scribbles"` as the package name or container id, `scribbles-` schemes and file names) change. Read every bulk replacement's diff before you commit it. Also check: Title case "Scribbles" as the product name changes to "Scribbler"; "Scribbles" at the start of a sentence meaning notes does not.

Also rename files: docs/scrivenings.md → docs/scroll.md, media/walkthrough/scrivenings.md → scroll.md, media/scribbles.svg → media/scribbler.svg, the e2e suites test/e2e/suite/scrivenings*.test.ts → scroll*.test.ts and scribbles.test.ts → scribbler.test.ts, every fixture `scribbles.yaml` → `scribbler.yaml` (test/e2e/fixtures/*, src/core/__fixtures__/**). Use `git mv`. Update every link to them.

docs/backlog.md: update forward-looking names (Scrivenings → the Scroll, Scribbles → Scribbler, `scribbles.*` settings), and remove the entry "Rename the Outline view to Binder": the view is now called Scribbler, which resolves it. This is the one exception to "don't edit docs/backlog.md"; touch nothing else in it.

CHANGELOG.md: rewrite the `[0.1.0]` section for Scribbler (same date, same version; it becomes the first release of Scribbler, so no "renamed from" entry). The README tells the product's story under the new name; no mention of the old name.

## Commit points

Each commit leaves the tree green (lint, format:check, typecheck, unit tests, build) and does one thing:

1. `Rename the extension and its ids to Scribbler`: package.json identity and repository URLs, all `scribbles.*` ids and settings, the view container, code and tests that refer to them.
2. `Rename the project file to scribbler.yaml`: `MANIFEST_FILE`, fixtures, messages, tests, docs that name the file.
3. `Call Scrivenings the Scroll`: command titles, messages, diagnostics, decorations, schemes, file renames, docs and walkthrough.
4. `Name the outline view Scribbler`: view and container titles, the four commands in the map, doc wording for the panel.
5. `Mark save points and autosaves as Scribbler's`: trailers, autosave message, tests.
6. `Update the docs and README for the new name`: remaining prose in README, docs/, media/walkthrough/, docs/images/SHOTLIST.md, AGENTS.md, docs/agents/*, CHANGELOG `[0.1.0]`, the backlog changes above.
7. `Name the VSIX and release artifacts after Scribbler`: .github/workflows/*.yml, docs/agents/release.md, .vscodeignore, package scripts.

If a commit point can't stay green on its own (ids referenced across them), merge the two and say so in the report.

End every commit message with:

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

## Tests

Unit tests after every commit. E2E: the focus-dependent tests (Merge and Inspector multi-select, Auto-rename, a Scrivenings auto-save test, some Split tests) fail on this Mac while the user works at it; CI on xvfb is the judge. Run the e2e suites for what you renamed; for the full suite, one run is enough, and report which tests failed and whether they're in that known group. Never run e2e while another run is going: check `pgrep -f "\.vscode-test"` first.

## Rules

- Stage files by explicit path or `git mv` only. Never `git add -A`, `git add .` or `git add -u`.
- Do not push, tag, create releases or rename the GitHub repository; the manager does that.
- Do not install anything, globally or as a dependency, without asking the manager first. If a permission is denied, stop and report it instead of working around it.
- Don't touch docs/proces/.
- Markdown through `npx prettier --write <file>` (never on whole directories: `docs/` holds docs/proces/).

## Done means

- `git grep -nI -e 'scribbles\.' -e 'Scrivenings' -e 'scrivenings' -e 'scribbles\.yaml' -e 'Scribbles-' -e 'scribbles-' -e 'Scribbles' -- . ':!docs/proces'` shows only legitimate plural nouns ("your scribbles.") and nothing else. Put the remaining hits in your report, grouped, so the manager can check them.
- Every command, view, setting and context key in package.json is registered or read in code under the same id, and every `when` clause names context keys the code sets. Write a scratch script that checks this and include its output.
- `npm run package` produces `scribbler-0.1.0.vsix` without warnings, with the same file set as before (21 files, names adjusted).
- Chain green after every commit.

## Report back

The commit list; per commit what changed; the grep leftovers; the id-consistency script's output; the VSIX listing; the verification tally; anything you couldn't verify or decided yourself.
```

## Resultaat

Zeven commits, volgens de commit points:

- `050e8ad` Rename the extension and its ids to Scribbler
- `3303a56` Rename the project file to scribbler.yaml
- `6d33773` Call Scrivenings the Scroll
- `438a7ee` Name the outline view Scribbler
- `10f8aef` Mark save points and autosaves as Scribbler's
- `299de9d` Update the docs and README for the new name
- `89a5754` Name the VSIX and release artifacts after Scribbler

Bij een hernoeming van bijna duizend ids is het grootste risico een id die aan
één kant verandert en aan de andere niet. De agent vond er zelf drie die zijn
eerste vervanging gemist had, waaronder het MIME-type voor slepen in de outline:
zonder die fix had slepen en neerzetten niet meer gewerkt. Hij schreef een
script dat elke id in `package.json` vergelijkt met de code, en testte het
script met opzettelijk geplante fouten.

De manager draaide de keten, het script en een eigen zoekactie naar oude namen
opnieuw. CI groen met 247 e2e-tests.

## Review

QC-brief, letterlijk:

```text
You are the QC reviewer for milestone M11 of a VS Code extension in /Users/lars/-work/programming/vscode-scribbles: a rename of the product from "Scribbles" to "Scribbler", with the composite view renamed from "Scrivenings" to "the Scroll" and the outline view renamed to "Scribbler". This is a read-only review. Do not edit repo files, do not commit, do not push, do not install anything, and do NOT run the e2e suite. Unit tests, `npm run package` and scratch scripts are fine; put scratch files only under /private/tmp/claude-501/s/702723154598/scratchpad/qc-m11/. Never run git commands that write.

Read the brief the implementation agent worked from: /private/tmp/claude-501/s/702723154598/scratchpad/m11log/brief.md (naming map, what stays, done criteria). The milestone is `git log 3ff235d..89a5754` (7 commits). 2b9a47a on top adds test/manual-checklist.md; check it against the product too. docs/proces/ is the historical process log and must be untouched.

A bulk rename fails in a few typical ways. Look for these, most important first:

1. **Ids that no longer meet.** A command contributed under one id and registered under another; a `when` clause or menu that names an old or misspelled context key; a setting declared under `scribbler.*` but read under another name; a view id, tree MIME type (`application/vnd.code.tree.<viewid>`), URI scheme, workspaceState or globalState key, diagnostic collection, or walkthrough completion event that changed on one side only. The implementation agent wrote a checker at /private/tmp/claude-501/s/702723154598/scratchpad/m11log/check-ids.mjs (run it with the repo path as argument); read it critically: what does it not check? Build your own checks for the gaps (string ids built at runtime, `executeCommand('…')` calls, `command:` links in markdown and messages, keybinding args, test API names).
2. **Wrong replacements.** "scribbles" the plural noun turned into "scribbler", or a product-name "Scribbles" left standing; "Scrivenings" left in any UI string, message, diagnostic, tooltip, doc or walkthrough page; prose that now reads badly ("the Scroll" vs "a Scroll", "Scribbler" used for a note).
3. **Behaviour that depends on a name.** The project file `scribbler.yaml` (detection, activation events, watchers, the "another project" check in import, docs), the commit trailers (`isAutosave` matches the exact message; squash, history and the timeline must recognise the new trailers consistently), the Scroll's schemes (the provider, the saved-version provider, the guard, decorations, the follow logic and `Open Scribble at Cursor` must all agree), the `.scribbler-tmp` suffix for atomic writes (and any cleanup or ignore rule that looks for it).
4. **Packaging and release.** `npm run package` output (unzip into qc-m11/): name, version, every path in package.json present, nothing extra. `.github/workflows/*.yml`: the VSIX glob and file names, artifact names, the release title. Repository URLs in package.json, README and docs (the GitHub repository will be renamed to vscode-scribbler before the release; GitHub redirects meanwhile).
5. **Docs.** Every command title, setting name and file name quoted in README, docs/, media/walkthrough/, docs/images/SHOTLIST.md and test/manual-checklist.md matches package.json and the code. Links between docs after the file renames (scroll.md, walkthrough pages) resolve.
6. **The four view commands** (Reveal in Scribbler, Refresh, Add to Project, Remove from Project): titles read well in every menu they appear in, and the agent's decision to keep their ids (`…InOutline`) is harmless.

Report at most 12 findings, most severe first. Each finding gets a severity (broken, wrong action, misleading, nit), where it is (file:line), what goes wrong for the writer, a proof (a script and its output, a VSIX listing, or a precise trace), and the concrete fix. If you find nothing in a category, say so in one line. After the findings, add a short "Out of scope" list.
```

De reviewer vond geen enkele id die aan één kant veranderd was en aan de andere
niet. Hij las het controlescript van de implementatie-agent kritisch en somde op
wat het niet controleerde: `executeCommand`-aanroepen, `command:`-links in
markdown en meldingen, voltooiingsevents van de rondleiding, instellingen die
via een variabele gelezen worden, en alles in de tests. Daarvoor schreef hij een
eigen script. Ook dat vond niets.

Acht bevindingen, geen enkele die iets brak:

- **De release bestond al.** Versie 0.1.0 stond als Scribbles op GitHub, en de
  regels in de repository verbieden een gepushte tag te verplaatsen. Lars had
  die uitzondering al goedgekeurd in het plan: niemand anders kan de tag hebben
  opgehaald.
- **Eén meervoud werd een productnaam:** "Scribbler can only be moved within
  their own project". De reviewer klasseerde alle ongeveer 250 vervangingen van
  "Scribbles" door "Scribbler" volgens het woord dat volgt; dit was de enige
  foute. De brief had voor precies deze valkuil gewaarschuwd.
- **Remove from Project** gaf geen enkele melding, hoewel de brief vroeg dat de
  schrijver te lezen kreeg dat het bestand op schijf blijft.
- **Twee titels in het commandopalet** lazen vreemd: "Scribbler: Refresh" zegt
  niet wat er vernieuwd wordt, en "Scribbler: Reveal in Scribbler" stottert.
- Verder: "a Scroll" in meldingen tegenover "the Scroll" in de documentatie, en
  twee labels in de checklist voor handmatige tests die niet overeenkwamen met
  het product.

Fixbrief aan de implementatie-agent, letterlijk:

```text
QC fix round for M11. A reviewer checked your 7 commits: no broken ids, no behaviour depending on a stale name, packaging clean. Fix the points below, one commit each (the two doc lines in 5 may share a commit), same rules as before: stage by explicit path, no push, no install, don't touch docs/proces/, docs/backlog.md or test/manual-checklist.md (the manager fixes that one), check `pgrep -f "\.vscode-test"` before e2e. HEAD is 2b9a47a (pushed, CI green).

1. **Plural noun turned into the product name.** src/extension/outline/dragAndDrop.ts:122 says 'Scribbler can only be moved within their own project…'. It must be 'Scribbles can only be moved…'. The reviewer classified all other Scribbles→Scribbler replacements and found only this one wrong. Add a test that asserts the message (e2e in the reorder or watch suite, or a unit test if the text comes from core).

2. **Remove from Project says nothing.** After the edit, show an information message: "Removed '<title>' from the project. If its file turns up again, it shows under Unlisted files." (for several: "Removed N scribbles from the project. …"). Follow ux-conventions for the message level and quotes. E2E assertion on the message.

3. **View command titles in the palette.** "Scribbler: Refresh" doesn't say what it refreshes, and "Scribbler: Reveal in Scribbler" stutters. Retitle them "Refresh Scribbler View" and "Reveal in Scribbler View" (the view/title icon tooltip follows the title, which is fine). Update docs that quote them.

4. **"a Scroll" vs "the Scroll".** Messages say "Open a Scroll first." and "this Scroll"; docs and ux-conventions.md say "the Scroll". Keep the messages (several Scrolls can be open) and add the rule to docs/agents/ux-conventions.md: "the Scroll" for the feature, "a Scroll" / "this Scroll" for one open instance. Check the user docs follow that rule.

5. **Two doc errors that predate M11.** docs/images/SHOTLIST.md:47 expects the status bar to show "Save point: Start"; check what the status bar shows after making a save point named Start and make the shot list match the code. docs/plan.md:123 says the trailer is `Scribbler-Autosave: true`, but its value is the project path; correct it.

Report back with the commit list, what changed, how each is tested, and the verification tally (chain after every commit; the suites you touched in e2e).
```

Vijf fix-commits van de agent en één van de manager (de checklist):

- `de341ea` Say scribbles, not Scribbler, when a drag between projects is
  refused
- `932d7c0` Confirm Remove from Project with a message
- `8d93155` Retitle the view's Refresh and Reveal commands
- `e30cc6d` Write down when to say the Scroll and when a Scroll
- `159994e` Correct the save point status bar text and the autosave trailer in
  docs
- `6baa4a6` Use the welcome view's and quick fix's labels in the checklist

937 unit tests, CI groen met 248 e2e-tests.

## Release

De manager volgde de stappen uit het plan:

1. De GitHub-repository hernoemd naar `vscode-scribbler` en de remote aangepast.
   De repository blijft privé.
2. De release "Scribbles 0.1.0" en de tag `v0.1.0` verwijderd, op GitHub en
   lokaal.
3. Een nieuwe tag `v0.1.0` op de laatste commit (`6baa4a6`) gezet en gepusht.

De release-workflow testte alles opnieuw (248 e2e-tests) en maakte de release
"Scribbler 0.1.0" met `scribbler-0.1.0.vsix`. De manager downloadde die VSIX en
installeerde ze in een afgezonderd VS Code-profiel:
`lars-derichter.scribbler@0.1.0`.

De lokale map heet nog `vscode-scribbles`: deze sessie draait erin. Lars kan ze
achteraf hernoemen.

## Reflectie

- Een hernoeming klinkt als zoeken en vervangen, maar bij bijna duizend ids zit
  het gevaar in wat zoeken en vervangen niet ziet: een MIME-type dat uit de
  view-id wordt opgebouwd, een instelling in een URL-gecodeerde link, een id in
  een reguliere expressie. De agent vond die drie zelf omdat hij zijn werk met
  een script controleerde. De reviewer toonde daarna wat het script niet zag.
  Twee lagen controle, elk met een eigen blinde vlek.
- De waarschuwing in de brief werkte. "Scribbles" is zowel de oude productnaam
  als het meervoud van een notitie, en de brief noemde die valkuil
  uitdrukkelijk. Van ongeveer 250 vervangingen ging er één mis.
- Hernoemen kostte nu bijna niets omdat de repository privé bleef en niemand de
  extensie gebruikte. Een dag later, met gebruikers, had het instellingen,
  projectbestanden en save points van anderen gebroken. De beslissing uit M10
  (privé blijven) maakte deze goedkoop.
- Een regel breken kan, als het bewust gebeurt. Een gepushte tag verplaatsen is
  in dit project verboden. Hier was het de juiste keuze, maar alleen omdat Lars
  het in het plan goedkeurde en de reden opgeschreven werd. De reviewer
  signaleerde het toch, en dat is precies wat een reviewer moet doen.
- De manager haalde een niet-gecommit bestand uit de werkboom om het te
  beschermen tegen de bulkvervanging van de agent, maar zei dat niet vooraf.
  Lars merkte dat het ontbrak en vroeg ernaar. De voorzorg was goed; ze had
  aangekondigd moeten worden.
