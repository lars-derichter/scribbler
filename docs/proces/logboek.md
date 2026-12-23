# Logboek

Chronologisch overzicht. Details per mijlpaal staan in [mijlpalen/](mijlpalen/).

## 5 december 2026

- **Intake.** Lars geeft de opdracht. Claude neemt in plan mode een interview af
  van 28 vragen in 7 rondes, waarvan één extra ronde over git-integratie die
  Lars halverwege toevoegde. Zie [01-intake.md](01-intake.md).
- **Plan goedgekeurd.** Elf mijlpalen (M0 tot M10) met vooraf benoemde commit
  points. Zie [../plan.md](../plan.md).
- **M0 gestart:** procesverslag, plan en agent-documentatie.
- **M0 afgerond:** drie commits, gepusht.
- **M1 afgerond:** scaffold door een Opus-agent in vijf commits. De manager
  verifieerde alles lokaal. Zie
  [mijlpalen/M1-scaffold.md](mijlpalen/M1-scaffold.md).
- **M2 afgerond:** kernmodel in zes commits. Een QC-agent vond tien problemen,
  waarvan drie met risico op dataverlies; negen fix-commits later alles groen.
  Zie [mijlpalen/M2-core.md](mijlpalen/M2-core.md).
- **M3 afgerond:** outliner in zeven commits (46 e2e-tests). De manager vond bij
  hercontrole een flaky e2e-test. Op vraag van Lars gepauzeerd na M3; de
  QC-review van M3 volgt na de pauze. Zie
  [mijlpalen/M3-outliner.md](mijlpalen/M3-outliner.md).
- **Na de pauze:** Lars geeft groen licht voor de QC-review van M3 en het
  oplossen van de flaky test, maar niet voor M4:

  > You can finish the qc review and fix the flaky test, but wait for M4 until I
  > say so. I agree with your judgment on the rename decision.

- **M3 QC-ronde:** reviewer (twaalf bevindingen) en een e2e-lus (oorzaak flaky
  test) parallel. Fix-agent onderbroken door de verbruikslimiet, na de reset
  hervat; veertien fix-commits, e2e 16 keer na elkaar groen. M4 wacht op Lars.
- **M4 gestart** na groen licht van Lars:

  > Go for M4, then pause again.

  Een geweigerde installatie (`@vscode/codicons`) ging als vraag naar Lars, die
  ze goedkeurde. Vijf commits, CI groen. Daarna pauze.

- **Na de pauze:**

  > Resume and resume all agents that were running before the interruption.
  > Finish M4 and then continue work on M5 and further.

- **M4 afgerond:** QC-review met elf bevindingen, waarvan twee met risico op
  dataverlies. Fix-agent opnieuw onderbroken door de verbruikslimiet en hervat;
  zeventien fix-commits, e2e vijf keer na elkaar groen. Zie
  [mijlpalen/M4-metadata.md](mijlpalen/M4-metadata.md).
- **M5 afgerond:** splitsen en samenvoegen in vijf commits plus de fix voor de
  rode CI-test. QC-review met twaalf bevindingen, waarvan twee met risico op
  dataverlies; twaalf fix-commits en één aanpassing van de manager. Zie
  [mijlpalen/M5-split-merge.md](mijlpalen/M5-split-merge.md).
- **M6 afgerond:** export in vijf commits. Agent opnieuw onderbroken door de
  verbruikslimiet en de volgende ochtend hervat. QC-review met elf bevindingen,
  waaronder een beveiligingslek (een preset kon via `.git/config` code laten
  uitvoeren); de manager breidde de fix uit naar alle schrijfacties. Twaalf
  fix-commits. Zie [mijlpalen/M6-export.md](mijlpalen/M6-export.md).
