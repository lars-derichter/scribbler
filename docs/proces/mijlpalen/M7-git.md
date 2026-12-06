# M7: Save points met git

## Opdracht

Lars voegde de git-integratie toe tijdens de intake, als nagedachte: "user
friendly git integration. Configurable as autosave (with a timer) or manual save
points. With a rollback/undo wrapper around the git commands." Een schrijver die
nooit met git werkte, moet save points kunnen maken, zijn geschiedenis zien en
teruggaan, zonder één git-term te moeten begrijpen. De regel boven alle andere:
nooit een woord verliezen en nooit iets aanraken buiten de projectmap.

De manager gaf de agent de brief als bestand en een korte startprompt met lessen
uit M5 en M6. Startprompt, letterlijk:

```text
Read your full brief at /private/tmp/claude-501/s/702723154598/scratchpad/brief-M7.md and follow it exactly. It is your task: implementing milestone M7 (git save points) of the Scribbles VS Code extension in /Users/lars/-work/programming/vscode-scribbles. M6 (export) is finished and pushed (HEAD 1739876); the tree is clean. Notes from M5/M6 that matter for you: the shared "Scribbles" log output channel is `Services.log`; `UserError(message, actions, level)` with level 'warning' | 'error'; message buttons run through `guard`; `writeTextAtomic(uri, text, root)` and `writeNewFile` take a required project root and refuse targets that leave the project through a link (`assertInsideProject`, `isInsideReally`, `realPathOf` in src/extension/fsUtil.ts) — use them for every file you write (.gitignore included); section folders starting with `.` are refused by the manifest parser; workspace trust handling and `capabilities.untrustedWorkspaces` exist from M6 (src/core/pandoc.ts trust gate, package.json) — extend them, don't duplicate; M6's QC found that text written to `.git/config` executes code, so never write into `.git/` yourself except through git commands. The undo snapshot store for split/merge is src/extension/project/undo.ts (unrelated to git undo; don't merge the concepts, but make sure a git restore does not leave a stale split/merge Undo button that could act on restored files: its hash checks should refuse, verify that). Run nothing else in parallel with the e2e suite. Do not push, do not install dependencies (if you think you need one, stop and report), do not touch docs/proces/. Finish with the report described in the brief.
```

Brief aan de implementatie-agent (Opus), letterlijk:

