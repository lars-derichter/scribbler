# AGENTS.md

Scribbler is a VS Code extension: a Scrivener-style outliner for plain markdown
files, with split/merge, metadata, an editable composite view (the Scroll),
export to one pandoc-ready markdown file, and git save points. Full plan:
[docs/plan.md](docs/plan.md).

## Commands

| Task                | Command                                                      |
| ------------------- | ------------------------------------------------------------ |
| Install             | `npm ci`                                                     |
| Build               | `npm run build` (esbuild → `dist/extension.js`)              |
| Watch               | `npm run watch`                                              |
| Lint + format check | `npm run lint` · `npm run format:check`                      |
| Fix formatting      | `npm run format` (prettier --write)                          |
| Typecheck           | `npm run typecheck`                                          |
| Unit tests          | `npm test` (Vitest, `src/core/`, `src/webview/`, `scripts/`) |
| Coverage            | `npm run coverage` (`src/core/`, 90% lines)                  |
| E2E tests           | `npm run test:e2e` (real VS Code, `test/e2e/`)               |
| Package             | `npm run package` (VSIX)                                     |
| Render icon         | `npm run icon` (`media/icon.svg` → `icon.png`)               |
| Screenshots         | `npm run screenshots` (docs/images, see its SHOTLIST.md)     |
| Site                | `cd site && npm ci && npm run build` (`npm run serve` live)  |

Run lint, typecheck, unit and e2e before every commit that touches code.

## Layout

- `src/core/`: pure logic. **Never import `vscode` here.** Unit-tested.
- `src/extension/`: VS Code glue (views, commands, providers).
- `test/e2e/`: end-to-end suites and fixture projects.
- `media/`: icons and the walkthrough pages. `scripts/`: release helpers and the
  screenshot script, with its demo project in `scripts/screenshots/`.
- `site/`: the scribbler.md site (Eleventy, own `package.json`). It renders the
  user docs from `docs/` in place: the list and link rewriting are in
  `site/lib/docs.js`. A new user doc goes on that list. Test with `npm test`
  and, after a build, `npm run check` (internal links).
- `docs/`: user documentation (English). `docs/proces/`: process log (Flemish).
  `docs/manifest-reference.md` is the writers' reference for `scribbler.yaml`
  and the settings: keep it in step with `docs/agents/manifest-schema.md`. User
  docs say what to do and what the writer sees, no more. How a feature works
  inside, and why, goes in `docs/technical-details.md`.
- Ideas and bugs not scheduled yet are GitHub issues, with the decisions taken
  in the issue.
- `docs/agents/`: task guides, read the one that matches your task.

## Rules

- One concern per commit, imperative subject ≤ 72 chars, no trailing period,
  body when the why is not obvious. End with the `Co-Authored-By` trailer given
  in your brief. Commit on `main`.
- Never rewrite pushed history, never force-push.
- New user-facing behaviour needs docs in `docs/` and, if it changes the
  overview, `README.md`.
- Markdown goes through `prettier --write` (repo config, wraps at 80).
- No em-dashes in docs or UI strings.
- Shell: `rm`, `cp`, `mv` may be aliased to `-i`; use `-f` or `command rm`.

## Task guides

| Task                             | Read                                                             |
| -------------------------------- | ---------------------------------------------------------------- |
| Writing or running tests         | [docs/agents/testing.md](docs/agents/testing.md)                 |
| UI, commands, messages, views    | [docs/agents/ux-conventions.md](docs/agents/ux-conventions.md)   |
| Manifest or front matter changes | [docs/agents/manifest-schema.md](docs/agents/manifest-schema.md) |
| Packaging and releases           | [docs/agents/release.md](docs/agents/release.md)                 |
| Updating the process log         | [docs/agents/process-logging.md](docs/agents/process-logging.md) |
