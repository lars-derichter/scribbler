# M0: Procesverslag en plan

## Opdracht

Geen subagent. De manager deed deze mijlpaal zelf: het interview uitschrijven,
het plan in de repo zetten, een beslissingenlijst aanleggen en `AGENTS.md` met
taakgerichte gidsen schrijven.

## Resultaat

Drie commits, zoals gepland:

- `Add intake prompt and interview to process log`
- `Add development plan and decision log`
- `Add AGENTS.md and agent task guides`

`AGENTS.md` bleef kort: wat het project is, de commando's, de mappenstructuur,
de regels en een tabel die per taak naar een gids in `docs/agents/` verwijst
(testen, UX-conventies, manifest, releases, procesverslag). `CLAUDE.md` bevat
één regel, `@AGENTS.md`, omdat Claude Code `CLAUDE.md` leest en niet
`AGENTS.md`.

## Beslissingen

- Agent-gidsen in `docs/agents/` in plaats van alles in `AGENTS.md`: een agent
  die tests schrijft, hoeft de releaseprocedure niet te lezen. Zo blijft de
  context van elke agent klein.
- De UX-conventies zijn vooraf vastgelegd, voor er een regel UI-code bestaat.
  Lars vroeg uitdrukkelijk aandacht voor design en UX; afspraken achteraf
  opleggen werkt slechter dan ze in elke brief mee te geven.
- Prettier-configuratie van Lars wordt in de repo gekopieerd (M1), anders past
  CI andere regels toe dan zijn eigen machine.

## Reflectie

- Het interview letterlijk overnemen was eenvoudig omdat elke vraag en elk
  antwoord in de sessie stond. Wie dit wil nadoen: leg het verslag aan tijdens
  het werk, niet achteraf. Achteraf reconstrueren levert een mooier maar minder
  eerlijk verhaal op.
- De `include`-uitzondering (B06) is een voorstel van het model dat Lars niet
  expliciet goedkeurde, alleen niet tegensprak bij het goedkeuren van het plan.
  Dat is een grijze zone: stilzwijgende instemming is geen bewuste keuze. Daarom
  staat ze apart gemarkeerd in de beslissingenlijst.
