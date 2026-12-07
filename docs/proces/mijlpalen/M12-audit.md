# M12: de externe audit, deel 1 (dataveiligheid)

## Aanleiding

Na de release van Scribbler 0.1.0 liet Lars een ander AI-model de hele codebase
doorlichten. Het rapport staat in [../review-codex.md](../review-codex.md): 23
bevindingen in drie prioriteiten, met voorgestelde fixes. Lars gaf het aan de
manager met deze vraag:

> I had another model do a deep audit of the current codebase. You can read its
> conclusions here: @docs/proces/review-codex.md . Look at these findings and
> make a plan to fix these or tell me why these are not real defects.

De vraag liet twee uitkomsten open: oplossen of weerleggen. De manager voerde
het rapport daarom niet meteen uit, maar liet eerst elke bevinding natrekken in
de code.

## Verificatie

Drie Opus-agents lazen parallel de code, elk voor een groep bevindingen, zonder
iets te wijzigen. Ze kregen per bevinding vier vragen: klopt de bewering, hoe
loopt een schrijver er echt tegenaan (één schrijver, één venster), welke
bestaande functies kan een fix hergebruiken, en hoe groot is de fix.

Opdracht voor git en verwijderen, letterlijk:

```text
Read-only verification in /Users/lars/-work/programming/vscode-scribbles (VS Code extension "Scribbler", TypeScript; src/core is pure, src/extension is VS Code glue). An external audit at docs/proces/review-codex.md made claims; check each one against the actual code by tracing it, and quote the relevant lines (file:line). Do not edit anything. Thoroughness: very thorough.

For each finding answer: (a) is the claim accurate as stated, partially, or wrong, with the trace; (b) how a writer could realistically hit it in a single-user desktop setting (one VS Code window, git used by the extension); (c) existing functions/utilities a fix could reuse; (d) rough fix size (S/M/L).

Findings to check:
1. Permanent delete recovery: `keepInHistory()` (around src/extension/commands/scribbleCommands.ts:742-800 and src/core/git/project.ts:758) creates an ordinary autosave; does the next named save point squash autosaves so the recovery commit drops off the branch? Look at how save points fold autosaves (src/core/git/project.ts ~862), which commits are eligible (isAutosave, trailers Scribbler-Autosave / Scribbler-Save-Point). Does the deleted file's content survive anywhere on the branch after squash? Also check docs/outliner.md ~150 for what the user is promised.
2. Delete Permanently / Empty Trash: does the command snapshot before the modal confirmation, then delete IDs from a fresh outline without revalidating they're still in Trash? Does cancel leave an autosave behind?
5. Send save point (src/extension/commands/remoteCommands.ts ~54, src/core/git/project.ts ~1285): consent keyed how? Does it use fetch URL vs push URL? Does push resolve branch again and push HEAD rather than the captured commit?
6. Restore (src/core/git/project.ts ~693, ~949): order of ref update vs index/worktree; does rollback ignore nonzero exits? Pull (remoteCommands.ts ~157): dirty-editor check before the fetch only?
13. History capped at 1000 commits (src/core/git/project.ts:50, ~993); autosave eligibility (src/extension/git/projectGit.ts ~229) depends on seeing a save point in that window?

Report concisely per finding.
```

Opdracht voor transacties en bestanden, letterlijk:

```text
Read-only verification in /Users/lars/-work/programming/vscode-scribbles (VS Code extension "Scribbler", TypeScript; src/core is pure, src/extension is VS Code glue). An external audit at docs/proces/review-codex.md made claims; check each one against the actual code by tracing it, and quote the relevant lines (file:line). Do not edit anything. Thoroughness: very thorough.

For each finding answer: (a) accurate / partially / wrong, with the trace; (b) how a writer could realistically hit it in a single-user desktop setting; (c) existing functions a fix could reuse; (d) rough fix size (S/M/L).

Findings:
3. src/extension/project/transaction.ts (~85, ~192) and src/extension/fsUtil.ts (~57): applyEdit reads scribbler.yaml and checks dirty editor before planning, then writes the old YAML document at the end without re-checking disk bytes; rollback overwrites without checking; failed delete in rollback swallowed; new-file existence check and write separate (no exclusive create). Is there a per-project queue? Does anything else re-read?
4. Path confinement: src/core/manifest/parse.ts ~547, src/core/exportPaths.ts ~43, src/extension/fsUtil.ts ~173, src/extension/commands/sectionCommands.ts ~134. Claim: hidden/protected checks are on declared names only, realpath check only checks parent stays under root, so an in-project symlink can point a section at a hidden/protected folder; Delete Section cleanup bypasses the shared write check. What exactly does the realpath check do? What's the actual harm (writes stay inside the project root?).
9. src/core/manifest/parse.ts ~74 and src/core/frontmatter.ts ~139: Document.toJS() called without try/catch; can yaml's toJS throw (e.g. alias count guard maxAliasCount / ReferenceError)? Check the yaml package version in package.json/node_modules and its toJS behaviour. What happens at callers (src/extension/project/project.ts ~177)?
10. Rename (src/extension/commands/scribbleCommands.ts ~244, ~320): editor edit, then document.save() unchecked, then filename transaction. And: heading-mode title insertion when front matter closing fence is at EOF without newline: is the title concatenated onto the fence? Trace exactly.
11. Import (src/extension/commands/importCommands.ts ~257, ~639; src/extension/import/reader.ts ~88): dirty snapshot taken only at scan; at commit only disk hashes compared? Move without rewrite bypasses dirty check?
16. Markdown recognition: src/core/import.ts ~238 (.md and .markdown) vs src/core/outlineFiles.ts ~12, src/extension/outline/dragAndDrop.ts ~158, sectionCommands.ts ~134 (.md only?). Can Delete Section remove a section whose folder holds only .markdown files? What do docs say?

Report concisely per finding.
```

