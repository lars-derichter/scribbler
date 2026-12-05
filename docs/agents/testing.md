# Testing

## Unit tests (Vitest)

- Live next to the code: `src/core/foo.ts` → `src/core/foo.test.ts`.
- Only for `src/core/`, which has no `vscode` dependency. If a test needs
  `vscode`, the logic belongs in core or the test belongs in e2e.
- Coverage target for `src/core/`: 90% lines. Check with `npm run coverage`.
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
- Fixture projects in `test/e2e/fixtures/`. **Copy a fixture to a temp dir
  before a test mutates it**; never write into the fixture folder.
- Drive the extension through `vscode.commands.executeCommand`, then assert on
  files on disk and on the tree provider's exported test API
  (`extension.exports` in test mode).
- Wait for async effects with a polling helper (`waitFor(predicate, timeout)`),
  never fixed sleeps.
- On Linux CI e2e runs under `xvfb-run -a`.

## Before committing

`npm run lint && npm run typecheck && npm test && npm run test:e2e`
