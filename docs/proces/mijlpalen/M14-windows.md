# M14: Windows

## Aanleiding

M13 zette twee Windows-jobs in CI. De eerste runs faalden op twee unit tests en
35 e2e-tests, terwijl Linux en macOS groen waren. De manager raadde aan de unit
tests te herstellen, de e2e-job niet-blokkerend te maken en de rest naar de
backlog te schuiven. Lars koos anders:

> Fix all of Windows now

M14 maakt beide Windows-jobs groen, en herstelt het product waar Windows zich
anders gedraagt, niet alleen de tests.

## Opdracht

De agent kan Windows niet draaien en niet pushen. Daarom werkte M14 in rondes:
de agent analyseert de log van de laatste CI-run, herstelt oorzaken, commit en
rapporteert; de manager controleert, pusht en stuurt het nummer van de nieuwe
run terug.

Brief aan de implementatie-agent (Opus), letterlijk:

```text
You are the implementation agent for milestone M14 of Scribbler, a VS Code extension in /Users/lars/-work/programming/vscode-scribbles: a Scrivener-style outliner for plain markdown files, with split/merge, metadata, an editable composite view (the Scroll), export to pandoc-ready markdown, and git save points. Until now it was developed and tested on macOS (local) and Linux (CI). M13 added two Windows jobs to CI (.github/workflows/ci.yml: `unit-windows`, `e2e-windows`). Linux and macOS are green; Windows is not. The owner decided Scribbler must fully work on Windows: M14 makes both Windows jobs green, fixing the product where Windows behaves differently, not only the tests.

Read AGENTS.md, docs/agents/testing.md, docs/agents/ux-conventions.md and docs/agents/release.md first.

## Where it stands

CI run 47956825264 on 2e3f931 (HEAD is now d18b05c; only docs changed since):
- unit-windows: 2 failing in src/core/git/project.test.ts: "keeping the files in the history before a delete > keeps the text through the next save point, restorable" and "restore and undo > says so when the index cannot be put back".
- e2e-windows: 242 passing, 31 pending (skips), 35 failing. The full log of both jobs is saved in /private/tmp/claude-501/s/702723154598/scratchpad/m14log/ci-2e3f931-windows.log (tab-separated: job, step, timestamped line). The failures cluster in split/undo, the Scroll, scribble commands (New, Rename, auto-rename), Explorer drop, the manifest editor, import (10 tests), save point versions, remote/send, export path refusals and project creation.
- The first run (cb95478) showed real product errors, for example `EPERM: operation not permitted, rename '…\.scribbler.yaml.<rand>.scribbler-tmp' -> '…\scribbler.yaml'` from the atomic write, an `EPERM` removing a temp bare repository, and a `git remote set-url --delete --push origin C:\…` that failed. Many failures are `waitFor: condition not met within 5000 ms`.

You can read any CI run yourself, read-only: `gh run view <id> --log-failed`, `gh run view <id> --log`, `gh run view <id> --json jobs`. You cannot push or trigger runs; the manager does.

## How to work

Work in rounds. In each round: analyse the failures from the latest run, group them by root cause, fix causes (not symptoms), commit, run the local chain and the local e2e suites you touched (they must stay green on macOS), then report to the manager with the commit list and what you expect the next run to show. The manager pushes and sends you the run id. Repeat until both Windows jobs are green, or until you're stuck: if two rounds in a row don't reduce the failure count, or a failure needs a decision (a behaviour change on all platforms, a new dependency, a new setting), stop and report.

You can't run Windows. Before each fix, find the cause by reading the log, the code and Node's/VS Code's/git's documented Windows behaviour, and where possible reproduce it on macOS with `path.win32`, injected errors (EPERM/EBUSY on rename, a file kept open) or unit tests. Say per fix how sure you are that it is the cause.

Things to look at first (hypotheses, verify each):
- **Atomic writes on Windows.** `rename` over a file fails with EPERM/EBUSY/EACCES while another process (VS Code's watcher, an antivirus scanner, the search indexer, a git process) has it open. The usual fix is a short bounded retry with backoff for those codes (what graceful-fs does), in `writeTextAtomic`/`renameOver` and any other rename or delete of project files. A retry must never turn a real permission problem into a hang: bound it (e.g. up to ~2 s) and then surface the original error.
- **Paths.** Drive-letter case (`c:` vs `C:`), 8.3 short names (`RUNNER~1`) vs long names from `realpath`, backslashes in git arguments and in strings compared with git output (git prints forward slashes), `file://` URIs vs fs paths, case-insensitive comparison where the file system is case-insensitive, `path.sep` assumptions in core (core must stay platform-neutral: prefer posix paths inside the manifest and convert at the edge).
- **Line endings.** CRLF from git or from fixtures; the Windows jobs set `core.autocrlf false` before checkout, but git commands run by the product and the tests may still convert. Check `core.autocrlf` and `core.safecrlf` in the temp repos the product creates.
- **Watchers and timing.** VS Code's file watcher on Windows is slower and coalesces events. A test that waits for a watcher event within 5000 ms may need to wait on a product signal instead. Raising a timeout is allowed only with a reason in a comment and only for watcher-driven waits; never to hide a hang.
- **Processes.** `.cmd`/`.bat` shims for git and pandoc, `spawn` without `shell`, quoting, and the restricted launcher's `.cmd` (untested so far).
- **Cleanup.** Windows can't delete a folder that a process still has open (a git process, an editor); test teardown may need to close editors and retry the delete.