- **M7 afgerond:** save points met git in zeven commits. CI werd rood op een
  fout in de testkit (`EPIPE`); de manager pushte die ene fix apart. QC-review
  met twaalf bevindingen, waarvan twee met dataverlies (genegeerde bestanden
  overschreven bij restore, een commit van de gebruiker opgeslokt door de
  squash) en één beveiligingsprobleem (een repository boven de vertrouwde map).
  Vijftien fix-commits. Zie [mijlpalen/M7-git.md](mijlpalen/M7-git.md).
- **M8 gepauzeerd en hervat:** na drie van de vijf commit points vroeg Lars om
  een pauze:

  > Pause when you have the opportunity to do so cleanly. Send this to running
  > agents as well

  De agent stopte op een commit-grens. Hervat met:

  > Resumé

- **M8 afgerond:** Scrivenings in vijf commits. QC-review met elf bevindingen,
  waarvan vier met dataverlies of een verkeerde schrijfactie (de herstelactie
  voor een marker wiste tekst, een undo na een opslag liet tekst verdwijnen).
  Eén voorstel van de reviewer niet overgenomen (een verplaatste marker
  weigeren). Elf fix-commits. Zie
  [mijlpalen/M8-scrivenings.md](mijlpalen/M8-scrivenings.md).

## 6 december 2026

- **M9 afgerond:** import in vier commits. Tijdens de QC-review bereikte de
  sessie de verbruikslimiet; na de reset hervatte Lars met:

  > Resume

  De reviewer ging verder waar hij gestopt was. Twaalf bevindingen, waarvan twee
  met schade aan front matter en één waarbij verplaatsen een ander
  Scribbles-project kon leegmaken. Dertien fix-commits. Zie
  [mijlpalen/M9-import.md](mijlpalen/M9-import.md).

- **Tussendoor: wikilinks.** Tijdens de fixronde van M9 vroeg Lars:

  > Could we add support for wikilinks as an easy to use implementation of
  > internal links?

  De manager stelde een ontwerp voor (links op titel, herschrijven bij een
  nieuwe titel, kruisverwijzingen bij export) en raadde aan het na v0.1.0 te
  bouwen. Lars koos: na v0.1.0, op titel, standaard een kruisverwijzing, een
  nieuwe scribble op hetzelfde niveau, geen links naar een kop. Hij vroeg om
  alles bij te houden in een document voor uitgestelde ideeën:

  > Capture my question, your thinking and my decisions in a doc that can hold
  > ideas for improvements, bug fixes etc. That way you can put off
  > implementation for now.

  Dat werd [../backlog.md](../backlog.md).

## 7 december 2026

- **Backlog aangevuld.** Lars voegde een tweede idee toe:

  > One more for the backlog: a workflow (and format) for revising and
  > commenting on text.

  De implementatie-agent van M10 nam het niet-gecommitte bestand mee in een
  eigen commit (`git add -u`). De manager liet hem dat terugdraaien.

- **M10 onderbroken en hervat.** De verbruikslimiet stopte de agent midden in de
  documentatieronde. Na de reset:

  > Ok, continue with M10

- **M10 afgerond:** 33 commits (UX-review, icoon, rondleiding, packaging,
  release-workflow, documentatie). QC-review met negen bevindingen, waaronder
  een regressie waarbij een toets in de outline de scribble in de editor trof.
  Acht fix-commits. Lars besliste dat de repository voorlopig privé blijft, en
  vroeg:

  > You do not publish in vscode marketplace yet? I would like to wait until I
  > have tried the extension in real life.

- **v0.1.0 uitgebracht:** versie 0.1.0 in package.json, tag `v0.1.0`; de
  release-workflow testte alles opnieuw en maakte de GitHub-release met de VSIX.
  Geen Marketplace. Zie [mijlpalen/M10-release.md](mijlpalen/M10-release.md) en
  de [slotreflectie](slotreflectie.md).
- **Nieuwe naam.** Op de vraag of de outline "Binder" moest heten, kwam Lars met
  een andere oplossing:

  > I would like to rename the extension to scribbler (did some research). Maybe
  > then the outline view could be renamed to scribbler? And scribble would mean
  > one note. Then I am only missing a word for a composite scribble.

  De manager stelde "Scroll" voor in plaats van Scrivenings. Lars:

  > No fallback needed. The project is still private and there are no users. So
  > do the renames now and rerelease as 0.1.0 or create a first release. Scroll
  > is okay as word choice for composite scribbles.

