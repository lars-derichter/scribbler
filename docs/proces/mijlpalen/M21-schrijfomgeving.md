# M21: een schrijfomgeving in VS Code

## Aanleiding

Drie issues op GitHub vroegen hetzelfde: VS Code klaarzetten om te schrijven in
plaats van te programmeren. #6 wilde de wrap-breedte bij het project bewaren, #7
Zen mode en typewriter scrolling als toggles van Scribbler, en #9 een
schrijfopstelling bij Create Project: lettertype, layout, thema en aanbevolen
extensies. De vraag van Lars, letterlijk:

```text
check the improvement ideas that are in the github issues and make a plan for implementing them
```

## Opdracht

Deze mijlpaal liep zonder subagents. De manager las de drie issues, het
Writing-profiel van Lars en zijn boekproject, en schreef in plan mode een plan
met 24 commitpunten in drie delen, plus tien proeven (T1 tot T10) om aannames na
te gaan vóór de code ze nodig had.

Lars stuurde het plan in een reeks antwoorden en opmerkingen bij. De antwoorden
op de eerste vragen, letterlijk:

- Waar persoonlijke instellingen (lettertype, thema) horen: "All in the project
  (Recommended)".
- Typewriter scrolling: "explain the differences in more detail to me before i
  pick", en na de uitleg: "cursorSurroundingLines, but keep in mind that this is
  a setting that should be able to toggle with a shortcut key and command
  palette command, I am not sure that you have understood it in this way".
- Zen mode: "explain", en daarna "Yes: exit then toggle (Recommended)".
- `proseWrap`: "create an editorconfig file as well with the project creation",
  en daarna ".prettierrc if none found (Recommended)".

Opmerkingen bij het plan, letterlijk:

```text
can't this be in workspace settings, so that it works only in the proeject's window? All these settings and changes should be as closely tied to writing projects as possible.
```

```text
Add Markdown all in one and markdownlint. For settings look at /Users/lars/-work/writing/ai-voorbij-het-chatvenster
```

```text
review the settings that I have in my writing profile and in /Users/lars/-work/writing/ai-voorbij-het-chatvenster once more in light of this plan.
```

```text
add a command to just switch the font. Also: fonts should come with the project or should be able to be downloaded automatically on demand
```

Tussendoor vroeg Lars: "and also is hunspell better than cspell? Or any other
spell checker? And grammar checkers? Anything good there (that is free and/or
open source)". Na het antwoord koos hij "cspell only, docs mention LTex+ and
harper". Bij de kleuraanpassingen voor Scribbler Theme in zijn profiel schreef
hij "give me this feedback again at the end". Voor de lettertypes koos hij
"Download on demand (Recommended)".

## Resultaat

Vijfentwintig commits, en één voor dit verslag.

