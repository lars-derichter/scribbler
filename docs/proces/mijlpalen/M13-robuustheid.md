# M13: de externe audit, deel 2 (robuustheid)

## Aanleiding

M13 doet de bevindingen uit de audit die M12 liet liggen: 4, 8, 12, 14, 15, 17,
18, 19, 21, 22 en 23 (zie [M12-audit.md](M12-audit.md) voor de verificatie en
het oordeel per bevinding). Lars had beslist dat ook de dure delen nu gebeuren:
een padcontrole die links volgt, een testrun in Restricted Mode, Windows in CI.

Twee onderdelen vroegen een nieuwe dependency. De manager vroeg dat vooraf,
zodat de agent niet halverwege moest stoppen:

> Yes, happy-dom (Recommended)

> Yes, update or override (Recommended)

## Opdracht

Brief aan de implementatie-agent (Opus), letterlijk:

```text
You are the implementation agent for milestone M13 of Scribbler, a VS Code extension in /Users/lars/-work/programming/vscode-scribbles: a Scrivener-style outliner for plain markdown files, with split/merge, metadata, an editable composite view (the Scroll), export to pandoc-ready markdown, and git save points. An external audit (docs/proces/review-codex.md, read it, never edit it) found 23 defects; the manager verified each in the code. M12 (just finished, HEAD 2c32c5d) fixed the data-safety findings. M13 does the rest: findings 4, 8, 12, 14, 15, 17, 18, 19, 21, 22, 23. The owner chose to fix all of them now, including the expensive parts.

Read AGENTS.md, docs/agents/ux-conventions.md, docs/agents/testing.md and docs/agents/release.md first. Line numbers below are from before M12 and may have drifted; search by name.

## Commit points

Each commit does one thing, leaves the tree green, and carries a regression test that fails without the fix: run the new test against the unfixed code before fixing, and say per commit in the report whether you saw it fail. User-facing changes update docs/ (and docs/manifest-reference.md / docs/agents/manifest-schema.md where affected) and get a line in CHANGELOG.md `[Unreleased]` in the existing style. Messages follow ux-conventions.

1. `Apply the write rules to a target's real path` (finding 4).
   Today the hidden-name and section rules run on declared paths only (dot segments in src/core/manifest/parse.ts ~574-582, `presetOutputProblem` and `outputProblem` in src/core/exportPaths.ts), while `isInsideReally`/`assertInsideProject` (src/extension/fsUtil.ts ~178-275) only check that the resolved parent stays under the real project root. So an in-project link defeats the rules: a section folder `notes -> .git` listing `config` lets Set Status, Rename, Move to Trash and Merge rewrite `.git/config`; a preset output `build/x.md` with `build -> draft` atomically replaces a scribble. Delete Section's cleanup (src/extension/commands/sectionCommands.ts ~156-163) deletes outside `project.run` and without the shared check. Make one operation-aware check in fsUtil.ts: resolve the target with `realRelative` (~231), then run the same declared-name rules on the resolved project-relative path (a resolved path inside `.git`, `.vscode` or any dot folder is refused for every write; an export output that resolves into a section folder or onto the manifest is refused). Distinguish operations that replace a directory entry (atomic rename replaces a final link: fine) from ones that follow it. Wire it into `applyEdit` (src/extension/project/transaction.ts), the exporter (Markdown output) and the section cleanup (inside `project.run`). Symlink resolution errors refuse with a message, never fall through. E2E fixtures with in-project links (section → `.git`, `build` → `draft`), created in the test setup (git can't carry the link portably); skip on Windows if links need privileges there.

2. `Check Pandoc's output on the final path and every output option` (finding 8).
   src/core/pandoc.ts ~44-61 parses only `-o`, `-oFILE`, `--output FILE`, `--output=FILE`; exporter.ts (~100, ~155, ~279-287) checks it with `isInsideReally`, which resolves only the parent folder, so a final `build/book.docx` that is a link out of the project is followed by Pandoc. Also unchecked: `-d/--defaults` (its `output-file:`), `--extract-media=DIR`, `--log=FILE`, and probably abbreviated long options (`--out=…`) and bundled short options (`-so FILE`). Verify each spelling against the local Pandoc (`pandoc --version`; try them in a temp dir) before you write the parser, and record what you found in the report. Check the final path (resolve the file itself if it exists). Defaults files: read the YAML (yaml is a runtime dependency) and check `output-file`, `extract-media`, `log-file`; refuse a defaults file you can't read. Built-in format presets (`formatStep`, src/core/exportPresets.ts ~148) write to a temp file in the output folder and publish with an atomic rename, like `writeTextAtomic`. docs/export-and-pandoc.md (~204-208 and the Trust section ~249-255): state exactly what is checked and that free-form args and filters are a trusted build step Scribbler can't confine.

