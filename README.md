# vscode-scribbles

Scrivenings extension for VSCode - use vscode for writing like Scrivener (ultra
light)

## Development

Prerequisites: Node.js (current LTS or newer), npm and VS Code 1.140 or newer.

```sh
npm ci
```

Open the folder in VS Code and press F5 (**Run Extension**). This starts the
esbuild watch task and opens an Extension Development Host with Scribbles
loaded. The extension activates in any workspace that contains a
`scribbles.yaml`, for example `test/e2e/fixtures/basic`.

| Task                  | Command                                      |
| --------------------- | -------------------------------------------- |
| Build                 | `npm run build`                              |
| Lint and format check | `npm run lint` · `npm run format:check`      |
| Fix formatting        | `npm run format`                             |
| Typecheck             | `npm run typecheck`                          |
| Unit tests            | `npm test` (`npm run coverage` for a report) |
| End-to-end tests      | `npm run test:e2e`                           |
| Package a VSIX        | `npm run package`                            |

Unit tests (Vitest) cover the pure logic in `src/core/`. End-to-end tests run in
a real VS Code, downloaded into `.vscode-test/` on the first run. To debug them,
use the **Extension Tests** launch configuration.