```text
You are the implementation agent for milestone M7 (git save points) of "Scribbles", a VS Code extension in /Users/lars/-work/programming/vscode-scribbles. Read AGENTS.md, docs/plan.md ("Git safety rules" under Key semantics, and the Requirements table), docs/proces/01-intake.md section "Tussenkomst: git-integratie" (the user's own words and answers; read-only, never edit docs/proces/), docs/architecture.md, docs/agents/ux-conventions.md (mandatory), docs/agents/testing.md, docs/agents/manifest-schema.md. Then read the code you build on: src/core/manifest/, src/core/wordcount.ts, src/core/project.ts, src/extension/project/ (Project, ProjectManager, `project.run`, transaction.ts), src/extension/statusBar*, src/extension/metadata/frontMatterWriter.ts (safe writes), the export code from M6 (output channel "Scribbles", workspace-trust handling, `execFile` use) and the existing commands.

The user asked for "user friendly git integration. Configurable as autosave (with a timer) or manual save points. With a rollback/undo wrapper around the git commands." A writer who has never used git must be able to make save points, see their history and go back, without ever seeing a git term they need to understand. The overriding rule: never lose a word and never touch anything outside the project folder. Every operation either completes or leaves the repo, index and files as they were.

## Model and terms (UI never says "commit", "HEAD", "revert" or "branch" except in the output channel log)
- **Autosave**: a commit made by the timer. Message `Autosave`, trailer `Scribbles-Autosave: <project path relative to the repo root, '.' at the root>`.
- **Save point**: a named commit. Subject = the name the writer gives, optional description as body, trailer `Scribbles-Save-Point: <project path>`.
- All other commits that touch the project folder are shown in the history as plain entries ("Changed outside Scribbles"), never squashed or rewritten.

## Core: `src/core/git/` (no `vscode`, no direct `child_process`)
- A typed wrapper over an injected runner `run(args: string[], options?: {cwd, input, env}) => Promise<{stdout, stderr, code}>`. Everything else is pure: argument building, parsing (`git log` with a NUL-separated `--format`, `status --porcelain=v2 -z`, trailers via `%(trailers:key=...,valueonly)`), squash eligibility, history model (save points with their autosaves grouped), word deltas.
- The runner implementation lives in `src/extension/git/` (`execFile('git', args, {cwd})`, no shell, never a command string; `GIT_TERMINAL_PROMPT=0`; output size limit; timeout). Unit tests run the core against real temporary repos with a Node runner defined in the test files, isolated from the developer's config (`GIT_CONFIG_GLOBAL=/dev/null`, `GIT_CONFIG_NOSYSTEM=1`, author/committer via env).
- **Committing without touching the user's index or other files**: build commits with plumbing. Use a temporary index (`GIT_INDEX_FILE` in a temp dir): `read-tree HEAD`, `add -A -- <project path>`, `write-tree`, `commit-tree -p HEAD`, then `update-ref HEAD <new> <old>` (compare-and-swap: fails if HEAD moved). Then bring the real index in line for the project paths only (e.g. `reset -q -- <project path>`). Files and index entries outside the project folder must be byte-identical before and after (test this with a staged change and an unstaged change outside the project). If you find a simpler way that keeps these invariants, use it and explain it in the report.
- **Squash** (when a save point is made): first capture pending changes (as above). Then take the maximal run of commits directly below HEAD that (a) carry `Scribbles-Autosave` with this project's path, (b) are not reachable from any remote-tracking ref (`rev-list HEAD --not --remotes`), (c) are not merges. If the run is non-empty, the save point is `commit-tree <HEAD^{tree}> -p <parent of the run>` with the save point message, swapped in with `update-ref` compare-and-swap. The tree is unchanged, so the working tree and index are not touched. Otherwise the save point is a normal (possibly empty-diff, `--allow-empty` equivalent) commit. Autosaves of another project in the same repo stop the run.
- **Undo last save point** = restore the project folder to the save point before the last one, as a new commit `Undo "<name>"` (trailer `Scribbles-Save-Point`), after capturing pending changes in an autosave so they stay recoverable. Refuse when there is no earlier save point.
- **Restore project to a save point**: capture pending changes, then replace the project subtree with that save point's subtree (files added since are removed, deleted files come back), as a new commit `Restored "<name>"`. Do it in the temporary index (`read-tree` of HEAD, then replace the project prefix with the save point's subtree), commit-tree, update-ref, then update the working tree for the project paths only (`git restore --source=HEAD --staged --worktree -- <project path>` or equivalent; check that it removes files absent in the source). History is never rewritten here.
- **Version of one scribble at a save point**: find the file by node id in that commit's `scribbles.yaml` (filenames change on rename), read the blob. Word count of a commit = total words of the non-trash sections in that commit's manifest; cache per commit sha.
- Preconditions checked before every write operation, each with its own clear refusal: git not installed, not a repo, detached HEAD, merge/rebase/cherry-pick/revert in progress, no commit identity configured ("Set your name and email for git first." with a button that opens the git docs on configuring user.name/user.email), HEAD moved during the operation (compare-and-swap failed: tell the writer nothing was changed and to try again).

## Extension
1. **Repo init and scoping.** Detect the repo containing the project folder (`rev-parse --show-toplevel`); the project may be the root or a subfolder of a larger repo. No repo: the Save Points view shows welcome content "This project has no history yet." with `Start Tracking History` (= `git init`, a `.gitignore` with `build/` and `.DS_Store` if none exists, and a first save point "Start"). Never init inside an existing repo.
2. **Autosave timer.** Manifest `git: {autosave: boolean, intervalMinutes: number, pushOnSavePoint: boolean, pullOnOpen: boolean}` (extend the schema with parse/serialize tests and manifest-schema.md; defaults: autosave true, 10, false, false). The timer commits only when `status --porcelain -- <project path>` is non-empty, only from saved files on disk (unsaved editor text is not committed; say so in the docs), never while a precondition fails (then it pauses and the status bar shows why in its tooltip). Runs inside `project.run` so it serializes with other edits. User setting `scribbles.git.enabled` (default true) switches all git features off.
3. **Save points.** Command `Create Save Point…` (palette, Save Points view title bar, status bar click): input box for the name (required, prefilled empty, placeholder "e.g. Finished chapter 3"), then an optional description. Status bar item: `$(history) Saved 4 min ago` (time since the last autosave or save point; `$(history) Unsaved changes` style hint in the tooltip when the project has changes not yet captured), click = Create Save Point.
4. **Save Points view** (tree, in the Scribbles container below the Inspector, when `scribbles.hasProject`): newest first. Top item "Changes since <last save point>" when there are autosaves or pending changes (expandable to the autosaves). Each save point: name, description = relative time and word delta (`+345 words`, `−20 words`), tooltip with full date, description and changed files. Outside commits shown muted. Click on a save point: multi-file diff of the project between that save point and the one before (`vscode.changes`), using a read-only content provider for old versions (scheme `scribbles-git`). Context menu: `Restore Project to This Save Point…` (modal confirmation that names the save point and says the current state stays in the history), `Compare with Current`.
5. **Restore one scribble.** Scribble context menu and editor title/context: `Show Earlier Versions…`: quick pick of save points where the scribble's text differs (name, relative time, word delta), opens a diff (earlier version left, current right) with a `Restore This Version` action in the diff editor's title bar. Restoring replaces the current file text through the safe writer as an editor edit when the file is open (so Ctrl+Z works) or an atomic write otherwise; it does not commit by itself.
6. **Undo.** `Undo Last Save Point` (palette, view title overflow) with a modal confirmation naming the save point.
7. **Push and pull.** `pushOnSavePoint`: after a save point, if the branch has an upstream, `push` (never `--force` or `--force-with-lease`); the timer never pushes. If the project is a subfolder of a larger repo, the first push asks once (per workspace, stored) because it pushes the whole branch. Push rejected (non-fast-forward): message explaining the remote has newer changes and offering `Get Latest Changes`. `pullOnOpen`: on project open, `fetch`, then fast-forward only (`merge --ff-only @{u}`); diverged or local changes in the way: stop and explain in plain words, change nothing, offer `Show Output`. Network operations run with progress in the status bar, never block activation, and time out. Credentials: rely on the user's credential helper or ssh agent; with `GIT_TERMINAL_PROMPT=0` an auth failure becomes a clear message (document it).
8. **Workspace trust.** Running git in an untrusted folder can execute code (hooks, `core.fsmonitor`, other config). In an untrusted workspace all git features are off; the Save Points view says why, with a button that opens the trust dialog. Extend the existing `capabilities.untrustedWorkspaces` description.
9. Everything that runs git logs the full command and stderr to the "Scribbles" output channel. Failures show a plain message with `Show Output`.

## Tests
- Unit (real temp repos): autosave commits only project paths; user's staged and unstaged changes outside the project are byte-identical afterwards; squash of a run of autosaves; no squash across a pushed autosave (create a bare remote), across an outside commit, across another project's autosave, across a merge; compare-and-swap failure leaves everything unchanged; undo; restore project (added file removed, deleted file back, outside files untouched); scribble version lookup across a rename; word deltas; every precondition refusal; parsing of log output with names containing newlines, quotes and non-ASCII; init writes .gitignore and the first save point.
- E2E (a temp copy of a fixture project; never create a `.git` inside the repo's own tree; git config isolated through the test environment): Start Tracking History; autosave via a test-API trigger (no waiting for the timer); create save point squashes; Save Points view items (labels, descriptions); restore project and file contents on disk afterwards; show earlier versions + restore this version (open document edited, dirty); undo last save point; push to a local bare remote; pull on open fast-forwards and refuses on divergence with the message; git features off in an untrusted workspace if testable, else a unit test of the gate.

## Commit points (on main, in order, each green)
1. `Add git CLI wrapper`
2. `Add repo init and project scoping`
3. `Add autosave timer`
4. `Add named save points with autosave squash`
5. `Add undo and restore commands`
6. `Add save point timeline view`
7. `Add push on save point and pull on open`

Trailer: blank line + `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do NOT push. Do not touch docs/proces/. Do not install dependencies; if you think you need one, stop and report. Never run git commands that change this repository (the Scribbles repo itself) other than your own commits at the commit points; all experiments go in temp repos under the scratchpad /private/tmp/claude-501/s/702723154598/scratchpad/m7/.