- **M11 afgerond:** de hernoeming in zeven commits, een QC-review met acht
  kleine bevindingen en zes fix-commits. De repository heet nu
  `vscode-scribbler`; de release van Scribbles 0.1.0 werd vervangen door
  Scribbler 0.1.0. Zie [mijlpalen/M11-scribbler.md](mijlpalen/M11-scribbler.md).
- **Externe audit.** Lars liet een ander model de codebase doorlichten (23
  bevindingen, [review-codex.md](review-codex.md)) en vroeg:

  > I had another model do a deep audit of the current codebase. You can read
  > its conclusions here: @docs/proces/review-codex.md . Look at these findings
  > and make a plan to fix these or tell me why these are not real defects.

  Drie agents trokken elke bevinding na in de code. Geen enkele was volledig
  fout; twee met prioriteit 1 bleken klein, en een cursieve titel in front
  matter bleek het hele project te blokkeren. Lars koos ervoor alles nu op te
  lossen, in twee mijlpalen.

- **M12 afgerond:** veertien commits voor dataveiligheid, onderbroken door de
  verbruikslimiet en hervat. QC vond twaalf punten, waaronder een pull die op de
  verkeerde branch kon landen; veertien fix-commits. Zie
  [mijlpalen/M12-audit.md](mijlpalen/M12-audit.md).

## 8 december 2026

- **M13 afgerond:** negentien commits voor robuustheid (padcontrole via links,
  Pandoc-opties, de Inspector, het commandopalet, exports, de Scroll, de
  woordtelling, CI op Windows en in Restricted Mode, vastgepinde actions,
  Dependabot, het advies in mocha). QC vond elf punten. De eerste CI-run op
  Windows faalde op 34 e2e-tests. Lars:

  > Fix all of Windows now

  en over drie grote upgrades die Dependabot meteen voorstelde:

  > Try them in M13's fix round

  Zestien fix-commits; markdown-it 15 genomen, TypeScript 7 en @types/node 26
  niet. Linux en macOS groen; Windows gaat naar M14. Zie
  [mijlpalen/M13-robuustheid.md](mijlpalen/M13-robuustheid.md).

- **M14 afgerond:** Windows volledig ondersteund. Vijf rondes tegen CI brachten
  de falende e2e-tests op Windows van 35 naar 0; 29 van de 31 overgeslagen tests
  lopen nu ook daar. Drie productfouten (schijfletters, een pad onder een
  bestand, atomair schrijven terwijl een bestand open is) en een vierde die de
  manager in de log zag: elke backslash in een melding stond er dubbel. Lars
  over Pandoc via een `.cmd`-bestand:

  > Refuse, clear message (Recommended)

  en over Pandoc op de Windows-runner:

  > Yes, install in CI (Recommended)

  QC vond zes punten, waaronder UNC-paden en een markdowngat dat de
  backslash-fix opende; vijf fix-commits. Alle jobs groen. Zie
  [mijlpalen/M14-windows.md](mijlpalen/M14-windows.md).

- **M15 afgerond:** wikilinks en het bijhouden van links. Lars vroeg wikilinks
  en CriticMarkup vóór v0.2.0:

  > Before releasing v0.2 I want you to implement the wikilinks (with a
  > mechanism to update them when a scribble is renamed or moved) and the
  > criticmarkup.

  Zeven vragen in twee rondes; Lars koos ook gewone relatieve links bij te
  werken, meteen te herschrijven met Undo, en Word-re-import erbij te nemen
  (tegen advies, dus een eigen mijlpaal M17). Over wat een export met
  markeringen doet:

  > Give the choice.

  Tien commits, QC vond één blokkerend punt (tekst die verschoof terwijl de
  update liep) en acht andere; tweeëntwintig fix-commits en één testfix na een
  rode Linux-run. Lars pauzeerde midden in die ronde en liet daarna verdergaan.
  PR #3 gesloten. Alle jobs groen. Zie
  [mijlpalen/M15-links.md](mijlpalen/M15-links.md).

