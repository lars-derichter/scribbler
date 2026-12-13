# M22: de docs nagelopen en de screenshots gemaakt

## Aanleiding

Na M21 en de kleine opvolgingen erna (de Scribbler-view bij de eerste keer
openen, de liniaal en de rand in Zen) vroeg Lars om de documentatie opnieuw na
te lopen en de ontbrekende screenshots te maken. De README had er zes in
commentaar staan sinds M10, met een shot list voor handwerk in Light Modern. De
vraag, letterlijk:

```text
Bod go over the documentation again and check for consistency. Then capture and add all the missing screenshots. (Look at the theme repo to find out how to make these). Screenshots should use the scribbler theme of course.
```

## Opdracht

Deze mijlpaal liep zonder subagents. De manager liet eerst een paar automatische
controles lopen (commando's en instellingen in de docs tegen `package.json`,
sneltoetsen, em-dashes, Prettier) en las het script `scripts/screenshots.mjs`
van de themarepo: Playwright stuurt de geïnstalleerde VS Code in een
wegwerpprofiel aan en bewaart lossless WebP.

Vier vragen voor het plan, met de antwoorden van Lars letterlijk:

- Welke screenshots: "6 + reuse in docs + new (Recommended)".
- De export-shot: "Quick Look beside VS Code (Recommended)".
- Formaat: "WebP, animated split (Recommended)".
- Thema: "Paper throughout (Recommended)".

Het plan had negen commitpunten in drie fasen: de docs nalopen, het script, en
de beelden plaatsen. Lars antwoordde met een uitbreiding voor daarna:

```text
After you have done this, I would want you to do a 1.0.0-beta-1 release (only on github or if this is a normal part of a flow with the marketplaces in the marketplaces too, I believe that I have done this with coursewright). Do the same for the theme as well.
Then end with an uncommitted step by step (checklist style) test plan with things I should try as a real user.
```

## Resultaat

Tien commits, en deze log.

**De docs.** Zes commits, elk één soort afwijking:

- de changelog had een lege `[Unreleased]`, terwijl M21 al geland was;
- sneltoetsen stonden op vier manieren genoteerd, nu overal als "Cmd+Z (Ctrl+Z
  on Windows and Linux)", en de outliner noemde voor Move to Trash alleen de
  Mac-toets;
- Getting started, de quick start in de README en de walkthrough zwegen over de
  vraag naar de schrijfopstelling bij Create Project, en over `.editorconfig` en
  `.prettierrc`; Import Markdown Folder schrijft die ook maar vraagt niets;
- een sectie in `metadata.md` heette "Synopsis and word target" maar ging alleen
  over de synopsis;
- Compare Scroll with Saved stond in het Command Palette maar in geen enkele
  doc;
- de README zette instellingen en pagina's in een andere volgorde dan de
  referentie en de site.

**Het script.** `npm run screenshots` bouwt de VSIX van deze repo, installeert
die met Scribbler Theme in een wegwerpprofiel en start voor elke shot een eigen
VS Code op een verse kopie van een demoproject. De testfixtures bleken
onbruikbaar voor beelden: elke scène is één zin ("The engine coughs twice.").
Daarom kwam er een klein demoproject met echte proza in `scripts/screenshots/`,
"The Lighthouse", met de namen die de docs al als voorbeeld gebruiken. Het
script bouwt er een geschiedenis van vier save points bij met git zelf, met
datums van drie dagen tot veertig minuten terug, zodat de Save Points-view geen
vier keer "just now" toont.

**De beelden.** Tien shots in Scribbler Paper, samen 1,6 MB: de zes van de shot
list en nieuwe voor links, review, Zen en import. De split is een geanimeerde
WebP van 42 frames. De export-shot zet een Quick Look-weergave van het
Word-document naast VS Code. Ze staan in de README en elk op de pagina van wat
ze tonen.

Tests: lint, typecheck, 1456 unittests en 454 e2e-tests groen voor de commit van
het script; voor de docs-commits de tests en de linkcontrole van de site.

## Review

De manager bekeek elk beeld voor het erin ging, en draaide het script een paar
keer bij:

- In de eerste hero-shot drukte het Review-paneel de outline weg; het script
  klapt Review nu in en sleept de rand van de Inspector omlaag.
- De Scroll-shot had een losse tab `arrival.md`, een selectie van de
  zoekopdracht en een gloeilamp. Alle drie weg.
- De diff in de save points-shot was naast elkaar te smal voor 76 kolommen; nu
  inline, met een bredere zijbalk en de tooltip "Restore This Version".
- De shot list beloofde "the label colours" in de quick pick van Set Label. VS
  Code kleurt geen iconen in een quick pick, dus de bolletjes zijn grijs. De
  alt-tekst zegt wat er te zien is, niet wat beloofd was.
- Een alt-tekst met `[[` brak de beeldsyntax in de README; herschreven zonder
  haakjes.
- De eerste versie van de changelog had een "Fixed"-punt voor een commit die
  alleen een test aanpaste. Bij het nalezen van die commit geschrapt.

De eerste volledige run van het script faalde één keer zonder herhaling,
vermoedelijk bij het installeren van het thema uit de Marketplace.

Over de release vond de manager twee dingen die het verzoek bijstuurden. De
Marketplace en Open VSX aanvaarden geen semver-prerelease; ook coursewright's
2.0.0-beta.1 staat alleen op GitHub. De workflows van Scribbler en het thema
doen dat al: een tag met een koppelteken wordt een GitHub-prerelease. En het
thema staat al op 1.0.0, met sindsdien alleen een wijziging en haar revert: een
1.0.0-beta.1 zou lager sorteren en niets nieuws bevatten. Lars koos "Skip the
theme release (Recommended)".

## Beslissingen

B206 tot B212 in [beslissingen.md](../beslissingen.md).

## Reflectie

Het voorbeeld uit de themarepo maakte het verschil: met een werkend script als
vertrekpunt was de vraag niet meer hoe je VS Code fotografeert, alleen wat er op
elke foto moest staan. Wat het meeste tijd vroeg, was het oog: elk beeld openen,
kijken wat stoorde en het script bijsturen. Dat is werk dat een test niet
overneemt.

De afwijking van het plan (een demoproject in plaats van de fixtures) kwam pas
bij het lezen van de fixtures aan het licht. Het plan had dat kunnen voorzien
door ze vooraf open te doen in plaats van op de bestandsnamen te vertrouwen.

Bij de release corrigeerde de controle van coursewright een herinnering van
Lars: hij dacht dat die bèta ook in de Marketplace stond. Zonder die controle
was er een workflowwijziging gekomen voor iets wat de Marketplace niet toelaat.