Skips: a test may be skipped on Windows only with `skipOnWindows(this, reason)` and only when the behaviour truly can't exist there (e.g. POSIX permissions, a symlink type Windows doesn't support without privileges). Every new skip is listed in your report with its reason. Don't weaken assertions to make them pass.

Product changes for Windows go in CHANGELOG.md `[Unreleased]` (under Fixed) and, where a writer would notice, in docs/. At the end, update docs/agents/testing.md (Windows notes) and the backlog line "Windows in CI" is the manager's to change.

Commit messages describe the fix in the product's terms ("Retry an atomic write that Windows refuses while the file is open"), one concern per commit, and end with:

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

## Rules

- Stage files by explicit path only. Never `git add -A`, `git add .` or `git add -u`.
- Do not push, tag, create releases or touch pull requests; the manager does that.
- Do not install anything without asking the manager first. If a permission is denied, stop and report it instead of working around it.
- Don't touch docs/proces/ or docs/backlog.md.
- Markdown through `npx prettier --write <file>` from inside the repo (never on whole directories).
- No em-dashes in docs or UI strings.
- Before starting an e2e run, check that none is running with a pattern that can't match its own command line (e.g. `pgrep -f "vscode-test/"`); never leave wait loops running when you report.
- Lint, format:check, typecheck, unit tests and build after every commit; macOS e2e for the suites touched, and the full suite before each report.

## Report back (each round)

