# Releases

Scribbler is distributed on the Visual Studio Marketplace and on Open VSX as
`lars-derichter.scribbler`, and as a VSIX attached to each GitHub release. One
workflow does all three when a version tag is pushed.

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
- CI runs actionlint (with shellcheck) on the workflows, from its Docker image
  pinned by digest, so a broken workflow fails on push rather than on the first
  tag. Run `actionlint` (MacPorts) before committing a workflow change. To move
  to a newer actionlint, take the digest of its tag from
  `https://hub.docker.com/v2/repositories/rhysd/actionlint/tags/`.
- Dependabot (`.github/dependabot.yml`) opens weekly pull requests for the
  actions and for npm, minor and patch updates grouped. It leaves
  `@types/vscode` at the minor of `engines.vscode`: raise both together.

## Cutting a release

1. Move the `[Unreleased]` entries of `CHANGELOG.md` (Keep a Changelog) into a
   `## [X.Y.Z] - YYYY-MM-DD` section, keep an empty `[Unreleased]` above it, and
   bump `version` in `package.json` (semver).
2. Commit: `Release vX.Y.Z`.
3. Tag `vX.Y.Z` and push the tag. `.github/workflows/release.yml` runs four
   jobs:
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
     with a hyphen (`v1.0.0-beta.1`) makes a prerelease;
   - **publish-marketplace** and **publish-openvsx**, after the release job, in
     the GitHub environment `publish`, with `contents: read` and
     `id-token: write` only. Each installs the lockfile with
     `npm ci --ignore-scripts`, downloads the artifact and publishes the VSIX:
     `vsce publish --oidc --skip-duplicate --packagePath …` and
     `ovsx publish … --trusted-publishing --skip-duplicate`. No secret is
     stored: both registries trust `release.yml` in the environment `publish`
     (see "Trusted publishing" below) and swap the job's OIDC token for a
     short-lived credential. Both jobs skip a tag with a hyphen: the registries
     accept only `major.minor.patch`.
4. Check both listings once the jobs are green. The Marketplace verifies a new
   version for a few minutes before it shows:
   - <https://marketplace.visualstudio.com/items?itemName=lars-derichter.scribbler>
   - <https://open-vsx.org/extension/lars-derichter/scribbler>
5. To test a VSIX without touching your own VS Code setup:
   `code --user-data-dir <tmp> --extensions-dir <tmp> --install-extension scribbler-X.Y.Z.vsix`,
   then `--list-extensions --show-versions` with the same two options. Open a
   fixture project with those options to check that the outline and the
   walkthrough appear.

A failed build or release job publishes nothing. Fix the cause in a new commit,
then release the next patch version, or, if nobody can have fetched the tag yet,
delete it (`git push --delete origin vX.Y.Z`), tag the fix and push again.

A failed publish job leaves the GitHub release standing. Fix the cause (usually
a trusted publishing policy or the environment) and use **Re-run failed jobs**
on the run: every attempt gets a fresh OIDC token, and `--skip-duplicate` makes
a registry that already has the version a no-op. No new tag needed. The
registries reject a version they already have, so a broken published version is
fixed by releasing the next patch.

## Trusted publishing

Set up once, by hand. If the repository, the workflow file name or the
environment name changes, update all three places.

- **GitHub environment:** Settings, Environments, `publish`. Deployment branches
  and tags: selected, with one tag rule `v*`. No reviewers, no secrets.
- **VS Code Marketplace:**
  <https://marketplace.visualstudio.com/manage/publishers/lars-derichter>,
  Trusted Publishing. One policy: owner `lars-derichter`, repository
  `scribbler`, workflow `release.yml`, environment `publish`. Global Azure
  DevOps PATs, the old way to publish with `vsce`, were retired on 2026-12-01.
- **Open VSX:** open-vsx.org, avatar, Settings, Trusted Publishers. One
  publisher for the namespace `lars-derichter`: GitHub Actions, owner
  `lars-derichter`, repository `scribbler`, workflow `release.yml`, environment
  `publish`. It needs the namespace owner (not a contributor), a signed
  Publisher Agreement (Settings, Profile, after logging in with the Eclipse
  account) and an extension with at least one version: the first version went up
  by hand with an access token
  (`npx ovsx publish scribbler-X.Y.Z.vsix -p <token>`), and the token was
  deleted afterwards. Deleting every version of the extension breaks trusted
  publishing.

`@vscode/vsce` and `ovsx` are dev dependencies; call them via `npx vsce` and
`npx ovsx`.