3. `Validate a preset's output before saving it` (finding 12).
   "Save as Preset…" (exporter.ts ~198-205, `saveAsPreset` ~457-520, `presetFor`/`addPreset` in exportPresets.ts) checks only the name; replay runs `presetOutputProblem` (exportCommands.ts ~266-275), so an ad hoc output like `.notes/x.md` or a non-.md name becomes a preset that fails on its next run. Validate with `normalizeOutput` + `presetOutputProblem` and the generated Pandoc step with `pandocOutputProblem` before saving; for an ineligible destination, don't offer Save as Preset, or offer it with a valid .md path shown in the preview. Test save-then-replay as one workflow.

4. `Log the size of Pandoc's standard output instead of the text` (finding 22).
   src/extension/export/pandoc.ts ~36-38 logs the whole stdout (up to a 64 MiB buffer) when a hand-written preset has no `-o`. Log the byte count, never the text. Keep stderr as it is.

5. `Say which scribbles the Inspector leaves out` (finding 14, first part).
   src/extension/inspector/inspectorView.ts ~139-143 cuts a cross-project selection to the first project; ~162 drops missing files; the header only shows the reduced count. Show counts and reasons (other project, missing file) in the Inspector, using the existing `ScribblesState.warnings` (src/extension/inspector/inspectorState.ts ~229-252). For a cross-project selection, disable the bulk controls and say why (like Export Selection's guard, exportCommands.ts ~135-140). A single remaining scribble out of a larger selection must not look like a plain single selection with an editable title.

6. `Write an Inspector choice only when it is made` (finding 14, second part).
   src/webview/inspector.ts ~465-470 writes selects on `change`, which on Windows and Linux fires for every arrow key on a closed select. Commit on mouse choice, Enter, or blur with a changed value; Escape reverts. The owner approved one new dev dependency for this: `npm install -D happy-dom`. Configure Vitest so only the webview test files use it (per-file `// @vitest-environment happy-dom` or an environment match), keep `src/core` coverage config as it is, and add unit tests that drive the real webview code with keyboard and pointer events, focus loss and a multi-selection. Remove nothing from the existing Inspector e2e. Install nothing else.

7. `Target the surface used last from the palette` (finding 15).
   `targets()` (src/extension/outline/outlineView.ts ~134-156) prefers any visible outline selection over the active editor; with `scribbler.outline.followActiveEditor: false` the outline can sit on another scribble while the writer runs Move to Trash or a metadata command from the palette in a text editor. Track which surface the writer used last: the outline (selection change, outline keybindings with the `outlineKey` arg, a context-menu command) versus a text editor (`onDidChangeActiveTextEditor`, `onDidChangeTextEditorSelection` in a project file). The palette uses the last one. Context menus and outline keybindings keep their explicit targets. The `scribbler.selection.*` context keys that gate commands must follow the same rule. Document it in docs/outliner.md (the current behaviour isn't in the user docs). E2E: followActiveEditor off, outline on A, editor on B, palette Set Status hits B; then click A in the outline, palette hits A.

8. `Read an export's sources inside the project queue` and `Run exports to the same output one at a time` (finding 17, two commits).
   `runExport` captures `manifest` (exporter.ts ~80), then `readFiles` (~361-404) re-reads `project.manifest` and current section paths, outside `project.run`; callers (exportCommands.ts ~233, ~257, ~303) call it directly. Capture manifest, file URIs and editor texts in one `project.run` snapshot and compile from that. Keep Pandoc outside the queue. Serialize publication per resolved output path (a small per-path promise chain in the exporter), so two exports to the same file never interleave. Tests: an outline move during the export doesn't mix versions (inject via a test hook between snapshot and compile); two overlapping exports to one output both finish and the file equals one of them.

9. `Parse Scroll markers in linear time` and `Refresh only the Scrolls a changed file belongs to` (finding 18, two commits).
   src/core/composite.ts ~365-369 builds `new Set(markers.slice(index + 1)…)` per valid marker: O(n²), run 150 ms after typing (src/extension/composite/compositeGuard.ts ~17, ~74-88). Precompute once (e.g. a map from id to last marker index). The watcher (src/extension/composite/compositeFileSystem.ts ~138, `fileChanged` ~441-453) refreshes every open Scroll for any file change in the project, including export output in `build/`; each refresh re-reads every member with an unbounded `Promise.all` (~250-267). Map a changed URI to the Scrolls that contain it (`compositeMembers`, `project.findByUri`), plus a manifest change refreshes all; bound read concurrency (e.g. 8). Tests: a generated project of a few thousand scribbles; assert the parser's work is linear (count operations or compare times at n and 2n with a generous factor, not an absolute time), and that a change to an unrelated file or a non-member scribble triggers no reads.

10. `Count code in the word count as written` (finding 21).
    src/core/wordcount.ts strips HTML comments across the whole text first (~19), then tags (~83), link syntax (~75-77) and reference definitions (~55-56) without knowing about code, though its doc comment (~11) promises inline and fenced code are counted. An unclosed `<!--` inside a code span erases the rest of the count. Use the markdown-it token stream (src/core/markdown.ts, and the token walk in src/core/links.ts ~98-131) so code content counts as written, and comments, tags and link syntax are stripped only outside code. Scripts without spaces (Chinese, Japanese, Thai): count with `Intl.Segmenter(undefined, {granularity: 'word'})` and `isWordLike`, but only for runs of those scripts, so counts for space-separated languages don't change. Before switching, run the old and new counter over every fixture and golden file in the repo and report any count that changed; only code and CJK cases may change. Update docs/metadata.md (~126) to say what counts.

11. CI (finding 19), one commit each:
    - `Enforce the coverage threshold in CI`: run `npm run coverage` instead of (or in addition to) `npm test` in the Linux job.
    - `Run unit tests on Windows`: a `windows-latest` job running lint-free unit tests (`npm ci`, `npm test`, build).
    - `Run e2e tests on Windows`: a `windows-latest` e2e job. Mark known-unportable tests explicitly skipped on win32 with a reason (links needing privileges, chmod), nothing else.
    - `Add an e2e run in Restricted Mode`: `.vscode-test.mjs` (~48) launches with `--disable-workspace-trust`. Add a second label that keeps trust enabled and opens the fixture untrusted, with a small suite that proves Git commands and Pandoc don't run there (the existing gates: `pandocStep` returns `untrusted`, the git gate in projectGit). If VS Code can't open a folder untrusted without a dialog in the test host, find the setting that does it (`security.workspace.trust.*`) and say what you used; if it truly can't be done, stop and report instead of faking it.
    You can't run CI yourself. Make the workflow changes last, check them with a careful read, and list in the report what the manager must look at when the run comes in. The manager pushes; Windows failures come back to you in a follow-up round.

12. `Pin GitHub Actions to commit SHAs` and `Let Dependabot update actions and npm` (finding 23), then `Fix the serialize-javascript advisory in the test tooling`.
    - Pin every `uses:` in .github/workflows/*.yml to the full commit SHA of its current tag, with the tag in a trailing comment. Get the SHAs with `gh api repos/<owner>/<repo>/git/ref/tags/<tag>` (dereference annotated tags); show the mapping in the report.
    - `.github/dependabot.yml` for `github-actions` and `npm`, weekly, grouped so it doesn't flood.
    - The owner approved `npm install` for the advisory (GHSA-5c6j-r48x-rmvq in serialize-javascript, reached through mocha 11.8.0 and @vscode/test-cli). Use `npm view` to find a mocha / @vscode/test-cli version that depends on a fixed serialize-javascript; prefer updating the top-level dev dependencies; fall back to an `overrides` entry only if no release fixes it, and check that mocha still works with it. Report `npm audit` before and after (full and `--omit=dev`) and the package-lock.json changes. Lint, unit, build and the full e2e suite must pass after it. Install nothing beyond this and happy-dom.

If a commit point needs a decision the brief doesn't settle (wording that changes meaning, a new setting, another dependency), or turns out much larger than described, stop and report rather than guessing. If two points can't stay green apart, merge them and say so.

End every commit message with:

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

## Tests

Lint, format:check, typecheck, unit tests (with `npm run coverage` at least at the end) and build after every commit. E2E: the suites you touched after each commit that touches extension code, and the full suite once at the end. Focus-dependent tests (Merge and Inspector multi-select, Auto-rename, a Scroll auto-save test, some Split tests) can fail on this Mac while the owner works at it; CI on xvfb is the judge, so report which failed and whether they're in that group. Never run e2e while another run is going: check `pgrep -f "\.vscode-test"` first. If a leftover process of your own run matches, say so in the report.

## Rules

- Stage files by explicit path only. Never `git add -A`, `git add .` or `git add -u`.
- Do not push, tag or create releases; the manager does that.
- Install only what this brief approves (happy-dom; the mocha/test-cli update or override). Anything else: ask the manager first. If a permission is denied, stop and report it instead of working around it.
- Don't touch docs/proces/ or docs/backlog.md.
- Markdown through `npx prettier --write <file>` from inside the repo (never on whole directories: docs/ holds docs/proces/).
- No em-dashes in docs or UI strings.

## Report back

The commit list; per commit what changed, the test that covers it and whether you saw it fail before the fix; the Pandoc option spellings you verified; the word-count comparison over the fixtures; the action SHA mapping; npm audit before and after; the verification tally; every decision you took yourself; what the manager should watch in the first CI run; anything you couldn't verify.
```

## Resultaat

De verbruikslimiet stopte de agent opnieuw, na tien commits. De manager hervatte
hem na de reset:

```text
Resume M13 where you stopped after the rate limit. State now: HEAD acd0f74 (commit points 1-8 and the first half of 9 done). Uncommitted, presumably your work on "Refresh only the Scrolls a changed file belongs to": src/core/util.ts, util.test.ts, src/extension/composite/compositeFileSystem.ts, src/extension/testApi.ts, test/e2e/helpers.ts, test/e2e/suite/scroll.test.ts. No e2e run is going. Continue from there through point 12, then the full e2e run, then report as the brief asks. Same rules.
```

Negentien commits:

- `1034e35` Apply the write rules to a target's real path
- `87ac0c2` Check Pandoc's output on the final path and every output option
- `2b9c6a5` Validate a preset's output before saving it
- `c26056a` Log the size of Pandoc's standard output instead of the text
- `f64e493` Say which scribbles the Inspector leaves out
- `6662ba2` Write an Inspector choice only when it is made
- `281f52f` Target the surface used last from the palette
- `ec700fe` Read an export's sources inside the project queue
- `dd4769b` Run exports to the same output one at a time
- `acd0f74` Parse Scroll markers in linear time
- `e312fd1` Refresh only the Scrolls a changed file belongs to
- `970cfd5` Count code in the word count as written
- `853cfa1` Enforce the coverage threshold in CI
- `755ff96` Run unit tests on Windows
- `8f35147` Run e2e tests on Windows
- `78f83a6` Add an e2e run in Restricted Mode
- `87b8b5e` Pin GitHub Actions to commit SHAs
- `09dad98` Let Dependabot update actions and npm
- `cb95478` Fix the serialize-javascript advisory in the test tooling

Twee dingen uit het rapport verdienen aandacht.

- **Restricted Mode testen vroeg een omweg.** Het testprogramma van VS Code zet
  het vertrouwen in een werkmap altijd uit, wat de instellingen ook zeggen. De
  agent liet VS Code daarom starten via een klein script dat precies die ene
  optie weglaat. De tests in die modus falen als je de controles op vertrouwen
  uit de code haalt, dus ze testen echt iets. Dat ging verder dan de brief
  vroeg; de agent zei dat zelf en gaf de commit om terug te draaien.
- **Achtergebleven processen.** Na zijn rapport bleven twee wachtlussen van de
  agent draaien. Ze wachtten tot de e2e-tests klaar waren door met `pgrep` naar
  een tekst te zoeken, maar die tekst stond ook in hun eigen opdrachtregel. Ze
  vonden dus altijd zichzelf. De manager stopte ze en nam een waarschuwing op in
  de volgende briefs.

## Review

QC-brief, letterlijk:

```text
You are the QC reviewer for milestone M13 of Scribbler, a VS Code extension in /Users/lars/-work/programming/vscode-scribbles. This is a read-only review. Do not edit repo files, do not commit, do not push, do not install anything, and do NOT run the e2e suite. Unit tests, build, `npm run package` and scratch scripts (temp dirs, temp git repos, the local pandoc) are fine; put scratch files only under /private/tmp/claude-501/s/702723154598/scratchpad/qc-m13/. Never run git commands that write to the repo. If you need a scratch script that matches processes with pgrep, make sure its own command line can't match the pattern.

M13 fixes the hardening findings of an external audit (docs/proces/review-codex.md: findings 4, 8, 12, 14, 15, 17, 18, 19, 21, 22, 23). The implementation agent's brief: /private/tmp/claude-501/s/702723154598/scratchpad/m13log/brief.md. The milestone is `git log 2c32c5d..cb95478` (19 commits). The manager is watching the first CI run (Windows jobs are new); don't duplicate that.

The agent took these decisions itself; judge each:
1. Restricted Mode e2e: because @vscode/test-electron always passes --disable-workspace-trust, the `restricted` config launches VS Code through a generated launcher (node script that drops that argument, called from sh or .cmd) passed as `useInstallation.fromPath`, with top-level await `downloadAndUnzipVSCode` in .vscode-test.mjs. `npm run test:e2e` runs both configs; one suite now needs `--label e2e`.
2. mocha ^12.0.3 at top level plus `overrides: {"@vscode/test-cli": {"mocha": "$mocha"}}`.
3. Word count: an unclosed `<!--` outside code still hides the rest (and code after it); footnote definition markers stripped before parsing; only Han, Hiragana, Katakana, Thai segmented; counter about 3x slower (67 KB in 17 ms).
4. Dependabot ignores minor/major of @types/vscode.
5. Windows jobs set core.autocrlf off before checkout (no .gitattributes).
6. Palette targeting: `scribbler.selection.*` now follows the palette rule; new `scribbler.outlineSelection.*` keys back the outline's keybindings and context menu.
7. Export serialization keyed on the markdown output's real path only (two exports to different .md files sharing one pandoc target aren't serialized).
8. A Scroll parser timing test with a 9x factor between 1000 and 4000 markers.

Review, most important first:

1. **Does each fix close its finding?** Try to break them:
   - (4) writePolicy.ts: in-project links into `.git`, a dot folder, a section folder, onto scribbler.yaml; dangling links; link loops; a link as the final path component for atomic replace vs follow; case differences on macOS; a target whose parent doesn't exist yet; every write path (applyEdit rewrites, moves, new files, Delete Section cleanup, export, Pandoc, Save as Preset, project creation, .gitignore writes, Scroll saves, frontMatterWriter, import). Grep for writes that bypass `assertWritable`/`checkWrite`.
   - (8) pandocArgWrites/defaultsFileWrites against the real pandoc in a temp dir: spellings the agent listed, plus `--output` given twice, `-o -` (stdout), `--defaults` nested with `${.}`, `--data-dir`, a defaults file that sets `output-file` to a link out of the project, `--extract-media` into `.git`, `--log` onto a scribble. Does the temp-file publish leave temp files on failure or cancel?
   - (14) the Inspector's warnings and the select commit logic (src/webview/inspector.ts): mouse, Enter, Escape, blur, Tab, a value changed and changed back; does a real change ever get lost (blur on window close, selection change while a select is open)?
   - (15) palette targeting: can a palette command now hit a scribble the writer didn't expect (outline used last long ago, editor closed, a Scroll as active editor, a non-project editor active)? Do the context keys and the targets always agree?
   - (17) snapshot and serialization: deadlocks (a `project.run` inside another), a failed export releasing the per-path chain, memory of the chain map.
   - (18) linear parser equals the old parser on every input: write a differential test (old composite.ts from 2c32c5d vs new) over random and damaged marker sequences. Refresh mapping: a renamed member, a moved section folder, a member added to the Scroll, a manifest change, case-only path changes.
   - (21) word count: differential against the old counter on prose without code (must be equal), and on code, CJK, mixed scripts, emoji, links, footnotes, HTML comments; performance on a large chapter in the typing path.
   - (19, 23) workflows: every `uses:` pinned with a correct comment, permissions unchanged, the release workflow still works with two e2e configs, the restricted launcher on Linux under xvfb and in the release job, dependabot.yml schema. `npm ls` and the package-lock diff: nothing unexpected.
2. **Regressions** in paths M13 touched: the strict `realPathOf` (does anything that used to work now refuse, e.g. a project inside a symlinked home folder, a linked folder the docs support outside the project, a Scroll save, iCloud/Dropbox paths), exports, the Inspector, keybindings and menus (`when` clauses that used `scribbler.selection.*`).
3. **The decisions above**: wrong for the writer or the maintainer, or inconsistent with docs/agents/ux-conventions.md?
4. **Tests**: do the new tests test the fix? Flaky risks (timing ratio, polling for quiet reads)? Missing coverage that matters.
5. **Docs and CHANGELOG**: docs/ match the code; docs/agents/testing.md and release.md describe the two configs; no em-dashes.

Report at most 12 findings, most severe first. Each: severity (broken, wrong action, misleading, nit), file:line, what goes wrong, proof (script and output, or a precise trace), concrete fix. One line per category where you found nothing. End with a short "Out of scope" list.
```

De reviewer schreef differentiële tests: de oude en de nieuwe versie van een
functie naast elkaar, op dezelfde invoer. De nieuwe parser voor de Scroll gaf op
200.000 willekeurige en beschadigde reeksen markers precies hetzelfde resultaat
als de oude. De nieuwe controle op Pandoc-opties gedroeg zich bij elke
schrijfwijze die hij probeerde zoals Pandoc zelf. Geen enkele schrijfactie
omzeilde de nieuwe padcontrole.

Elf bevindingen. De belangrijkste:

- **Een defaults-bestand zonder extensie.** Pandoc leest bij `-d book` eerst het
  bestand `book`, en pas als dat niet bestaat `book.yaml`. Scribbler
  controleerde altijd `book.yaml`. Een onschuldig `book.yaml` liet dus een ander
  bestand door waarvan de uitvoer niet gecontroleerd werd. De reviewer bewees
  het met Pandoc zelf.
- **De knoppen in de titelbalk van de outline** volgden de nieuwe regel voor het
  commandopalet. Wie in een editor had geklikt en daarna op "+" in de outline,
  kreeg de nieuwe scribble na de scribble in de editor, niet na de gemarkeerde
  in de outline.
- **De woordtelling verloor tekst.** In gewoon proza zonder code liet `&lt;!--`
  de rest van de scribble verdwijnen uit de telling. En de nieuwe teller was
  vier tot acht keer trager, wat in een lange Scroll bij elke pauze in het typen
  voelbaar werd. De agent had "about 3x" gemeld.
- Verder: een Inspector die een niet-bevestigde keuze meenam naar een andere
  selectie, Delete Section dat pas na het verwijderen weigerde, en een paar
  kleinere punten.

## De eerste CI-run, en twee vragen

De eerste CI-run met de nieuwe jobs faalde op drie plaatsen: één nieuwe test op
Linux die afhing van timing, drie unit tests op Windows die Unix-paden
veronderstelden, en 34 e2e-tests op Windows. Bij die laatste zaten echte
productfouten, zoals een atomaire vervanging van `scribbler.yaml` die Windows
weigert als het bestand open is. Het plan zei: bij meer dan triviale fouten
beslist Lars. De manager raadde aan de unit tests nu te herstellen, de e2e-job
op Windows niet-blokkerend te maken en de rest in de backlog te zetten. Lars:

> Fix all of Windows now

Tegelijk had Dependabot, net geactiveerd, drie pull requests geopend voor grote
upgrades: TypeScript 7, @types/node 26 en markdown-it 15. De manager raadde aan
ze te sluiten en grote versies voortaan te negeren. Lars:

> Try them in M13's fix round

Fixbrief aan de implementatie-agent, letterlijk:

```text
QC fix round for M13. HEAD cb95478 is pushed. The first CI run failed: Linux e2e 297 passing / 1 failing, unit-windows 3 failing, e2e-windows 34 failing. The Windows e2e failures become their own milestone (M14) after this round; leave them alone here except where a point below names one. A reviewer checked your 19 commits: findings 4, 8 (except point 1), 17, 18, 19 and 23 held up under its differentials, and decisions 1, 2, 4, 5 and 8 are sound. Fix the points below, one commit each unless noted, same rules as before (stage by explicit path, no push, don't touch docs/proces/ or docs/backlog.md, check for a running e2e before starting one, and make sure any wait loop of yours can't match its own pgrep pattern: last round two of your watcher loops matched themselves and never ended, the manager killed them). The reviewer's scratch files are in /private/tmp/claude-501/s/702723154598/scratchpad/qc-m13/; reuse its differentials as tests where they fit. Each fix gets a test that fails before it, as before.

1. **Defaults file without extension.** src/extension/export/pandocPaths.ts ~100 always reads `NAME.yaml` for `-d NAME`. Pandoc 3.14 reads `NAME` when that file exists and only then tries `NAME.yaml` (reviewer: with both `e` and `e.yaml` present, `pandoc -d e` used `e`). Try `arg.path` first, then `${arg.path}.yaml`; the same for nested `defaults:`. Test with both files present and with only each one.

2. **The outline's toolbar follows the palette rule.** view/title commands get no argument, so New Scribble (and Add Section, Edit Export Presets' project pick) in the outline's own toolbar act on the editor's scribble when the editor was used last. Register toolbar-only command ids (hidden from the palette, same handlers) that count as outline use: the visible selection, else the active scribble. Document the toolbar in docs/outliner.md. E2E: followActiveEditor off, outline on A, cursor in B, toolbar "+" inserts after A.

3. **Word count speed.** wordcount.ts is 4-5x slower than before, 7-8x with a footnote definition (second parse in `withoutFootnoteMarkers`); the Scroll status bar (statusBar.ts ~177) recounts the whole Scroll every pause (1 MB: 147-267 ms). Drop the second parse (handle footnote markers in the token walk), add a fast path to the plain counter when the text has no `<`, `&`, backtick or `~~~`/indented-code risk (prove equality with a differential), and in the Scroll sum the members' known counts and recount only changed members. Report old/new timings at 67 KB, 250 KB, 1 MB.

4. **Word count correctness.** Comment and tag stripping runs on markdown-it `text` tokens, which are already entity-decoded: `Write &lt;!-- to open a comment. Then many more words follow here.` counted 11 before and 1 now, prose without code. Strip comments and tags only from `html_inline`/`html_block` content; text tokens are literal. Reverse your decision on an unclosed `<!--`: pandoc shows it and everything after it, so it hides nothing (update the existing test that required hiding, and docs/metadata.md). Rerun the old/new differential over every repo .md file and report the changes; prose without code, HTML or entities must be equal.

5. **realPathOf throws on every non-ENOENT error.** fsUtil.ts ~223-231. Keep strict throwing for the write checks. Give read-side callers (the import reader ~111-113 and ~378, ad hoc export's `realRelative` in exportCommands.ts ~229) a variant that turns errors into a UserError with a readable message, never a raw ELOOP/ENOTDIR. Tests for both sides.

6. **Delete Section checks after removing.** sectionCommands.ts ~171 runs `assertWritable` on the folder after `applyEdit` removed the section, so a refusal says Scribbler won't write while the section is gone. Check inside the build callback before the manifest write (refuse the whole delete), or skip only the folder cleanup with a log line and a message that says the section was removed and the folder left in place. Pick the first unless it's awkward; test it.

7. **Save as Preset through a link.** exporter.ts ~638 (`presetOutput`) / ~658 (`saveAsPreset`) check declared rules only: an ad hoc export to `build/x.md` with `build -> draft` gets Save as Preset offered and saved, then refused on replay. Run what replay runs (`checkWrite(..., 'replace')` plus `outputProblem` on the real path, as `checkReallyInside` does) before offering or saving. E2E.

8. **Inspector select survives a selection change.** src/webview/inspector.ts ~283 `renderSelect` skips the redraw when the field JSON is unchanged, so an uncommitted keyboard choice (`browsing`) carries over to a new selection with the same status and is committed there on blur. On a selection change, reset the browsing state and redraw (or key `drawn` on the selection). happy-dom test.

9. **Tests for the new context keys.** Expose `outlineSelectionFlags` in the test API and assert both key families with the editor as last surface (the Delete / Cmd+Backspace keybindings and the context-menu Merge use `scribbler.outlineSelection.*`). Add a happy-dom test for a select opened from the keyboard (Space / Alt+Down) and picked with Enter, and say what you found about whether that pick commits immediately or only on blur; it must commit on Enter.

10. **Export order.** exporter.ts ~299 `oneAtATime`: the slot is taken after async checks, so two quick exports can join in the other order. Take the slot synchronously at the start of `runExport` (keyed on the declared output, resolved inside), or make the doc comment true some other way. One line in docs/export-and-pandoc.md that two presets writing one Pandoc file through hand-written `-o` aren't serialized.

11. **Small things** (one commit): compositeFileSystem.ts ~930 the `titleOf` doc comment ended up above `viewKey`; put it back. The restricted launcher's node wrapper should pass SIGTERM/SIGINT on to the VS Code child.

12. **CI failures that aren't Windows e2e.**
    - Linux and Windows: the new e2e "The Scroll: a change outside the view reads nothing" timed out in waitFor (5000 ms) at out/suite/scroll.test.js:367. Make it deterministic (wait on an event or the activity counter reaching a known state, not on quiet time). Run it 10 times locally.
    - unit-windows, src/core/git/project.test.ts: (a) "does not replace autosaves that are on a remote": `git init -q --bare C:\...\Temp\C:\...\Temp\scribbler-git-…-remote.git`, a path joined onto an absolute path; (b) "offers the repository scope as the larger repository when the project is inside one": deep-equal fails, probably a path compare (case, separators or 8.3 short names like RUNNER~1; compare real paths); (c) "looks further than one page of matching trailers (a[b]*.^$)": `*` isn't allowed in Windows file names; keep the test's intent with characters Windows allows on win32 (e.g. `a[b].^$+`), and keep `*` on other platforms.
    The manager pushes and reports CI; you can't see it.

13. **Dependabot major upgrades** (the owner asked to try them in this round). Dependabot opened three PRs: typescript 6.0.3 → 7.0.2, @types/node 22.20.7 → 26.6.11, markdown-it 14.3.3 → 15.0.3. For each, separately: install it locally (`npm install -D …` / `npm install …`; approved for these three only), run lint, typecheck, unit, build, package and the full e2e. Commit it (`Update <package> to <major>`) only if everything passes without weakening tests; otherwise revert it completely (package.json and package-lock.json) and report why. Judgement calls: @types/node should match the Node major of the VS Code/Electron version in `engines.vscode`, not the newest Node: if 26 is newer, don't take it, and add a Dependabot ignore for @types/node majors with a comment why. markdown-it 15 feeds the word count, links, export and the Scroll: read its changelog, and report any changed output in the golden files. TypeScript 7: check that `npm run typecheck`, eslint's TS parser and esbuild all work with it. Do not touch the PRs on GitHub; the manager handles them.

Report back with the commit list, what changed, the test per point and whether it failed before the fix, the word-count timings and differential, the outcome per upgrade, and the verification tally (chain after every commit; e2e for the suites touched and the full suite once at the end).
```

Zestien fix-commits:

- `26c417a` Read a defaults file by its name before adding .yaml
- `c57a0a1` Let the outline's toolbar act on the outline
- `623cfb7` Take comments and tags out of raw HTML only in the word count
- `f3af72a` Make the word count fast again, in the Scroll too
- `3c6270d` Explain in words why a path read for import or export can't be
  followed
- `79888fc` Check a section folder before Delete Section changes scribbler.yaml
- `f0efc48` Check a preset's output through links before Save as Preset saves it
- `a57dd0f` Redraw the Inspector's selects when the selection changes
- `82d8638` Test both selection key families with the editor as last surface
- `3778f10` Apply a pick from a select's list that a key opened right away
- `5bcf402` Take an export's place in its output's queue when it starts
- `7db567e` Tidy two leftovers: titleOf's comment, signals in the trust wrapper
- `dab13f7` Make the Scroll's outside-change test independent of the watcher
- `b60262f` Fix three git project tests that assumed POSIX paths
- `6a0f7ba` Keep Dependabot from proposing @types/node majors
- `2e3f931` Update markdown-it to 15

Van de drie upgrades bleef er één over. markdown-it 15 veranderde niets aan de
uitvoer: de agent vergeleek beide versies op alle 129 markdown-bestanden in de
repository. TypeScript 7 viel af omdat de linter het nog niet ondersteunt.
@types/node 26 viel af omdat VS Code 1.140 Node 24 gebruikt; de types moeten die
versie volgen, niet de nieuwste.

CI op de fix-commits (2e3f931): Linux en macOS groen, met 306 e2e-tests en 4 in
Restricted Mode. Windows bleef rood: twee unit tests (andere dan de drie die
hersteld werden) en 35 e2e-tests. Die gaan naar M14.

## Reflectie

- Differentiële tests waren de sterkste controle van deze mijlpaal. Een
  herschreven functie die sneller moet zijn maar hetzelfde moet doen, test je
  het best door oud en nieuw naast elkaar te zetten. De reviewer vond zo dat de
  parser klopte, en dat de woordtelling dat niet deed.
- Een agent meet zijn eigen werk optimistisch. "About 3x" bleek vier tot acht
  keer, en precies in het geval waarvoor bevinding 18 bestond: een lange Scroll.
  De agent had zijn meting niet verzonnen, maar koos een gunstige tekst.
- De vraag om alles nu op te lossen, ook Windows, liet zien wat een eerste
  CI-run op een nieuw platform oplevert: 34 fouten in een suite die op Linux en
  macOS groen was. Zonder die job had niemand geweten dat Scribbler op Windows
  bij het opslaan van het projectbestand kan falen.
- De manager raadde twee keer iets anders aan dan Lars koos (Windows, en de
  upgrades). Het advies woog kosten af; Lars koos volledigheid. De upgrades
  toonden dat proberen weinig kost als de regel streng is: alleen nemen wat alle
  tests haalt.
- Wachtlussen die zichzelf vinden, zijn een kleine maar typische fout: de agent
  controleerde zijn wachtvoorwaarde niet tegen de omgeving waarin ze draaide. De
  manager zag het pas omdat hij voor een nieuwe e2e-run controleerde of er nog
  een liep.
