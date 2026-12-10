# Releases

Scribbler is distributed on the Visual Studio Marketplace as
`lars-derichter.scribbler`, and as a VSIX attached to each GitHub release. The
release workflow makes the GitHub release; Lars uploads the same VSIX to the
Marketplace by hand. Open VSX and publishing from the workflow are open items in
"Public repository and Marketplace" in [../backlog.md](../backlog.md).

## Packaging

- `npm run package` runs `vsce package` (production build first, through
  `vscode:prepublish`) and writes `scribbler-<version>.vsix`. It must finish
  without warnings.
- `.vscodeignore` is an allowlist: `dist/` (no source maps), the codicons,
  `media/icon.png`, `media/scribbler.svg`, `media/LICENSE-special-elite.txt`,
  `media/walkthrough/`, README, CHANGELOG, LICENSE and package.json. Check with
  `npx vsce ls` after adding files that must ship.
- `npm run icon` renders `media/icon.png` (128×128) from `media/icon.svg` with
  `rsvg-convert` (MacPorts `librsvg`). Commit both.
- vsce rewrites relative links in README.md to
  `https://github.com/lars-derichter/scribbler/blob/HEAD/…` (images to
  `raw/HEAD`). The Marketplace page shows the README with those links, so they
  depend on the repository staying public.
- CI packages on every push to main and uploads the VSIX as the workflow
  artifact `scribbler-vsix`. Its checkouts keep no token
  (`persist-credentials: false`); the workflows only read the repository.
- Every `uses:` in the workflows names an action by its full commit SHA, with
  the version tag in a comment (`actions/checkout@<sha> # v7.0.1`), so a moved
  tag can't change what runs. Look a SHA up with
  `gh api repos/<owner>/<repo>/git/ref/tags/<tag>` (an annotated tag points at a
  tag object: follow it to the commit).
- Dependabot (`.github/dependabot.yml`) opens weekly pull requests for the
  actions and for npm, minor and patch updates grouped. It leaves
  `@types/vscode` at the minor of `engines.vscode`: raise both together.

## Cutting a release

1. Move the `[Unreleased]` entries of `CHANGELOG.md` (Keep a Changelog) into a
   `## [X.Y.Z] - YYYY-MM-DD` section, keep an empty `[Unreleased]` above it, and
   bump `version` in `package.json` (semver).
2. Commit: `Release vX.Y.Z`.
3. Tag `vX.Y.Z` and push the tag. `.github/workflows/release.yml` runs two jobs:
   - **build**, with a read-only token that the checkout does not keep
     (`persist-credentials: false`): it fails unless the tag is `v` + the
     package.json version, takes the release notes from the `[X.Y.Z]` section of
     CHANGELOG.md (`node scripts/changelog-section.mjs X.Y.Z`; fails when it is
     missing or empty), both before `npm ci`; then runs lint, format check,
     typecheck, unit tests and the e2e suite (with pandoc, under xvfb), runs
     `npm run package` and uploads the VSIX and the notes as the artifact
     `release`;
   - **release**, the only job with `contents: write`: it checks out nothing and
     runs no project code. It downloads the artifact and creates the GitHub
     release with `gh release create --verify-tag` and the VSIX attached. A tag
     with a hyphen (`v1.0.0-beta.1`) makes a prerelease.
4. Verify without touching your own VS Code setup:
   `code --user-data-dir <tmp> --extensions-dir <tmp> --install-extension scribbler-X.Y.Z.vsix`,
   then `--list-extensions --show-versions` with the same two options. Open a
   fixture project with those options to check that the outline and the
   walkthrough appear.
5. Publish to the Marketplace (Lars, by hand): download the VSIX from the GitHub
   release and upload it as a new version of Scribbler on
   <https://marketplace.visualstudio.com/manage/publishers/lars-derichter>. The
   Marketplace rejects a version it already has, so bump first if an upload has
   to be redone. Check the listing after its verification finishes.

A failed run creates no release. Fix the cause in a new commit, then release the
next patch version, or, if nobody can have fetched the tag yet, delete it
(`git push --delete origin vX.Y.Z`), tag the fix and push again.

`@vscode/vsce` is a dev dependency; call it via `npx vsce`.
