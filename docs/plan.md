# Scribbler: development plan

## Context

Lars wants a lightweight, Scrivener-style writing environment inside VS Code:
plain markdown files organised in an outliner sidebar, with split/merge,
metadata (status, label, synopsis, targets, include-in-export), an editable
composite view (the Scroll), export to one pandoc-ready markdown file, and
user-friendly git save points. The repo is empty (README + initial commit,
remote `origin` on GitHub). Development is run by Claude as project manager,
with Opus subagents doing implementation and first-pass QC. The whole process is
logged in Flemish as a teaching showcase.

Environment: Intel Mac, node 26 via mise, pandoc in `/opt/local/bin`, `code` CLI
present. `vsce` is not installed globally: it is used as a dev dependency
(`@vscode/vsce`), no global install needed.

## Requirements (from the intake interview)

| Area         | Decision                                                                                            |
| ------------ | --------------------------------------------------------------------------------------------------- |
| Storage      | One `.md` per scribble; order + hierarchy in `scribbler.yaml` manifest                              |
| Files        | Slug from title, auto-renamed on title change (collision: `-2`)                                     |
| Folders      | One folder per section (`draft/`, `notes/`, `trash/`), flat inside                                  |
| Nodes        | Every scribble is a document and may have children                                                  |
| Titles       | Per-project `titleMode`: `heading` (default, first heading) or `frontmatter`                        |
| Metadata     | Project defaults in manifest; doc-level in YAML front matter                                        |
| Cascade      | project > section > ancestors > doc; nearest wins (cascading keys only)                             |
| Fields       | title, synopsis, status, label, include, target                                                     |
| Status/label | Both, customizable lists in manifest; status = icon, label = colour                                 |
| Sections     | Draft, Notes, Trash + add/rename/reorder custom sections; Trash fixed                               |
| Projects     | One per workspace folder (multi-root = multiple projects)                                           |
| Split/merge  | Split at cursor, split with selection as title, split by headings, merge selected                   |
| The Scroll   | Editable composite in v1, HTML-comment boundary markers                                             |
| Export       | Any selection; pandoc YAML header, heading control, saved presets, optional pandoc run              |
| Import       | Existing `.md` files/folders into a project                                                         |
| Git          | Timer autosaves + named save points (squash), undo, restore project/scribble, timeline, push + pull |
| Distribution | VSIX + GitHub releases; MIT licence (assumed)                                                       |
| Languages    | English UI + docs; process log in Flemish for colleagues/students                                   |
| Process      | Autonomous to the end; push per milestone; CI on GitHub Actions                                     |
| Log content  | Verbatim prompts/Q&A, agent briefs + outcomes, decision log, reflection per milestone               |

## Architecture

TypeScript, bundled with esbuild. Two layers, strictly separated:

- **`src/core/`**: pure logic, no `vscode` import, fully unit-tested with
  Vitest. Modules: `manifest` (schema + round-trip via `yaml` package, preserves
  comments), `frontmatter`, `cascade`, `slug`, `tree` (move/indent/outdent/
  reorder), `markdown` (heading detection via `markdown-it` token maps, so
  headings in code fences are ignored and setext headings are handled), `split`,
  `merge`, `compile` (export), `composite` (serialize/parse Scroll docs),
  `wordcount`, `import`, `git` (typed wrapper around the git CLI via `execFile`;
  tested against temporary real repos).
- **`src/extension/`**: VS Code glue: activation, project detection, tree view +
  drag-and-drop, commands, inspector webview view, decorations, status bar,
  `FileSystemProvider` for composites, file watchers, git timeline view.

### Manifest sketch (`scribbler.yaml`)

```yaml
version: 1
title: My Novel
titleMode: heading # heading | frontmatter
metadata: # written as pandoc YAML header on export
  author: Lars De Richter
  lang: nl-BE
defaults: { status: todo, include: true }
statuses:
  - { id: todo, label: To do, icon: circle-outline }
  - { id: draft, label: Draft, icon: edit }
  - { id: revised, label: Revised, icon: check }
  - { id: final, label: Final, icon: pass-filled }
labels:
  - { id: anna, label: POV Anna, color: charts.red }
sections:
  - id: draft
    title: Draft
    folder: draft
    defaults: {}
    children:
      - id: k3f9
        file: opening.md
        children:
          - { id: p2q8, file: the-storm.md }
  - { id: notes, title: Notes, folder: notes, children: [] }
  - { id: trash, title: Trash, folder: trash, kind: trash, children: [] }
exports:
  - name: Full manuscript
    select: [draft]
    output: build/manuscript.md
    headings: { baseLevel: 1, emit: { 3: false } }
    pandoc: { args: [-o, build/manuscript.docx] }
git: { autosave: true, intervalMinutes: 10, pushOnSavePoint: false, pullOnOpen: false }
```