**Deel A, wrap-breedte (#6):** een optionele sleutel `wrap` in `scribbler.yaml`
(standaard 76), een `.editorconfig` met `max_line_length` bij elk nieuw project,
een `.prettierrc` met `proseWrap: always` als Prettier hogerop geen config
vindt, en het commando Set Wrap Width.

**Deel B, Zen en typewriter (#7):** Toggle Zen Mode (Cmd+K Z, Esc Esc om te
verlaten) en Toggle Typewriter Scrolling (Cmd+K T), allebei alleen in een
Scribbler-project. Zen verbergt ook de scrollbalk en de editorknoppen.
Typewriter scrolling is `editor.cursorSurroundingLines` op 999 in het
`[markdown]`-blok van de projectinstellingen, en `scribbler.typewriter.default`
bepaalt de stand bij het openen.

**Deel C, de schrijfopstelling (#9):** Set Up Writing Environment in zes stappen
(lettertype, grootte, layout, thema, spellingtaal, aanbevolen extensies),
aangeboden na Create Project. Verder Change Font, Remove Writing Setup, en een
aanbod om het lettertype van een project te installeren als de computer het
mist. Drie OFL-lettertypes worden op vraag gedownload van een vastgepinde commit
en tegen een SHA-256 gecontroleerd. Alles komt in de eigen bestanden van het
project: `.vscode/settings.json`, `.vscode/extensions.json`, `cspell.json` en
`.markdownlint.jsonc`.

De e2e-suite groeide van 434 naar 451 tests; er zijn nu 1.443 unit tests. De
docs kregen een nieuwe pagina, `docs/writing-setup.md`, en de walkthrough een
stap.

## Review

Zonder QC-agent kwam de controle van de manager zelf: lint, typecheck, unit
tests en de volledige e2e-suite vóór elke commit met code. De proeven en de
tests vonden meer dan de lezing van de code:

- **T4 vond twee instellingen die VS Code weigert.** Een regex over de bron van
  VS Code gaf geen betrouwbaar beeld van de scopes, dus schrijft een e2e-test nu
  elke instelling van de opstelling via de configuratie-API.
  `editor.overviewRulerLanes` heeft geen schema (het werkt alleen met de hand in
  `settings.json`) en `editor.padding` heet `editor.padding.top` en `.bottom`.
  Beide gingen eruit of werden aangepast, in een eigen commit.
- **jsonc-parser laadde niet in de bundel.** Het pakket wijst naar een UMD-build
  die zijn delen met een `require` laadt die esbuild niet volgt. Niets in de
  extensie gebruikte het tot Set Up Writing Environment; de eerste e2e-run met
  dat commando faalde volledig. Een alias in `esbuild.mjs` wijst nu naar de
  ES-module-build.
- **`cSpell.json` vond `cspell.json`.** Een tweede run van de opstelling sloeg
  de spellingstap over: op een schijf zonder onderscheid tussen hoofd- en kleine
  letters bestond "een andere cspell-config". De namen komen nu uit de lijst van
  de map.
- **Een kwadratische unit test.** `writtenBySetup` bouwde bij elke oproep 6.700
  mogelijke instellingen op; onder belasting liep de test over zijn 5 seconden.
  Ontdubbeld en één keer berekend: van 1,2 seconden naar 80 milliseconden.
- **Dubbel vragen.** De geparkeerde code vroeg bij een ontbrekend lettertype
  eerst "Download and Install" en daarna nog eens in een modaal venster. Nu
  installeert het meteen na het eerste antwoord.
- **Een tweede run gooide het thema weg.** "Keep my theme" stond altijd
  voorgeselecteerd, en houden betekende bij een tweede run: het thema van de
  vorige run verwijderen. Nu staat het huidige thema voorgeselecteerd.
- **De walkthrough-stap tikte niet af** als Set Up via Create Project liep, want
  `onCommand` vuurt alleen bij een echt commando. Create Project roept nu het
  commando op.
- **Een VSIX overschreven.** Om de verpakking met jsonc-parser te testen, liep
  `npm run package`, dat `scribbler-0.3.1.vsix` in de werkmap overschreef met
  onuitgebrachte code. De manager haalde de uitgebrachte versie terug van de
  GitHub-release.

Proeven: T1, T2, T3, T5, T7 en T10 bevestigd, T4 in een e2e-test. T6 (een thema
dat niet geïnstalleerd is), T8 (sneltoetsen van Markdown All in One) en T9
(Reload Window of herstarten na een nieuw lettertype) vragen een manuele
controle door Lars.

Afwijkingen van het plan: de catalogus van lettertypes kwam vóór de kern van de
opstelling, die ervan afhangt. Remove Writing Setup kwam vóór het aanbod in
Create Project, omdat de tekst van dat aanbod het commando noemt. Er kwamen twee
commits bij (de alias voor jsonc-parser en de geweigerde instellingen).
`scribbler.zen.onOpen` kreeg scope `resource` in plaats van `window`, en
typewriter scrolling heeft een context key maar geen vinkje in een menu.

Twee bekende flakes kwamen terug: "splits a file with mixed line endings" faalde
twee keer in elf volledige runs, en de auto-rename-tests één keer. Alleen
gedraaid slaagden ze telkens. Ze staan in de backlog.

## Beslissingen

B192 tot B205 in [beslissingen.md](../beslissingen.md).

## Reflectie

Wat goed ging: de proeven vóór de code. T1 en T2 toonden dat "exit, dan toggle"
altijd in Zen eindigt, ook in een venster dat VS Code zelf in Zen heropende.
Zonder die zekerheid was `scribbler.zen.onOpen` geschrapt. De test voor T4 vond
twee echte fouten die geen lezing van de code had gevonden, en blijft elke
nieuwe instelling controleren.

Wat de AI fout had: de geparkeerde code van de opstelling, geschreven vóór de
tests, bevatte drie fouten die pas in e2e opdoken (het dubbele aanbod, het
weggegooide thema, de hoofdletters van `cSpell.json`). De manager schreef ook
een test die bij een tweede run zou falen, omdat het testprofiel `globalState`
bewaart; dat viel op bij het nalezen, vóór een run het toonde. En
`npm run package` overschreef een bestand dat er niet om vroeg: een commando dat
een artefact maakt, verdient een blik op wat het overschrijft.

Waar menselijk toezicht telde: de richting kwam van Lars. "As closely tied to
writing projects as possible" haalde alles uit de gebruikersinstellingen, ook
typewriter scrolling, dat eerst een gewone instelling van VS Code zou worden. En
zijn vraag om de lettertypes op vraag te downloaden, maakte van een project iets
dat ook op een tweede computer of bij een co-auteur meteen goed toont.