Opdracht voor export, interface en CI, letterlijk:

```text
Read-only verification in /Users/lars/-work/programming/vscode-scribbles (VS Code extension "Scribbler", TypeScript; src/core is pure, src/extension is VS Code glue). An external audit at docs/proces/review-codex.md made claims; check each against the code by tracing it, quote relevant lines (file:line). Do not edit anything. Thoroughness: very thorough.

For each: (a) accurate / partially / wrong, with trace; (b) realistic writer impact; (c) reusable functions; (d) fix size S/M/L.

7. Stale preset → empty export overwrites previous output (src/core/compile.ts ~139, src/extension/export/exporter.ts ~75-111). Are warnings shown before or after writing?
8. Pandoc output validation (src/core/pandoc.ts ~32, exporter.ts ~256): only -o/--output checked? defaults files (-d), --extract-media etc.? What do docs/export-and-pandoc.md ~182 promise? Is Pandoc skipped in untrusted workspaces?
12. Save as Preset (src/extension/export/exporter.ts ~190, ~456; src/extension/commands/exportCommands.ts ~202, ~261): saved without preset path validation that replay applies?
14. Inspector (src/extension/inspector/inspectorView.ts ~129, src/webview/inspector.ts ~460): cross-project multi-selection silently reduced to first project; missing files filtered silently; selects write on change.
15. Palette targeting (src/extension/outline/outlineView.ts ~134) with followActiveEditor off. Already in docs/backlog.md follow-ups?
17. Export reads outside project queue (exporter.ts ~75, ~361).
18. Scroll performance: src/core/composite.ts ~365 marker parsing quadratic? src/extension/composite/compositeGuard.ts ~74, compositeFileSystem.ts ~344 broad invalidation.
19. .vscode-test.mjs ~41 disables workspace trust? CI (.github/workflows/ci.yml): Windows? coverage run?
20. Preset with explicit scene IDs still exports a scene moved to Trash (src/core/compile.ts ~252, ~139). Does compile exclude Trash?
21. src/core/wordcount.ts: strips HTML comments before code-awareness; counts code? What does its doc comment promise?
22. src/extension/export/pandoc.ts ~23: stdout logged in full to output channel?
23. GitHub Actions pinned by tag not SHA; npm audit (don't run network commands; just inspect package.json devDeps for mocha/serialize-javascript path).

Report concisely per finding.
```

Geen enkele bevinding bleek volledig fout. Wel klopte de ernst vaak niet met de
situatie van één schrijver op één computer. Drie bevindingen waren erger dan het
rapport zei:

- **Een cursieve titel blokkeerde het hele project (bevinding 9).** Het rapport
  gaf dit prioriteit 2, als theoretisch geval met een "alias guard". De agent
  vond een veel gewoner geval: `title: *Storm*`, een titel in cursief zoals je
  die in markdown schrijft. YAML leest `*Storm*` als een verwijzing naar een
  anker dat niet bestaat. De parser meldt geen fout, maar de omzetting daarna
  gooit een uitzondering, en dan laadt het project helemaal niet. De manager
  controleerde dat zelf:

  ```text
  "title: *Storm*" errors= 0 THROWS ReferenceError: Unresolved alias (the anchor must be set before the alias):
  "title: *The Storm*" errors= 1 THROWS ReferenceError: Unresolved alias (the anchor must be set before the alias):
  ```

  Met twee woorden meldt de parser wel een fout, en die werd al netjes
  opgevangen. Met één woord niet.

- **Verwijderde tekst verdween uit de geschiedenis (bevinding 1).** In M10
  besliste de manager na QC dat Delete Permanently eerst een autosave maakt (zie
  B100), zodat de tekst in de geschiedenis blijft. Maar een save point voegt
  alle niet-verstuurde autosaves samen tot één commit met de bestanden van dat
  moment. Daarin zit het verwijderde bestand niet meer. Elke scribble die tussen
  twee save points ontstond en definitief verwijderd werd, was na het volgende
  save point weg. De documentatie beloofde: "Nothing is lost".

- **Een verouderde preset maakte ook het Word-bestand leeg (bevinding 7).** Het
  rapport zag dat de markdown overschreven werd. Pandoc draaide daarna op dat
  lege bestand.

Twee bevindingen met prioriteit 1 bleken veel minder erg. Bij bevinding 4
blijven alle schrijfacties binnen de projectmap; het gat vraagt een link binnen
het project die naar `.git` of een andere sectie wijst, en die maak je niet per
ongeluk. Bij bevinding 5 is het ergste realistische gevolg dat een autosave mee
verstuurd wordt. Bevinding 15 en delen van 14 en 19 stonden al in de backlog.

Het oordeel per bevinding, zoals het in het plan kwam:

| #   | Audit | Verdict                                                                                                                                                                                                    |
| --- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | P1    | **Real, worse.** Any scribble created and deleted between two save points vanishes from the branch on the next save point, not only the `keepInHistory` copy. Docs promise "nothing is lost".              |
| 2   | P1    | Real. Copy made before the confirm; Cancel leaves an autosave; it ignores the autosave pause (commits in an outer repo before the first save point). Revalidation gap needs an outside change while modal. |
| 3   | P1    | Real, needs an outside writer (sync tool, second window, terminal) during a long edit such as an import. Rollback cases need millisecond timing. A journal is overkill.                                    |
| 4   | P1    | Partly. All writes stay inside the real project root; the hole is an in-project link (section → `.git`, `build` → `draft`). Only a cloned odd repo or a hand-made link. P2, not P1.                        |
| 5   | P1    | Code facts right, severity wrong: P3 for one writer. Worst realistic effect: an autosave pushed along, or the wrong host in the prompt with a separate `pushurl`.                                          |
| 6   | P1    | Real. Restore rollback ignores exit codes (and doesn't retry `index.lock`); pull checks editors before the fetch only, so typing during `pullOnOpen` can lead to an overwrite conflict.                    |
| 7   | P2    | **Real, worse.** Pandoc then also overwrites the .docx with the empty result.                                                                                                                              |
| 8   | P2    | Partly. Docs only promise `-o`/`--output`, but the final file being a link breaks that promise. Defaults and abbreviated options unchecked.                                                                |
| 9   | P2    | **Real, much worse: P1.** `title: *Storm*` (an italic title) parses without error, then `toJS()` throws; one such scribble stops the whole project from loading. Confirmed with a probe.                   |
| 10  | P2    | Real, both parts. Heading-mode rename of a scribble ending in `---` without newline breaks its front matter (probe confirmed).                                                                             |
| 11  | P2    | Real, smaller harm: a copy import misses an unsaved fix; nothing is lost.                                                                                                                                  |
| 12  | P2    | Real, low: the error shows on replay.                                                                                                                                                                      |
| 13  | P2    | Real only in a busy outer repository; nearly impossible in the project's own repo.                                                                                                                         |
| 14  | P2    | Partly: the header shows the reduced count, but no reason. Arrow-key writes already in the backlog.                                                                                                        |
| 15  | P2    | Already in the backlog; only with `followActiveEditor: false`.                                                                                                                                             |
| 16  | P2    | Real: Delete Section ignores unlisted `.markdown` files, contrary to the docs.                                                                                                                             |
| 17  | P2    | Real, negligible window (milliseconds).                                                                                                                                                                    |
| 18  | P2    | Partly: quadratic but sub-millisecond below thousands of scribbles; broad refresh is real (any file, `build/` included).                                                                                   |
| 19  | P2    | Facts right; Windows CI already in the backlog. Coverage threshold is never enforced in CI.                                                                                                                |
| 20  | P2    | Real: deleted text can be published with no warning.                                                                                                                                                       |
| 21  | P3    | Real, worse: an unclosed `<!--` inside code erases the rest of the count.                                                                                                                                  |
| 22  | P3    | Real; only hand-written presets without `-o`.                                                                                                                                                              |
| 23  | P3    | Real, low: dev-only dependency; actions are first-party.                                                                                                                                                   |

## Twee vragen aan Lars

De manager legde twee keuzes voor. De eerste ging over de kopie vóór een
definitieve verwijdering: een eigen soort item in de geschiedenis, of een gewoon
save point met de naam "Before deleting …". Een gewoon save point is de kleinste
wijziging, maar telt dan mee voor Go Back en staat tussen de save points die de
schrijver zelf maakte. Lars koos het advies:

> Own kind (Recommended)

De tweede ging over de bevindingen die echt zijn maar een bewuste opstelling of
pech vragen (4, 17, 18 en de grote delen van 14 en 19). De manager raadde aan de
goedkope delen nu te doen en de rest in de backlog te zetten. Lars koos anders:

> Fix all of it now

## Plan

Twee mijlpalen. M12 doet de bevindingen waarbij een schrijver tekst kan
verliezen of op de verkeerde plek kan krijgen (1, 2, 3, 5, 6, 7, 9, 10, 11, 13,
16, 20), in veertien commits. M13 doet de rest: robuustheid, Pandoc, de
Inspector, prestaties, CI. Nieuw in de brief: elke fix krijgt een regressietest,
en de agent moet die test eerst op de oude code zien falen.

Brief aan de implementatie-agent (Opus), letterlijk:

```text
You are the implementation agent for milestone M12 of Scribbler, a VS Code extension in /Users/lars/-work/programming/vscode-scribbles: a Scrivener-style outliner for plain markdown files, with split/merge, metadata, an editable composite view (the Scroll), export to pandoc-ready markdown, and git save points. v0.1.0 is released (private). An external audit found defects; the manager verified them in the code. M12 fixes the ones that can lose or misplace a writer's text. M13 (another agent, later) does the hardening findings; stay out of those.

Read AGENTS.md, docs/agents/ux-conventions.md, docs/agents/testing.md and docs/agents/manifest-schema.md first. The audit is docs/proces/review-codex.md (read it, never edit it). Its finding numbers are used below. Line numbers are from HEAD 9fe7892 and may drift.

Two facts that cut across several commits:
- `project.run` (src/extension/project/project.ts:168-175) is a plain promise queue and not re-entrant. `git.write(...)` queues on it too, so calling `git.write` from inside a `project.run` callback deadlocks; call `git.core.*` directly there and `git.refresh()` afterwards.
- `prompter.confirm` (src/extension/prompts.ts:89-95) is a modal; timers and background tasks still run while it is open.

## Commit points

Each commit does one thing, leaves the tree green, and carries a regression test that fails without the fix (check this by running the new test against the unfixed code before you fix it, and say so per commit in the report). User-facing behaviour changes update docs/ (and docs/manifest-reference.md / docs/agents/manifest-schema.md when they're affected). Messages follow ux-conventions.

1. `Report YAML that cannot be converted as a front matter error` (finding 9).
   yaml 2.9.1's `Document.toJS()` throws `ReferenceError` for an unresolved alias or an excessive alias count, and the parser does NOT put these in `document.errors`. `title: *Storm*` (an italic title written the markdown way) parses with zero errors and then throws; one such scribble rejects `Promise.all` in `refreshFiles` (project.ts ~347, `readScribble` ~395) and the project never loads. Catch the conversion at every boundary: `splitFrontMatter` (src/core/frontmatter.ts ~173, its doc comment says "Never throws": make that true, return the existing `{error, errorKind: 'invalid'}` shape), `setFrontMatter` (~243, throw `FrontMatterError('invalid', …)`), `parseManifest` (src/core/manifest/parse.ts ~89, `ok: false` with a YAML error message), src/core/manifest/serialize.ts ~41. Grep for any other `toJS(` call. The error message must help the writer: say the value starts with `*` or `&` and suggest quoting it. Unit tests: `title: *Storm*`, an alias bomb, for each boundary. E2E: a fixture project with one such scribble loads, its siblings show, and the bad one gets the same diagnostic as other invalid front matter.

2. `Keep the copy before a permanent delete as its own history entry` (finding 1).
   Today `keepInHistory()` (src/core/git/project.ts ~765) makes a plain autosave, and the next named save point folds all unpushed autosaves into a commit whose tree no longer holds the deleted file (`squashRun` ~797-830, `savePoint` ~862-880), so text written since the last save point is gone from the branch. Add a third commit kind: message "Before deleting <what>" (the caller passes the titles or a count) with trailer `Scribbler-Before-Delete: <projectPath>` next to the existing trailers in src/core/git/parse.ts. `keepInHistory` always makes that commit, even when the tree is unchanged since HEAD (HEAD may itself be a foldable autosave). Because `isAutosave` rejects it, `squashRun` stops there: verify. `entryKind` (src/core/git/history.ts ~44-56) learns the kind; the Save Points view shows it with its own codicon and label, and Restore and Compare work on it. It must NOT count as a save point: Go Back (`undoLastSavePoint`), `lastSavePoint`, `hasSavePoint`, the status bar and the autosave pause ignore it. Docs: docs/outliner.md ~162 (what Delete Permanently keeps and how to get it back), docs/git-save-points.md ~110 ("Nothing is lost…" is false today: correct it to what is true after the fix) and ~279, and the kinds of entries the Save Points view shows. Regression (unit, real git in a temp repo like the existing project.test.ts): save point A, create and write a scene, delete it permanently, save point B; the scene's last text is still reachable from the branch and restorable.

3. `Ask before keeping a copy for a permanent delete` (finding 2).
   `deleteNodes` (src/extension/commands/scribbleCommands.ts ~742-810) collects targets from a snapshot, checks dirty editors, makes the copy (~781) and only then confirms (~783); Cancel leaves the commit behind. It also bypasses the autosave pause, so in an outer repository before the first save point it commits where the writer hasn't asked for history. New order: collect and check, confirm, then inside one `project.run`: recheck that every target is still in Trash (reuse the Trash test from `deletePermanently` ~689-694 on `state.manifest`) and still clean, make the copy via `git.core.keepInHistory(...)`, apply the edit, `git.refresh()` after. If the set changed: delete nothing, tell the writer and leave the outline as it is. When no copy can be made (no git, Restricted Mode, outer repository before the first save point: find out how the existing pause logic in src/extension/git/projectGit.ts ~229-241 / status.ts decides), the confirmation says so plainly, so the writer knows the text can't be recovered from the history. Keep the copy with `git.autosave: false`: it is not an autosave; document that. E2E: Cancel leaves the history unchanged; a target restored from Trash between collecting and confirming is not deleted (use the test API to change the outline before answering the prompt, the way other e2e tests answer prompts).

4. `Stop an export that would contain none of its scribbles` (finding 7).
   `runExport` (src/extension/export/exporter.ts ~75-163) writes `result.markdown` (~130) before warnings surface, and then runs Pandoc on it (~148), so a preset whose ids are all stale overwrites both the .md and the .docx with an empty document. Before the write: if every root is unknown (`selectionRoots`, src/core/compile.ts ~252-285) or the compile read no scribble at all (`result.stats.scribbles === 0` with skips), refuse with a `UserError` offering Edit Export Presets and Show Details, and write nothing. An intentionally empty selection (everything excluded by `include: false`) is a separate case: refuse too, with a message that says why. E2E: an existing output's bytes are unchanged after a stale preset.

5. `Leave scribbles in Trash out of preset exports` (finding 20).
   Compile follows selected ids wherever they live, Trash included. Skip a root that sits in the Trash section, with a warning naming it, unless the Trash section itself is the selected root. Unit test in compile; docs/export-and-pandoc.md says what happens.

6. `Recheck the project file before an outline edit writes it` (finding 3).
   src/extension/project/transaction.ts: `readManifestForEdit` (~85-120) reads and dirty-checks scribbler.yaml once; the final write (~255-261) uses that old parse with no recheck, after listing, building (import hashes every source) and moving files. Reuse `checkUnchanged` (~312-330) for the manifest right before the write. Rollback (~192-217): restore a rewritten file only if it still holds the transaction's output (compare with `rewrite.after`, `readTextToRewrite` in fsUtil.ts), report a failed delete instead of swallowing it, and name kept files in the error. `writeNewFile` (src/extension/fsUtil.ts ~57-71) checks existence and writes separately: create exclusively (node `fs.writeFile` with `flag: 'wx'` for file URIs, like `writeTextAtomic` has a node branch ~134). Tests: a manifest changed on disk during a slow build (inject via a test hook or a build callback that writes the file) is not overwritten and the writer gets a message; rollback leaves a file alone that changed after the transaction wrote it.

7. `Write titles after front matter with one shared function` (finding 10, second part).
   `withTitle` in rename (scribbleCommands.ts ~244-263) concatenates the heading onto a closing fence at EOF: `"---\ntitle: x\n---"` becomes `"---\ntitle: x\n---# Storm\n"`, unclosed front matter. `withTitleHeading` (src/core/import.ts ~617-632, not exported) and `restoreFile` (src/core/composite.ts ~633-655) already handle the fence end and line endings. Make one core helper that replaces the body after front matter (keeps BOM, LF/CRLF, either closing fence, a fence at EOF) and use it in rename, import and the Scroll. This is the backlog item "One function for writing after front matter" (docs/backlog.md; the manager updates the backlog, you don't). Unit tests: fence at EOF without newline, CRLF, BOM, `...` fence, no front matter.

8. `Stop a rename when the title cannot be saved` (finding 10, first part).
   `renameScribbleTo` (~320-378) ignores the boolean from `document.save()` and moves the file anyway; when the move fails the title is already saved under the old name. Check the save; if it fails, stop and say so. If the move fails after the save, the message says the title changed but the file name didn't, and that renaming again retries the file name. Look at the checked-save pattern in src/extension/.../frontMatterWriter.ts ~165 and structure.ts ~32.

9. `Recheck unsaved sources when an import is confirmed` (finding 11).
   The Reader takes its dirty-editor snapshot at scan time (src/extension/import/reader.ts ~88-103) and `canMove` is decided then (importCommands.ts ~517-527); the plan preview is non-modal and can stay open. At commit (`writeImport`, ~639-699) only disk hashes are compared, so a source edited but unsaved after Show Plan is copied without the edit, and a move without rewrite slips past the dirty check. At commit, check every source for unsaved editors (reuse `readForCopy`, fsUtil.ts ~82-94, or the reader's real-path matching) and recompute `canMove` against the current section folders. If the recomputed plan differs in paths, mode or warnings from what the writer saw, show the plan again instead of writing. E2E: Copy with a source made dirty after Show Plan is refused with a message naming the file.

10. `Treat .markdown files as markdown everywhere` (finding 16).
    `isMarkdownName` (src/core/import.ts ~238) accepts .md and .markdown; Unlisted files (src/core/outlineFiles.ts ~20), drag and drop (src/extension/outline/dragAndDrop.ts ~163, and its message ~166) and Delete Section's guard (src/extension/commands/sectionCommands.ts ~146) only .md, so Delete Section removes a section whose folder holds only unlisted .markdown files, contrary to docs/outliner.md ~117. Move the predicate to a neutral core module and use it everywhere. Check `fileNameFitsSlug` (src/core/naming.ts ~39) for a .markdown scribble's auto-rename and test it. E2E: a section holding an unlisted .markdown file can't be deleted, and the file shows under Unlisted files.

11. `Check each step when a failed restore rolls back` (finding 6, restore).
    src/core/git/project.ts ~949-964: `swap` moves the ref before `reset` and `read-tree -m -u`; the rollback calls `update-ref` and `reset` with `allowFail: true` and ignores the results, and uses `git` instead of `gitIndex` (no index.lock retry). `swap` updates symbolic HEAD (~705), not the branch captured by `prepareWrite` (~431). Check each rollback step, retry through `gitIndex`, update the captured branch ref, and if rollback can't be proved, throw an error that says what state the branch and files are in and names the commit that holds the writer's text. Unit tests with an injected runner that fails `read-tree` and then a rollback step.

12. `Check for unsaved editors again before a pull changes files` (finding 6, pull).
    src/extension/commands/remoteCommands.ts ~176 checks `unsavedInProject` before `git.write(core => core.pull())` (~192); the fetch (project.ts ~1361) can take a while, the status-bar progress doesn't block typing, and the merge (~1425-1431) then rewrites files under a dirty editor. Split `pull` into fetch and apply (or give it a `beforeApply` callback) and recheck unsaved editors between them; if there are any, stop before changing files and say which, keeping the fetched commits for the next pull.

13. `Send the save point that was made to the address shown` (finding 5).
    `afterSavePoint` (remoteCommands.ts ~58-66) doesn't receive the sha `savePoint` returns (project.ts ~880); `push()` (~1330-1336) resolves the upstream again and pushes `HEAD`. The prompt shows the fetch URL (`git remote get-url`, ~1309) though git pushes to `pushurl`. Consent is keyed per project only (~116-129). Pass sha and branch through, push `<sha>:<remoteRef>`, show `git remote get-url --push`, key the consent on project + push URL + remote ref (a changed destination asks again). Unit tests on the arguments; e2e if the remote suites already cover sending.

14. `Find the last save point beyond the history window` (finding 13).
    `HISTORY_LIMIT = 1000` (project.ts ~50) caps `log()`; `buildHistory` derives `lastSavePoint` only from that window (history.ts ~91), and autosave eligibility (`hasSavePoint`, projectGit.ts ~235 → status.ts ~36) follows it, as do Go Back (~978), the status bar and the view. In an outer repository with a busy first-parent history the last save point falls out of the window and autosave stops with "Autosave starts after your first save point." Add a separate lookup (`git log --first-parent -1 -F --grep="Scribbler-Save-Point: <projectPath>"`, confirmed with `parseLog`/`entryKind`) for `hasSavePoint`, the status bar and Go Back. The Save Points view gets a last item "Show Older…" that loads the next page. Unit test with a temp repo: a save point behind more than the window of commits that don't touch the project (lower the limit through a parameter for the test rather than making 1000 commits, if that keeps the code honest).

If a commit point turns out larger than expected, or a fix needs a decision the brief doesn't settle (UI wording that changes meaning, a new setting, a new dependency), stop and report rather than guessing. If two points can't stay green apart, merge them and say so.

End every commit message with:

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

## Tests

Run lint, format:check, typecheck, unit tests and build after every commit. E2E: run the suites you touched after each commit that touches extension code, and the full suite once at the end. Focus-dependent tests (Merge and Inspector multi-select, Auto-rename, a Scroll auto-save test, some Split tests) fail on this Mac while the owner works at it; CI on xvfb is the judge, so report which failed and whether they're in that known group. Never run e2e while another run is going: check `pgrep -f "\.vscode-test"` first.

## Rules

- Stage files by explicit path only. Never `git add -A`, `git add .` or `git add -u`.
- Do not push, tag or create releases; the manager does that.
- Do not install anything, globally or as a dependency, without asking the manager first. If a permission is denied, stop and report it instead of working around it.
- Don't touch docs/proces/ or docs/backlog.md.
- Markdown through `npx prettier --write <file>` from inside the repo (never on whole directories: docs/ holds docs/proces/).
- No em-dashes in docs or UI strings.

## Report back

The commit list; per commit what changed, the test that covers it and whether you saw it fail before the fix; the verification tally (chain after every commit, e2e suites run and their results); every decision you took yourself; anything you couldn't verify.
```

## Resultaat

De verbruikslimiet stopte de agent na twaalf commits. Na de reset hervatte de
manager dezelfde agent:

```text
Resume M12 where you stopped after the rate limit. State now: HEAD 6fa46f0 (commit points 1-12 done), src/core/git/project.test.ts modified and uncommitted (presumably your failing tests for commit point 13). No e2e run is going. Continue with 13 and 14, then the full e2e run, then report as the brief asks. Same rules.
```

Veertien commits, volgens de commit points:

- `f16529f` Report YAML that cannot be converted as a front matter error
- `6a0d664` Keep the copy before a permanent delete as its own history entry
- `85e37da` Ask before keeping a copy for a permanent delete
- `4f0cc59` Stop an export that would contain none of its scribbles
- `f06d7c6` Leave scribbles in Trash out of preset exports
- `a143db2` Recheck the project file before an outline edit writes it
- `5e1255a` Write titles after front matter with one shared function
- `74af8d8` Stop a rename when the title cannot be saved
- `0ee053a` Recheck unsaved sources when an import is confirmed
- `e8f330f` Treat .markdown files as markdown everywhere
- `ef70e12` Check each step when a failed restore rolls back
- `6fa46f0` Check for unsaved editors again before a pull changes files
- `bab7154` Send the save point that was made to the address shown
- `e97ece8` Find the last save point beyond the history window

Per commit meldde de agent of de nieuwe test eerst faalde. Dat lukte bij twaalf
van de veertien; voor twee e2e-tests bestond de testhaak nog niet in de oude
code, maar hun unit tests faalden wel. Eén e2e-test vond een echte extra fout:
de view toonde "No save points yet" als het venster van de geschiedenis geen
save points bevatte, ook al bestonden ze. Volledige e2e-suite: 265 groen. CI
groen met 264 tests.

## Review

QC-brief, letterlijk:

```text
You are the QC reviewer for milestone M12 of Scribbler, a VS Code extension in /Users/lars/-work/programming/vscode-scribbles. This is a read-only review. Do not edit repo files, do not commit, do not push, do not install anything, and do NOT run the e2e suite. Unit tests, build and scratch scripts (including temp git repos) are fine; put scratch files only under /private/tmp/claude-501/s/702723154598/scratchpad/qc-m12/. Never run git commands that write to the repo.

M12 fixes defects found by an external audit (docs/proces/review-codex.md, findings numbered there). The implementation agent's brief is /private/tmp/claude-501/s/702723154598/scratchpad/m12log/brief.md. The milestone is `git log 9fe7892..e97ece8` (14 commits, one per commit point). The agent listed these decisions it took itself; judge each:
- Before-delete entries are labelled "the copy from before deleting 'X'", restore makes "Restored the copy from before deleting 'X'", trash icon; allowed on an unborn HEAD; not counted for lastSaved; name lists up to 3 titles, else "N scribbles".
- If the copy fails after confirm, nothing is deleted. `keepCopyPause` reasons decide when no copy is made.
- Empty export refused also for an empty section or Trash.
- `writeNewFile` creates the parent folder.
- `replaceBody` applies the fence guard whenever there's no front matter prefix; may add a blank line for never-closed front matter.
- Import recheck `samePlan` also compares titles.
- Rename keeps `.markdown`; Locate accepts both.
- Every git write now refuses when HEAD switched branch during the write (new `GitIncomplete`).
- Pull stopped on open only logs.
- Push: a sha already contained in the remote-tracking ref counts as sent without a network call; push no longer runs `prepareWrite` (only `requireRepo`); consent keyed on project + push URL + remote ref, so existing approvals are asked once more.
- History: "Show Older…" raises the limit by 1000 for the session and never resets; lastSaved beyond the window is looked up too.

Review, most important first:

1. **Does each fix close its finding?** For findings 1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 16, 20: trace the fixed code path and try to break it. Concretely: (1) build a temp repo scenario with the real GitProject (as the unit tests do) where a scene is created, deleted permanently, then two save points follow, and also a pushed autosave before the delete, and a delete before the first save point; is the text reachable and restorable every time? (9) look for any remaining `toJS(` or other yaml conversion (`toJSON`, `.toJS`, `YAML.parse`) that can throw past a boundary; (10) feed `replaceBody` edge cases (BOM + CRLF + fence at EOF, `...` fence, front matter only, empty file, unclosed front matter) and check round-trips through `splitFrontMatter`; (13) can `newestEntries` match another project's trailer (`book` vs `book/old`, paths with regex or grep-special characters, `-F` honoured)?
2. **Regressions in the paths touched.** Git writes (the new branch check: could a normal autosave or save point now fail spuriously, e.g. unborn HEAD, detached HEAD in an outer repo?), push (the "already contained" shortcut: can it report a save point as sent when it isn't on the server, e.g. a stale tracking ref after a force push on the server or a different push URL than fetch URL?), transactions (exclusive create with a parent folder, rollback reporting), rename, import, export.
3. **The decisions above**: wrong for the writer, or inconsistent with docs/agents/ux-conventions.md or existing behaviour?
4. **Tests**: do the new tests test the fix, or something weaker? Name missing coverage that matters (the agent says: exclusive create untested, pull stop on open untested, `changed` push result unit-only, newestEntries paging beyond 50 untested).
5. **Docs**: docs/outliner.md, docs/git-save-points.md, docs/export-and-pandoc.md, docs/import.md, docs/metadata.md, docs/manifest-reference.md match the code; no em-dashes; ux wording.

Report at most 12 findings, most severe first. Each: severity (broken, wrong action, misleading, nit), file:line, what goes wrong for the writer, proof (script and output, or a precise trace), concrete fix. One line per category where you found nothing. End with a short "Out of scope" list.
```

De reviewer bouwde eigen testscenario's met echte git-repositories. De kern van
de mijlpaal hield stand: in elk scenario was verwijderde tekst terug te halen,
er bleef geen onbeschermde YAML-omzetting over, en een zoekactie naar het save
point van project `book` vond nooit dat van `book/old`. Twaalf bevindingen,
waarvan één echte fout:

- **Pull kon een andere branch vooruitzetten.** De agent splitste de pull in
  downloaden en toepassen, met een controle op niet-opgeslagen editors ertussen.
  Maar wie tijdens het downloaden van branch wisselde, kreeg de wijzigingen op
  die andere branch. De agent had in zijn rapport geschreven dat "every git
  write now refuses when HEAD switched branch". Voor de pull klopte dat niet.
- **Een mislukte kopie zei niet waarom.** Als git de Trash-map negeerde, kon de
  kopie niet gemaakt worden, en weigerde elke verwijdering met "See the output
  for details", zonder uitweg.
- **De kiezers voor Restore en Compare** zeiden "This project has no save points
  yet" terwijl de statusbalk er een toonde, in precies het scenario van
  bevinding 13.
- Verder: een stille pull bij het openen, verkeerde redenen in de bevestiging,
  geneste aanhalingstekens, een commit-id in een melding die de schrijver
  nergens ziet, een wachtwoord uit een push-URL dat in de opgeslagen toestemming
  kon belanden, en documentatie en changelog die achterliepen.

Fixbrief aan de implementatie-agent, letterlijk:

```text
QC fix round for M12. A reviewer checked your 14 commits (CI green on e97ece8: 264 passing). Finding 1 of the audit, 9, 10 and 13 held up under its own scripts, and it judged most of your decisions sound. Fix the points below, one commit each unless noted, same rules as before (stage by explicit path, no push, no install, don't touch docs/proces/ or docs/backlog.md, check `pgrep -f "\.vscode-test"` before e2e). The reviewer's scratch tests are in /private/tmp/claude-501/s/702723154598/scratchpad/qc-m12/ (f1, f10, f13, pull, ee, y .test.ts); reuse them as regression tests where they fit.

1. **Pull can fast-forward another branch.** src/core/git/project.ts ~1668: after `beforeApply`, `merge --ff-only target` runs on whatever HEAD is then; a branch switch during the fetch fast-forwards the other branch, and in an outer repo the "outside the project" check (~1645) was computed against the old head. Before the merge, require `symbolic-ref -q HEAD` = `context.branch` and `rev-parse HEAD` = `context.head`, otherwise refuse with `moved` like `swap`. (If replacing the merge with `read-tree -m -u` + `swap` is cleaner and keeps the ignored-file and dirty-tree refusals, that's fine too.) Test: qc-m12/pull.test.ts as a unit test.

2. **A failed copy before a permanent delete gives no reason.** scribbleCommands.ts ~846-857 throws away the refusal's wording. Build the message with `gitUserError(error)` and keep "so it deleted nothing". Then offer "Delete Without a Copy" behind a second modal that says plainly the text can't be recovered from the history. E2E: git-ignore `trash/`, delete permanently: the message names the ignored file, the file still exists; choosing Delete Without a Copy deletes it.

3. **Restore/Compare pickers ignore save points beyond the window.** savePointCommands.ts ~84-95 lists only the window, so "This project has no save points yet." shows while the status bar names one. When the window holds none and `history.truncated`, fill the pick from `git.core.newestSavePoints(n)` (a sensible n, e.g. 20) or put a Show Older item in it. Test it.

4. **A pull stopped on open is silent.** remoteCommands.ts ~237: show a non-modal warning naming the unsaved editors, with Save and Get Latest Changes. E2E like your slow-server pull test, on the open path.

5. **Docs and changelog.** docs/git-save-points.md ~340 still says `HEAD:<upstream>`; ~110 "the next save point you make takes their place" is no longer always true (fix 6 below may make it true again; write what the code does after fix 6). CHANGELOG.md `[Unreleased]`: add the user-visible changes of M12 in the existing style, including that sending asks once more per address and branch. One commit for the docs, one for the changelog (after the other fixes, so it lists them too).

6. **The before-delete entry pins the autosaves below it.** project.ts ~815-829 uses `[head]` as parent. Use `squashRun(head).parent` as a save point does (its tree holds the whole project at that moment, so nothing is lost), so later save points can fold what's below. Test with the reviewer's f1 scenario A: after two more save points the history no longer keeps the old 'Autosave' below the entry.

7. **Nested quotes in the delete confirmation** (~821): "…as 'Before deleting 'Calm''…". Use the view's wording: "keeps a copy from before deleting 'Calm' in the history". Update the e2e assertion.

8. **Wrong reason when no copy is kept.** status.ts ~63 / scribbleCommands.ts ~808-812 say "Save points are off for this project" when git is missing, the repo errors or in Restricted Mode, and a vague "cannot write … right now" for noIdentity. Derive the reason from the state kind, the trust gate and `blocked.reason`, reusing `autosavePause`'s wording per case.

9. **Failed-rollback message.** project.ts ~1082/1086 tells the writer to restore a 7-char sha the view never shows, and puts `git status` in backticks in a notification. Name the entry as the Save Points view shows it, and drop the backticks.

10. **Empty-export reasons with mixed causes.** compile.ts ~318-335: one id gone + one in Trash says "Every scribble … is in the Trash" (qc-m12/ee.test.ts). Report the causes with counts when they're mixed. Move the JSDoc that now sits on `EMPTY_REASONS` (exporter.ts ~442) back onto `logOutcome`. docs/export-and-pandoc.md ~41-46: say an empty section or Trash is refused too.

11. **Tests that matter and are missing** (add them in the commits above where they belong, or one commit `Test …` if they cover existing behaviour): the import "plan changed" re-confirm loop in `commitImport` and a move downgraded to a copy (e2e); `writeNewFile` exclusive create (EEXIST, e2e or a node-level test); `newestEntries` paging beyond one page (unit; qc-m12/f13.test.ts has 120 foreign trailers); the `changed` push result in e2e if feasible.

12. **Wording and convention nits** (one commit):
    - yamlText.ts ~181 names anchor `'Storm*'`; quote the raw value. ~187 adds the `*`/`&` hint to unrelated conversion errors: only add it for alias errors.
    - savePointsView.ts ~348 "Show Older…": ux-conventions reserve the ellipsis for commands that ask for more; call it "Show Older Save Points".
    - package.json ~350 / docs/outliner.md ~175: "Restore Project to This Save Point" on an entry whose tooltip says it isn't a save point. Give before-delete entries their own menu title ("Restore Project to This Copy") via contextValue; keep one command id if possible.
    - remoteCommands.ts ~134: the consent key holds the raw push URL, so `https://user:token@…` lands in workspaceState. Key on `displayUrl(pushUrl)`.

Report back with the commit list, what changed, the test per point and whether it failed before the fix, and the verification tally (chain after every commit; e2e for the suites touched, and the full suite once at the end).
```

Veertien fix-commits:

- `937f19d` Refuse a pull when HEAD moved during the fetch
- `f18ee86` Let the copy before a delete replace the autosaves below it
- `c9a6fdd` Say why no copy is kept before a permanent delete
- `ed29e13` Name the copy before a delete without nested quotes
- `4279185` Say why the copy before a delete failed, and offer to delete anyway
- `5acb8da` Offer save points beyond the history window in the pickers
- `e4d1956` Say so when a pull on open stops for unsaved editors
- `306958d` Name the entry that holds the text when a restore rollback fails
- `bb70ced` Count each cause when an export holds none of its scribbles
- `aeefdb4` Tidy wording of YAML errors, Show Older and the copy's restore
- `4a46373` Say so when a file appears where an edit creates one
- `6734818` Test the import re-ask, trailer paging and a changed push address
- `5615163` Describe sending, pulling and the before-delete copy as they work
  now
- `ffd2ff2` List the changes since 0.1.0 in the changelog

Volledige e2e-suite: 272 groen. CI groen met 271 tests.

## Reflectie

- Lars vroeg uitdrukkelijk om oplossen of weerleggen, en dat bleek nodig. Het
  externe rapport was grondig, maar zijn ernst volgde een algemeen model van
  risico, niet de situatie van één schrijver. Na verificatie werden twee
  bevindingen met prioriteit 1 klein, en werd een bevinding met prioriteit 2 de
  ernstigste van allemaal. Een rapport van een ander model is input, geen
  opdracht.
- De ernstigste fout was banaal: een titel in cursief. Geen van de 937 tests en
  geen van de eerdere reviews zag hem. Het andere model zag de plek, maar
  onderschatte wat er gebeurt. De verificatie zocht een gewoon voorbeeld van een
  abstracte bewering, en daar zat het verschil.
- Bevinding 1 was een fout in een eerdere fix. In M10 voegde de manager na QC
  een autosave toe vóór een definitieve verwijdering, zodat de belofte in de
  bevestiging zou kloppen. Niemand keek wat het volgende save point met die
  autosave doet. Een fix verdient dezelfde vraag als de oorspronkelijke code:
  wat gebeurt er daarna?
- De eis dat elke test eerst faalt, werkte. De agent rapporteerde het per
  commit, en een van die tests vond een fout die niemand gezocht had.
- Een zelfrapport van een agent is een bewering, geen bewijs. De agent schreef
  dat elke git-schrijfactie een wissel van branch weigerde; de reviewer bewees
  met een script dat de pull dat niet deed.
- Lars koos tegen het advies van de manager om ook de dure bevindingen nu op te
  lossen. Dat is zijn afweging: het maakt M13 groter, met twee momenten waarop
  hij een nieuwe dependency moet goedkeuren.