The commit list; per root cause: the failing tests it explains, the evidence, the fix, how sure you are, and the local test that covers it; new skips with reasons; the local verification tally; what you expect the next Windows run to show.
```

## Resultaat

Vijf rondes tegen CI, daarna een fixronde na QC. Het aantal falende e2e-tests op
Windows per ronde:

| Run         | Commit    | Geslaagd | Overgeslagen | Gefaald |
| ----------- | --------- | -------- | ------------ | ------- |
| 47956825264 | `2e3f931` | 242      | 31           | 35      |
| 48012752638 | `aca5184` | 268      | 31           | 4       |
| 48017043643 | `99fd1cc` | 276      | 31           | 1       |
| 48042776449 | `ca7e8f4` | 306      | 2            | 1       |
| 48045986577 | `8b5c28f` | 305      | 2            | 2       |
| 48050065303 | `4ab5a16` | 307      | 2            | 0       |
| 48083144374 | `0862437` | 308      | 2            | 0       |

Tweeëndertig commits:

- `991e11b` Give the git unit tests time for Windows' slower process start
- `65f8030` Spell e2e fixture paths as VS Code does, drive letter included
- `22c2115` Key the e2e file snapshots by paths with forward slashes
- `095d6d6` Reset the push address in the remote test without a regex
- `98dba92` Retry deleting the remote test's bare repositories on Windows
- `cad2b0f` Retry an atomic write that Windows refuses while the file is open
- `76effc9` Refuse a path below a file on Windows as on the other platforms
- `8d80dc8` Treat C: and c: as one drive when checking a file is in the project
- `4386f57` Never fail a save point over a temp index folder Windows keeps
  locked
- `aca5184` Say what the Scroll saw when its e2e waits time out
- `7b7df64` Make a bare repository writable before the remote test removes it
- `8008228` Give the e2e git suites 60 s per test on Windows
- `4cdd594` Check the Scroll follows disk changes in a folder spelled with C:
- `99fd1cc` Write down what the tests must do differently for Windows
- `7fc6983` Wait longer for the fetch on open on Windows, and end it cleanly
- `c4b13aa` Refuse a pandoc .cmd or .bat file on Windows, asking for pandoc.exe
- `2691983` Install pandoc in the Windows e2e job, checked against its SHA-256
- `f019211` Run the failing-pandoc and pandoc-output tests on Windows too
- `c1da8b7` Run the Restricted Mode program checks on Windows too
- `b6b6198` Skip the link tests only where no link can be made
- `2f33525` Run the two read-only write tests on Windows too
- `a8f3abd` Say why the two pandoc stand-in tests still skip on Windows
- `ca7e8f4` Bring the testing guide's Windows notes up to this round
- `4a2d503` Accept either separator in the link loop message test
- `8b5c28f` Start the Restricted Mode run through node, not a .cmd file
- `910d273` Show a backslash in a message once, not twice
- `4ab5a16` Wait longer on Windows for the status bar to see a change
- `49a74e1` Compare Windows paths without case, and drops by their real folder
- `05b2083` Keep the Import Plan markdown-safe with a helper of its own
- `d1db442` Fail at once on Windows when the file to replace is read-only
- `898bce3` Skip link tests only for a Windows EPERM, and never on CI
- `0862437` Keep the longer git test timeout for Windows only

### Ronde 1: zes oorzaken

De 35 fouten bleken terug te gaan op een handvol oorzaken, de meeste in de
tests:

- **Schijfletters.** De tests schreven paden als `C:\`, VS Code geeft `c:\`.
  Elke vergelijking tussen een testpad en een pad uit de editor faalde.
- **Backslashes.** Snapshots van bestanden hadden sleutels als `draft\more.md`
  waar de test `draft/more.md` verwachtte. Eén falende importtest liet tien
  volgende tests met extra scribbles achter.
- **Trage processen.** Windows start een proces twee tot vier keer trager. Git-
  tests haalden de limiet van vijf seconden niet.
- **Een git-argument als patroon.** `git remote set-url --delete` leest zijn
  argument als regex; de backslashes van een Windows-pad matchen zichzelf niet.

En drie echte productfouten:

- Een pad onder een bestand (`draft/the-boat.md/x.md`) geeft op Windows ENOENT
  in plaats van ENOTDIR. Scribbler behandelde het als een nog te maken bestand.
- `isInside` vergeleek de schijfletter hoofdlettergevoelig. Een bestand uit het
  project, naar de outline gesleept, werd gekopieerd in plaats van verplaatst.
- Een atomaire schrijfactie faalt op Windows met EPERM als een ander proces het
  bestand open heeft. Scribbler probeert nu tot twee seconden opnieuw, alleen op
  Windows en alleen voor die foutcodes.

### Rondes 2 tot 5

Ronde 2 vond dat git-repositories die een push kregen niet te verwijderen waren:
git schrijft zijn objecten alleen-lezen, en Windows weigert een alleen-lezen
bestand te verwijderen. De e2e-suites die git starten kregen 60 seconden per
test op Windows, elders blijft het 20.

De agent lijstte ook de 31 overgeslagen tests op. Op twee na bleken het gaten,
geen echte platformverschillen: de 22 linktests sloegen over omdat links op
Windows rechten vragen, terwijl de CI-runner ze gewoon kon maken. Twee vragen
gingen naar Lars. Pandoc via een `.cmd`- of `.bat`-bestand kan niet starten
zonder shell, en een shell brengt quotingrisico's mee:

> Refuse, clear message (Recommended)

En Pandoc op de Windows-runner, zodat de exporttests daar ook lopen:

> Yes, install in CI (Recommended)

Brief voor ronde 3, letterlijk:

```text
M14 round 3: run 48017043643 on 99fd1cc (pushed) has e2e-windows at 276 passing, 31 pending, 1 failing; everything else is green. Failed logs: /private/tmp/claude-501/s/702723154598/scratchpad/m14log/ci-99fd1cc.log, or `gh run view 48017043643 --log-failed`.

