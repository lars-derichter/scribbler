# Procesverslag: een VS Code-extensie bouwen met AI

Dit is het verslag van hoe de extensie _Scribbler_ tot stand kwam. Tijdens de
bouw heette ze _Scribbles_ en de samengevoegde weergave _Scrivenings_; na de
eerste release kregen ze hun definitieve naam (zie
[mijlpalen/M11-scribbler.md](mijlpalen/M11-scribbler.md)). Het verslag gebruikt
de namen van het moment. Lars De Richter (docent aan Thomas More) gaf de
opdracht en nam de beslissingen. Claude (in Claude Code) trad op als
projectmanager en liet het eigenlijke programmeerwerk en een eerste
kwaliteitscontrole over aan Opus-subagents.

Het verslag is bedoeld voor collega's en studenten die willen zien hoe zo'n
samenwerking er in de praktijk uitziet: wat de mens beslist, wat de AI doet, en
waar het misloopt.

## Leeswijzer

| Document                             | Inhoud                                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------------------------ |
| [01-intake.md](01-intake.md)         | De oorspronkelijke prompt en het volledige interview, letterlijk                                 |
| [beslissingen.md](beslissingen.md)   | Elke ontwerpbeslissing met alternatieven en wie ze nam                                           |
| [logboek.md](logboek.md)             | Chronologisch logboek van het project                                                            |
| [mijlpalen/](mijlpalen/)             | Per mijlpaal: de letterlijke opdrachten aan de agents, het resultaat, de review en een reflectie |
| [slotreflectie.md](slotreflectie.md) | Terugblik op de samenwerking na v0.1.0                                                           |
| [review-codex.md](review-codex.md)   | Externe audit door een ander model na v0.1.0 (Engels)                                            |
| [../plan.md](../plan.md)             | Het ontwikkelplan (Engels)                                                                       |

## Rollen

- **Lars:** opdrachtgever. Formuleert de vraag, beantwoordt het interview, keurt
  het plan goed en grijpt in waar nodig.
- **Claude (manager):** interviewt, schrijft het plan, schrijft de opdrachten
  (_briefs_) voor de agents, reviewt hun werk, draait de tests zelf opnieuw,
  houdt documentatie en dit verslag bij, commit en pusht.
- **Opus-agents:** een implementatie-agent per mijlpaal die code en tests
  schrijft en commit op afgesproken punten, en een QC-agent die het resultaat
  tegen de brief nakijkt.

## Conventies in dit verslag

- Prompts, vragen, antwoorden en briefs staan letterlijk, in hun oorspronkelijke
  taal (meestal Engels), als citaat of codeblok.
- De toelichting is in het Nederlands.
- Elke mijlpaal eindigt met een reflectie: wat liep goed, wat deed de AI fout,
  waar was menselijk toezicht nodig.
