# Testing

## Unit tests (Vitest)

- Live next to the code: `src/core/foo.ts` → `src/core/foo.test.ts`.
- Only for `src/core/`, which has no `vscode` dependency. If a test needs
  `vscode`, the logic belongs in core or the test belongs in e2e.
- The Inspector webview (`src/webview/inspector.ts`) is browser code without
  `vscode` too: `src/webview/inspector.test.ts` loads the real script in
  [happy-dom](https://github.com/capricorn86/happy-dom) (a
  `// @vitest-environment happy-dom` comment at the top of the file) with a
  stand-in `acquireVsCodeApi`, pushes states as the extension does and drives it
  with keyboard, pointer and focus events. The e2e suite cannot: its
  `inspector.post` skips the webview.
- The scripts in `scripts/` (plain `.mjs`, run by the workflows) have their
  tests next to them too: `scripts/foo.mjs` → `scripts/foo.test.mjs`.
- Coverage target for `src/core/`: 90% lines. Check with `npm run coverage`; the
  Linux CI job runs it, so a drop below the threshold fails CI.
- CI runs the unit tests on Linux, macOS and Windows (Windows also builds), with
  LF line endings checked out everywhere. Build paths with `node:path` or
  `path.posix` on purpose, never by gluing `/` onto an OS path.
- Filesystem tests use a fresh temp dir (`fs.mkdtemp(os.tmpdir() + ...)`),
  removed in `afterEach`.
- Git tests create real temporary repos. Set `GIT_AUTHOR_NAME`,
  `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME`, `GIT_COMMITTER_EMAIL` and
  `GIT_CONFIG_GLOBAL=/dev/null` in the child env so the user's config never
  leaks in. Use `git init -b main`.
- Markdown transforms (export, split, merge, composite) get golden-file tests:
  input fixture → expected output in `src/core/__fixtures__/`.

## E2E tests (`@vscode/test-cli` + Mocha)

- Suites in `test/e2e/suite/*.test.ts`, run in a downloaded VS Code.
- `@vscode/test-cli` 0.0.15 asks for mocha 11, whose `serialize-javascript` has
  a security advisory (GHSA-5c6j-r48x-rmvq). An `overrides` entry in
  `package.json` gives it the top-level mocha 12 instead. Remove the entry once
  a test-cli release accepts mocha 12.
- Fixture projects in `test/e2e/fixtures/`. **Copy a fixture to a temp dir
  before a test mutates it**; never write into the fixture folder.
- Drive the extension through `vscode.commands.executeCommand`, then assert on
  files on disk and on the tree provider's exported test API
  (`extension.exports` in test mode).
- Wait for async effects with a polling helper (`waitFor(predicate, timeout)`),
  never fixed sleeps.
