# Scribbler project review

Reviewed on 7 December 2026 at commit `9fe7892ea0950ccf95ac1b2be768f8d105edd92d`
(package version 0.1.0).

## Summary

The first fixes should protect the writer's recovery copy after a permanent
delete, bind updates to the files and versions the writer approved, and enforce
export restrictions on the actual filesystem destination. The existing suites
cover the usual writing workflows well. Most findings concern what happens when
a file, branch, selection, or destination changes during an operation.

| Priority | Meaning                                                                                                          |
| -------- | ---------------------------------------------------------------------------------------------------------------- |
| P1       | A credible path to losing or overwriting work, sending the wrong history, or crossing a protected write boundary |
| P2       | Incorrect behavior, a failure that disrupts a workflow, or a gap in verification                                 |
| P3       | Lower-impact usability, performance, or maintenance issue                                                        |

The review followed the entry points for project creation and loading, outline
edits and drag and drop, split and merge, undo and Trash, metadata and the
Inspector, the Scroll, Markdown import and export, Pandoc, Git save points and
remotes, and VSIX packaging and release. It used the writer documentation as the
expected behavior. Findings describe current code unless marked as a known
backlog item. Suggested regression checks are part of the fixes.

## Verification

- Build, lint, formatting, and TypeScript checks passed on a temporary copy.
- The Vitest coverage run passed all 937 tests in 43 files. It reported 98.92%
  line coverage and 94.13% branch coverage across the configured sources.
  Extension-host and webview behavior sit outside that coverage measurement.
- Temporary functional checks confirmed that a permanent-delete recovery
  snapshot drops out of active Git history after a subsequent save point, and
  that an export containing only stale IDs compiles to an empty document. A
  preset that names a scene by ID also still compiles it after it moves to
  Trash.
- All 249 end-to-end tests passed in VS Code 1.140.0, including the real Pandoc
  DOCX conversion. The host used Git 2.56.1 and Pandoc 3.14.
- The production VSIX built successfully and contained 21 files, including the
  extension bundle, Inspector assets, and walkthrough pages.
- The locked dependency audit found nine affected package entries in the full
  tree (one high, seven moderate, one low). The runtime-only audit reported
  zero.
- Desktop VS Code was exercised on macOS with real Git and Pandoc available.
  Cross-platform behavior, screen-reader use, and real Restricted Mode were
  assessed from source and test configuration. The regular E2E run disables
  Workspace Trust, and the Inspector test API bypasses browser event handling.

## P1 findings

### 1. The next save point can remove the permanent-delete recovery copy

**Confirmed with a temporary Git repository.** Delete Permanently and Empty
Trash tell the writer to recover the text from the last autosave or save point.
`keepInHistory()` creates an ordinary autosave, so the next named save point can
fold it into a commit whose tree already excludes the deleted file. In the
check, the recovery commit contained the only committed copy of the deleted
draft. The next save point folded one autosave and the recovery commit
disappeared from the branch and Save Points view. The reflog may still retain it
temporarily.

**Proposed fix.** Store pre-delete snapshots as a distinct, durable recovery
entry that survives autosave squashing, and show it in Save Points. If a
matching snapshot already exists only as a squashable autosave, preserve that
commit too. Add a regression for a draft created and deleted between two named
save points, then recover it after another save point.