The failure:
- Suite and test: "Save points: getting the latest changes on open", "an editor changed while downloading on open says so".
- Error: waitFor timed out at 5000 ms, plus an unhandled AssertionError rejection near log line 844.
- Find out whether it's slowness or a real race in the pull's beforeApply check on Windows. Raise a wait only if it's slowness from a git process, and fix the unhandled rejection either way.

I accept the GIT_TIMEOUT widening for git suites as you scoped it.

Lars decided two things, and both belong in this round:
1. **Pandoc via a .cmd or .bat wrapper.** On Windows, refuse a pandoc path ending in .cmd or .bat (case-insensitive) before running it. The message tells the writer to point the pandoc setting at pandoc.exe. No shell and no cmd.exe quoting.
   - Unit-test the check in core.
   - Document it in docs/ (export or settings docs) and add a CHANGELOG Fixed entry.
2. **Pandoc in CI.** Add a Pandoc install step to the e2e-windows job in .github/workflows/ci.yml.
   - Use the official release zip at a pinned version and check its SHA-256 in the step; put it on PATH.
   - No third-party actions; if you must use one, pin it to a SHA and say why.
   - Then let the Pandoc tests that skipped only because Pandoc was missing run on Windows.
   - Replace the shell-script stand-ins (the failing pandoc, `/usr/bin/false`) with something that runs on Windows, if that can be done cleanly. One idea: a small node script launched through `process.execPath` is not possible, since a stand-in must be one executable. A real pandoc call that fails, such as an unknown output format, may do. Otherwise keep the skip and explain why.

Your proposed round-3 items are approved:
- a probe in place of the blanket link skip (skip only when a link cannot be made);
- the read-only file Rename test on Windows;
- the fsmonitor test on Windows;
- the read-only-folder test rewritten around one read-only file.

Enabling the link tests may surface real product failures on Windows. Fix them if each fix is clear. If one needs a product decision, stop and report.

Update the Windows section of docs/agents/testing.md to match. Same rules: commit per concern, no push, no installs, no docs/proces or docs/backlog, a pgrep pattern that cannot match itself. Then report and I'll push.
```

Ronde 3 zette Pandoc 3.14 in de Windows-job, gecontroleerd tegen de SHA-256 die
GitHub voor de release toont. De manager controleerde die hash apart. Van de 31
overgeslagen tests liepen er daarna 29.

Ronde 4 ving één test die `/` verwachtte in een Windows-pad. De agent paste de
regex aan en schreef dat de boodschap van het product klopte. Hij vond ook dat
het testprogramma een shell startte voor de Restricted Mode-run, door onze eigen
`.cmd`-launcher; die loopt nu via node.

De test faalde opnieuw. In de log stonden vier backslashes per scheidingsteken
waar twee te verwachten waren. Brief voor ronde 5, letterlijk:

```text
M14 round 5: run 48045986577 on 8b5c28f (pushed) has e2e-windows at 305 passing, 2 pending, 2 failing. Restricted Mode is 4 passing; the rest is green. Logs: /private/tmp/claude-501/s/702723154598/scratchpad/m14log/ci-8b5c28f.log (the "2 failing" section is near the end).