## 9 december 2026

- **M16 afgerond:** CriticMarkup. Tien commits; de eerste CI-run faalde op
  Linux, waar Pandoc 3.7 de spaties rond Word-wijzigingen wegsneed. QC vond twee
  blokkerende punten, beide op het kruispunt met M15: een wijziging met een
  wikilink of citaat brak in Word, en een opmerking op een titelkop hernoemde de
  scribble en herschreef alle links ernaar. Drieëntwintig fix-commits, met een
  sneltoets voor Add Comment en een walkthroughstap. Alle jobs groen. Lars gaf
  intussen het fiat om te releasen als de manager tevreden is:

  > At the end, if you are happy with the result, do a release

  Zie [mijlpalen/M16-criticmarkup.md](mijlpalen/M16-criticmarkup.md).

- **M17 afgerond:** Word-re-import. Zeven commits, de eerste CI-run groen. QC
  vond één blokkerend punt: ook een onaangeroerd Word-bestand kwam terug vol
  verzonnen bewerkingen, overal waar Pandoc anders schrijft dan de markdown
  (citaties, bijschriften, wiskunde). De manager besliste dat elke export het
  eigen Word-bestand terugleest en die woorden bewaart. Vijfentwintig
  fix-commits; een hercontrole door QC vond twee nieuwe fouten (een crash op
  emoji, een wijziging op het verkeerde woord naast een citatie), hersteld in
  zes commits. Daarna drie rode Windows-runs in drie verschillende tests; Lars
  pauzeerde en liet verdergaan. Het bleken races in oudere tests, opgelost door
  te wachten op wat het product leest; drie groene runs na elkaar. Zie
  [mijlpalen/M17-word-reimport.md](mijlpalen/M17-word-reimport.md).

- **v0.2.0 uitgebracht:** wikilinks en het bijhouden van links, CriticMarkup met
  Word-export, en Word-re-import. De manager oordeelde op basis van twee
  QC-rondes voor M17, eigen probes en drie groene Windows-runs na elkaar, met
  het fiat van Lars van eerder die dag. De release-workflow en CI op de
  releasecommit waren groen; de VSIX installeert in een apart profiel. De
  handmatige checklist kreeg secties voor links, review en de rondgang door
  echte Word, die Lars nog moet doen.

- **M18 afgerond: de site scribbler.md.** Lars koos Eleventy, een ontwerp op
  papier en alleen Engels, daarna richting A uit drie mockups. De site rendert
  de docs uit `docs/` zonder kopie, heeft een blog met feed en deployt via een
  Pages-workflow. Vijf commits, zonder subagents; de manager controleerde in
  Chrome en met een linkcontrole die een ontbrekend lettertype aan het licht
  bracht. Zie [mijlpalen/M18-site.md](mijlpalen/M18-site.md).

## 10 december 2026

- **M19 afgerond: verbinden met GitHub of een andere server.** Lars miste een
  manier om een project op GitHub of GitLab te zetten. Hij koos voor aanmelden
  met het GitHub-account van VS Code naast een geplakt adres, voor Open Project
  from Server op de tweede computer, en voor Send Save Points. Bij het plan
  vroeg hij de veiligheid na te gaan; de manager vond twee gaten (hooks die het
  token erven, git ouder dan 2.31) en dichtte ze, met tests die echt gedrag van
  git controleren. Zeven commits, zonder subagents voor de implementatie. De
  ronde met een echt GitHub-account staat nog open voor Lars. Zie
  [mijlpalen/M19-verbinden.md](mijlpalen/M19-verbinden.md).

## 11 december 2026