- On Linux CI e2e runs under `xvfb-run -a`; a Windows job runs it too, with
  pandoc from its official release zip (pinned, SHA-256 checked). A test that
  needs a symbolic link starts with `skipWithoutLinks(this)`. It skips only on a
  Windows machine that refuses links with `EPERM` (no Developer Mode, not an
  administrator), and never on CI: there, and for any other error, the test
  fails, so a runner that loses link rights shows up red. A test that needs a
  shell script as a program starts with `skipOnWindows(this, reason)`, which
  logs the reason; nothing else is skipped on Windows. See [Windows](#windows)
  for what else differs there.

### The harness

`.vscode-test.mjs` copies `fixtures/basic` to a temp dir and opens it through a
generated `e2e.code-workspace`. A workspace file lets suites add and remove
folders without VS Code reloading the window. It also deletes
`.vscode-test/user-data` before every run, so VS Code never restores a window
(and reruns the tests in it) from an interrupted run. Mocha uses the `tdd` UI
(`suite`, `test`, `suiteSetup`) with a 20 s timeout.

`npm run test:e2e` runs two configurations. `e2e` runs `test/e2e/suite/` with
workspace trust off. `restricted` runs `test/e2e/restricted/` in Restricted
Mode: trust on, a profile of its own (`.vscode-test/user-data-restricted`) with
`security.workspace.trust.startupPrompt: never`, and a copy of `fixtures/export`
that is not trusted. `@vscode/test-electron` always passes
`--disable-workspace-trust`, so that configuration starts VS Code through a
generated wrapper that drops the flag. Pick one with `--label`: to run one
suite, `npx vscode-test --label e2e --run out/suite/export.test.js` (after
`npm run build` and `npm run compile:e2e`); without `--label`, `--run` runs the
file in both.

### Windows

What the Windows runners showed, and how the tests deal with it:

- **Drive letters.** `os.tmpdir()` gives `C:\Users\...`, `Uri.fsPath` gives
  `c:\Users\...`. `copyFixture` and `emptyFolder` return VS Code's spelling, so
  compare a path built from them with an editor's or a tab's `uri.fsPath`
  directly; pass any other path through `fsPathOf` first. `upperDrive(path)`
  gives the `C:` spelling, for a test that hands the extension such a path (the
  product must treat both as one folder).
- **Separators.** Tests write project paths with `/`. Key file snapshots with
  `relativeTo(root, file)`, never `path.relative`, which gives `draft\calm.md`.
- **Git arguments.** Git prints `/`. Never pass a Windows path where git expects
  a pattern (`git remote set-url --delete` takes a regex); use
  `git config --unset-all` and the like.
- **Slow processes.** Windows starts a process several times slower, and the
  runners vary by a factor of 2 to 3. The git unit tests have a 20 s timeout
  (`vi.setConfig` in `project.test.ts`); the e2e suites that run git through the
  extension call `this.timeout(GIT_TIMEOUT)` (60 s on Windows, the usual 20 s
  elsewhere), and a `waitFor` on git the extension starts by itself (the fetch
  when a project opens) gets `GIT_WAIT` (30 s on Windows, 5 s elsewhere). Don't
  raise other timeouts: a wait for a watcher event belongs on a product signal
  (`api.idle()`, the test API) first. A step left waiting when a test fails (an
  add, a download held back) must be let go and awaited in `finally`, or it
  fails later, unhandled.
- **Deleting.** Windows won't delete a read-only file (git writes its objects
  read-only) and keeps a file locked for a moment after a process closes it.
  Remove a folder git wrote to with `await removeTree(dir)`; the unit testkit's
  `cleanup` retries EBUSY and EPERM.
