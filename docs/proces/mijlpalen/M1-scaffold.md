# M1: Scaffold

## Opdracht

Brief van de manager aan de implementatie-agent (Opus), letterlijk:

````text
You are the implementation agent for milestone M1 (scaffold) of "Scribbles", a VS Code extension in /Users/lars/-work/programming/vscode-scribbles. Read AGENTS.md, docs/plan.md and docs/agents/testing.md first. The repo currently holds only docs. Your job: a clean, working extension skeleton with all tooling, tests and CI in place, so later milestones only add features.

## Scope

1. `package.json`: name `scribbles`, displayName `Scribbles`, description "Scrivener-style outliner for markdown writing projects", publisher `lars-derichter`, license `MIT`, author "Lars De Richter", repository `https://github.com/lars-derichter/vscode-scribbles`, version `0.0.1`, `engines.vscode` `^1.140.0` (with matching `@types/vscode`), categories Other. Activation: `workspaceContains:scribbles.yaml` plus contributed commands. Contribute one placeholder command `scribbles.hello` titled "Scribbles: Show Version" (shows the extension version in an info message) so the e2e smoke test has something to call. Do not add views yet (M3).
2. TypeScript strict (`noUncheckedIndexedAccess` too), esbuild bundle `src/extension/extension.ts` → `dist/extension.js` (cjs, external `vscode`, sourcemaps, minify in production builds). Scripts: `build`, `watch`, `typecheck` (tsc --noEmit for src and test), `lint`, `format`, `format:check`, `test` (vitest run), `coverage`, `test:e2e`, `package` (`vsce package`), `vscode:prepublish` (production build).
3. ESLint flat config with typescript-eslint (recommended + type-aware where cheap). A `no-restricted-imports` rule that forbids importing `vscode` anywhere under `src/core/`. Prettier: add `.prettierrc.json` and `.editorconfig` with exactly the contents below, and a `.prettierignore` (dist, out, .vscode-test, node_modules, coverage, *.vsix). `format:check` covers ts, json, md, yaml.
4. Vitest: config for `src/core/**/*.test.ts`, v8 coverage over `src/core/`. Add one tiny real core module so the pipeline is exercised: `src/core/wordcount.ts` exporting `countWords(markdown: string): number` that ignores YAML front matter, HTML comments, markdown syntax characters (`#`, `*`, `_`, `>`, list markers, link URLs) and counts words separated by whitespace (handles unicode letters, hyphenated words count as one). Thorough tests.
5. E2E: `@vscode/test-cli` + `@vscode/test-electron`, config `.vscode-test.mjs`, Mocha suites in `test/e2e/suite/`, compiled with a separate tsconfig to `out/`. A fixture project `test/e2e/fixtures/basic/` containing a minimal `scribbles.yaml` (`version: 1`, `title: Basic`). Smoke test: workspace opens the fixture, the extension activates, `scribbles.hello` runs without error. Add a `waitFor(predicate, timeoutMs)` helper in `test/e2e/helpers.ts` for later suites.
6. `.vscode/launch.json` (Run Extension, Extension Tests) and `tasks.json` (watch), `.gitignore`, `.vscodeignore` (ship only dist, package.json, README, CHANGELOG, LICENSE, media later), `LICENSE` (MIT, 2026, Lars De Richter), `CHANGELOG.md` (Keep a Changelog, "Unreleased" section).
7. CI `.github/workflows/ci.yml` on push and pull_request to main: job `test` on ubuntu-latest (node `lts/*`, npm cache): npm ci, lint, format:check, typecheck, unit tests, build, e2e under `xvfb-run -a`. Job `unit-macos` on macos-latest: npm ci, unit tests. Cache `.vscode-test` keyed on the engine version if simple.
8. Update AGENTS.md's command table if any script name differs from what it lists. Add a "Development" section to README.md (prerequisites, `npm ci`, F5 to run, test commands); keep the existing title and tagline, don't write feature docs yet.

`.prettierrc.json`:
```json
{
  "singleQuote": true,
  "proseWrap": "always",
  "embeddedLanguageFormatting": "off",
  "overrides": [
    {
      "files": ["*.yml", "*.yaml"],
      "options": { "singleQuote": false }
    }
  ]
}
```

`.editorconfig`:
```
root = true

[*]
charset = utf-8
end_of_line = lf
indent_style = space
indent_size = 2
insert_final_newline = true
trim_trailing_whitespace = true

[*.md]
# Two trailing spaces are a hard line break in markdown
trim_trailing_whitespace = false
```