Stable node `id`s are needed because filenames change on rename. Composite
markers and trash restore info refer to ids.

### Key semantics

- **Cascading keys:** `status`, `label`, `include`. Non-cascading: `title`,
  `synopsis`, `target`. The inspector shows the source of inherited values.
- **`include` exception (my recommendation, flagged):** an excluded ancestor
  always excludes its subtree from export. A child's own `include: true` means
  "included when its parent is", otherwise a scene would compile without its
  chapter heading.
- **Heading levels on export:** a node at depth _d_ gets heading level
  `baseLevel + d - 1`. In `heading` mode the existing title heading is rewritten
  to that level; in `frontmatter` mode one is generated. Body headings shift by
  the same delta (capped at 6). `emit: {depth: false}` drops titles at that
  depth (e.g. scenes without headings).
- **Composite (the Scroll):** URI `scribbler-scroll:/<project>/<key>.md` over a
  subtree or multi-selection. Content is `<!-- scribble:<id> -->` + each file's
  body; front matter is hidden and kept on write-back. Markers are decorated
  (dimmed, title shown inline). On save: parse, verify the marker set and order
  are unchanged, write only the changed segments. Tampered markers block the
  save, with a clear message and a revert option. Changes to the underlying
  files fire `onDidChangeFile`, so VS Code's own dirty/conflict handling
  applies.
- **Git safety rules:** autosaves (timer, only when project files changed;
  optional save-all of dirty project editors first) carry a
  `Scribbler-Autosave: <project path>` trailer. A named save point squashes the
  autosaves since the previous save point _only if_ every one of those commits
  is ours and unpushed; otherwise it is a normal commit. Autosaves are never
  pushed. Push happens only after save points and never forces. Pull on open is
  `--ff-only`; if branches diverged, stop and explain instead of resolving
  automatically. All commits/restores use a pathspec limited to the project
  folder. Undo = revert commit; restore = checkout of project paths from a save
  point committed as a new commit. History is never rewritten except the
  unpushed-autosave squash.

### UX outline

- Own activity-bar container **Scribbler** with two views: **Scribbler** (tree)
  and **Inspector** (webview: title, synopsis, status, label, include, target,
  with inherited-value hints). A welcome view without a project shows _Create
  project_ and _Import markdown folder_.
- Tree item: title; description = word count / target progress; markdown tooltip
  = synopsis + status + label + words; status icon tinted by label colour;
  excluded nodes dimmed via `FileDecorationProvider`. Missing files get a
  warning icon; files on disk that are not in the manifest appear under
  _Unlisted files_ with an "add" action.
- Moving nodes: drag-and-drop with multi-select (dropping on a node places
  before it as a sibling; dropping on a section appends) plus keyboard: Alt+↑/↓
  move, Tab/Shift+Tab indent/outdent (indent = child of previous sibling, as in
  Scrivener). UX spike in M3 confirms the drop rule.
- Context menu + inline actions: new sibling/child, rename, split, merge, open
  as Scroll, set status/label, toggle include, export selection, move to trash.
  Every command is also in the palette under the `Scribbler:` prefix.
- Status bar: words in the current scribble, target progress, last save point
  ("Saved 4 min ago"), click to make a save point.
- The outline follows the active editor (reveal).

## Repository layout

```
src/core/…            pure logic + *.test.ts (Vitest)
src/extension/…       VS Code layer
test/e2e/…            @vscode/test-cli + Mocha suites, fixtures/
docs/                 user docs: getting-started, outliner, metadata,
                      scroll, export-and-pandoc, git-save-points,
                      import, manifest-reference, architecture
docs/agents/          task guides for agents: testing, release, ux-conventions,
                      process-logging, manifest-schema
docs/proces/          Flemish showcase: README (intro), 01-intake.md (verbatim
                      prompt + interview), beslissingen.md, logboek.md,
                      mijlpalen/Mx-*.md (agent briefs verbatim, results,
                      review, reflection)
AGENTS.md             concise: purpose, commands, layout, rules, pointers
CLAUDE.md             one line: @AGENTS.md (Claude Code reads CLAUDE.md)
.prettierrc.json, .editorconfig   copies of Lars's config, so CI agrees
```