1. **The link loop test still fails with `loop[\\/]note\.md`.** Read the logged input closely:
   `"Scribbler can't follow c:\\\\Users\\\\RUNNER~1\\\\...\\\\looping\\\\loop\\\\note.md: ..."`.
   There are four backslashes per separator in the inspected string, where a normal Windows path would show two. If that's right, the product message holds a *doubled* backslash, so your "the product message is right" was not checked against the log.
   - Find out which it is. Does some display or escape helper (markdown escaping, a display-safe file name function, JSON.stringify) double backslashes in this message on Windows? If so, every Windows path in a user-facing message is affected. That is a product bug: fix it at the helper and unit-test it with a win32 path.
   - If the string is in fact fine and the regex is wrong, prove it, for example by reproducing the assertion message format locally with util.inspect.
   - Either way, check other messages that show absolute paths through the same helper.
2. **New failure:** "Save points: autosave" → "the status bar says when the project was last saved". waitFor timed out at 5000 ms (gitAutosave.test.js:97). Is it slowness from a git process the extension starts (then GIT_WAIT, with an explain dump), or something else? Show your evidence from the log.

Before you report a fix as done, check it against the actual CI output, not just reasoning. Same rules; commit per concern, then report.
```

Het was een productfout. De hulpfunctie die een bestandsnaam veilig maakt voor
een melding, escapete `\` zoals markdown dat wil. Een melding van VS Code toont
tekst letterlijk, dus elk Windows-pad in een melding van Scribbler toonde elke
backslash dubbel.

## Review

QC (Opus, alleen lezen) controleerde `d18b05c..4ab5a16` op de groene run. De
brief, letterlijk:

```text
You are the QC reviewer for milestone M14 of Scribbler, a VS Code extension in /Users/lars/-work/programming/vscode-scribbles. This is a read-only review:
- Do not edit repo files, commit, push or install anything.
- Do NOT run the e2e suite.
- Unit tests, build and scratch scripts (temp dirs, temp git repos, the local pandoc) are fine. Put scratch files only under /private/tmp/claude-501/s/702723154598/scratchpad/qc-m14/.
- Never run git commands that write to the repo.
- If a scratch script matches processes with pgrep, make sure its own command line can't match the pattern.

M14 makes the test suite green on Windows (CI jobs unit-windows and e2e-windows) and fixes the Windows product bugs this uncovered.
- The implementation agent's brief: /private/tmp/claude-501/s/702723154598/scratchpad/m14log/brief.md.
- The milestone is `git log d18b05c..4ab5a16` (27 commits, five rounds against CI; the last run, 48050065303, is green on all jobs).
- CI logs from the rounds: /private/tmp/claude-501/s/702723154598/scratchpad/m14log/ci-*.log.
- You can't run Windows. Reason from the code and the logs, and use Node's path.win32 or explicit platform arguments in scratch tests where the code takes them.

