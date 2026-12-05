# Intake: van prompt tot plan

Dit document bevat de volledige intake van het project: de oorspronkelijke
prompt, het interview dat Claude daarna afnam en het plan dat eruit voortkwam.
Prompts, vragen en antwoorden staan letterlijk in hun oorspronkelijke taal
(Engels). De toelichting is in het Nederlands.

## Werkwijze

Claude Code draaide in _plan mode_: in die modus mag het model alleen lezen en
vragen stellen, niets wijzigen. Het model gebruikte de tool `AskUserQuestion`,
die vragen toont als meerkeuze met korte toelichting per optie. Bij elke vraag
kon Lars ook een eigen antwoord typen ("Other"). Dat deed hij twee keer, en die
antwoorden stuurden het ontwerp telkens bij.

Voor het interview keek Claude kort rond in de omgeving (alleen-lezen): de repo
was leeg op een README na, met een GitHub-remote; node 26 (via mise), pandoc en
de `code`-CLI waren geïnstalleerd.

Model: Claude (Claude Code in VS Code). Datum: 5 december 2026.

## De oorspronkelijke prompt

> I want to build a vscode extension that lets me write in markdown files and
> that creates an outliner sidebar that lets me organise and reorganise writings
> in the same way the Scrivener app would. Just markdown files, no rtf etc. No
> graphical card view (for now) either, just the sidebar outliner, split and
> merge capabilities and automatic tracking of heading levels for the output. It
> should be possible to export one or more or all 'scribbles' to a single
> markdown document that can then be transformed to other formats using pandoc.
> Start by making a plan for the development of this extension. Ask me
> questions, interview style, until you have a full picture. Once the plan is
> finished, you will be the manager for this project, you can use Opus agents to
> do the actual development and preliminary quality control. At the same time as
> doing the development, I want you to document and log the development process
> in a way that I can use this as a showcase for how I use AI in my personal
> workflows and development process. Make sure that all original prompts,
> questions and answers are part of this. Also write good, useable documentation
> in @README.md and files in a docs folder. Also keep an AGENTS.md file where
> you put relevant information for yourself and other ai-agents. Make sure this
> is concise and split off information that is specific for certain tasks into
> other files. Commit early and often, and make commit points part of the plan.
> You will also need unit tests as well as end-to-end tests (if feasible) for
> the end product. Put effort in design and UX. It is important that the
> extension is intuitive to use.

## Het interview

Zes rondes van telkens maximaal vier vragen. Per vraag staan de opties zoals
Claude ze aanbood, met het antwoord van Lars eronder. Een opgemerkte
"(Recommended)" is de optie die Claude zelf aanraadde.

Claude koos bewust om met de opslagvraag te beginnen: hoe scribbles op schijf
staan, bepaalt bijna alle andere keuzes.

### Ronde 1: opslag, Scrivenings, titels, metadata

Tussentekst van Claude:

> Empty repo with a GitHub remote. Node 26 (mise), pandoc and the `code` CLI are
> installed. I'll start the interview with the most important decision: how
> scribbles are stored on disk, since everything else depends on that.

**Vraag 1.1 (Storage):** _How should scribbles be stored on disk? (This is the
core decision: it determines how the outline, reordering, and git diffs
behave.)_

- **Files + manifest (Recommended):** One .md file per scribble, flat or loosely
  foldered. Order and hierarchy live in a small manifest (e.g.
  scribbles.json/yaml). Reordering only touches the manifest; filenames stay
  stable. Closest to Scrivener's binder.
- **Folders + numeric prefixes:** The filesystem is the outline: folders are
  containers, numeric prefixes give order. No manifest, but reordering renames
  files (noisier git history, broken links).
- **Single file, headings:** One big markdown file; the outline is derived from
  its headings. Moving a node moves a block of text. Simple, but no per-scribble
  metadata and less like Scrivener.

Antwoord: **Files + manifest (Recommended)**

**Vraag 1.2 (Scrivenings):** _Scrivener's signature feature is 'Scrivenings
mode': selecting several documents and editing them as one continuous text. Do
you want that?_

- **Read-only preview first:** v1: a combined, read-only preview of selected
  scribbles (click a section to jump to its file). Editable composite view can
  come later. Much lower risk of data loss.
- **Editable composite in v1:** A virtual document combining selected scribbles,
  with edits synced back to the individual files. Possible in VS Code but tricky
  (sync, undo, conflicts); adds significant scope.