## Working method

Per milestone:

1. I write a brief (scope, files, acceptance criteria, commit points, tests) and
   save it verbatim in `docs/proces/mijlpalen/`.
2. An **Opus implementation agent** (`model: opus`) builds it, runs
   lint/typecheck/unit/e2e and commits at the named commit points (one concern
   per commit, imperative subject, Co-Authored-By trailer).
3. An **Opus QC agent** reviews the milestone diff against the brief and the UX
   conventions; fixes go back to the implementer via SendMessage.
4. I review the diff, rerun the full test suite myself, update the docs and the
   process log (outcome, accepted/rejected, decisions, reflection), commit the
   log, and push. CI must be green before the next milestone starts.

Agents run sequentially by default (shared files). Independent core modules may
run in parallel in worktrees.

## Milestones and commit points

**M0: Process and plan.** Commits:
`Add intake prompt and interview to process log` ·
`Add development plan and decision log` · `Add AGENTS.md and agent task guides`.
Push.

**M1: Scaffold.** `Scaffold VS Code extension with esbuild build` ·
`Add lint, format and typecheck tooling` · `Add Vitest unit test setup` ·
`Add VS Code e2e test harness` · `Add GitHub Actions CI` (ubuntu + xvfb for e2e,
macOS for unit). Push.

**M2: Core model.** `Add manifest schema and YAML round-trip` ·
`Add front matter parsing and writing` · `Add metadata cascade resolver` ·
`Add slug generation with collision handling` · `Add tree operations` ·
`Add markdown heading utilities`. Push.

**M3: Outliner.** `Add project detection and creation` (welcome view) ·
`Add outline tree view` · `Open scribbles from the outline` ·
`Add create, rename and trash commands` (auto-rename on title change) ·
`Add drag-and-drop and keyboard reordering` · `Add section management` ·
`Watch files and show missing and unlisted scribbles` · e2e. Push.

**M4: Metadata UX.** `Add status and label rendering` · `Add inspector view` ·
`Add word counts and targets` · `Add status bar word count`. Push.

**M5: Split and merge.** `Add split at cursor` ·
`Add split with selection as title` · `Add split by headings` ·
`Add merge of selected scribbles`. Push.

**M6: Export.** `Add compile engine with heading control` ·
`Add pandoc YAML header to export` · `Add export presets` ·
`Add export command and UI` · `Add optional pandoc step`. Push.

**M7: Git save points.** `Add git CLI wrapper` ·
`Add repo init and project scoping` · `Add autosave timer` ·
`Add named save points with autosave squash` · `Add undo and restore commands` ·
`Add save point timeline view` · `Add push on save point and pull on open`.
Push.

**M8: The Scroll.** `Add composite document serializer` ·
`Add composite file system provider` · `Add composite marker decorations` ·
`Guard composite saves against marker edits` · `Add split inside composites` (if
it stays simple). Push.

**M9: Import.** `Add markdown import planner` · `Add import command`. Push.

**M10: Polish and release.** UX pass with the QC agent on the whole flow, icon +
walkthrough (`contributes.walkthroughs` for first-run onboarding), README with
screenshots, full docs pass, CHANGELOG, `Add VSIX packaging` ·
`Add release workflow` (tag → build → GitHub release with VSIX), `v0.1.0` tag,
closing reflection in the process log. Push.

Documentation updates happen inside each milestone (README/docs for the feature,
AGENTS.md if conventions change). Process-log entries are their own commit per
milestone (`Log milestone Mx in process log`).

### After v0.1.0

M11 (rename to Scribbler), M12–M13 (fixes from an external audit) and M14
(Windows) were planned in conversation; their briefs and outcomes are in
`docs/proces/mijlpalen/`. M15–M17 come before v0.2.0. They took over the backlog
entries _Wikilinks for internal links_ and _Revising and commenting on text_.

**M15: Links.** Wikilinks `[[Title]]` and `[[Title|shown]]`, resolved by title,
plus upkeep of links when a scribble changes.

- **Matching.** Titles match after NFKC, Unicode lower case, collapsed
  whitespace, and curly quotes and apostrophes read as straight ones.
- **Editor features.** Completion, Ctrl/Cmd+click, hover, and warnings for
  unknown, ambiguous and trashed targets. An unknown target gets the quick fix
  _Create Scribble 'X'_, as a sibling. An ambiguous one gets a quick fix to
  rename one of the candidates, since the syntax cannot name one of two equal
  titles.