[Delete confirmation](src/extension/commands/scribbleCommands.ts#L779) ·
[Recovery snapshot and squash eligibility](src/core/git/project.ts#L758) ·
[Save point construction](src/core/git/project.ts#L862) ·
[Writer documentation](docs/outliner.md#L150)

### 2. Permanent deletion can act on a different state than the one confirmed

The command checks dirty editors and writes the recovery snapshot before showing
the confirmation. The confirmation can sit open while the project changes. After
it closes, the command removes the same IDs from the fresh outline without first
checking that they are still in Trash, that the affected subtree is the same, or
that its file versions match the recovery commit. A later edit can therefore
escape the backup. A cancelled deletion can also leave an unsolicited autosave.

**Proposed fix.** Capture the IDs, section membership and affected versions for
confirmation. After confirmation, serialize the destructive operation,
revalidate the complete target set and dirty editors, then make the recovery
snapshot and delete the validated versions in the same operation. Abort or ask
again if the set changed. Test cancellation, changes made while the confirmation
is pending, and a node restored before the delete commits.

[Target collection, confirmation and deletion](src/extension/commands/scribbleCommands.ts#L742)

### 3. Outline transactions can overwrite a newer project file

`applyEdit()` reads `scribbler.yaml` and checks whether its editor is dirty
before planning. Listing folders, hashing imports and moving files all happen
after that read. The final atomic replacement uses the old YAML document with no
check that the disk bytes and editor version still match. The per-project queue
serializes this extension instance, while other VS Code windows, external
editors, and Git can still change the manifest. Rollback also overwrites
rewritten files without checking whether they have since changed. A failed
delete in rollback is silently swallowed.

**Proposed fix.** Check the manifest bytes and any open document version before
the first mutation and again at commit. Use exclusive creation for new files,
since the current existence check and write are separate. Make rollback
conditional on each path still containing the transaction's output and report
any retained files. For multi-file crash recovery, keep a small recovery journal
or retained staging area. Add fault-injection tests that insert an external edit
during planning, during commit, and during rollback.

[Manifest read and planning](src/extension/project/transaction.ts#L85) ·
[Rollback and final write](src/extension/project/transaction.ts#L192) ·
[New-file creation](src/extension/fsUtil.ts#L57)

### 4. File confinement omits policy checks on resolved paths

Manifest parsing and Markdown export reject hidden locations by their declared
names, while the filesystem helper checks only whether the resolved parent
remains below the project root. Consequently, an in-project alias can refer to a
section folder or hidden area that the write policy otherwise protects.
Directory cleanup in Delete Section also goes around the shared write check. The
current linked-folder tests cover a link outside the project, a different case
from an in-project path with a protected destination.

**Proposed fix.** Put project-bound writes behind one operation-aware path
validator. Apply the operation's policy to both the declared and resolved paths,
distinguish operations that replace a directory entry from those that follow the
final link, and handle symlink and resolution errors explicitly. Apply it to
section cleanup and reject provider-backed writes when the required containment
guarantee cannot be established. Add boundary coverage in a disposable fixture
and in Restricted Mode.

[Manifest section restrictions](src/core/manifest/parse.ts#L547) ·
[Export path policy](src/core/exportPaths.ts#L43) ·
[Real-path checks](src/extension/fsUtil.ts#L173) ·
[Section cleanup](src/extension/commands/sectionCommands.ts#L134) ·
[Linked-folder suite](test/e2e/suite/linkedFolder.test.ts)

### 5. Sending a save point can resolve a different destination or branch

The outer-repository consent is keyed to the project. Its prompt takes the
remote name from the fetch URL, although Git supports distinct push URLs. An
existing consent also survives an upstream change. The callback then resolves
the branch again and pushes `HEAD`, after the save point and potentially after a
prompt. A branch switch, later commit, or remote reconfiguration can change what
is sent or where it goes. In an outer repository the branch can contain work
outside the writing project.

**Proposed fix.** Pass the saved commit and branch into the send flow. Show and
bind consent to the effective push endpoints and destination ref, plus the
repository identity when the project is in an outer repository. Revalidate that
tuple before running a non-forced push of the captured commit. Test different
fetch/push configurations, changed upstreams, and a branch switch or later
commit while consent is pending.

[Send workflow and consent](src/extension/commands/remoteCommands.ts#L54) ·
[Upstream resolution and push](src/core/git/project.ts#L1285) ·
[Git push URL behavior](https://git-scm.com/docs/git-push#_named_remote_in_configuration_file)

### 6. Git restore and pull leave windows for conflicting edits

Restore advances `HEAD` before updating the index and worktree. If a later step
fails, the rollback reference and index commands ignore nonzero results. The
previous draft can remain recoverable in Git, but callers get the original error
without knowing whether the branch or index was actually repaired. Pull checks
dirty VS Code editors before entering the queued operation and before the
network fetch. Changes made in an editor during the fetch can remain invisible
to Git's worktree check. Local save-point writes also compare an old commit
through symbolic `HEAD`; that comparison does not establish that the active
branch is still the branch the operation prepared.

**Proposed fix.** Bind local mutations to the captured ref and commit. Recheck
branch, editor and relevant index state after the fetch or plan and immediately
before applying worktree changes. If rollback cannot be proved successful,
report the actual ref and index state plus the recovery commit SHA. Add tests
with a blocked index, a branch switch at an unchanged commit, and an editor
modified while a fetch is delayed.

[Captured write context](src/core/git/project.ts#L423) ·
[Reference update](src/core/git/project.ts#L693) ·
[Restore commit and rollback](src/core/git/project.ts#L949) ·
[Dirty-editor check and pull](src/extension/commands/remoteCommands.ts#L157)

## P2 findings

### 7. A stale preset can replace a usable manuscript with an empty export

**Compile result confirmed.** A preset with only missing IDs compiles to an
empty string or a metadata-only document with warnings. `runExport()` writes
that result over the previous output before surfacing the warnings. A selection
of entirely missing files has the same practical effect. The documented
overwrite behavior is appropriate for successful generation, but this case can
erase the last usable output.

**Proposed fix.** Stop before writing when all requested roots are unknown or
every selected manuscript source is unreadable. Offer **Edit Export Presets** or
**Show Details**. Treat an intentionally empty or wholly excluded selection as a
separate user decision when replacing an existing output. Test the final bytes
of an existing manuscript after a stale preset is rejected.

[Compile selection and warnings](src/core/compile.ts#L139) ·
[Output written before warnings are surfaced](src/extension/export/exporter.ts#L111)
· [Preset and overwrite documentation](docs/export-and-pandoc.md#L34)

### 8. Pandoc output checks cover less than the documentation promises

Restricted Mode skips Pandoc, which is an appropriate default. In a trusted
workspace, the extension validates explicit `-o` and `--output` arguments.
Pandoc also supports output through a defaults file and auxiliary output
options. An existing final-path symlink also matters because Pandoc writes to
the final destination itself, while the shared real-path check resolves its
parent. Free-form arguments and filters are effectively a trusted build step.

**Proposed fix.** Give the built-in format presets a structured output field and
a constrained set of safe options. Run conversion to a temporary output, check
the result, and publish it atomically under the same resolved-path policy as
Markdown export. For advanced presets that retain arbitrary arguments, describe
the full trust boundary and avoid promising confinement. Cover defaults,
auxiliary output, linked destinations, and cancelled conversion.

[Pandoc argument inspection](src/core/pandoc.ts#L32) ·
[Output validation and process invocation](src/extension/export/exporter.ts#L256)
· [Pandoc documentation in Scribbler](docs/export-and-pandoc.md#L182) ·
[Pandoc User's Guide](https://pandoc.org/MANUAL.html#defaults-files)

### 9. YAML conversion errors can escape the normal diagnostic path

`parseManifest()` and `splitFrontMatter()` inspect parser diagnostics and then
call `Document.toJS()` without handling conversion exceptions. The installed
YAML library can raise a conversion error when its alias guard rejects a
document. `splitFrontMatter()` promises to return a structured error, and the
project loader expects the same contract from the manifest parser. As written,
an affected note can interrupt a batch of reads or a live metadata update, while
an affected manifest can prevent the normal last-good-outline diagnostic.

**Proposed fix.** Catch and translate YAML conversion errors at the parsing
boundary. Keep the existing alias guard and impose a finite schema depth or
explicit cycle handling for structures traversed recursively. Retain the last
valid model and isolate failures to the affected file. Test the error
translation and recovery without letting exceptions leave the host callback.

[Manifest conversion](src/core/manifest/parse.ts#L74) ·
[Front matter conversion](src/core/frontmatter.ts#L139) ·
[Project loading and diagnostics](src/extension/project/project.ts#L177)

### 10. Rename can change the title before the filename operation succeeds

Rename Scribble applies an editor edit, awaits `document.save()` for a clean
document without checking the boolean, and only then performs the filename
transaction. A save refusal or a later move/manifest failure can leave part of
the rename applied. In heading mode, a separate edge case affects front matter
whose closing fence is at EOF with no newline. The title is concatenated
straight onto the fence, which turns a valid block into unclosed front matter.
The repository already tracks the broader need for a common front matter/body
writer.

**Proposed fix.** Use a single checked rewrite-and-move plan for clean files.
For dirty editors, preserve the editor buffer explicitly and defer moving until
the title is saved, or safely reverse the editor edit on failure. Share a
body-suffix helper across Markdown authors and preserve LF, CRLF, BOM, and
either closing fence. Cover refusal to save, failure to move, and metadata-only
scribbles whose closing fence has no final newline.

[Title rendering](src/extension/commands/scribbleCommands.ts#L244) ·
[Rename sequence](src/extension/commands/scribbleCommands.ts#L320) ·
[Shared writer backlog](docs/backlog.md#one-function-for-writing-after-front-matter)
·
[VS Code TextDocument API](https://code.visualstudio.com/api/references/vscode-api#TextDocument)

### 11. An import can proceed after its preview has become stale

The initial scan captures dirty documents and eligible folders. The final write
builds a fresh plan, then compares source disk hashes with the preview. A file
edited in VS Code after the preview still has the same disk hash. A copy uses
the old text, and a move that needs no title rewrite bypasses the transaction's
dirty rewrite check. A changed destination or title mode can also change the
plan the writer approved.

**Proposed fix.** Recheck dirty buffers and move eligibility for all source
files at commit, including sources that need no rewrite. If replanning changes
the affected paths, mode, or user-visible warnings, show the revised plan for
confirmation. Test Copy and Move with an editor made dirty after **Show Plan**,
and a title-mode or section-folder change during the preview.

[Initial scan and confirmation](src/extension/commands/importCommands.ts#L257) ·
[Dirty snapshot](src/extension/import/reader.ts#L88) ·
[Final plan and source hash check](src/extension/commands/importCommands.ts#L639)

### 12. Save as Preset can offer an export that cannot be replayed

The export notification offers **Save as Preset…** whenever an ad hoc export has
an in-project relative output. Save as Preset persists that request without
running the preset-only filename and hidden-path checks. VS Code's save dialog
filters and preset validation are separate, so an ad hoc destination that is
valid for a user-selected file can become an invalid preset. The error appears
only when the writer runs it again.

**Proposed fix.** Run preset path validation before saving. For ineligible
destinations, offer a valid Markdown path and show it in the preset preview.
Validate the generated Pandoc destination at the same time. Test save and replay
as one workflow.

[Ad hoc output choice](src/extension/commands/exportCommands.ts#L202) ·
[Replay validation](src/extension/commands/exportCommands.ts#L261) ·
[Preset-saving action](src/extension/export/exporter.ts#L190) ·
[Preset persistence](src/extension/export/exporter.ts#L456)

### 13. Autosave eligibility depends on the history view's 1,000-commit window

Git history is capped at 1,000 first-parent commits. The autosave timer treats
the latest visible save point as evidence that the first save point happened.
When that save point leaves the window, autosave can stop and tell an
established project to create its first save point. Commits from elsewhere in an
outer repository count toward that window. Earlier save points also become
unavailable in the UI despite still being on the branch.

**Proposed fix.** Keep paging for the view and resolve the latest project save
point independently of the visible window. Support loading older history or
state the display limit explicitly. Test a project with an older save point
behind 1,000 commits that leave its project files alone.

[Git history limit](src/core/git/project.ts#L50) ·
[History query](src/core/git/project.ts#L993) ·
[Autosave eligibility](src/extension/git/projectGit.ts#L229)

### 14. The Inspector silently edits a subset of a multi-selection

When the outline selection spans projects, the Inspector picks the first project
and filters away the rest. It also filters out missing files before building the
form. The remaining selection looks editable without saying what was excluded,
so a bulk status or export-inclusion change can affect fewer scribbles than the
writer selected. Its native selects also write on `change`, a known source of
intermediate writes when navigating a closed select with arrow keys on Windows
and Linux.

**Proposed fix.** Make the applicable selection explicit. Show counts and
reasons for missing files, and disable cross-project bulk controls unless a
project is selected explicitly. Use an Apply interaction or a picker that
commits only when accepted. Add real webview tests for pointer, keyboard,
mixed-selection, and focus-loss paths.

[Inspector selection](src/extension/inspector/inspectorView.ts#L129) ·
[Webview change handlers](src/webview/inspector.ts#L460) ·
[Known keyboard follow-up](docs/backlog.md#follow-ups-from-m10)

### 15. Palette targeting can disagree with the writer's active editor

The palette prioritizes any visible outline selection. With `followActiveEditor`
disabled, the outline can stay on a different scribble while the writer invokes
a command from a text editor. This behavior is documented and is already in the
backlog, but it affects commands including Move to Trash and metadata edits,
where the target choice matters.

**Proposed fix.** Keep explicit context menus and outline shortcuts bound to
their outline targets. For palette commands with conflicting targets, prefer the
last focused surface or display the candidate target before a consequential
edit. Keep command visibility and actual target resolution on the same rules.

[Target resolution](src/extension/outline/outlineView.ts#L134) ·
[Known targeting follow-up](docs/backlog.md#follow-ups-from-m10)

### 16. Markdown file discovery depends on the entry point

Import recognizes `.md` and `.markdown`. Explorer drag and drop and the Unlisted
files view only recognize `.md`. Delete Section uses the narrower check too, so
it can remove a section with unlisted `.markdown` content that the user
documentation says would block deletion. It leaves the nonempty folder on disk,
but the folder disappears from the writing outline.

**Proposed fix.** Centralize Markdown recognition and use it across import, drag
and drop, unlisted file discovery, and the section deletion guard. Audit
file-dialog filters against the same supported types. Test a `.markdown` file
through every entry point.

[Import predicate](src/core/import.ts#L238) ·
[Unlisted file filtering](src/core/outlineFiles.ts#L12) ·
[Drag and drop](src/extension/outline/dragAndDrop.ts#L158) ·
[Section deletion](src/extension/commands/sectionCommands.ts#L134)

### 17. Export reads and writes can span different project versions

`runExport()` captures the manifest once, then `readFiles()` consults the
current project model and reads source files outside the project edit queue. An
outline move or refresh during that interval can pair an old outline and
relative link base with newer section paths. Multiple exports can also write the
same output while either conversion is in flight. These races can produce a
plausible file that mixes versions.

**Proposed fix.** Capture an immutable manifest, URI list and editor text
snapshot inside the project queue. Compile from that snapshot and serialize
publication by output path. Keep the long-running conversion outside the editing
queue, with isolated staging and an explicit publish step. Test a concurrent
outline move and two overlapping exports to the same destination.

[Manifest snapshot and output write](src/extension/export/exporter.ts#L75) ·
[Current-model reads](src/extension/export/exporter.ts#L361)

### 18. Long Scrolls repeat work on ordinary edits and unrelated file changes

Marker parsing constructs a new set of later markers at each valid boundary,
even when the markers are intact and in order. That is quadratic in the number
of scribbles and is on the typing diagnostics path. An unrelated change inside
the project can also schedule every open Scroll, and each `stat()` rebuilds the
view from its files. Short fixture tests establish behavior, but they do not
represent a book-sized Scroll.

**Proposed fix.** Index marker positions and malformed IDs once, add a linear
path for the normal case, and map changed source URIs to Scroll membership
before scheduling refreshes. Bound file-read concurrency and add a workload with
realistic manuscript sizes to measure typing latency and repeated filesystem
reads.

[Repeated marker lookup](src/core/composite.ts#L365) ·
[Typing diagnostics](src/extension/composite/compositeGuard.ts#L74) ·
[Scroll stat and broad invalidation](src/extension/composite/compositeFileSystem.ts#L344)

### 19. CI leaves several important environment and interaction paths untested

The test launcher forces Workspace Trust off, so the suite cannot prove that an
actual restricted host suppresses Git commands and Pandoc execution. Inspector
E2E drives the extension's message handling directly, leaving its keyboard and
focus behavior outside the suite. CI runs desktop E2E on Linux and unit tests on
Linux and macOS. The Windows path and filesystem handling has no CI run. The
dedicated coverage threshold is also outside the CI job.

**Proposed fix.** Add a narrow trusted/restricted integration matrix, a real
Inspector interaction smoke test, and Windows unit and file-operation checks.
Run the existing coverage command in CI. Prioritize cross-platform scenarios
around cancellation, dirty editors, and path identity ahead of new happy-path
coverage.

[Test launch flags](.vscode-test.mjs#L41) ·
[Inspector test API](docs/agents/testing.md#the-test-api-srcextensiontestapits)
· [CI jobs](.github/workflows/ci.yml) ·
[Coverage configuration](vitest.config.mts)

### 20. A preset can still publish a scene moved to Trash

**Compile result confirmed.** Export Sections hides Trash, but compilation still
follows explicitly selected IDs wherever they live. A writer can make a preset
from a scene selection, move a scene to Trash, and rerun the preset. The deleted
scene is still included with no warning. A Draft-section preset behaves
differently because the scene has moved out of its subtree.

**Proposed fix.** Exclude Trash by default at the compile boundary. If exporting
a trashed draft is a supported recovery workflow, require a deliberate choice
and show that choice in the export summary. Flag older presets that now point
into Trash and test a scene moved to Trash after saving a preset.

[Section picker](src/extension/commands/exportCommands.ts#L173) ·
[Selection resolution](src/core/compile.ts#L252) ·
[Compile inclusion checks](src/core/compile.ts#L139)

## P3 findings

### 21. The word counter strips text inside literal code

The documented word count includes inline and fenced code. The implementation
first strips all HTML-comment-shaped text, then removes Markdown constructs
without tracking code context. A literal comment in a code example or code span
can therefore lower a scribble's count, the project total, and the writer's
daily progress. Whitespace tokenization also has limitations for scripts that do
not separate words with spaces.

**Proposed fix.** Reuse the Markdown token stream to distinguish literal code
from markup. Preserve the existing rules for visible link and image text, and
define the desired word-segmentation behavior for the languages Scribbler
supports. Add examples for literal HTML in code, nested links, and CJK text.

[Word-count contract and implementation](src/core/wordcount.ts#L1)

### 22. The output log can contain the manuscript itself

When a Pandoc preset sends its output to standard output, the process runner
writes the complete result into the Scribbler log. This is local logging, but it
puts manuscript text inside a channel writers can copy when reporting problems.
The same runner buffers up to 64 MiB per command.

**Proposed fix.** In ordinary export presets route the document to a chosen
file. Where stdout is intentional, preview it explicitly or log its byte count
and keep the text out of diagnostics. Bound and redact subprocess diagnostics
shared in support logs.

[Pandoc stdout handling](src/extension/export/pandoc.ts#L23)

### 23. Dependency and workflow hardening belongs in the release checklist

The full npm audit flags a high-severity `serialize-javascript` advisory in the
test tooling, alongside lower-severity findings in test and packaging
dependencies. That dependency tree runs in the build environment. The workflow
separation and use of `persist-credentials: false` already limit token exposure.
CI and release still resolve Actions through mutable major tags.

**Proposed fix.** Track supported top-level upgrades and verify a patched
lockfile with build, E2E, and packaging. Review any temporary transitive
override against its dependent package. Pin workflow actions to verified commit
SHAs and automate their updates. Gate on runtime advisories and track build-tool
advisories with separate severity and exposure.

[Locked dependencies](package-lock.json) ·
[Release job permissions](.github/workflows/release.yml) ·
[GitHub Actions security guidance](https://docs.github.com/en/actions/reference/security/secure-use)
·
[Serialize JavaScript advisory](https://github.com/advisories/GHSA-5c6j-r48x-rmvq)

## Existing strengths to preserve

- Plain Markdown and a stable-ID manifest make projects inspectable and
  recoverable with standard editors and Git. The pure core and injected Git
  runner make the important transformations testable.
- Golden files and real VS Code E2E fixtures cover the primary editing routes.
  The Scroll protects dirty buffers with per-scribble conflict checks and
  provides Compare and Revert. The Inspector uses a nonce-based content security
  policy, local resource roots and typed message validation.
- Git and Pandoc use argument arrays without a shell. The trust gates and
  separate build and publishing jobs provide a sound basis for the boundary
  fixes above. The existing backlog already records private-repository
  documentation links as a distribution issue, so it remains a public-release
  prerequisite.
