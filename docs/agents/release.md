# Releases

Distribution is a VSIX attached to a GitHub release. No marketplace publishing.

1. Update `CHANGELOG.md` (Keep a Changelog format) and bump `version` in
   `package.json` (semver).
2. Commit: `Release vX.Y.Z`.
3. Tag `vX.Y.Z` and push the tag. The release workflow builds, tests, runs
   `vsce package` and creates the GitHub release with the VSIX attached.
4. Verify locally: `code --install-extension scribbles-X.Y.Z.vsix`, open a
   fixture project, check that the outline appears.

`@vscode/vsce` is a dev dependency; call it via `npx vsce`.