- **M20: automatisch publiceren op de Marketplace en Open VSX.** Lars wilde dat
  een release-tag de extensie zelf naar de Marketplace en Open VSX stuurt. Bij
  het nagaan van de aanmelding bleek de gebruikelijke weg, een globaal Azure
  DevOps-token, sinds 1 december ingetrokken. Beide registries vertrouwen nu de
  workflow via OIDC, zonder token in GitHub. Lars koos voor volledig automatisch
  publiceren, zonder goedkeuringsklik. De eerste upload op Open VSX en de twee
  policies deed Lars met de hand. Zie
  [mijlpalen/M20-publiceren.md](mijlpalen/M20-publiceren.md).

## 12 december 2026

- **Installatiegids voor wie VS Code niet kent.** Lars merkte op dat schrijvers
  die op Scribbler afkomen misschien nog nooit VS Code geopend hebben. Nieuwe
  pagina `docs/installation.md`, eerste in de navigatie van de site: VS Code of
  VSCodium per besturingssysteem, Scribbler installeren, een korte rondleiding
  door het venster, en korte secties over git en pandoc met links naar de
  officiële instructies. De manager controleerde de stappen op de officiële
  pagina's in plaats van uit het geheugen; twee herinneringen bleken fout (de
  Mac-download is een `.dmg`, en een nieuwe map opent vaak in Restricted Mode
  zonder vraag vooraf). Drie commits, zonder mijlpaalbestand.

## 13 december 2026