Product changes to judge (most important first):
1. `isInside` lowercases a Windows drive letter in file URIs (8d80dc8).
2. `realPathOf` throws ENOTDIR on ENOENT when the parent exists and is not a folder (76effc9).
3. `retryWhileBusy` in src/core/retry.ts, used by `renameOver`: Windows only, only EPERM/EBUSY/EACCES, about 2 s (cad2b0f).
4. Removing the temp index folder after a save point: a retry, then a warning instead of failing (4386f57).
5. `pandocExecutableProblem`: refuses a .cmd or .bat pandoc on win32, trimming trailing dots and spaces (c4b13aa). This was Lars's decision: refuse with a clear message, never run through cmd.exe.
6. `displaySafe` in src/core/util.ts no longer escapes `\` (910d273): it doubled every backslash of a Windows path in notifications. It must still keep any link (markdown or VS Code's notification link pattern, `command:` links included) from forming out of a file name or title. Try hard to build an input that yields a clickable link now.

Test and CI changes to judge:
- Timeouts: GIT_TIMEOUT 60 s and GIT_WAIT 30 s on Windows; vi.setConfig 20 s for src/core/git/project.test.ts.
- The helpers fsPathOf, upperDrive, relativeTo, removeTree and skipWithoutLinks.
- The pandoc install step in .github/workflows/ci.yml (pinned 3.14, SHA-256 checked).
- git as the failing pandoc stand-in.
- The Restricted Mode launcher, now `process.execPath` plus code-with-trust.cjs as the first launchArg (8b5c28f).
- docs/agents/testing.md's Windows section.

Review:
1. **Product fixes:** correct and complete on Windows? Try to break them:
   - `isInside`: UNC paths, `\\?\` long paths, mixed separators, 8.3 short names (RUNNER~1) against long names, drive-relative paths, a non-file scheme, case of the rest of the path (NTFS is case-insensitive; is anything else compared case-sensitively that should not be?).
   - Grep for other path comparisons (startsWith, ===, path.relative, fsPath/uri.toString comparisons) that have the same drive-letter or separator problem but are not covered by a test.
   - `realPathOf` ENOTDIR: a parent that is a link to a file, a missing grandparent, a race.
   - `retryWhileBusy`: can it hide a real permission error for 2 s in a way the writer notices? Is the first error, not the last, thrown? Is it ever used on a path where a retry could write stale content?
   - Temp index cleanup: does a leftover folder ever get reused or break the next save point?
   - `pandocExecutableProblem`: .CMD, .Bat, `pandoc.cmd:stream` (ADS), quotes in the setting, a path without extension that resolves to a .cmd via PATHEXT (does execFile with a bare `pandoc` find pandoc.cmd? If so, is the refusal bypassed and what happens?), .ps1 and .com. Is the message right and free of em-dashes?
2. **Tests and timeouts:** do the raised timeouts hide hangs that should fail? Is GIT_TIMEOUT applied only to suites that start git? Does skipWithoutLinks skip silently on a machine where links fail for a reason other than rights? Do removeTree's chmod and retry run on paths outside the temp dir?
3. **CI:** the pandoc step (pwsh errors stop the step? `$ErrorActionPreference`? Invoke-WebRequest failure handling, the PATH entry). Permissions unchanged, every `uses:` still pinned. The restricted launcher works on Linux under xvfb and in the release workflow (check .github/workflows/release.yml, if any, and docs/agents/release.md).
4. **Regressions on macOS and Linux** in the paths M14 touched (isInside, realPathOf, renameOver, the save point cleanup, the restricted launcher).
5. **Docs and CHANGELOG:** do the [Unreleased] entries match the commits, are docs/export-and-pandoc.md and docs/manifest-reference.md right about .cmd/.bat, and is docs/agents/testing.md accurate? No em-dashes.

Put displaySafe first in your review effort after isInside: it guards against link injection.

Report at most 10 findings, most severe first. For each give:
- severity (broken, wrong action, misleading, nit);
- file:line;
- what goes wrong;
- proof: a script and its output, or a precise trace;
- a concrete fix.

Give one line per category where you found nothing. End with a short "Out of scope" list.
```

Zes bevindingen:

1. **`isInside` normaliseerde alleen de schijfletter.** Een UNC-pad
   (`\\NAS\Books` tegen `\\nas\Books`), een `\\?\`-pad en de hoofdletters in de
   rest van het pad werden nog letterlijk vergeleken. Een bestand van een
   netwerkschijf werd dan gekopieerd in plaats van verplaatst.
2. **De backslash-fix maakte markdown minder veilig.** Zonder escape voor `\`
   kon een titel als `\[u\]` een referentielink vormen in een markdowndocument,
   als dat document de definitie bevat. Meldingen bleven veilig (300.000
   gefuzzde invoeren, geen enkele link). Vandaag niet uit te buiten, maar het
   commentaar beloofde meer dan de code deed.
3. **Een alleen-lezen bestand** wachtte op Windows twee seconden voor het
   faalde, per bestand. Set Status op tien alleen-lezen scribbles: twintig
   seconden zonder feedback.
4. **De linktests sloegen over bij elke fout,** op elk platform. Een kapotte
   opstelling gaf een groene CI.
5. **De CHANGELOG** vermeldde de schijfletterfix te smal.
6. **De langere unit-timeout** gold op elk platform, niet alleen op Windows.

De manager stuurde alle zes terug, met een keuze voor de twee ontwerpvragen: een
aparte `markdownSafe` voor markdown (die ook `<` escapet, een gat van vóór M14
dat QC vond), en voor `isInside` een vergelijking zonder hoofdletters op Windows
met een terugval op het echte pad waar het om een bestand op schijf gaat.
Fixbrief, letterlijk:

```text
M14 fix round: QC reviewed d18b05c..4ab5a16 and found six things. Fix all six, one commit per concern, with a regression test where it applies. QC's scratch scripts are in /private/tmp/claude-501/s/702723154598/scratchpad/qc-m14/ (md-direct.mjs, retry-readonly.mjs and others); reuse them for proof.

1. **isInside (src/extension/fsUtil.ts:209) normalises only the drive letter.**
   - The problem: a UNC authority (`\\NAS` vs `\\nas`), `\\?\C:\` paths and the case of the rest of the path are still compared as written. VS Code's `Uri.file` keeps the authority's case and `toString()` lowercases it, so a drop or a Link File pick from `\\NAS\...` counts as outside. The Scroll's watcher gate (compositeFileSystem.ts:492) uses the same check.
   - Fix: on win32 file URIs, compare authority and path case-insensitively, and treat `\\?\C:\` as `C:\`. Move the normalisation to core as a pure function that takes the platform, and unit-test it with path.win32 inputs: drive case, UNC case, `\\?\`, mixed case in the path, and a non-file scheme left alone.
   - 8.3 short names: where the check is about a real file on disk (drag-and-drop, Link File), fall back to the realpath comparison the code already has (`landing()`/`relate()`) if the cheap check says outside. Don't add realpath calls to the watcher hot path.
   - Widen the CHANGELOG entry to match (see 5).
2. **displaySafe (src/core/util.ts:72) no longer keeps markdown safe.** The comment says it does. With `\` unescaped, `\[u\]` becomes `\\[u\\]` and forms a shortcut reference link in markdown.
   - Split it: `displaySafe` (notifications and the output channel) stays as now, without doubling backslashes; a new `markdownSafe` also escapes `\` and `<` (QC found `<command:x>` autolinks in the Import Plan, pre-M14).
   - Use `markdownSafe` wherever displaySafe'd text goes into a markdown document: planDocument / the Import Plan, and any other markdown sink you find (grep the callers).
   - Fix both doc comments, and unit-test each with the crafted inputs, including QC's md-direct case run through markdown-it with a planted definition.
3. **retryWhileBusy waits about 2 s before failing a write to a read-only file on Windows,** about 2 s × N for a batch.
   - Fix: on win32, before retrying EPERM/EACCES, lstat the target. If it exists and `(mode & 0o200) === 0`, throw the first error at once.
   - Unit-test it with an injected stat and a fake clock or call counter.
4. **skipWithoutLinks (test/e2e/helpers.ts:472) swallows every error.**
   - Off win32: never skip, return at once (links always worked there).
   - On win32: skip only for EPERM, rethrow anything else. When `process.env.CI` is set, fail instead of skipping, so a runner image that loses link rights shows up red.
   - Update docs/agents/testing.md.
5. **CHANGELOG.md:55:** the drive-letter entry should also cover the Scroll following disk changes and Link File's in-project check (fold in the UNC/case work from 1).
6. **src/core/git/project.test.ts:33:** make the 20 s testTimeout win32-only; elsewhere keep 5 s.

Also log, without fixing (it goes to the backlog): a pandoc reachable only as pandoc.cmd on PATH gets "Pandoc was not found"; leftover `scribbler-index-*` temp folders are never swept. Mention them in your report so I can put them in the backlog.

Same rules as before: no push, no installs, no docs/proces or docs/backlog, and a pgrep pattern that cannot match itself. Run lint, format:check, typecheck, unit, build and the full e2e locally, then report with commits and the tally. Check each claim against real output.
```

