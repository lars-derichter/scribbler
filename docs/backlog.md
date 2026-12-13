# Backlog

Ideas, improvements and known bugs that are not scheduled yet. Each entry keeps
the original request, the reasoning and the decisions taken, so it can be picked
up later without redoing the discussion. When an entry becomes a milestone, move
it to [plan.md](plan.md) and leave a pointer here.

Status values: `idea` (not discussed), `decided` (scope agreed, not scheduled),
`planned` (assigned to a milestone), `open question` (needs a decision).

## Wikilinks for internal links

- **Status:** planned, M15 (see [plan.md](plan.md#after-v010))
- **Requested:** 2026-12-06

The design and decisions moved to the plan. The full entry as decided is in git
history (commit b045c30, `docs/backlog.md`).

## Revising and commenting on text

- **Status:** planned, M16 and M17 (see [plan.md](plan.md#after-v010))
- **Requested:** 2026-12-07

CriticMarkup with Word export and re-import moved to the plan. Revision colours
stayed behind as their own entry below.

## Revision colours

- **Status:** idea
- **Raised:** 2026-12-08, when M16 was planned

Scrivener's revision mode colours new text per revision round. CriticMarkup has
no round marker, so this needs one in the text (for example a comment with the
round on each insertion) or a comparison with a save point. Lars left it out of
M16.

## Public repository and Marketplace

- **Status:** done
- **Raised:** 2026-12-07, in the M10 QC review

Done by 2026-12-10: the repository is public and Scribbler is on the Visual
Studio Marketplace as `lars-derichter.scribbler`. Done on 2026-12-11 (M20): the
release workflow publishes each version tag to the Marketplace and Open VSX with
trusted publishing, no stored token; the steps are in
[agents/release.md](agents/release.md). Done on 2026-12-13 (M22): the README
shows the screenshots, made by `npm run screenshots`.

The original entry:

The repository was private, so for anyone without access the documentation links
in the extension (the welcome views, the README in the Extensions view) give a
404, and the GitHub release can't be downloaded. v0.1.0 ships that way, for
Lars's own use. Lars wants to try the extension in real life before it goes
further:

> You do not publish in vscode marketplace yet? I would like to wait until I
> have tried the extension in real life.

Before going public: make the repository public (the process log in
`docs/proces/` becomes public with it) or bundle the docs in the VSIX and open
them with the markdown preview, uncomment the README screenshots, and decide on
Marketplace publishing (`vsce publish`, a publisher account and a token in the
release workflow) and Open VSX.

## Pre-release channel on the registries

- **Status:** idea
- **Raised:** 2026-12-11, in M20

A tag with a hyphen (`v1.0.0-beta.1`) makes a GitHub prerelease only: the
Marketplace and Open VSX accept no semver prerelease versions, so the publish
jobs skip it. Both registries have their own pre-release channel instead:
`vsce publish --pre-release` and `ovsx publish --pre-release`, with a plain
`major.minor.patch` version. The Marketplace recommends odd minor versions for
pre-releases and even ones for releases; a version can be used only once across
both channels. Needs a tag convention (for example a `-pre` suffix that the
workflow strips) and packaging with `vsce package --pre-release`.

## CI fails on Windows

- **Status:** idea
- **Raised:** 2026-12-11, in M20

CI on main has been red since M19 (`80f9e92`), on Windows only. The release
workflow runs on Linux, so releases still go out, but a red main hides new
failures. Two causes:

- **e2e-windows, "Save points: opening a project from a server", copies a
  project from an address and opens it.** Fails on every run since M19. The
  expected folder is built from `os.tmpdir()` and starts with `C:\`; the opened
  folder comes back through `vscode.Uri.file(parent)` and its `fsPath` starts
  with `c:\`. Probably a test-only fix (compare against
  `vscode.Uri.file(copy).fsPath`), but check that nothing else compares those
  two forms of a path, in the code as well as in the tests.
- **unit-windows, "parseComposite on a long Scroll > takes linear time with
  intact markers".** Once, on 2026-12-11: the ratio of 4000 to 1000 scribbles
  was 9.49 against a limit of 9 (linear growth is about 4). Noise on a shared
  runner, most likely; the fastest of five runs isn't always enough there. A
  wider margin, more runs, or a larger floor than 0.05 ms for the small case
  would make it steadier without losing what it guards: quadratic growth gives
  about 16.

## Follow-ups from M10

- **Status:** idea
- **Raised:** 2026-12-07, by the M10 implementation agent and QC reviewer

- **E2E tests that don't need window focus.** The Merge and Inspector
  multi-select tests use `list.expandSelectionDown`, and the auto-rename tests
  depend on focus-driven saves. They fail when someone works at the Mac while
  the suite runs. Selecting through the API would make them reliable locally.
- **Hide Undo when there is nothing to undo.** A context key for the undo store,
  so the palette hides _Undo Last Split, Merge or Import_ instead of showing it
  and saying there is nothing to undo.
- **Outer repository question every session.** Only a yes is stored; a no is
  asked again next time. Storing "not now" for the session or a "don't ask
  again" would be calmer.
- **AltGr on Windows layouts.** Ctrl+Alt+N and Ctrl+Alt+K are AltGr+N and
  AltGr+K, which type letters on some layouts (Polish AltGr+N is ń). The focus
  scope keeps editors safe; the outline keys could still surprise.
- **actionlint in CI**, so a broken workflow fails on push instead of on the
  first tag.

## Follow-ups from the audit (M12, M13)

- **Status:** idea
- **Raised:** 2026-12-08, by the M12 and M13 QC reviewers and agents

- **TypeScript 7** once typescript-eslint supports it (its peer range stops at
  6.1). Dependabot will propose it again.
- **@types/node 24** to match the Node in VS Code 1.140 (the project is on 22).
  Dependabot ignores @types/node majors so it doesn't propose the newest Node.
- **Moderate dev-only advisories** in glob and minimatch through @vscode/vsce,
  c8 and test-exclude; no fix released yet.
- **Files inside a Pandoc `--extract-media` folder** aren't checked one by one,
  and the manifest parser still accepts scribble file names that start with a
  dot.
- **A scribble that is itself a link** is replaced by a regular file when its
  editor is closed (atomic replace) but written through when it is open.
- **The Scroll as active editor**: palette commands still fall back to the
  outline selection.
- **Pandoc output shared by two presets** through a hand-written `-o` isn't
  serialized; only the Markdown output is.

## Follow-ups from M14 (Windows)

- **Status:** idea
- **Raised:** 2026-12-08, by the M14 implementation agent and QC reviewer

- **A pandoc found only as `pandoc.cmd` on PATH** gets "Pandoc was not found"
  instead of the message that asks for pandoc.exe.
- **Leftover `scribbler-index-*` folders** in the temp directory, left when
  Windows keeps one locked after a save point, are never swept.
- **Two export tests skip on Windows**: they need a pandoc stand-in that
  misbehaves in a set way, which today is a script. A small compiled stand-in
  would let them run there.
- **Other `uri.toString()` comparisons** are still case-sensitive beyond the
  drive letter and the UNC host; only `isInside` folds case on Windows.
- **The auto-rename wait after a manual save** (5 s) fails on a loaded machine;
  see also the focus item under the M10 follow-ups.

## Follow-ups from M15 (links)

- **Status:** decided, later
- **Raised:** 2026-12-08, by the M15 implementation agent and QC reviewer

- Undoing a merge leaves relative links that the merge sent to `../trash/…`
  pointing at the Trash, and wikilinks pointing at the surviving scribble. Only
  the separate link Undo brings them back.
- Text merged into a scribble in another folder keeps its relative links as they
  were (from before M15); `relinkEdits` in `src/core/links.ts` could rebase
  them.
- A wikilink inside inline math (`$[[B]]$`) becomes a link on export, which
  breaks the math in Pandoc.
- The rename prefilter uses the model's links, so a link another program wrote
  just before the rename, not yet read by the watcher, is not updated.
- A heading with an attribute block keeps the block in its title
  (`# Appendix {.unnumbered}` has the title "Appendix {.unnumbered}"), so a link
  has to include it. Fixing it touches every place a title is derived.
- The check against text typed during a link update covers open documents only;
  a file changed on disk between the read and the edit is not read again.
- `[[A]][ref]` is still read as a wikilink; only `[[A]](…)` is treated as a
  markdown link.

## Follow-ups from M16 (CriticMarkup)

- **Status:** decided, later
- **Raised:** 2026-12-09, by the M16 implementation agent and QC reviewer

- `spanText` in `src/core/critic.ts` finds code spans roughly: an unusual
  backtick run can make it escape a bracket inside code, which shows a backslash
  in the Word document.
- A highlight without a comment keeps only its text in a Word export. Pandoc
  3.14 turns `[text]{.mark}` into a Word highlight and reads it back, which M17
  could use.
- When a preset does not set `critic`, the export compiles the project once more
  only to count the marks before it asks.

## Follow-ups from M17 (Word re-import)

- **Status:** decided, later
- **Raised:** 2026-12-09, by the M17 implementation agent and QC reviewer

- Text the editor types in Word is read as markdown, not escaped: `*`, `_`, `[`
  or a leading `#` take effect once the change is accepted.
- Edits inside code blocks are not read back. With a baseline they are listed
  with the reason for rendered text, which is the wrong explanation; with an old
  record an unchanged code block comes back as an inserted paragraph.
- A comment resolved in Word (`w15:done`) comes back as an open comment.
- A record with the baseline is about 3.1 MB for 150,000 words, and reading the
  .docx back adds about 4 seconds to such an export. Ten records are kept per
  document, and every one stays in the save point history.
- Edits inside an inline note (`^[…]`) are listed as outside every scribble
  instead of under their own.
- Planning is one synchronous step, so Cancel takes effect only before or after
  it.
- Windows e2e flaked in three link tests after M17, one per run. Two were fixed
  by waiting on what the product reads (23ca416, a693635). "A rename in the
  Scroll rewrites links" still waits on a Scroll refresh driven by a watcher
  event; its wait now explains the Scroll's state when it fails. Why the
  linked-out folder could not be deleted on Windows (EPERM) is not known: the
  suite now leaves it in the temp folder.

## Follow-ups from connecting to a server

- **Status:** decided, later
- **Raised:** 2026-12-10, when Connect to GitHub and Open Project from Server
  were built

- GitLab sign-in through VS Code: VS Code has no built-in GitLab account. The
  GitLab Workflow extension registers an authentication provider that could be
  used like the GitHub one, with the same safeguards (header scoped to the host,
  hooks off). Until then GitLab needs a credential helper or an SSH key.
- The GitHub path is only tested end to end against a fake client and local bare
  repositories: the runner adding the sign-in to a real `https://github.com/`
  push is covered by unit tests of its parts, not by an e2e test. The release
  checklist has a manual pass with a real account.
- A first send that fails after Connect to GitHub created the repository leaves
  that repository on GitHub, empty; the message says how to connect to it.
  Deleting it needs the `delete_repo` scope, which Scribbler does not ask for.
- The e2e test "splits a file with mixed line endings, keeping its bytes" failed
  once in a full run on macOS (the second scribble kept the text after it) and
  passed three times alone. Cause unknown. In M21 it failed twice in eleven full
  runs, both times in the second split (`splitWithSelectionAsTitle`), and passed
  alone every time.
- pandoc is still started by its bare name when `scribbler.export.pandocPath` is
  empty, so on Windows a `pandoc.exe` in the project folder would run on export.
  Workspace trust guards it (pandoc never runs untrusted), but it should go
  through `findExecutable` like git does.
- A full e2e run on macOS had 11 editor tests time out or see stale text (Split,
  the Scroll, comments, accept and reject, Merge, the Inspector, auto-rename);
  the rerun right after passed all 429. Possibly load on the machine; watch for
  it.

## Follow-ups from M21 (writing environment)

- **Status:** idea
- **Raised:** 2026-12-13, when the writing setup was built

- **A `.code-profile` export**, the "other channel" of #9: a VS Code profile
  with the writing setup, to import once. Its format is internal to VS Code, and
  it needs a curated copy of a real profile.
- **Colour customizations from the Writing profile:** done in Scribbler's Zen
  mode instead of the theme, which applies to every file and layout. Zen hides
  the overview ruler of scribbles (scrollbar size 0) and the editor group
  border, the lines beside the centred page, and puts both back on leaving. The
  profile's `[scribbler-*]` block can go.
- **The Writing profile after M21** is Lars's call, not a repository change: its
  Zen and typewriter keybindings, the Settings Cycler extension and its leftover
  keys are now redundant.
- **Manual checks still open:** what VS Code does when the project names a theme
  that isn't installed (T6), whether Markdown All in One's keys and its Enter
  handling clash with Scribbler's in scribbles and the Scroll (T8), and whether
  Reload Window is enough after a font install or VS Code needs a restart, on
  macOS and Windows (T9).
- `editor.overviewRulerLanes` can't be written through the configuration API (it
  has no settings schema), so outside Zen the quiet editor keeps the overview
  ruler at the right edge, with all its marks.
- Leaving Zen through the View menu, not through Scribbler, leaves the scrollbar
  and editor actions hidden until the next Scribbler toggle: an extension can't
  see Zen change.
- The unit test "is marked only for GitHub https addresses Scribbler connected"
  (`src/core/git/project.test.ts`) takes about 5 seconds and times out under
  load. It did before M21 too.
