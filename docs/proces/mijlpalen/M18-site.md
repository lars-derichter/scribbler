# M18: de site scribbler.md

## Aanleiding

Na v0.2.0 wou Lars een kleine site naast het project, op het domein scribbler.md
dat hij al gereserveerd had en naar GitHub liet wijzen. De
gebruikersdocumentatie moest erin, er moest plaats zijn voor blogposts over
schrijven in VS Code, en het ontwerp moest op maat zijn.

De vraag van Lars, letterlijk:

```text
I would like to create a small, simple companion site for tgis project. I have reserved the domain name scribbler.md and it is pointed at github, so I would like to do tis through a github pages workflow that comes with the repository.
What kind of setup would you propose? Do we need a static site generator like 11ty, or a docusaurus site, so that we can easily embed the user documentation in the website? It is possible that I will add some blog posts or articles on using VSCode as a writer.
I will need a custom design as well.
```

## Opdracht

Deze mijlpaal liep zonder subagents: de manager deed het onderzoek, het plan, de
mockups en de implementatie zelf. Er was geen brief, wel een plan in plan mode
met zeven stappen en vooraf benoemde commit points.

Vóór het plan keek de manager hoe `docs/` eruitziet: gewone markdown met de
titel als H1, geen front matter, relatieve links als
`links.md#when-a-file-moves` met de kop-ids van GitHub, en daartussen pagina's
voor ontwikkelaars (`architecture.md`, `plan.md`, `backlog.md`, `agents/`,
`proces/`) die niet op de site horen.

Drie vragen aan Lars, met de antwoorden letterlijk:

- **Generator** (Eleventy aanbevolen, tegen Docusaurus, Astro Starlight en
  Jekyll): "Eleventy (Recommended)".
- **Hoe komen we tot het ontwerp:** "I want a paper design. The header should be
  a very large Scribbler.md in a (somewhat blotched typewriter font). Further a
  rather simple design. Give me some mockuos based on this brief."
- **Taal:** "English only".

Het plan noemde vooraf twee open punten: een donkere modus, en dat een deploy
bij elke push naar `main` de docs online zet vóór de release die ze beschrijft.

## Mockups

Drie richtingen op een privé canvas, elk met een homepagina en een docspagina
(Getting started), met echte tekst uit de README en de docs:

- **A. Typescript:** wit papier, Special Elite voor de kop, Courier Prime voor
  de tekst, zwart met het rood van een tweekleurig lint.
- **B. Writing pad:** crème met een rode kantlijn en marineblauwe inkt, Literata
  voor de tekst.
- **C. Carbon copy:** doorslagpapier, een dubbel aangeslagen kop, een getypte
  index.

Een schuifregelaar op de homepagina's liet Lars kiezen hoe vlekkerig de kop
mocht zijn. Zijn antwoord: "I love the first design. And the content is good for
a starter too." Over de donkere modus zei hij niets; de manager hield het bij
licht en noemde de nachtversie als iets voor later.

## Resultaat

Vijf commits voor de site, één voor dit verslag:

1. `Add an Eleventy site that renders the user docs`: `site/` met een eigen
   `package.json`. De docs blijven in `docs/`; elke gepubliceerde doc wordt een
   virtuele template. Een markdown-it-regel herschrijft links tussen docs naar
   sitepagina's en wijst de rest naar GitHub; markdown-it-anchor met
   github-slugger geeft dezelfde kop-ids als GitHub. Zeven unit tests
   (`node --test`) en een linkcontrole over de gebouwde site.
2. `Style the site with the paper design`: richting A, met lettertypes uit hun
   fontsource-pakketten op de eigen server.
3. `Add a blog with an Atom feed to the site`: posts in `site/src/blog/posts/`,
   drafts die alleen in `npm run serve` verschijnen, en `site/README.md` over
   een post schrijven.
4. `Deploy the site to GitHub Pages`: bouwen, testen en linkcontrole bij elke
   pull request; deployen bij een push naar `main`. Dependabot volgt nu ook
   `site/`.
5. `Point the homepage at scribbler.md`: `homepage` in `package.json`, een regel
   in de README en een regel in de changelog.

## Review

Zonder QC-agent kwam de controle van de manager zelf: tests, build en
linkcontrole na elke stap, de lint, typecheck en unit tests van de extensie bij
elke commit, en de site bekeken in Chrome op desktop en in iframes van 320 tot
1600 pixels breed. Wat daarbij bovenkwam:

- De linkcontrole bewees dat elke link tussen docs, met anker, ook op de site
  klopt. Geen enkele gebruikersdoc linkt naar een pagina voor ontwikkelaars.
- Een passthrough van één bestand naar een map kopieerde het lettertype als
  bestand met de naam `assets/fonts`. De linkcontrole las geen CSS en zag het
  niet; ze volgt nu ook `url()` in stylesheets, nagekeken op een kopie met een
  ontbrekend lettertype.
- Codeblokken vielen terug op het monospace-lettertype van de browser, en
  sleutels in tabellen braken midden in het woord. Beide in de CSS opgelost.
- De grote kop: de schatting in de mockup (4,8 em breed) klopte niet. Gemeten is
  hij 6,4 em; met 13vw past hij op elke breedte, wat de meting in de browser
  bevestigde.
- Een build en `serve` die tegelijk in `_site/` schreven, gaven valse fouten. De
  test van de drafts werd herhaald met een schone server.

## Beslissingen

B171 tot B179 in [beslissingen.md](../beslissingen.md).

## Reflectie

Wat goed ging: de docs blijven één bron. Wie `docs/outliner.md` aanpast, ziet
het op GitHub en op de site, en de linkcontrole in de workflow houdt de ankers
eerlijk. Mockups vóór de code lieten Lars kiezen met iets voor ogen in plaats
van een beschrijving.

Wat de AI fout had: het plan ging uit van een installatie via de Marketplace,
terwijl de README zegt dat Scribbler daar niet staat. De manager zag het pas bij
het schrijven van de mockups. De breedte van de kop werd tweemaal geschat en
tweemaal verkeerd; pas meten in de browser gaf het juiste getal. En de
linkcontrole leek volledig tot een lettertype ontbrak.

Waar menselijk toezicht telt: het ontwerp was een keuze van Lars, en zo hoort
het. Ook buiten de code ligt werk bij hem. Het domein is in GitHub nog niet
geverifieerd, HTTPS staat nog niet verplicht, en de DNS van scribbler.md wijst
naar adressen van de Cloudflare-proxy in plaats van rechtstreeks naar GitHub. Of
dat zo moet blijven, kan alleen Lars beslissen.
