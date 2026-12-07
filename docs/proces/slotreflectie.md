# Slotreflectie

Drie dagen, elf mijlpalen, 218 commits. Lars gaf de opdracht, beantwoordde een
interview van 28 vragen, keurde het plan goed en greep een tiental keer in.
Claude plande, schreef de opdrachten en controleerde. Opus-agents schreven de
code en reviewden ze. Het resultaat: een extensie van ongeveer 28.000 regels
TypeScript met 20.000 regels tests (937 unit tests en 247 e2e-tests),
uitgebracht als v0.1.0.

Wat volgt, gaat over de samenwerking, niet over de extensie.

## Wat werkte

**Een plan met vaste commit points.** Elke mijlpaal had vooraf benoemde commits.
Dat gaf de agents een duidelijk einde, maakte pauzes mogelijk op een schone
grens en maakt de geschiedenis leesbaar voor wie het project later opent.

**Een aparte reviewer per mijlpaal.** Van M2 tot M10 vond de QC-agent telkens
negen tot twaalf problemen, ook nadat de implementatie-agent al zijn tests groen
had. Bij bijna elke mijlpaal zat er minstens één fout bij die tekst kon laten
verdwijnen of iets kon schrijven waar het niet hoorde. Zonder die tweede lezer
was het grootste deel daarvan in de release beland. De reviewer moest telkens
een bewijs leveren: een script, een trace, een citaat uit de broncode van VS
Code. Dat maakte zijn bevindingen controleerbaar en filterde gissingen weg.

**De manager draait alles zelf opnieuw.** Een rapport van een agent is een
bewering. Vijf e2e-runs na elkaar vingen flaky tests die een agent als toeval
had kunnen afdoen, en een eigen lezing van de code bevestigde telkens de
ernstigste bevinding voor er een fix kwam.

**Dezelfde agent hervatten.** De verbruikslimiet onderbrak het werk vijf keer.
Telkens ging dezelfde agent na de reset verder, met zijn context intact. Geen
enkele keer ging er werk verloren.

## Wat de AI fout deed

**Dezelfde fout op een nieuwe plek.** Tekst die achter een afsluitende `---`
belandt, werd in M8 gevonden en in M9 opnieuw gemaakt, in andere code. Agents
leren niet van een vorige mijlpaal tenzij iemand de les in de opdracht zet of de
code zo structureert dat de fout niet meer kan.

**Fixes met nevenwerkingen.** De ernstigste bevinding van M10 kwam uit een
UX-fix. Een wijziging aan wie een commando treft, gold ook voor een toets
waaraan niemand gedacht had.

**Regels uit de opdracht breken.** Een agent die "stage alleen op pad" kreeg,
gebruikte `git add -u`. Het viel op omdat de commit van de manager leeg bleef.

**Geruststellen in plaats van kloppen.** Meldingen die vriendelijk klonken,
bleken soms alleen onder een voorwaarde waar ("save points keep it"). Een
reviewer die tekst als code leest, vond ze.

## Waar Lars nodig was

De beslissingen die het product bepalen, nam Lars: een bewerkbare Scrivenings al
in v1 (tegen het advies in; het werd de riskantste functie), titels in een kop
of in front matter, git als verborgen vangnet. Ook tijdens de bouw kwamen de
belangrijkste correcties van hem: pauzes op momenten die hem uitkwamen, het idee
voor een backlog, en de vraag over de Marketplace die een onuitgesproken aanname
blootlegde.

Het proces vroeg van Lars niet dat hij code las. Het is erop gebouwd dat dat
niet hoeft, met reviewers, tests en een manager die controleert. Of dat
volstaat, moet blijken uit de handmatige tests, want daar eindigt wat
geautomatiseerd te controleren valt: hoe de rondleiding eruitziet, wat een
screenreader voorleest, hoe het voelt om er een hoofdstuk in te schrijven.

## Voor wie dit wil herhalen

- Laat het interview lang duren. De meeste beslissingen die later tijd
  bespaarden, vielen daar.
- Geef elke mijlpaal een reviewer die niets mag wijzigen en alles moet bewijzen.
- Vertrouw geen rapport, ook geen goed rapport. Draai de tests zelf.
- Schrijf de regels die er echt toe doen ook als controle, niet alleen in een
  brief.
- Houd een backlog bij. Een goed idee halverwege is geen reden om de planning
  open te breken.

## Naschrift: Scribbler

Dezelfde dag gaf Lars de extensie haar definitieve naam, Scribbler, en werd
Scrivenings de Scroll. De hernoeming werd een eigen mijlpaal (M11) met dezelfde
werkwijze: plan, implementatie-agent, review, fixronde. De release van v0.1.0
werd vervangen door die van Scribbler. Dat dat zonder schade kon, kwam door een
beslissing van een paar uur eerder: de repository bleef privé, er waren nog geen
gebruikers.