- **Read-only.** `chmod` with no write bits sets a file's read-only flag on
  Windows; a folder's flag blocks nothing there. To make a write fail on every
  platform, lock the folder on POSIX (writes rename a new file over the old) and
  the file on Windows (it won't rename over a read-only file).
- **Programs.** Windows runs no script as a program, and Scribbler refuses a
  `.cmd` or `.bat` pandoc. Stand in for pandoc with a real program: `git` fails
  with exit code 1 given pandoc's arguments, and the real pandoc does the rest.
  Git for Windows does run hook scripts, through its own `sh`: give it their
  paths with `/`.
- **Timeouts that explain.** `waitFor(predicate, { explain })` adds what
  `explain` returns to the timeout error. Give waits on things only the CI
  platform shows (a watcher event, a reload) an `explain` with the state behind
  them, such as `api.scroll.activity(uri)`, so one CI run says why. Every
  `waitFor` timeout also says when the test window lost focus during the wait:
  then someone used the machine while the suite ran (the windows open on the
  active macOS Space), and a rerun hands off comes first.

The product handles what Windows does differently in `src/extension/fsUtil.ts`
(atomic renames retried while the file is busy, through `src/core/retry.ts`;
ENOTDIR for a path below a file, which Windows reports as ENOENT; drive letters
compared without case), in `src/core/pandoc.ts` (`pandocExecutableProblem`: no
`.cmd` or `.bat` pandoc) and in `src/extension/git/runner.ts` (a temp index
folder that can't be removed yet is left behind). Unit-test such logic in core
with the platform injected, as `retry.test.ts` does.

### Helpers (`test/e2e/helpers.ts`)

- `getApi()` activates the extension and returns its test API.
- `copyFixture(name)` copies `fixtures/<name>` to a new temp folder of the same
  name and returns its path; `emptyFolder(name)` makes an empty one.
- `addFolder(dir)` adds the folder to the workspace and waits until the
  extension has loaded it; `removeFolder(dir)` takes it out again. Suites that
  mutate a project add their own copy in `suiteSetup` and remove it in
  `suiteTeardown`, so they never share state with other suites.
- `projectAt(api, dir)` is the test API's view of the project in `dir`.
- `findNode(api, dir, id)` finds a scribble or section node in that project's
  part of the outline.
- `read(file)`, `closeAllEditors()` and `waitFor(...)`.
- `fsPathOf`, `upperDrive`, `relativeTo`, `removeTree`, `GIT_TIMEOUT`,
  `GIT_WAIT` and `skipWithoutLinks`: see [Windows](#windows).
- `golden(name)`: the expected output in `test/e2e/goldens/`.

`TestApi` in `helpers.ts` mirrors `src/extension/testApi.ts` by hand, because
the e2e tsconfig does not include `src/`. Change both together.

### The test API (`src/extension/testApi.ts`)

- `projects()`: every loaded project as plain data (sections, nodes, files on
  disk, manifest errors). `outline()`: the Outline as `getChildren` and
  `getTreeItem` return it (labels, descriptions, tooltips, icons and their
  colours, context values).
- `element(folder, id)` and `unlistedFile(folder, sectionId, file)`: tree
  elements to pass to commands, as a context menu would.
- `selection()`, `select(folder, id)` and `selectionFlags()`: the view's
  selection and the facts behind the `scribbler.selection.*` context keys (empty
  while palette commands act on the active editor's scribble). `executeCommand`
  ignores `when` clauses, so test those flags directly.
- `drop(target, sources)`: a drag and drop through the view's controller;
  sources are outline elements or file URIs (as from the Explorer).
- `setClock(now)`: replaces the clock of double-click detection, so a test
  decides whether two clicks are a double click.
- `inspector.state()`: the state last pushed to the Inspector webview;
  `inspector.post(message)` handles a message as if the webview sent it (see
  `src/core/inspectorProtocol.ts`), checks included; `inspector.dropped()` lists
  why refused messages were dropped; `inspector.resolved()` says whether VS Code
  created the webview (run `scribbler.inspector.focus` first).
- `select(folder, id)` selects a section too. `selectMany([[folder, id], ...])`
  sets a multi-selection (across projects too) for what reads the selection (the
  Inspector, `targets()`, the selection flags), though the view does not show
  it. Prefer it to `list.expandSelectionDown`, which needs the window's focus
  and fails when someone uses the machine during the run.
- `idle()`: waits until queued loads, reloads and save handling have finished.
  Call it after changing files on disk or saving a document, before asserting.
- `changes()`: how often the model fired `onDidChange` (`all`) and
  `onDidChangeWords` (`words`), to check that typing stays a words-only change.
- `messages`: every notification shown, as `{ level, text, actions? }`
  (`actions` are the button titles). `pressMessageButton(title)` presses a
  button of the newest message that has it and waits for its action.
- `importLimits(limits)`: lowers the import's read limits (`IMPORT_LIMITS`) so a
  test can hit one without thousands of files; `undefined` resets them.
- `log()`: every line written to the **Scribbler** output channel, as
  `level: text` (`info: Pandoc finished`).
- `lastExport()`: the output path and compile result (markdown, stats, warnings)
  of the last export.
- `prompter`: a `QueuedPrompter` that replaces input boxes, confirmations and
  pickers. `queue(...answers)` queues answers in order: a string (or `undefined`
  to cancel) for an input box, a boolean for a confirmation, a folder name for
  the folder picker, a `Uri` for the file picker, a `Uri` or a list of them for
  the import's open dialog (`pickSources`), a button title for a modal with
  several buttons (`choose`), a choice id (`inherit`, `none`, a status or label
  id) for a quick pick, a list of choice ids for a multi-select pick. A prompt
  with nothing queued throws, and an answer that fails the input box's
  validation throws too. `asked` lists every prompt shown; `picks` holds the
  choices of every quick pick (labels, icons, colours, which one is current);
  `pending()` counts unused answers, so assert it is 0 after the command.

## Before committing

`npm run lint && npm run typecheck && npm test && npm run test:e2e`