Vijf fix-commits (bevinding 5 zit in die van bevinding 1). Eén gedragswijziging
op alle platformen: een bestand dat via een gelinkte map in het project ligt,
wordt nu verplaatst in plaats van gekopieerd. Kopiëren maakte een tweede versie
van een bestand dat al in het project zat.

CI op de fix-commits (run 48083144374, `0862437`): alle vier de jobs groen.
Windows: 308 e2e-tests geslaagd, 2 overgeslagen, 4 in Restricted Mode. Linux:
309 geslaagd, 1 overgeslagen (een test voor een hoofdletterongevoelig
bestandssysteem).

Twee punten gaan naar de backlog: een Pandoc die alleen als `pandoc.cmd` op het
PATH staat, krijgt "Pandoc was not found" in plaats van de uitleg over `.cmd`;
achtergelaten tijdelijke mappen `scribbler-index-*` worden nooit opgeruimd.

## Beslissingen

Zie B129 tot B136 in [beslissingen.md](../beslissingen.md).

## Reflectie

- Werken in rondes tegen een platform dat je niet kunt draaien, werkt als elke
  ronde een hypothese test. De diagnose-uitvoer die de agent in ronde 1
  toevoegde voor de Scroll was nooit nodig: de Scroll-fouten verdwenen met de
  schijfletterfix. De uitvoer bleef, als vangnet.
- De agent beweerde in ronde 4 dat een productboodschap klopte zonder ze naast
  de log te leggen. De manager las de log zelf en zag het verschil tussen twee
  en vier backslashes. Wat de agent een testfout noemde, was een fout die elke
  Windows-gebruiker in elke melding met een pad zou zien. Sindsdien vraagt elke
  brief om een claim te toetsen aan de echte uitvoer.
- Elke fix kan een gat openen dat de vorige dichtte. De backslash-fix was juist
  voor meldingen, maar haalde een bescherming weg die markdown nodig had. QC
  vond het omdat de brief vroeg om actief te proberen een link te bouwen.
- Overgeslagen tests zijn onzichtbaar. Van de 31 waren er 29 overbodig. Een skip
  die bij elke fout overslaat, verbergt een kapotte opstelling even goed als een
  falende test hem toont; daarom faalt een skip in CI nu.
- Timeouts verhogen is verleidelijk op een trage runner. De regel bleef: alleen
  voor wachten op een proces dat het product zelf start, alleen op Windows, met
  de reden erbij, zodat een echte hang elders nog altijd faalt.
- Lars koos opnieuw voor volledigheid, tegen het advies van de manager. Dat
  leverde drie productfouten op die elke Windows-gebruiker zou raken, en een
  vierde (de dubbele backslash) die de manager anders nooit had gezien.