- **M21 afgerond: een schrijfomgeving in VS Code.** De drie open issues (#6, #7,
  #9) werden één mijlpaal: de wrap-breedte bij het project, Zen mode en
  typewriter scrolling als toggles, en een schrijfopstelling bij Create Project
  met lettertypes die Scribbler op vraag installeert. Lars stuurde het plan bij:
  alles zo dicht mogelijk bij het schrijfproject, niets in de
  gebruikersinstellingen. Een e2e-test die elke instelling via de API van VS
  Code schrijft, vond twee sleutels die VS Code weigert. Niet gepusht. Zie
  [mijlpalen/M21-schrijfomgeving.md](mijlpalen/M21-schrijfomgeving.md).
- **M22 afgerond: de docs nagelopen en de screenshots gemaakt.** Zes commits
  zetten de docs recht (changelog, notatie van sneltoetsen, Create Project en de
  schrijfopstelling, volgordes). `npm run screenshots` maakt nu tien beelden in
  Scribbler Paper op een demoproject met echte proza, naar het voorbeeld van de
  themarepo; ze staan in de README en op de docs-pagina's. Zie
  [mijlpalen/M22-docs-en-screenshots.md](mijlpalen/M22-docs-en-screenshots.md).

## 22 december 2026

- **Backlog naar GitHub issues.** Lars vroeg drie nieuwe ideeën als issue (front
  matter alleen in de Inspector, de view Scribbler hernoemen naar Outline, een
  bibliografie) en wat nog bruikbaar was uit de backlog. Een Explore-agent
  toetste elk open punt aan de code: twee waren al opgelost. Zeventien issues
  (#15 tot #31), kleine punten gebundeld als takenlijst; `docs/backlog.md` is
  weg (B213). Claude wees erop dat Lars de view zelf "Scribbler" noemde in M11
  (B104), om verwarring met de Outline van VS Code te vermijden, en raadde aan
  "Inspector" te houden: de andere views heten met een zelfstandig naamwoord.
- **Issue #16 en #32, met een bugfixrelease.** Lars vroeg: "check and fix issue
  #32. Then check the dependabot pull requests and integrate them as wel. If you
  have finished run all tests and prepare a bug fix release." Bij het plan
  voegde hij #16 toe: "Add fix for #16 as well, the rename to Outlline view,
  ignore the rest of that proposal. This will also mean retaking the
  screenshots." De view heet nu Outline, Inspector blijft (B214). Voor #32
  stelde Claude `kind: draft` op een sectie voor; Lars koos een lijst bovenaan
  `scribbler.yaml`, `inWordCount`, en vroeg de argumenten voor en tegen (B215).
  Een project zonder die sleutel telt de sectie `draft`; de eenmalige sprong in
  de sessie van vandaag nam Lars erbij (B216). Twee nieuwe commando's staan in
  het contextmenu van een sectie, met een nieuwe screenshot. De e2e-tests
  faalden telkens op andere plaatsen terwijl Lars op dezelfde Mac werkte: het
  testvenster van VS Code opende op zijn Space en verloor de focus. Een run op
  de vorige commit faalde op dezelfde manier, dus lag het niet aan de wijziging.
  Daarna startte Claude elke run pas na een seintje van Lars, en alle runs waren
  groen.
- **Release 1.0.2 en 1.0.3.** 1.0.2 bracht #16 en #32 en de vier PR's van
  Dependabot. Daarna vroeg Lars: "Update all deps that can be updated without
  breaking things and close the relevant PR's then release 1.0.2". Claude wees
  erop dat 1.0.2 al gepubliceerd was en dat de registers een versie maar één
  keer aannemen; Lars koos 1.0.3. Mee: markdown-it 15.2.0 (extensie en site),
  globals, typescript-eslint en `@vscode/test-electron` 4, elk pas na een groene
  e2e-run. Niet mee: TypeScript 7 (typescript-eslint ondersteunt het nog niet),
  `@types/vscode` 1.150 (hoort bij `engines.vscode`) en `@types/node` 26 (volgt
  de Node van VS Code). De tag volgde pas toen CI ook op Windows groen was.
  Dependabot sloot zijn PR's zelf.
- **#22, #25 en #24, release 1.0.4.** Lars vroeg welke issues Claude eerst zou
  aanpakken en waarom. Claude koos #22 (een commando uit het Command Palette
  werkte in de Scroll op de selectie in de Outline, dus mogelijk op een andere
  scribble), #25 (een wikilink in TeX-wiskunde brak de export) en #24 (een
  attribute block zoals `{-}` hoorde bij de titel). Lars: "fix #22, #25 and #24,
  then release 1.0.4 (or 1.2.0 if you feel like that would be more correct)".
  Claude hield het op 1.0.4: alle drie zijn bugfixes. In de Scroll is de
  scribble onder de cursor nu het doel; boven de eerste marker werkt een
  commando op niets in plaats van op de Outline. Wiskunde (`$…$`, `$$…$$`) wordt
  gelezen zoals pandoc het leest en bevat geen links meer. Een attribute block
  blijft in de heading bij een rename, en oude links met het block erin werken
  nog. Lars was weg, dus liepen de e2e-runs zonder seintje; ze waren allemaal
  groen.
- **#26, #23 en #20, release 1.0.5.** Op de vraag wat daarna kwam, stelde Claude
  #26 voor (links na een merge, het enige open punt dat de tekst van de
  schrijver stil beschadigt), #23, het goedkope deel van #30, en #20 en #21.
  Lars: "fix #26, #23 and #20, then release 1.0.5". Een Undo van een merge neemt
  nu ook de linkupdate terug, link per link, zodat een link die de schrijver
  intussen aanpaste blijft staan. Tekst uit een andere map krijgt bij het mergen
  relatieve links die vanuit de nieuwe map kloppen. Pandoc wordt gezocht in de
  mappen van `PATH`, zoals git, en een `.cmd` of `.bat` krijgt de melding die om
  `pandoc.exe` vraagt. De context key `scribbler.canUndo` verbergt Undo Last
  Split, Merge, Import or Review als er niets ongedaan te maken is. Wat blijft:
  wie eerst de Undo van de linkmelding gebruikt en dan de merge ongedaan maakt,
  krijgt een weigering als het doelbestand of een verplaatst bestand links had;
  dat was al zo. Lars was weg; de e2e-run was groen.

## 23 december 2026