- **Not needed:** Edit one scribble at a time; export covers the 'see it all
  together' need.

Antwoord: **Editable composite in v1**

**Vraag 1.3 (Titles):** _Where does a scribble's title live, and how should
heading levels work?_

- **Title in outline, auto heading (Recommended):** The title is metadata (front
  matter or manifest). Files contain body text only. On export the title becomes
  a heading at its outline depth, and any headings inside the body shift down
  accordingly.
- **Title is first heading:** Each file starts with '# Title'. The outline reads
  that heading as the title. On export, the heading level is rewritten to match
  outline depth. Feels natural in a plain editor.
- **Configurable per project:** Support both modes via a project setting. More
  flexible, more code and tests.

Antwoord: **Configurable per project**

**Vraag 1.4 (Metadata, meerdere antwoorden mogelijk):** _Which Scrivener-style
metadata per scribble do you want in v1?_

- **Include in export toggle:** Mark a scribble as excluded from compile/export
  (notes, cut scenes).
- **Synopsis:** Short summary, shown as tooltip/description in the outline.
- **Status / label:** E.g. 'to do / draft / revised / done', shown as an icon or
  colour in the outline.
- **Word counts + targets:** Word count per scribble and per subtree in the
  outline, optional targets per scribble or project.

Antwoord: **alle vier**

### Ronde 2: metadata-opslag, secties, projecten, splitsen

Tussentekst van Claude:

> Noted: editable composite in v1 is the biggest risk item. My intended approach
> is a virtual `scribbles:` filesystem provider: a normal VS Code text editor
> showing the selected scribbles joined by marker lines, written back to the
> individual files on save. Next round covers metadata location and project
> structure.

**Vraag 2.1 (Meta store):** _Where should per-scribble metadata (title,
synopsis, status, include-in-export, target) live?_

- **YAML front matter in each file:** Metadata travels with the text; visible
  and editable in the file. Manifest only holds order/hierarchy. Pandoc
  ignores/strips it on export (we strip it).
- **All in the manifest:** Files contain pure prose only. One manifest holds
  order + all metadata. Cleaner files; metadata invisible when editing a file
  outside the extension.

Antwoord (eigen tekst): **"Project wide metadata in the manifest, document-level
metadata in documents + a cascade with specificity in whiche document can
overrule a setting from the metadata"**

**Vraag 2.2 (Sections):** _Scrivener projects have fixed top-level sections
(Draft, Research, Trash). What top-level structure do you want?_

- **Draft + Notes + Trash:** Draft is what gets exported. Notes/research is
  outside the manuscript. Trash keeps deleted scribbles recoverable until
  emptied.
- **Draft + Trash only:** Everything is manuscript; use 'exclude from export'
  for notes. Trash for safe deletes.
- **Free tree, no sections:** One tree; deletes go to the OS trash. Simplest.

Antwoord (eigen tekst): **"Draft + Notes + Trash + a way to add or rename
sections"**

**Vraag 2.3 (Projects):** _How many scribble projects per VS Code workspace?_

- **Multiple, auto-detected:** Any folder with a manifest is a project; the
  sidebar shows them all as top-level nodes.
- **One per workspace folder:** Simpler mental model; multi-root workspaces give
  multiple projects.

Antwoord: **One per workspace folder**

**Vraag 2.4 (Split/merge, meerdere antwoorden mogelijk):** _Which split and
merge operations do you want?_

