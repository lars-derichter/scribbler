# Manifest and front matter

The authoritative schema lives in `src/core/manifest/` once M2 lands; keep this
page in sync with it.

## `scribbles.yaml` (project root = workspace folder)

| Key         | Type                         | Notes                                                                          |
| ----------- | ---------------------------- | ------------------------------------------------------------------------------ |
| `version`   | number                       | Schema version, currently `1`                                                  |
| `title`     | string                       | Project title                                                                  |
| `titleMode` | `heading` \| `frontmatter`   | Default `heading`                                                              |
| `metadata`  | map                          | Written verbatim as pandoc YAML header on export                               |
| `defaults`  | map                          | Project-level cascading defaults (`status`, `label`, `include`)                |
| `statuses`  | list of `{id, label, icon}`  | `icon` is a codicon id                                                         |
| `labels`    | list of `{id, label, color}` | `color` is a ThemeColor id                                                     |
| `sections`  | list                         | `{id, title, folder, kind?, defaults?, children}`; `kind: trash` for the trash |
| `exports`   | list                         | Presets: `{name, select, output, headings, pandoc?}`                           |
| `git`       | map                          | `autosave`, `intervalMinutes`, `pushOnSavePoint`, `pullOnOpen`                 |

Nodes: `{id, file, children?}`. `id` is stable and unique within the project;
`file` is relative to the section's folder. Trashed nodes keep
`trashedFrom: {section, parent, index}` for restore.

## Front matter (per scribble)

Optional YAML block at the top of the file: `title` (frontmatter mode only),
`synopsis`, `status`, `label`, `include`, `target`.

## Cascade

Cascading keys: `status`, `label`, `include`. Resolution: document → nearest
ancestor → section `defaults` → project `defaults`. Exception: an ancestor with
effective `include: false` excludes its whole subtree from export.

## Round-trip rules

- Use the `yaml` package's `Document` API so comments and key order survive
  edits. Never re-serialize from a plain object.
- Writes are atomic: write to a temp file in the same folder, then rename.
