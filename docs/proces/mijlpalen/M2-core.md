# M2: Kernmodel

## Opdracht

Brief aan de implementatie-agent (Opus), letterlijk:

```text
You are the implementation agent for milestone M2 (core model) of "Scribbles", a VS Code extension in /Users/lars/-work/programming/vscode-scribbles. Read AGENTS.md, docs/plan.md (sections "Architecture", "Manifest sketch", "Key semantics"), docs/agents/testing.md and docs/agents/manifest-schema.md first. M1 delivered the scaffold (esbuild, ESLint, Vitest, e2e harness, CI).

Your job: the pure data layer in `src/core/` that every later milestone builds on. No `vscode` imports (ESLint enforces this). No UI. Everything unit-tested with Vitest; aim for ≥ 90% line coverage on what you add. Design the APIs for the callers that come next: a tree view (M3), an inspector (M4), split/merge (M5), export (M6), composite editing (M8). Keep functions small and pure; return new values instead of mutating inputs, except where noted.

## Modules

### 1. `src/core/manifest/` (commit 1)

- `types.ts`: `Manifest`, `Section` (`id`, `title`, `folder`, `kind?: 'trash'`, `defaults?`, `children`), `ScribbleNode` (`id`, `file`, `children?`, `trashedFrom?: {section, parent: string | null, index}`), `StatusDef` (`id`, `label`, `icon`), `LabelDef` (`id`, `label`, `color`), `ExportPreset` (`name`, `select: string[]` of section or node ids, `output`, `headings?: {baseLevel?: number, emit?: Record<number, boolean>}`, `pandoc?: {args: string[]}`), `GitSettings` (`autosave`, `intervalMinutes`, `pushOnSavePoint`, `pullOnOpen`), `CascadingMeta` (`status?`, `label?`, `include?`), `TitleMode`.
- `parse.ts`: `parseManifest(text: string): ParseResult` returning either `{ok: true, manifest, document}` (where `document` is the `yaml` package `Document`) or `{ok: false, errors: {message, line?}[]}`. Validate structure with friendly messages ("Section 'draft' has no folder", "Duplicate node id 'k3f9'", "Unknown status 'wip' in defaults", line numbers where `yaml` gives them). Missing optional keys get defaults (titleMode `heading`, default statuses todo/draft/revised/final with codicons `circle-outline`, `edit`, `check`, `pass-filled`, empty labels, git settings off, autosave interval 10). Unknown top-level keys are kept, not rejected (forward compatibility).
- `serialize.ts`: `updateManifestDocument(document, manifest): string`. Preserve comments and key order outside `sections` by updating paths with `document.setIn`, replacing only keys whose value changed. Comments inside `sections` may be lost; document that in docs/agents/manifest-schema.md. Nodes serialize compactly (flow style `{ id: k3f9, file: opening.md }` for leaves, block style with `children` otherwise). `createManifest({title}): string` produces a fresh, nicely commented manifest with sections Draft (`draft/`), Notes (`notes/`), Trash (`trash/`, kind trash).
- Round-trip test: parse a commented fixture, change one node, serialize, assert the comments elsewhere survive and the diff is minimal.

### 2. `src/core/frontmatter.ts` (commit 2)

- `splitFrontMatter(text): {data: Record<string, unknown>, body: string, raw: string | null, bodyOffsetLines: number}`. Only a leading `---` block counts. Malformed YAML: return `data: {}` and an `error` field; never throw.
- `setFrontMatter(text, changes: Record<string, unknown | undefined>): string` using the `yaml` Document API so other keys and comments survive; `undefined` removes a key; an empty block is removed completely; a missing block is created only when there is something to write. Preserve the body byte-for-byte and the original line ending style.
- Typed accessor `readScribbleMeta(data): ScribbleMeta` (`title?`, `synopsis?`, `status?`, `label?`, `include?`, `target?`), ignoring wrong types.

### 3. `src/core/cascade.ts` (commit 3)

- `resolveMeta(input): ResolvedMeta` where input gives the project defaults, the section defaults, the ancestors' own metadata (root first) and the node's own metadata. For each cascading key (`status`, `label`, `include`) return `{value, source: {kind: 'self' | 'ancestor' | 'section' | 'project' | 'builtin', nodeId?}}`. Built-in fallbacks: status = first status in the list, label = none, include = true.
- `isExported(...)`: false when any ancestor's effective include is false, even if the node itself says true (plan: "include exception"). Test that case explicitly.

### 4. `src/core/slug.ts` and `src/core/ids.ts` (commit 4)

- `slugify(title)`: NFKD normalize, strip diacritics, lowercase, runs of non `[a-z0-9]` → `-`, trim dashes, max 60 chars cut at a dash boundary when possible, fallback `untitled`. Tests with Dutch/French/German titles, emoji, only punctuation, very long titles.
- `uniqueFileName(slug, taken: ReadonlySet<string>)`: `slug.md`, then `slug-2.md`, `slug-3.md`; case-insensitive comparison (macOS filesystems).
- `newId(taken: ReadonlySet<string>)`: 4-char lowercase base36, retry on collision, grow to 6 chars after repeated collisions. Injectable random source for tests.

### 5. `src/core/tree.ts` (commit 5)

Pure operations on `Section[]` (return new arrays; do not mutate):
- `findNode(sections, id)`: `{node, sectionId, parentId: string | null, index, depth, path: ScribbleNode[]}` or undefined. Depth 1 = direct child of a section.
- `walk(sections, visit)` in outline order (pre-order); `flatten(sections)`.
- `insertNodes(sections, nodes, target: {sectionId, parentId: string | null, index})`.
- `removeNodes(sections, ids)`: returns the removed nodes (with subtrees) and the new sections.
- `moveNodes(sections, ids, target)`: multi-select safe. Keep the relative outline order of the moved nodes; when both a node and its descendant are selected, move only the ancestor; reject moving a node into its own subtree (return an error result, don't throw); adjust the target index when moving within the same parent.
- `moveUp`, `moveDown` (among siblings; no-op at the edges), `indent` (become last child of the previous sibling; no-op for the first sibling), `outdent` (become the sibling right after the former parent; no-op at depth 1).
- `trashNodes(sections, ids)`: move into the trash section with `trashedFrom` recorded; `restoreNodes(sections, ids)`: back to the recorded place, or to the end of the first non-trash section if that place is gone.
- `ancestors(sections, id)`, `subtreeIds(sections, id)`.

### 6. `src/core/markdown.ts` (commit 6)

Use `markdown-it` (add as a dependency) for block detection, so `#` inside fenced or indented code is ignored and setext headings are recognized.
- `getHeadings(body)`: `{level, text, startLine, endLine, kind: 'atx' | 'setext'}[]` (0-based lines).
- `getTitleHeading(body)`: the heading if it is the first block of the body (blank lines before it allowed), else undefined.
- `setTitle(body, title)`: replace the title heading's text (keeping its level), or insert `# Title` + blank line at the top if there is none.
- `shiftHeadings(body, delta, opts?: {skipLines?: number[]})`: change every heading level by delta, clamped to 1..6; setext headings become ATX when shifted; code blocks untouched.
- `setHeadingLevel(body, startLine, level)`.
- `deriveTitle({titleMode, body, data, fileName})`: the title per title mode, falling back to the file name without extension, dashes as spaces, first letter capitalized.