- **Settings.** `scribbler.wikilinks.enabled` turns the editor features off.
- **Code is skipped.** Links in code spans and fences are never read or
  rewritten.
- **Rename.** Renaming a title, by any path, rewrites `[[Old]]` to `[[New]]`
  across the project. It reports "Updated N links in M scribbles" with Undo.
- **Move and rename of files.** When a scribble's file moves or is renamed,
  relative markdown links in it and to it are rebased.
- **Updates as edits.** Link updates are a `WorkspaceEdit` after the operation
  itself, so unsaved editors keep their state.
- **Backlinks.** The Inspector shows "Linked from".
- **Export.** Each preset gets `links: crossref | text`, default `crossref`.
  Explicit `{#id}` goes only on headings that are link targets.

Commits: `Parse wikilinks and match them to titles` ·
`Keep an index of wikilinks per project` ·
`Complete, open and preview wikilinks` ·
`Warn about unknown, ambiguous and trashed link targets` ·
`Update wikilinks when a scribble's title changes` ·
`Fix relative links when a scribble's file moves or is renamed` ·
`Show backlinks in the Inspector` · `Turn wikilinks into links on export` ·
`Document wikilinks in the README`.

**M16: CriticMarkup.** Revising and commenting with
[CriticMarkup](https://criticmarkup.com).

- **Editor.** Marks are coloured in editors and the Scroll. Commands add a
  comment or suggest an insertion, deletion or replacement. Changes can be
  accepted or rejected one at a time or all at once, for a selection, a scribble
  or several scribbles.
- **Review view.** It lists open changes and comments.
- **Word counts** skip deletions and comments.
- **Export.** Each preset gets `critic: accept | reject | keep | word`. Without
  it, an export that holds marks asks, and the choice can be saved in the
  preset.
- **Word.** `word` turns the marks into Word tracked changes and comments
  through Pandoc's `insertion`, `deletion` and `comment-start`/`comment-end`
  spans. The author comes from `scribbler.review.author`, else git `user.name`.

Commits: `Parse CriticMarkup` ·
`Leave comments and deletions out of word counts` ·
`Colour CriticMarkup in editors and the Scroll` ·
`Add commands to comment and suggest changes` · `Accept or reject changes` ·
`Add a Review view of open changes and comments` ·
`Add a CriticMarkup option to export presets` ·
`Export CriticMarkup as Word tracked changes and comments`.

**M17: Word re-import.** A .docx an editor marked up comes back as CriticMarkup
in the scribbles.

- **Export record.** Word drops ids and bookmarks, so every docx export keeps a
  record of what it exported. Re-import lines the document's words up with that
  record.
- **What comes back.** Tracked changes and comments come back as they are.
  Untracked edits are found by comparison and also become CriticMarkup.
- **Changed scribbles.** In a scribble that changed since the export, changes
  whose surrounding text is still there are placed. The rest is listed in a
  report.
- **Undo.** Applying is one transaction with Undo.

Commits: `Keep a record of each Word export` ·
`Read a reviewed Word file into changes and comments` ·
`Line up a reviewed document with its export` ·
`Place review changes in scribbles that changed since the export` ·
`Add the Import Reviewed Word File command`.

## Verification

- `npm run lint`, `npm run typecheck`, `npm test` (Vitest, core coverage target
  ≥ 90%), `npm run test:e2e` (real VS Code via `@vscode/test-electron` against
  fixture projects: create, move, split, merge, composite edit and save, export
  output snapshot, git save point + restore on a temp repo).
- Export golden files: fixture project → expected `.md`; plus an actual `pandoc`
  run to docx in CI (pandoc installed in the workflow).
- Manual smoke test per milestone:
  `code --extensionDevelopmentPath=. <fixture>`, screenshots stored for docs.
- Markdown through `prettier --write`; CI checks `prettier --check`.
- Release: `npx vsce package` produces a VSIX that installs with
  `code --install-extension` and activates on a fixture project.

## Open points / risks

- Composite editing is the highest-risk feature; it gets the most e2e tests and
  a strict "refuse to save if ambiguous" policy.
- Tree drag-and-drop in VS Code has no before/after drop indicator; the "drop =
  place before" rule needs real-use feedback.
- Assumptions to correct if wrong: MIT licence, extension id `scribbles`,
  publisher `lars-derichter`, the `include` exception above.