## Docs
New `docs/git-save-points.md` (task-oriented, for writers who don't know git: turn on history, save points vs autosaves, see what changed, go back for one scene or the whole project, undo, working across two computers with push and pull, what Scribbles never does: force-push, rewrite pushed history, touch files outside the project; the trust note; a short "for git users" section mapping each action to what happens in git). README features, CHANGELOG, docs/architecture.md, docs/agents/manifest-schema.md.

## Done means
Full chain green (`lint`, `format:check`, `typecheck`, `test`, `build`, `test:e2e`), coverage ≥ 90% on `src/core/`, e2e green 5 times in a row (report the tally), `git status` clean.

## Report back
Commits; verification incl. the tally; decisions the brief left open, with reasons (especially any deviation from the plumbing approach); anything fragile or not verified in a real UI.
```

## Resultaat

Zeven commits, volgens de commit points:

- `2f1ed25` Add git CLI wrapper
- `ed65738` Add repo init and project scoping
- `4bb0b2e` Add autosave timer
- `3407f5c` Add named save points with autosave squash
- `7975cda` Add undo and restore commands
- `a2048e5` Add save point timeline view
- `22fa522` Add push on save point and pull on open

780 unit tests, die tegen echte tijdelijke repositories draaien, en 186
e2e-tests. Coverage van `src/core/` 99,3%.

De kern bouwt commits met _plumbing_: een tijdelijke index, `commit-tree`, en
`update-ref` met de oude waarde erbij. Die laatste is een compare-and-swap: als
een ander programma (de git-extensie van VS Code, een terminal) intussen een
commit maakte, verandert er niets en krijgt de schrijver de vraag het opnieuw te
proberen. De index van de gebruiker en bestanden buiten het project blijven zo
onaangeroerd; de unit tests controleren dat ze byte voor byte gelijk blijven.

De manager las de plumbing zelf na voor hij verder ging, en draaide de keten en
de e2e-suite vijf keer. Vier keer groen, één keer rood: een test uit M5 (de
selectie na het heropenen van de zijbalk) verliep na vijf seconden. Die ging mee
naar de fixronde.

Beslissingen van de agent die de manager overnam:

- **Autosave pas na het eerste save point.** De standaardwaarde is aan, maar de
  timer wacht tot de schrijver zelf een eerste save point maakt. Zo voegt
  Scribbles nooit ongevraagd commits toe aan een repository die het niet zelf
  startte.
- **Restore als nieuwe commit.** Eerst bewaart Scribbles de huidige toestand als
  autosave, daarna bouwt het de herstelde versie in een tijdelijke index. Lukt
  het bijwerken van de bestanden niet, dan gaat alles terug naar die autosave.
  Geen enkele versie gaat verloren.
- **Pull weigert een fast-forward die bestanden buiten het project raakt.** In
  een grotere repository zou een fast-forward ook andermans bestanden wijzigen.
- **"Eén keer vragen" voor push vanuit een grotere repository bewaart alleen een
  ja.** Een druk op Escape mag geen blijvend nee worden.
- **De Save Points-view start dichtgeklapt**, wat ook flaky focus-tests van de
  outline oploste.

## Review

QC-brief, letterlijk:

```text
You are the QC reviewer for milestone M7 (git save points) of "Scribbles", a VS Code extension in /Users/lars/-work/programming/vscode-scribbles. Read-only review: do not edit repo files, do not commit, do not push, do not install anything, and do NOT run the e2e suite (another process is running it in a loop; running it concurrently corrupts both). Unit tests (`npx vitest run src/core/git`), git and scratch scripts are fine; put scratch files and scratch repos only under /private/tmp/claude-501/s/702723154598/scratchpad/qc-m7/. Never run git commands that write inside the Scribbles repo itself (only read: log, show, diff).

Read AGENTS.md, docs/agents/ux-conventions.md, docs/plan.md ("Git safety rules"), the implementation brief at /private/tmp/claude-501/s/702723154598/scratchpad/brief-M7.md, docs/git-save-points.md, then review the M7 diff: `git diff 1739876..22fa522 -- src/ test/ package.json`. The core requirement: git integration must be user friendly and must NEVER lose the writer's work or touch anything outside the project folder (other files in a larger repo, the user's staged changes, other branches, pushed history).