## Commit points (on main, in this order, each leaving the tree working)

1. `Scaffold VS Code extension with esbuild build`
2. `Add lint, format and typecheck tooling` (run `npm run format` on the whole repo here, including existing docs, so format:check passes)
3. `Add Vitest unit test setup` (includes wordcount + tests)
4. `Add VS Code e2e test harness`
5. `Add GitHub Actions CI` (includes README Development section and AGENTS.md updates if any)

Every commit message ends with a blank line and:
`Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`

Use `git commit -F` with a heredoc or file for multi-line messages. Do NOT push. Do not amend or rewrite commits that already exist.

## Environment notes

- Intel Mac, node 26 via mise, npm available. `rm`/`cp`/`mv` are aliased to interactive mode: use `-f` or `command rm`.
- The e2e run downloads VS Code into `.vscode-test/`; that is fine. If the download fails because of the network, retry once, then report it rather than skipping the harness.
- Use current stable versions of all dev dependencies (`npm install -D ...`), no deprecated packages.

## Done means

`npm ci && npm run lint && npm run format:check && npm run typecheck && npm test && npm run build && npm run test:e2e` all pass locally on the final commit, and `git status` is clean.

## Report back (final message)

- The commits (hash + subject).
- Output summary of each verification command (pass/fail, test counts).
- Any decision you made that the brief didn't specify, with the reason.
- Anything you could not do or that looks fragile.
````

## Resultaat

De agent werkte ongeveer een kwartier (64 tool-aanroepen) en leverde vijf
commits op, exact volgens de afgesproken commit points:

- `70b6b52` Scaffold VS Code extension with esbuild build
- `f8b4030` Add lint, format and typecheck tooling
- `66ee8c8` Add Vitest unit test setup
- `0a37425` Add VS Code e2e test harness
- `730da72` Add GitHub Actions CI

Volgens het rapport: lint zonder meldingen, 49 unit tests, 100% coverage op
`src/core`, 3 e2e-tests tegen een gedownloade VS Code 1.140.0, en een VSIX die
correct bouwt.

Opvallend is dat de agent zijn eigen tests op de proef stelde: hij brak met
opzet de activatieregel om te zien of de e2e-test dan faalde, en schreef een
testbestand dat `vscode` importeert in `src/core` om te zien of de lintregel
afging. Een test die nooit kan falen, test niets.

## Review

De manager draaide de volledige keten opnieuw (`npm ci`, lint, format check,
typecheck, unit tests, build, e2e): alles groen. Daarna nazicht van
`package.json`, de CI-workflow en het entry point.

Beslissingen van de agent die niet in de brief stonden, allemaal aanvaard:

- TypeScript vastgezet op 6.0 in plaats van 7.0, omdat typescript-eslint 7.0 nog
  niet ondersteunt.
- e2e draait tegen de oudste ondersteunde VS Code-versie (1.140) in plaats van
  de nieuwste. Zo test je wat je belooft.
- npm 11 blokkeert standaard install scripts van dependencies; de agent zette
  alleen `esbuild` op de toelatingslijst.
- `--disable-workspace-trust` bij e2e, anders opent een vers profiel de fixture
  in restricted mode en activeert de extensie niet.

Geen aparte QC-agent voor deze mijlpaal. Een scaffold bevat nauwelijks logica,
en de manager draaide de verificatie zelf. Vanaf M2 reviewt telkens een aparte
QC-agent.

Open punten uit het rapport: CI draaide nog niet (eerste push volgt), twee
deprecation-waarschuwingen in onderliggende dependencies van `@vscode/vsce` en
`@vscode/test-cli`, en twee matige `npm audit`-meldingen in dev-dependencies.
Die blijven voorlopig staan; ze komen niet in de VSIX terecht.

## Reflectie

- Een gedetailleerde brief met expliciete commit points en een "Done means"
  leverde precies op wat gevraagd was. De brief is lang (ruim 5000 tekens), maar
  dat betaalt zich terug: er was geen tweede ronde nodig.
- De vraag "report back: decisions you made that the brief didn't specify" is
  waardevol. Ze maakt zichtbaar waar de agent zelf koos, en dat zijn precies de
  plekken waar een mens moet meekijken. Hier waren het er twaalf, allemaal
  verdedigbaar.
- Kennis veroudert snel: de agent liep tegen een nieuwe npm-standaard aan
  (geblokkeerde install scripts) en een versieconflict tussen TypeScript en
  typescript-eslint. Hij loste dat op door het te proberen en te lezen, niet
  door te gokken.