Use golden-file fixtures in `src/core/__fixtures__/` for the heading transforms (including code fences containing `#`, setext headings, headings with trailing `#`s, CRLF input).

## Commit points (on main, in order, each leaving lint/typecheck/tests green)

1. `Add manifest schema and YAML round-trip`
2. `Add front matter parsing and writing`
3. `Add metadata cascade resolver`
4. `Add slug generation with collision handling` (slug + ids)
5. `Add tree operations`
6. `Add markdown heading utilities`

Every commit message ends with a blank line and:
`Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`

Also update docs/agents/manifest-schema.md when the schema details settle (in the commit where they change). Add an "Architecture" page `docs/architecture.md` describing the core modules and their responsibilities in a few paragraphs (in the last commit). Markdown through `npm run format`. Do NOT push. Do not amend existing commits.

## Done means

`npm run lint && npm run format:check && npm run typecheck && npm test && npm run build && npm run test:e2e` pass on the final commit; `npm run coverage` shows ≥ 90% lines for `src/core/`; `git status` clean.

## Report back (final message)

- Commits (hash + subject).
- Verification summary (pass/fail, test counts, coverage numbers).
- The public API of each module in a few lines (later briefs will quote this).
- Decisions you made that the brief didn't specify, with reasons.
- Anything fragile or deferred.
```

## Resultaat

De agent werkte ongeveer 27 minuten (72 tool-aanroepen) en leverde zes commits,
volgens de afgesproken commit points:

- `f3bcdf5` Add manifest schema and YAML round-trip
- `cb2bcf8` Add front matter parsing and writing
- `7082b06` Add metadata cascade resolver
- `0b96d69` Add slug generation with collision handling
- `28c2bae` Add tree operations
- `83959be` Add markdown heading utilities

315 unit tests, 99,8% line coverage op `src/core/`. De manager draaide de
volledige keten opnieuw: groen. CI ook.

Het rapport somde elf eigen beslissingen op. De meest opvallende: de agent
zorgde ervoor dat een manifest dat niet gewijzigd is, byte voor byte identiek
terugkomt, en dat lijsten in dezelfde stijl worden weggeschreven als prettier
dat doet. Anders zou elke opslag het bestand van de gebruiker herformatteren.
Eén beslissing week bewust af van de brief (waar een herstelde scribble
terechtkomt als zijn ouder verdwenen is); de agent meldde dat zelf.

## Review

Voor het eerst reviewde een aparte QC-agent (Opus), alleen-lezen. De brief aan
de reviewer, letterlijk:

```text
You are the QC reviewer for milestone M2 (core model) of "Scribbles", a VS Code extension in /Users/lars/-work/programming/vscode-scribbles. Do not edit files and do not commit: this is a read-only review. Read AGENTS.md, docs/plan.md, docs/agents/manifest-schema.md and docs/architecture.md, then review the M2 diff: `git diff 6b1891f..83959be -- src/ docs/`.

