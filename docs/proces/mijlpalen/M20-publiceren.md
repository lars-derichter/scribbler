# M20: automatisch publiceren op de Marketplace en Open VSX

## Aanleiding

Sinds v0.3.0 staat Scribbler op de Visual Studio Marketplace, maar Lars laadde
elke VSIX met de hand op. Open VSX, de registry voor VSCodium en andere editors
zonder de Marketplace van Microsoft, kwam nog niet aan bod. Lars had de
namespace daar al geclaimd. Zijn vraag, letterlijk:

```text
I would like to automate the distribution of new (tagged/release) versions through the marketplace. I have claimed the namespace on open vsx registry, but I am wondering about the next steps. Can you give me detailed instructions and setup the necessary github actions?
```

## Opdracht

Deze mijlpaal liep zonder subagents voor de implementatie. Eén web-fetch-agent
las in plan mode de bronnen: de blogpost van Microsoft over trusted publishing
(28 oktober 2026), de pagina Publishing Extensions van VS Code, en de wiki van
Open VSX over publiceren en trusted publishing.

Voor de manager een ontwerp maakte, ging hij na hoe `vsce publish` zich vandaag
aanmeldt. De gebruikelijke weg, een globaal Azure DevOps-token als secret
`VSCE_PAT`, bestaat niet meer: Microsoft trok die tokens op 1 december 2026 in,
tien dagen voor deze vraag. Beide registries bieden nu trusted publishing: een
policy op de registry vertrouwt één repository, één workflowbestand en eventueel
één GitHub-environment, en de job ruilt zijn OIDC-token van GitHub in voor een
kortlevende toegang. Er staat dan geen token meer in GitHub. De `vsce` uit de
lockfile (4.1.1) kende `--oidc` al, `ovsx` 1.5.0 kent `--trusted-publishing`.
Eén addertje: Open VSX vertrouwt pas een publisher voor een extensie die al een
versie heeft, dus de eerste versie gaat met de hand op, met een token.

Twee vragen aan Lars, met de antwoorden letterlijk:

- **Een goedkeuringsklik vóór het publiceren** (een environment met Lars als
  reviewer, of alles automatisch na de tests en de GitHub-release): "Fully
  automatic".
- **Het procesverslag** (een mijlpaal, één regel in het logboek, of niets):
  "Milestone M20".

## Resultaat

Vier commits, en één voor dit verslag:

1. `Add ovsx as a dev dependency`: `ovsx` 1.5.0 in de lockfile. Het hangt af van
   `@vscode/vsce ^4`, dat dus maar één keer in `node_modules` zit. De zeven
   meldingen van `npm audit` (minimatch, via vsce en mocha) waren er al vóór
   deze commit.
2. `Publish releases to the Marketplace and Open VSX`: twee jobs in
   `release.yml` na de job die de GitHub-release maakt, elk in de environment
   `publish`, met alleen `contents: read` en `id-token: write`. Ze installeren
   de lockfile met `npm ci --ignore-scripts`, halen het artifact van de
   build-job en publiceren die VSIX. Een tag met een koppelteken slaan ze over:
   de registries aanvaarden alleen `major.minor.patch`.
3. `Document automated publishing`: `docs/agents/release.md` met de vier jobs,
   wat te doen als een publicatiejob faalt, en een sectie over de eenmalige
   instelling van trusted publishing. De backlog verloor twee open punten en
   kreeg een idee voor een pre-releasekanaal op de registries.
4. `Point VSCodium users to Open VSX`: een link in de README, op de site en in
   de changelog. Die commit kwam pas nadat v0.3.0 met de hand op Open VSX stond,
   zodat geen link naar een lege pagina wees.

De environment `publish` op GitHub (alleen tags `v*`, geen reviewers, geen
secrets) maakte de manager met `gh api`. De policies op de Marketplace en Open
VSX en de eerste upload op Open VSX deed Lars zelf, met de stappen uit
`docs/agents/release.md`. De manager controleerde daarna via de API van Open VSX
dat 0.3.0 er stond, met een geverifieerde namespace.

## Review

Zonder QC-agent kwam de controle van de manager zelf: `actionlint`, lint,
typecheck, unit tests en de e2e-suite. Wat daarbij bovenkwam:

- **Install-scripts weglaten.** Een job die een publicatietoegang kan vragen,
  laat best geen install-scripts van afhankelijkheden lopen. Maar
  `@vscode/vsce-sign` heeft een postinstall die zijn binary klaarzet, en `vsce`
  laadt die module altijd. De manager installeerde de lockfile in een kopie met
  `--ignore-scripts` en liet beide CLI's de echte VSIX van v0.3.0 publiceren
  zonder toegang: beide liepen tot bij het aanmelden en stopten daar, zoals
  verwacht. De binary is alleen nodig om te ondertekenen.
- **Waarom toch `npm ci` voor een VSIX die al bestaat.** `npx pkg@versie` pint
  alleen het pakket zelf; de lockfile pint ook alles eronder, met hashes, en
  Dependabot houdt het bij.
- **Geen proefrun.** Geen van beide registries kent een droge run. De eerste
  echte release na deze mijlpaal is de test. Faalt een publicatiejob, dan blijft
  de GitHub-release staan en volstaat Re-run failed jobs; `--skip-duplicate`
  maakt een herhaling onschuldig.
- **De eerste echte release.** v0.3.1 was die test, op vraag van Lars. Alle vier
  jobs slaagden: de GitHub-release, Open VSX meteen op 0.3.1, en de Marketplace
  met "Published lars-derichter.scribbler v0.3.1." in de log. Lars zag de versie
  daar in verificatie staan. De vraag of trusted publishing samengaat met een
  environment in de policy, is daarmee beantwoord.
- **CI op main was al rood**, op Windows alleen: een e2e-test van M19 die `C:\`
  en `c:\` vergelijkt, en een tijdstest die één keer net boven zijn grens kwam.
  Geen van beide raakt het publiceren, en de release-workflow draait op Linux.
  Ze staan in de backlog.

## Beslissingen

B188 tot B191 in [beslissingen.md](../beslissingen.md).

## Reflectie

Wat goed ging: de manager ging de aanmelding na vóór hij een ontwerp maakte. Een
plan met een `VSCE_PAT`-secret, de weg die in bijna elke handleiding staat, had
tien dagen na de intrekking van die tokens meteen gefaald. De bevestiging kwam
uit de bronnen van Microsoft en Open VSX zelf, niet uit het geheugen van het
model.

Wat de AI fout had: de agent die de bronnen las, gokte eerst dat de vlag van
`vsce` `--trusted-publishing` heette, zoals bij `ovsx`. De pagina zei `--oidc`.
De manager controleerde het daarna met `npx vsce publish --help` op de echte
versie.

Waar menselijk toezicht telt: wat de code niet kan, blijft bij Lars. Het
publisher agreement van Open VSX tekenen, de eerste upload en de twee policies
vragen zijn eigen accounts. Een fout in die policies merkt pas de eerste
release.
