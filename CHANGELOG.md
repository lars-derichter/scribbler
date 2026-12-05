# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Extension scaffold with a `Scribbles: Show Version` command.
- Scribbles view in the activity bar, with a welcome view that explains what
  Scribbles does.
- `Scribbles: Create Project` writes `scribbles.yaml`, creates the Draft, Notes
  and Trash folders and opens a first scribble.
- Projects are detected per workspace folder. Errors in `scribbles.yaml` show in
  the Problems panel; the last valid outline stays in use.