The implementation brief asked for: manifest schema + comment-preserving YAML round-trip, front matter read/write, metadata cascade with the "excluded ancestor excludes subtree" rule, slugs + ids, pure tree operations (find/walk/insert/remove/move/up/down/indent/outdent/trash/restore), markdown heading utilities based on markdown-it. All 315 unit tests pass with 99.8% line coverage, so do not report missing coverage in general. Look for what tests miss:

1. Correctness bugs: wrong results for realistic inputs. Try concrete cases mentally or with a scratch script under /private/tmp/claude-501/s/702723154598/scratchpad/qc/ (run with `npx tsx` or a throwaway vitest file there, never inside the repo).
2. Data-loss risks: any path where a user's text, front matter, comments or manifest content can be silently dropped or corrupted (e.g. setFrontMatter on unusual input, setTitle/shiftHeadings on tricky markdown, manifest serialize after a move).
3. API fitness for the next milestones: a tree view with drag-and-drop (M3), an inspector showing inherited values (M4), split/merge (M5), export with heading shifting (M6), composite editing (M8). Flag APIs that will be awkward or missing.
4. Divergences from the plan or schema doc that are not justified.

Report at most 10 findings, most severe first. For each: file:line, what is wrong, a concrete failing input → actual vs expected, and a suggested fix in one or two sentences. Label each as BUG, DATA-LOSS, API, or NIT. Skip style preferences. If you find nothing serious, say so plainly.
```

De reviewer schreef voor elke bevinding een klein script tegen de echte code om
ze te bewijzen. Tien bevindingen, waarvan drie met risico op dataverlies:

1. Een scribble verplaatsen naar een sectie waar al een bestand met dezelfde
   naam staat, gaf een ongeldig manifest (bijvoorbeeld twee keer `untitled.md`
   in de prullenbak).
2. Numerieke ids (`id: 0012`) werden bij elke opslag herschreven, waarbij
   commentaar verloren ging.
3. Onbekende sleutels op een node (bijvoorbeeld een eigen `note:`) verdwenen
   zodra die node verplaatst werd.

Verder twee bugs bij het wijzigen van titels (een titel als `1. The Beginning`
werd een genummerde lijst; een HTML-commentaar bovenaan verborg de titel), een
misleidende verklaring in de cascade, een ontbrekende waarschuwing over
bestanden op schijf die niet in het manifest staan, en drie kleinere punten.

De manager aanvaardde alle tien en besliste bij twee bevindingen over de
oplossing: botsende bestandsnamen worden automatisch hernoemd (`-2`) in plaats
van de verplaatsing te weigeren, en verplaatste items in het manifest
hergebruiken hun bestaande YAML-node, zodat onbekende sleutels en commentaar
blijven bestaan. De fixes gingen terug naar dezelfde implementatie-agent, die de
code al kende.

### Fixes na de review

De agent leverde negen commits (twee bevindingen samen in één commit, plus een
extra hulpfunctie voor M6). Elk script van de reviewer werd een regressietest.
395 tests, coverage 99,7%. De manager verifieerde opnieuw en voegde zelf één
commit toe: `yaml` vastzetten op patchversies, omdat de oplossing voor het
woordelijk terugschrijven van YAML steunt op interne details van die library.
Een onschuldige minor-update zou ze kunnen breken.

Een kanttekening van de manager: om het manifest byte voor byte te bewaren,
grijpt de code nu diep in de `yaml`-library in. Dat werkt en is getest, maar het
is de meest fragiele plek van de codebase tot nu toe.

## Reflectie

- 315 groene tests en 99,8% coverage, en toch drie manieren om data te
  verliezen. Coverage meet welke regels uitgevoerd worden, niet of de juiste
  gevallen getest zijn. De tests van een agent testen wat die agent bedacht; een
  tweede, onafhankelijke blik vindt wat hij niet bedacht.
- De QC-brief vroeg uitdrukkelijk om concrete invoer, werkelijk en verwacht
  resultaat. Daardoor waren de bevindingen controleerbaar en meteen om te zetten
  in regressietests. Een vage review ("overweeg randgevallen") had niets
  opgeleverd.
- De drie ernstigste bugs zitten allemaal op de grens tussen twee modules
  (boomoperaties en manifestvalidatie, parser en serializer). Daar kijkt een
  agent die één module tegelijk bouwt het minst.