780 unit tests and 186 e2e tests pass, so don't report coverage in general. Decisions already accepted (don't report unless they cause a concrete bug): autosave only starts after the first save point; restore/undo are new commits carrying the save point trailer; pull refuses a fast-forward that touches files outside the project; "ask once" before pushing from a larger repo stores only a yes; push also runs after restore/undo; pull holds the project lock during fetch; history capped at 1000 commits; Save Points view starts collapsed; the untrusted-workspace gate is unit-tested only (e2e disables trust).

Look for what the tests miss, in this priority order:
1. DATA LOSS: any path where uncommitted work, a file outside the project, the user's index entries, an unpushed non-autosave commit, or a pushed commit is lost or rewritten. Think about: the squash (autosaves interleaved with commits made by other tools or the VS Code git extension, autosaves of another project in the same repo, a branch switched between autosaves, an autosave that was pushed via another tool, an autosave trailer forged in a user commit message, reflog), restore with dirty editors in VS Code (unsaved buffers vs disk), restore while a file is open and then saved by VS Code after restore (stale buffer overwrites restored file?), restore of a project whose manifest or folders were renamed, the rollback path in restoreTo, `read-tree -m -u` refusing halfway, files ignored by .gitignore (are they deleted or kept on restore?), untracked files in the project, symlinks and submodules inside the project, case-only renames on macOS, nested repos, project at repo root vs subfolder, empty folders, a project folder name with spaces/unicode/leading dash.
2. SECURITY: workspace trust gate (can any command, timer, view refresh or pull-on-open run git in an untrusted workspace, including before trust is evaluated or via the test API?), argument injection (refs, names, paths, save point names starting with `-`, names with newlines or trailer-like lines in descriptions forging trailers), env leakage, GIT_DIR/GIT_WORK_TREE from the environment, hooks running (commit-tree does not run hooks; does anything else, e.g. merge --ff-only post-merge, push pre-push?: report whether that's acceptable given trust).
3. BUG: autosave timer semantics (interval changes in the manifest, multiple projects, window focus, while a save point or restore is running, timer after git disabled), status bar, the Save Points view (refresh after external commits, outside entries), versions found by node id across renames and trash, word deltas, push/pull result handling and messages, git error messages mapping (gitErrors.ts), the split/merge Undo interplay.
4. UX: violations of ux-conventions, jargon a non-technical writer would not understand (the target user is a writer, not a developer), confusing labels, modals that should not be modal or vice versa, missing progress, wrong message levels.
5. ROBUSTNESS: index.lock contention with VS Code's built-in git extension, timeouts, large repos, unhandled rejections, Windows paths (reason only).

Prove each data-loss or bug finding with a scratch script against the real core functions (src/core/git, use testkit.ts helpers and real temporary repos) or a precise trace through the code. Report at most 12 findings, most severe first. For each: file:line, label (DATA-LOSS, SECURITY, BUG, UX, ROBUSTNESS, NIT), the concrete scenario with steps → actual vs expected (with the proof), and a suggested fix in one or two sentences. Skip style preferences.
```

Twaalf bevindingen, elk met een script tegen de echte kern en tijdelijke
repositories. De manager draaide het bewijs voor de ernstigste zelf opnieuw. De
vier zwaarste:

- **Restore en pull overschreven genegeerde bestanden.** Sinds git 2.35
  vervangen `read-tree` en `merge` bestanden die in `.gitignore` staan zonder te
  vragen. Een privébestand dat nooit in een commit zat, verdween bij het
  herstellen van een oud save point: niet in de geschiedenis, niet in de reflog.
  Precies het soort verlies dat de brief verbood, via een standaardgedrag van
  git dat weinig mensen kennen.
- **De squash herschreef een commit van de gebruiker.** De kern herkende een
  autosave aan de trailer `Scribbles-Autosave`. Wie een autosave amendeert in VS
  Code met een wijziging buiten het project, houdt die trailer. Het volgende
  save point slokte die commit op.
- **Git zocht een repository boven de vertrouwde map.** Wie `/x/roman`
  vertrouwt, vertrouwt `/x` niet, maar git gebruikte de repository in `/x`, met
  haar hooks en instellingen. In het gewone geval, een dotfiles-repository in de
  thuismap die alles negeert, zat de schrijver vast: Start Tracking History
  weigerde ("heeft al een geschiedenis") en een save point mislukte met "zie de
  uitvoer".
- **Een hernoemde projectmap verloor haar hele geschiedenis** in een grotere
  repository, omdat trailers en logs aan het oude pad vastzitten.

Verder: een groot `intervalMinutes` liet de timer overlopen (elke milliseconde
een autosave), geërfde `GIT_DIR`- en `GIT_INDEX_FILE`-variabelen konden git naar
een andere repository sturen, een time-outmelding kon nooit verschijnen, de
schrijver zag "origin" en "remote", en de bevestiging van Undo Last Save Point
zei niet dat ook de tekst sinds het vorige save point teruggaat.

De manager nam alle twaalf bevindingen over en legde voor de ruimere gevallen
zelf de richting vast: geen repository boven de projectmap zonder toestemming,
een verplaatst project melden in plaats van volgen, en nooit de verwijdering van
de oude map committen, want die ligt buiten het project.

## Tussenkomst: CI rood

Intussen liep CI op de gepushte M7-commits, en die werd rood op beide
platformen. Alle 780 unit tests slaagden, maar vitest meldde onafgehandelde
`EPIPE`-fouten: de testkit schreef naar de invoer van een git-proces dat al
gestopt was. Lokaal trad het nooit op. De runner van de extensie had de bewaking
al, de testkit niet. De manager stuurde het als hoogste prioriteit naar dezelfde
agent, met de vraag het als eerste en aparte commit te maken, en pushte die
commit alleen, zonder de rest van de fixronde. CI werd weer groen voor de
fixronde klaar was.

## Fixronde

Fixbrief, letterlijk (de twee berichten na elkaar):

```text
M7 fix round. A QC reviewer found the issues below; I re-ran its proof for #1 and confirmed it. Proof scripts: /private/tmp/claude-501/s/702723154598/scratchpad/qc-m7/s1.ts..s4.ts (read them; do not write there). Same rules as your brief: one concern per commit, imperative subjects, Co-Authored-By trailer, tests for each fix (unit against real temp repos where possible), docs updated (docs/git-save-points.md, CHANGELOG), do NOT push, do not touch docs/proces/, ask before installing anything. Run lint/format/typecheck/unit after each fix and the full e2e suite 5 times at the end. Report per finding: commit, what changed, test added.

1. DATA-LOSS. Restore (project.ts:626, `read-tree -m -u`) and pull (`merge --ff-only`, :1017) overwrite ignored, never-committed files in the project (git overwrites ignored files by default). Before read-tree, find ignored files in the project (`ls-files -o -i --exclude-standard -z -- .`) and refuse, changing nothing, when one collides with a path in the target tree (as a file, or as a parent folder of a file in it). Name the file in the message. For pull use `--no-overwrite-ignore` or the same check. Proof in s1 section C.
2. DATA-LOSS (history). The squash (project.ts:509-519) rewrites any unpushed commit whose message carries the autosave trailer, e.g. after `git commit --amend` reusing the message with an outside change. Squash only commits whose message is exactly `autosaveMessage(projectPath)` and that change nothing outside the project.
3. SECURITY/BUG. Repo discovery walks above the trusted workspace folder (a dotfiles repo in $HOME that ignores `*` leaves the writer stuck; an outer repo's hooks or fsmonitor run without that folder being trusted). By default, never use a repository whose top is above the workspace folder: set GIT_CEILING_DIRECTORIES to the workspace folder's parent. Ask once (modal, stored in workspaceState per project, a yes only, like your push approval) whether to use an outer repository found without the ceiling. If the writer says no, the project counts as having no history, and Start Tracking History creates a repo in the project folder. Also: when a save point or autosave would skip project files because they are ignored (`add -A` fails or skips them), refuse with a clear message naming them, not "see the output".
4. BUG. Renaming or moving the project folder inside a larger repo hides its whole history (trailers and `-- .` are tied to the old path). Don't try to follow it. Detect it: no history under the current path, but Scribbles trailers exist for other paths whose scribbles.yaml is gone from the current tree. Then show a clear line in the Save Points view and the docs ("Earlier save points were made when this project was in "book"; Scribbles can't follow a moved project"). Never commit the deletion of the old folder (that is outside the project).
5. BUG. A large `intervalMinutes` overflows setTimeout (> 2^31-1 ms becomes 1 ms, so autosave runs constantly). Validate 1..1440 in the manifest parser (parse error/diagnostic, like the other fields) and clamp in the timer as well.
6. ROBUSTNESS. In pull, `merge --ff-only` is not retried on index.lock, and every failure becomes "changes are in the way". Run it through gitIndex, map isIndexLocked to "Another program is using the project's history right now. Try again in a moment.", and lengthen the retry window to a few seconds in total.
7. SECURITY. src/extension/git/runner.ts passes the parent's GIT_* environment through (GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE, GIT_OBJECT_DIRECTORY, GIT_CONFIG_*, GIT_CEILING_DIRECTORIES other than ours, etc.). Strip them before adding options.env (testkit's baseEnv already does this); unit-test the env builder.
8. BUG. remoteCommands.ts:77-94: the timeout message can never appear, because withGitErrors already turned GitSpawnError('timeout') into a UserError. Fix the nesting or handle the timeout in gitUserError; test it.
9. UX. Remote names and the word "remote" reach the writer ("Send the save points of Novel to origin?", "origin has newer changes", "has no remote"). Use the host from the remote URL (e.g. "github.com"), falling back to "the server", and "isn't connected to a server".
10. UX. Undo Last Save Point also takes out the text written since the previous save point, and the modal doesn't say so. Keep the name, but make the modal say it plainly: "Your project goes back to how it was at "Y" (−n words). Everything written since stays in the history: you can restore it." Include the word delta if cheap.
11. NIT. A nested git repo (gitlink) inside the project always counts as a change and is never saved. Leave it out of the change count and say in the tooltip/docs that the folder has its own history, which Scribbles doesn't keep. Also document that in a larger repo Scribbles writes no .gitignore, so build/ exports get saved unless the writer ignores them.
12. NIT. `gitTestEnv` (runner.ts:46) is unused: remove it.
13. FLAKY E2E (found in my 5-run loop: 1 failure out of 5, run 2). merge.test.ts, "the selection flags and palette Merge count a visible selection only": after `scribbles.outline.focus` reopens the sidebar, `waitFor(() => api.selectionFlags().multipleScribbles === true)` (line 191) timed out after 5 s. This may come from the Save Points view now sharing the container. Find the cause. If the extension doesn't recompute the selection flags when the view becomes visible again, fix that; if it's VS Code not restoring the selection, make the test reselect explicitly. Don't just raise the timeout.

Order: 1, 2, 3, 7 first (safety), then the rest.
```

```text
Add #14, highest priority, its own commit first: CI on the pushed M7 commits (run 47650904901) is red on both ubuntu and macOS. All 780 unit tests pass, but vitest reports 4 to 6 "Unhandled Errors: write EPIPE" ({errno:-32, code:'EPIPE', syscall:'write'}) and fails the run. Likely cause: src/core/git/testkit.ts:62 calls `child.stdin?.end(options.input ?? '')` without `child.stdin.on('error', ...)` (the extension runner has that guard), so a git process that exits before reading stdin raises EPIPE. Fix it and make sure no other spawn path (including the git error paths in project.test.ts) can raise an unhandled stdin error. It doesn't reproduce locally, so check by reasoning and, if you can, a test where git exits early with input given (e.g. a failing command with large input). Commit it before the other fixes so I can push it on its own.
```

Vijftien fix-commits door dezelfde agent:

- `211c6e5` Ignore EPIPE on stdin in the test git runner
- `58f5948` Refuse restore and pull over ignored files in the way
- `a6b4969` Squash only exact, project-only autosaves
- `357ad29` Ask before using a repository above the project
- `04a55bf` Refuse save points that would leave out ignored scribbles
- `2a0f430` Remove the unused gitTestEnv hook
- `e3df235` Strip inherited GIT\_ variables from git's environment
- `50ccea6` Say where a moved project's save points were made
- `5ee2759` Keep the autosave interval between 1 and 1440 minutes
- `ffcbd46` Retry the pull's merge while the index is locked
- `5400c68` Show the timeout message for slow remotes
- `5371755` Name the server by its host in remote messages
- `3a0e8c7` Say what Undo Last Save Point takes out
- `4ad8cc0` Leave nested repositories out of the change count
- `067a80d` Reselect in the merge test when reopening drops the selection

De belangrijkste:

- **Genegeerde bestanden in de weg:** restore en pull lijsten eerst de
  genegeerde bestanden in het project op en weigeren, zonder iets te wijzigen,
  als er één staat waar de doelversie een bestand of map heeft. De melding noemt
  het bestand. Een mutatietest bevestigde dat de vier nieuwe tests falen zonder
  de bewaking.
- **Squash:** alleen commits met exact het bericht dat Scribbles schrijft en
  zonder wijzigingen buiten het project.
- **Repository boven het project:** elk git-commando draait met
  `GIT_CEILING_DIRECTORIES` op de bovenliggende map van het project. Vindt
  Scribbles toch een repository hoger, dan vraagt het één keer of het die mag
  gebruiken. Na een nee start Start Tracking History een eigen repository in de
  projectmap.
- **Omgeving:** alle `GIT_*`-variabelen van de ouder vallen weg, behalve die
  voor de ssh-client.
- **De flaky test:** de agent toonde aan dat de extensie de selectie correct
  leest en dat VS Code zelf de selectie soms laat vallen bij het heropenen. De
  test selecteert dan opnieuw en logt dat. In een van de runs verscheen die
  logregel, wat de diagnose bevestigt.

De manager las de vier veiligheidsfixes zelf na: de controle op genegeerde
bestanden vóór de branch verschuift, de nieuwe squashregel, de ceiling en de
gestripte omgeving. Resultaat: 822 unit tests, 191 e2e-tests, coverage 99,1%. De
manager draaide de keten opnieuw en de e2e-suite vijf keer na elkaar: vijf keer
groen.

## Reflectie

- Het ernstigste lek zat niet in de code van de agent, maar in een standaard van
  git zelf: genegeerde bestanden gelden als vervangbaar. De agent had restore
  zorgvuldig gebouwd, met een tijdelijke index, een compare-and-swap en een
  rollback, en toch ging er tekst verloren. Zorgvuldigheid binnen een model van
  hoe een tool werkt, beschermt niet tegen een fout in dat model. De reviewer
  vond het omdat de QC-brief een lijst randgevallen gaf om te proberen, met
  `.gitignore` erbij.
- Herkennen aan een kenmerk (de trailer) is iets anders dan herkennen aan de
  inhoud (exact bericht, alleen projectbestanden). Een kenmerk kan elk ander
  programma kopiëren.
- De dotfiles-repository is een gewone situatie die geen ontwikkelaar test op
  zijn eigen machine. Een reviewer die expliciet vraagt "wat als de repository
  boven de vertrouwde map ligt?" vond het meteen.
- De rode CI was een nuttige herinnering dat "lokaal groen" niet volstaat: de
  EPIPE-fout trad alleen op de CI-machines op. Door die ene fix apart te pushen
  bleef `main` niet uren rood terwijl de fixronde liep.
- De flaky test leek eerst op een fout van de nieuwe Save Points-view. De
  manager vroeg uitdrukkelijk om de oorzaak te zoeken en niet de time-out te
  verhogen. De agent bewees met een logregel dat het VS Code zelf was. Zonder
  die vraag was er een langere time-out gekomen en een onbegrepen probleem
  gebleven.
- Wat de tests niet zien: de echte schermen. Het multi-file diffvenster, de
  modale vragen, de voortgangsbalken en de contextmenu's zijn alleen via de
  test-API aangestuurd. Ook echte authenticatie bij GitHub (ssh, https,
  credential helpers) liep nooit. Dat staat op de lijst met handmatige tests
  voor Lars.
