# M19: een project verbinden met GitHub of een andere server

## Aanleiding

Scribbler kon save points versturen en de laatste wijzigingen ophalen, maar een
project op een server zetten vroeg git zelf: `git remote add`, `git push -u` en
op de tweede computer `git clone`. Lars miste die stap in het menu. Zijn vraag,
letterlijk:

```text
I am missing an option in the menu and command palette to setup a hgithub (or maybe gitlab) repo. The extension is focused on ease of use, so it feels like this step is missing.
```

## Opdracht

Deze mijlpaal liep zonder subagents voor de implementatie. Eén Explore-agent
bracht in plan mode de bestaande git-code in kaart: de commando's, de runner met
`execFile`, `upstream`, `push` en `pull` in de core, en de docs die schrijvers
naar de git-opdrachten verwezen.

De manager zag dat een opdracht die alleen een adres toevoegt, bij de meeste
schrijvers zou stranden bij de eerste push: git draait zonder prompts, dus wie
geen credential helper of SSH-sleutel heeft, krijgt een fout. Aanmelden is voor
een schrijver het moeilijke deel. Vier vragen aan Lars, met de antwoorden
letterlijk:

- **Aanpak** (aanmelden via GitHub plus elk adres, alleen een adres, of de
  Publish to GitHub van VS Code): "GitHub sign-in + any address (Recommended)".
- **De tweede computer:** "Yes, Open Project from Server".
- **pushOnSavePoint en pullOnOpen na het verbinden:** "Turn both on, say so
  (Recommended)".
- **Een commando om save points met de hand te versturen:** "Yes, add it".

Het eerste plan zette het token in de omgeving van git, zodat het niet op de
opdrachtregel staat. Lars keurde het plan niet meteen goed en schreef bij die
passage:

```text
Double check the safety before releasing!
```

Bij dat nazicht vond de manager twee gaten. Hooks erven de omgeving van git:
`pre-push`, `reference-transaction` (ook bij fetch) en alles wat een
`core.hooksPath` als `.husky` aanwijst, zou het token zien. En de variabelen die
het token dragen (`GIT_CONFIG_COUNT`) bestaan pas sinds git 2.31, terwijl
Scribbler 2.25 toelaat. Het plan kreeg een tabel met elke plaats waar het token
kon lekken en wat dat tegenhoudt, tests voor elk van die punten, en een
handmatige veiligheidsronde vóór een release. Daarna keurde Lars het goed.

## Resultaat

Zeven commits, en één voor dit verslag:

1. `Add connect, probe and clone to the git core`: een adres testen
   (`ls-remote`), verbinden met een eerste push die nooit forceert en een
   toegevoegde remote weer weghaalt als die push mislukt, en kopiëren zonder
   template-hooks met een aparte, lokale checkout.
2. `Add a Send Save Points command`: verstuurt het nieuwste save point, nooit de
   autosaves erna. De vraag voor een project in een grotere repository werd een
   eigen functie.
3. `Add a Connect to a Server command`: een geplakt adres, getest, verbonden, en
   sturen en ophalen aan in `scribbler.yaml`. De git-state houdt nu de upstream
   bij, voor de context `scribbler.git.connected`.
4. `Pass a GitHub token to git without exposing it`: `githubAuthEnv` en
   `signInEnv` in de core, en de runner die ze toepast. Nog zonder bron voor het
   token.
5. `Sign in to GitHub to connect, send and get changes`: een `GitHubClient` (het
   GitHub-account van VS Code en de REST-API), Connect to GitHub, en een knop
   Sign In to GitHub bij een geweigerde aanmelding. De e2e-tests gebruiken een
   nep-client.
6. `Add an Open Project from Server command`: kopiëren uit de eigen
   GitHub-repositories of van een adres, nooit over een bestaande map, en
   openen. Werkt zonder geopende map.
7. `Explain connecting in the walkthrough and README`: walkthrough, README,
   architectuur, een ronde met een echt account in de handmatige checklist, en
   de backlog.

Unit tests van 1362 naar 1373, e2e van 414 naar 429.

## Review

Zonder QC-agent kwam de controle van de manager zelf: lint, typecheck, unit
tests en de volledige e2e-suite vóór elke commit. Wat daarbij bovenkwam:

- **Bewijzen dat de hooks-test iets vangt.** De manager haalde de regel die
  `core.hooksPath` omleidt tijdelijk weg: de test faalde, zoals het hoort. De
  test voor redirects laat git van een lokale server naar een andere host
  springen en controleert dat de tweede server geen `Authorization` ziet; de
  eerste ziet hem wel, anders bewijst de test niets.
- **Een bezette naam op GitHub.** GitHub zet "name already exists" niet in zijn
  hoofdbericht maar in `errors[]`. De eerste versie keek alleen naar het
  hoofdbericht en zou elke bezette naam als een gewone fout gemeld hebben.
  Opgemerkt bij het nalezen, vóór de commit.
- **Een onbestaande repository** gaf "Copying from the server failed": de
  melding van git ("does not exist") stond niet in de herkende patronen. De
  e2e-test voor Open Project from Server vond het.
- **Afwijking van het plan:** een bestaande `origin` met een ander adres wordt
  niet gebruikt, zoals het plan zei, maar blijft staan, en Scribbler verbindt
  niets. Een getypt adres stil negeren leek de manager erger.
- **Een flaky test buiten deze mijlpaal:** "splits a file with mixed line
  endings, keeping its bytes" faalde één keer in een volledige run en slaagde
  drie keer apart. De oorzaak is niet gezocht; hij staat in de backlog.

## Beslissingen

B180 tot B187 in [beslissingen.md](../beslissingen.md).

## Reflectie

Wat goed ging: de vraag "alleen een adres of ook aanmelden" kwam vóór de code,
met de reden erbij. Een commando dat bij de eerste push strandt, had de stap
niet echt opgelost. De tests voor de veiligheid testen echt gedrag van git:
hooks die wel of niet draaien, een header die wel of niet meegaat.

Wat de AI fout had: het eerste plan noemde de omgeving veilig omdat ze niet op
de opdrachtregel staat, en vergat dat elk kindproces van git haar erft. Ook de
minimumversie van git voor `GIT_CONFIG_COUNT` stond er niet in. Beide kwamen pas
boven toen Lars vroeg om het na te gaan.

Waar menselijk toezicht telt: die ene zin van Lars over de veiligheid maakte het
verschil tussen een plan dat werkte en een plan dat het token aan hooks gaf. De
weg met een echt GitHub-account is niet end-to-end getest: de e2e-tests
gebruiken een nep-client en lokale repositories. De handmatige ronde in
`test/manual-checklist.md`, met de controles op het token, moet Lars doen vóór
een release.