- **Split at cursor:** Text after the cursor becomes a new sibling scribble
  (like Scrivener's Cmd-K).
- **Split with selection as title:** Selected text becomes the new scribble's
  title; split happens at the selection.
- **Split by headings:** Break a scribble (or an imported long .md) into
  children/siblings at each heading of a chosen level.
- **Merge selected:** Merge multi-selected scribbles into one, in outline order;
  titles optionally kept as headings.

Antwoord: **alle vier**

### Ronde 3: cascade, ouders, standaardtitel, exportbereik

Tussentekst van Claude:

> Your cascade answer needs pinning down, plus how parent nodes behave.

**Vraag 3.1 (Cascade):** _For the metadata cascade: should parent scribbles also
pass settings down to their children? (e.g. a chapter set to include: false
excludes all its scenes; a chapter's status default applies to scenes without
their own.)_

- **Project > section > parent > doc:** Full tree inheritance: the nearest
  ancestor that sets a key wins, the document itself always wins. Most powerful;
  the UI must show where an inherited value comes from.
- **Project > doc only:** Two levels: manifest defaults, document overrides.
  Exception: excluding a parent from export always excludes its subtree. Simpler
  to reason about.

Antwoord: **Project > section > parent > doc**

**Vraag 3.2 (Parents):** _Can a scribble that has children also contain text
itself (like Scrivener, where any document can have sub-documents)?_

- **Yes, every node is a document (Recommended):** Any scribble can have both
  text and children. A chapter's own text exports right after its heading,
  before its children. Folders are just scribbles with empty text.
- **Folders vs documents:** Two node types: folders (containers, title only) and
  documents (text, no children). Simpler, but you can't write a chapter intro
  without an extra child doc.

Antwoord: **Yes, every node is a document (Recommended)**

**Vraag 3.3 (Title default):** _Title mode is configurable per project. Which
should be the default for a new project?_

- **Title in front matter:** Body has no heading; export generates it at the
  right depth.
- **First heading in file:** File starts with '# Title'; outline reads it,
  export rewrites its level.

Antwoord: **First heading in file**

**Vraag 3.4 (Export scope):** _Which sections can be exported? (You asked for
custom sections too.)_

- **Per-section 'compilable' flag:** Draft is compilable by default, Notes and
  Trash are not; custom sections choose. Export dialog can still pick any subset
  of nodes.
- **Only Draft:** Everything else is reference material. Simplest.
- **Anything you select:** No section rules; export whatever nodes you select.

Antwoord: **Anything you select**

### Ronde 4: export, pandoc, distributie, showcase

Tussentekst van Claude:

> Export and distribution next.

**Vraag 4.1 (Export opts, meerdere antwoorden mogelijk):** _Which export options
do you want in v1?_

- **Pandoc YAML header:** Project-level metadata (title, author, lang, date...)
  from the manifest is written as a YAML block at the top, ready for pandoc.
- **Scene separators:** Configurable separator (e.g. '\* \* \*') between sibling
  scribbles at leaf level, instead of or in addition to headings.
- **Heading control:** Base heading level offset, and per-depth choice to emit
  headings or not (e.g. scenes without headings, chapters as '#').
- **Export presets:** Named, saved export configurations in the manifest (e.g.
  'full manuscript', 'chapter 3 for review'), re-runnable with one click.

Antwoord: **Pandoc YAML header, Heading control, Export presets** (geen scene
separators)

**Vraag 4.2 (Pandoc):** _Should the extension run pandoc itself?_

- **Optional pandoc step:** Export always writes the .md. If pandoc is on PATH,
  a preset can optionally run it with configured args (docx, pdf, epub...).
- **Markdown only:** Extension only produces the combined .md; you run pandoc
  yourself. Smaller scope.

Antwoord: **Optional pandoc step**

**Vraag 4.3 (Distribution):** _How do you want to distribute the extension?_

- **VSIX + GitHub releases:** Build a .vsix, attach to GitHub releases; install
  manually. Marketplace can come later.
- **VS Code Marketplace:** Publish publicly; needs a publisher account and Azure
  DevOps token. Plan includes packaging polish (icon, gallery, changelog).
- **Marketplace + Open VSX:** Also publish to Open VSX (VSCodium, Cursor, etc.).

Antwoord: **VSIX + GitHub releases**

**Vraag 4.4 (Showcase):** _The showcase log of the AI-assisted process: in which
language and for which audience?_

- **English, peers/public:** For colleagues, conference talks, blog readers.
  Prompts and answers kept verbatim in their original language.
- **Dutch (Flemish), colleagues/students:** For Thomas More colleagues or
  students; prompts verbatim, narrative in Dutch.
- **English, academic:** Written so it can feed into your educational-sciences
  work: more reflection on decisions, AI role, human oversight.

Antwoord: **Dutch (Flemish), colleagues/students**

### Ronde 5: bestandsnamen, status en label, taal, autonomie

**Vraag 5.1 (Filenames):** _How should scribble filenames be chosen? (Order
lives in the manifest, so names don't need prefixes.)_

- **Slug, auto-renamed:** 'the-storm.md', renamed (and manifest updated) when
  the title changes. Readable in Finder/git; renames show up in history.
- **Slug at creation, never renamed:** 'the-storm.md' from the first title;
  stays put even if the title changes later. Stable, can drift from title.
- **Short id + slug:** 'k3f9-the-storm.md'. Collision-free, slug part is
  refreshed on rename.

Antwoord: **Slug, auto-renamed**

**Vraag 5.2 (Status/label):** _Scrivener has both a Status (workflow stage) and
a Label (colour category, e.g. POV character). What do you want?_

- **Both, customizable:** Status list and label list (with colours) defined in
  the manifest, sensible defaults for status. Status as icon, label as colour in
  the outline.
- **Status only, customizable:** One customizable status list; no labels.
- **Status only, fixed set:** to do / draft / revised / final. Simplest.

Antwoord: **Both, customizable**

**Vraag 5.3 (Docs lang):** _Language for the user documentation (README.md,
docs/) and the extension UI?_

- **English docs + UI:** Public GitHub repo, wider reach. Only the process log
  is in Flemish.
- **English UI, Dutch docs:** Docs for your own circle.
- **English + Dutch UI (l10n):** English docs; UI localized in English and Dutch
  via vscode-l10n. Some extra work.

Antwoord: **English docs + UI**

**Vraag 5.4 (Checkpoints):** _How much should I check in with you during
development?_

- **After each milestone:** I run milestones with Opus agents, review, commit,
  then show you a short demo/summary and wait for your OK before the next
  milestone. Good for UX feedback.
- **Only at key milestones:** Check in after the outliner is usable, after
  composite editing, and at release. Otherwise continue.
- **Autonomous to the end:** Run all milestones, ask only when blocked.

Antwoord: **Autonomous to the end**

### Ronde 6: Scrivenings-grenzen, push, logboek, import

Tussentekst van Claude:

> Last round: composite editor look, git push policy, what the process log
> captures.

**Vraag 6.1 (Boundaries):** _In the editable composite (Scrivenings) view, how
should boundaries between scribbles look?_

- **HTML comment markers (Recommended):** One marker line per scribble,
  invisible in markdown preview, protected by a decoration (dimmed + title shown
  inline). Editing/deleting a marker is detected and warned on save.
- **Headings as boundaries:** No extra markers: each scribble's heading is the
  boundary. Cleaner text, but a heading typed inside a body becomes ambiguous
  (new scribble or sub-heading?). Only works well in heading title mode.
- **Horizontal rule markers:** A visible '---' style rule with the title;
  visible in preview too, conflicts with markdown thematic breaks.

Antwoord: **HTML comment markers (Recommended)**

**Vraag 6.2 (Push):** _Running autonomously: should I push to GitHub (origin
main) as I go?_

- **Push after each milestone:** Commits land on main locally; push once a
  milestone's tests pass.
- **Never push, you push:** Commits stay local; you review and push.
- **Push + CI:** Push per milestone and set up GitHub Actions running lint +
  unit + e2e tests (xvfb) on each push.

Antwoord: **Push + CI**

**Vraag 6.3 (Log content, meerdere antwoorden mogelijk):** _What should the
Flemish process log contain? (Your prompts and my questions + your answers are
always verbatim.)_

- **Prompts to Opus agents:** The exact briefs I send to each subagent, plus a
  summary of what they returned and what I accepted/rejected.
- **Decision log:** Each design decision with alternatives and who made it (you,
  me, an agent).
- **Reflection per milestone:** What went well, what the AI got wrong, where
  human oversight mattered. Useful for teaching.
- **Raw session transcripts:** Export the Claude Code session JSONL to docs/ as
  an appendix (may contain local paths).

Antwoord: **Prompts to Opus agents, Decision log, Reflection per milestone**
(geen ruwe transcripts)

**Vraag 6.4 (Import):** _Do you want an import feature for existing writing in
v1?_

- **Import .md files/folder:** Turn existing markdown files (and folder
  structure) into a project; combined with split-by-headings for long files.
- **Split-by-headings is enough:** Paste or add one long file, then split it. No
  separate import.
- **Not in v1:** Start projects from scratch.

Antwoord: **Import .md files/folder**

### Tussenkomst: git-integratie

Terwijl Claude het plan aan het uitschrijven was, stuurde Lars een extra
bericht:

> One more thing that I think of: user friendly git integration. Configurable as
> autosave (with a timer) or manual save points. With a rollback/undo wrapper
> around the git commands.

Claude onderbrak het schrijven en stelde een extra ronde vragen.

Tussentekst van Claude:

> New requirement noted: git integration. A few questions to scope it.

**Vraag 7.1 (Autosaves):** _Git autosave commits every N minutes can flood the
history. How should autosaves relate to manual save points?_

- **Squash into save point (Recommended):** Timer commits (only when something
  changed) land as 'autosave' commits; creating a named save point squashes the
  autosaves since the previous save point into it. Clean history, nothing lost
  in between.
- **Keep every autosave:** Each timer commit stays in history. Maximum
  granularity, noisy log.
- **Autosaves on a side ref:** Autosaves go to a hidden ref/branch; only save
  points land on the working branch. Clean main history, more complex to
  implement and explain.

Antwoord: **Squash into save point (Recommended)**

**Vraag 7.2 (Rollback, meerdere antwoorden mogelijk):** _Which rollback/undo
operations should the wrapper offer?_

- **Undo last save point:** Revert the most recent save point/autosave (as a new
  commit, so it is itself undoable).
- **Restore project to a save point:** Pick from a friendly timeline (name,
  time, words changed); restore all project files to that state as a new commit.
  No detached HEAD, no force anything.
- **Restore one scribble:** Show an earlier version of a single scribble (diff
  view) and restore just that one.
- **Timeline/history view:** A sidebar list of save points with diffs and
  word-count deltas.

Antwoord: **alle vier**

**Vraag 7.3 (Repo scope):** _What should the git integration do when the project
has no repo, or lives inside a larger repo (e.g. next to code)?_

- **Offer init; scope to project:** No repo: offer 'git init' with a sensible
  .gitignore. Inside a larger repo: commits and restores only ever touch the
  project folder (pathspec), never your other files.
- **Require own repo:** Git features only enabled when the project folder is the
  repo root. Simpler, safer.

Antwoord: **Offer init; scope to project**

**Vraag 7.4 (Remote):** _Should save points also push to a remote?_

- **Optional auto-push:** Setting: push after each save point if a remote is
  configured (never force). Off by default.
- **Local only:** Pushing stays your job via normal git tools.
- **Push + pull on open:** Also pull/sync when opening the project; useful
  across machines, adds conflict handling.

Antwoord: **Push + pull on open**

## Kritische noot van Claude bij het plan

Twee antwoorden botsten. Squashen herschrijft geschiedenis, en wie herschreven
geschiedenis pusht, moet force-pushen. Claude meldde dat en bouwde vangrails in
het plan in:

> Final note on the git answers: push plus squash would normally force rewritten
> history onto the remote, so I've added guardrails to the plan. Autosaves are
> never pushed. A squash only rewrites unpushed commits carrying the autosave
> trailer. Pulls are fast-forward only. Writing the plan now.

Bij het voorleggen van het plan noemde Claude nog deze punten om na te kijken:

> - **Assumptions you didn't confirm:** MIT licence, extension id `scribbles`,
>   and publisher `lars-derichter`.
> - **The `include` exception:** you picked full tree inheritance, but I'd still
>   make an excluded parent exclude its whole subtree. Otherwise a scene can end
>   up in the export without its chapter heading.
> - **Git guardrails:** autosaves are never pushed. The squash only touches
>   unpushed autosave commits. Pulls are fast-forward only. Restores never
>   rewrite history.
> - **Biggest risks:** the editable Scrivenings view, which refuses to save if
>   markers are ambiguous, and drag-and-drop. VS Code's tree view has no
>   before/after drop indicator, so the "drop places before" rule needs your
>   feedback once you've used it.

Lars keurde het plan goed zonder wijzigingen. Het volledige plan staat in
[../plan.md](../plan.md).

## Wat opvalt (voor docenten en studenten)

- Het model stelde 28 vragen in 7 rondes voor er één regel code bestond. De
  eerste vraag ging over het datamodel, omdat daar de meeste andere keuzes van
  afhangen.
- Bij twee vragen koos Lars geen van de aangeboden opties maar formuleerde hij
  een eigen, rijkere oplossing (de metadata-cascade en uitbreidbare secties).
  Meerkeuzevragen zijn een startpunt, geen keurslijf.
- Lars koos een paar keer tegen het advies van het model in (bewerkbare
  Scrivenings in v1, titelmodus configureerbaar, volledige cascade). Het model
  noteerde de risico's en paste het plan aan in plaats van te blijven
  aandringen. Bij één punt (de `include`-uitzondering) bleef het een
  tegenvoorstel maken, met argument.
- Een late vraag (git) kwam binnen terwijl het plan al geschreven werd. Ze werd
  meteen meegenomen en leverde een tegenstrijdigheid op die het model zelf
  opmerkte.