- **Release 1.0.6: kleine punten uit #30, #31, #27 en #21.** Claude stelde een
  kleine 1.0.6 voor en Lars antwoordde "Go". De e2e-tests voor meervoudige
  selectie gaan nu via de test-API in plaats van `list.expandSelectionDown`, en
  een time-out in `waitFor` zegt of het testvenster de focus verloor: zo valt
  iemand die aan de machine werkt te onderscheiden van een echte fout (#30,
  deels). Een merge blijft ongedaan te maken nadat de Undo van de linkmelding
  liep, het punt uit 1.0.5 dat in #31 kwam. Opgeloste commentaren uit Word komen
  niet meer terug als open commentaar (#27): pandoc 3.14 geeft die toestand niet
  door, dus leest Scribbler `word/commentsExtended.xml` zelf uit de .docx.
  Claude koos om ze weg te laten en het aantal te melden, zoals bij suggesties
  die de editor in Word aanvaardde of verwierp. De vraag over de repository rond
  een project krijgt Don't Ask Again; Turn On Save Points vraagt dan opnieuw,
  zodat de keuze terug te draaien is zonder nieuw commando (#21). CI draait
  actionlint, met shellcheck, vanuit een image vastgepind op digest (#31). Het
  escapen van getypte tekst uit #27 wacht op een beslissing van Lars. Lars was
  weg; de e2e-run was groen.

- **#27 en #31 afgewerkt.** Lars vroeg: "fix #27 and #31, start by asking me
  questions if anything would not be clear". Claude legde vijf vragen voor.
  Getypte tekst uit Word wordt nu ge-escaped waar markdown erop zou reageren,
  wat B166 vervangt. Bij codeblokken meldt Scribbler zowel de gewijzigde blokken
  als de tracked changes en commentaren die pandoc erin laat vallen. Een
  bestandsnaam die met een punt begint, is een fout, zoals bij mappen. Voor de
  toetsen onder Windows vroeg Lars: "would windows+alt work or ctrl+shift or????
  I would want to add command+opt+z and command+opt+t as alternatives for
  zen-mode and typewriter mode. I don't like the chords and I am afraid that non
  technical users would have difficulty understanding them." Claude zocht in de
  bundel van VS Code welke toetsen vrij zijn: Cmd+Opt+T sluit daar de andere
  editors, dus werd het op voorstel van Lars Cmd+Opt+W, dat Match Whole Word
  alleen laat staan als de zoekbalk open is. Onder Windows werden de zeven
  Ctrl+Alt-lettertoetsen Alt+letter, omdat AltGr daar Ctrl+Alt is en dus botst
  met typen. Een vertaald menu (Duits Auswahl = A) wint wel zolang de mnemonics
  aanstaan; de docs zeggen hoe dat uit te zetten. Eén keuze van Claude week af
  van het plan: codeblokken worden als geheel vergeleken met de kopie in het
  record in plaats van als woorden, omdat pandoc aangrenzende blokken samenvoegt
  en tabs vervangt, en een record zonder die kopie meldt niets in code. Lars was
  weg tijdens de e2e-run. Die vond één fout: sinds de linkupdate de bestanden
  die ze van schijf las als document opent, blijven er meer documenten open, en
  een schoon document liep na de schrijfactie van een merge even achter op de
  schijf, zodat opslaan mislukte. De update wacht nu tot zo'n document
  bijgewerkt is, hoogstens twee seconden. Negentien commits, elk met eigen
  tests.

- **Release 1.1.0.** Lars had bij het plan gezegd: "release at the end". Een
  minor release, omdat de toetsen onder Windows en op de Mac veranderen en de
  Word-import nieuwe meldingen geeft. De CI was groen op Linux, Windows en
  macOS; de release-workflow bouwde de VSIX en publiceerde hem op de Marketplace
  en Open VSX. #27 en #31 kregen een afsluitende reactie met wat per punt
  veranderde, en bij #31 twee punten die blijven zoals ze zijn: de
  menuvoorwaarde die VS Code niet hoofdletterongevoelig kan maken, en een
  vertaalde menuletter die onder Windows voor een Alt-toets gaat.
