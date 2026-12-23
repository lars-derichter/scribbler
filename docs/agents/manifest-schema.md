# Manifest and front matter

The authoritative schema lives in `src/core/manifest/` (`types.ts` for the
shapes, `parse.ts` for validation and defaults); keep this page in sync with it.

## `scribbler.yaml` (project root = workspace folder)

| Key           | Type                         | Default                     | Notes                                                                           |
| ------------- | ---------------------------- | --------------------------- | ------------------------------------------------------------------------------- |
| `version`     | number                       | `1`                         | Schema version; a higher version is an error                                    |
| `title`       | string                       | `Untitled`                  | Project title; a number such as `1984` is read as text                          |
| `titleMode`   | `heading` \| `frontmatter`   | `heading`                   |                                                                                 |
| `metadata`    | map                          | `{}`                        | Written verbatim as pandoc YAML header on export                                |
| `defaults`    | map                          | `{}`                        | Project-level cascading defaults (`status`, `label`, `include`)                 |
| `statuses`    | list of `{id, label, icon}`  | todo, draft, revised, final | `icon` is a codicon id; at least one status                                     |
| `labels`      | list of `{id, label, color}` | `[]`                        | `color` is a ThemeColor id                                                      |
| `sections`    | list                         | required                    | `{id, title, folder, kind?, defaults?, children}`                               |
| `exports`     | list                         | `[]`                        | Presets: `{name, select, output, headings?, yamlHeader?, links?, critic?, ...}` |
| `targets`     | map                          | `{}`                        | `project` and `session` word targets, whole numbers above 0                     |
| `inWordCount` | list of section ids          | unset (the `draft` section) | Sections in the project's word count; `createManifest` writes `[draft]`         |
| `git`         | map                          | see below                   | `autosave`, `intervalMinutes`, `pushOnSavePoint`, `pullOnOpen`                  |
| `wrap`        | whole number, 20 to 200      | unset                       | Hard-wrap width in columns (`WRAP_COLUMNS`); `createManifest` writes `76`       |

Default statuses: `todo` (To do, `circle-outline`), `draft` (Draft, `edit`),
`revised` (Revised, `check`), `final` (Final, `pass-filled`). A status without
`label` uses its id, without `icon` uses `circle-outline`. A label without
`color` uses `foreground`.

The label id `none` is reserved (`NO_LABEL`): `label: none` in front matter or
defaults means "no label" and clears an inherited label. A label in `labels`
with id `none` is an error. Status and label ids that start with `$` are errors
too (`RESERVED_ID_PREFIX`): the pickers use `$inherit` and `$new` for their own
entries.

`targets.project` is the word target for the project's word count;
`targets.session` is the number of words to add per day. Both are optional.

`inWordCount` lists the ids of the sections whose words make the project's word
count (the total, `targets.project`, the session and save point word changes).
Optional; not a list of strings is an error. With it, exactly those sections
count (`[]` counts none; unknown ids and the trash are ignored). Without it, the
section with id `draft`, or every section but the trash when there is none
(`countedSections` in `src/core/words.ts`). `createManifest` writes
`inWordCount: [draft]`; Delete Section takes the deleted id out.

`git` holds the save point settings (`src/core/git/`, docs/git-save-points.md):
`autosave` (default `true`; the timer commits only after the project's first
save point; it does not govern the `Before deleting` copy of a permanent
delete), `intervalMinutes` (a number of minutes from 1 to 1440, default `10`),
`pushOnSavePoint` (send each save point to the branch's upstream: that commit as
`<sha>:<remote ref>`, to the push URL; never forced; the timer never sends) and
`pullOnOpen` (fetch and fast-forward when the project opens), both `false`.
Missing keys get their default; a wrong type is an error. `createManifest`
writes all four.

`wrap` is optional: unset means no width, and the parsed manifest has no `wrap`
property. Anything but a whole number from 20 to 200 is an error. Scribbler
writes it to the project's `.editorconfig` as `max_line_length` for `[*.md]`,
which Prettier reads as `printWidth`.

Unknown top-level keys are kept (`Manifest.extra`) and written back untouched,
so a manifest from a newer minor version survives a round trip.

### Sections

- `id` unique among sections; `title` defaults to the id.
- `folder` is required, relative to the project root, no `..` segments, no
  absolute paths, not the project root itself (`.`). It is normalized:
  backslashes become `/`, and `.` segments, empty segments and a trailing `/`
  are dropped, so `./draft/` is `draft`. Two sections cannot share a normalized
  folder (compared case-insensitively). No segment may start with `.` (`.git`,
  `.vscode`, `book/.hidden`): ordinary actions write into section folders, and a
  manifest from someone else must not aim them at hidden folders.
- `kind: trash` marks the trash section. At most one section is trash.
- `defaults` holds cascading metadata; statuses and labels must exist.

### Nodes

`{id, file, children?, trashedFrom?}`.

- `id` is stable and unique across the whole project, section ids included
  (export presets select by section or node id). Plain numeric ids keep their
  source text, so `0012` stays `"0012"`.
- `file` is a file name inside the section's folder (sections are flat, so no
  `/`). Unique within the section, compared case-insensitively. It may not start
  with `.`, for the same reason as a folder segment, and because writes to
  hidden names are refused (`writePolicy.ts`). Hidden files never show as
  unlisted, and Locate File and dropping files refuse them.
- New ids come from `newId` (`src/core/ids.ts`): 4 lowercase base-36 characters,
  growing to 6 after repeated collisions. New file names come from `slugify` +
  `uniqueFileName` (`src/core/slug.ts`): ASCII slug of the title, at most 60
  characters, `-2`, `-3` on a case-insensitive collision.
- Moving scribbles to another section (including trash and restore) renames any
  moved file whose name is taken in the target folder (`-2`, `-3` before the
  extension). Pass unlisted files on disk via `MoveOptions.extraTaken`. The
  result's `changes` (`{id, from, to, fromFile, toFile}`) says which file to
  move where.
- An empty `children: []` is the same as no children.
- Trashed nodes keep `trashedFrom: {section, parent, index}` for restore;
  `parent` is `null` for a direct child of the section. Only the trashed root
  carries it, its descendants travel along. Nodes trashed together record their
  index as if removed one by one in outline order, and `restoreNodes` restores
  last-trashed first, so every node lands back in its place. Only direct
  children of the trash section carry `trashedFrom`: a node moved or indented
  below another trashed node, or moved out of the trash in any other way, loses
  it, and restored subtrees carry none.

### Export presets

`name` (unique) and `output` are required, `select` is a list of section or node
ids (not checked against the outline, so a stale preset does not break the
project). `headings.baseLevel` is 1 to 6; `headings.emit` maps a depth to
`true`/`false`; `headings.sectionTitles` is `true`/`false`. `yamlHeader` is
`true`/`false` (unset: a header when there is metadata). `links` is `crossref`
or `text` (unset: `crossref`; `CompileOptions.links`, applied in `render()` in
`compile.ts`); anything else is an error. `critic` is `accept`, `reject`, `keep`
or `word` (`CRITIC_EXPORTS`; `CompileOptions.critic`, applied to each exported
body before links and headings are read, in `criticPass` in `compile.ts`);
anything else is an error, and so is `word` without a pandoc step whose output
(`pandocOutput`) ends in `.docx` (`writesDocx`), checked again by
`setPresetCritic` and before an export runs. Unset, the export asks when the
text holds marks and can save the answer with `setPresetCritic`. `metadata` is a
map merged over the top-level `metadata` for this preset. `pandoc.args` is a
list of strings. Unknown keys on a preset are kept. `presetOptions` and
`presetFor` (`src/core/exportPresets.ts`) convert between a preset and compile
options; `addPreset` appends one (Save as Preset). The output path is checked
when the export runs, not when the manifest is parsed: a `.md` or `.markdown`
file in `exports/` (`outsideExports`), no segment starting with `.`, not through
a link out of the project (`presetOutputProblem`, `checkWrite`), not over the
manifest, a scribble or into a section folder (`outputProblem`). The last rules
apply to the declared path and again to where it lands with links resolved, so
`exports` linked to `draft` does not carry an export into the Draft folder. A
pandoc step's `-o` must be in `exports/` too. `movePresetsToExports` changes
older presets (`build/…`), on the writer's word.

### Validation

`parseManifest` collects every problem instead of stopping at the first one and
returns `{message, line?}` errors with 1-based lines, e.g.
`Section 'draft' has no folder`, `Duplicate node id 'k3f9'`,
`Unknown status 'wip' in defaults`.

## Front matter (per scribble)

Optional YAML block at the top of the file, opened by `---` on the first line
(after an optional BOM) and closed by `---` or `...`. Code in
`src/core/frontmatter.ts`.

| Key        | Type             | Notes                                             |
| ---------- | ---------------- | ------------------------------------------------- |
| `title`    | string           | Title in `frontmatter` mode; numbers read as text |
| `synopsis` | string           | Shown in tooltips and the inspector               |
| `status`   | status id        | Cascading                                         |
| `label`    | label id         | Cascading; `none` clears an inherited label       |
| `include`  | boolean          | Cascading; see the include exception below        |
| `target`   | positive integer | Word count target                                 |

Values of the wrong type are ignored, not reported. Other keys are kept.

- `splitFrontMatter` never throws: malformed YAML or a non-map block gives
  `data: {}` plus an `error` message. An opening `---` without a closing fence
  is an `error` too, with the whole text as body.
- `setFrontMatter` edits through the `yaml` Document API, so other keys and
  comments survive. The body stays byte for byte, CRLF files stay CRLF, the
  closing fence (`---` or `...`) is kept. Removing the last key removes the
  block, comments included. A block is only created when there is a value to
  write. It throws a `FrontMatterError` on malformed or unclosed front matter
  rather than overwrite it (or prepend a second block).
- Files are rewritten only when they are valid UTF-8 (`decodeUtf8` in
  `src/core/encoding.ts`, read through `readTextToRewrite`); the byte order mark
  is split off and written back. `readText` decodes lossily and is for reading
  only.

## Cascade

Cascading keys: `status`, `label`, `include`. Resolution
(`src/core/cascade.ts`): document → nearest ancestor → section `defaults` →
project `defaults` → built-in (first status in `statuses`, no label,
`include: true`). Every resolved value carries its source (`self`, `ancestor`
with the node id, `section`, `project`, `builtin`) for the inspector. A resolved
`label: none` has the value `undefined` with the source that set it.

Status and label ids in front matter that the manifest does not list are ignored
by the UI (`knownMeta` in `src/core/metadata.ts`), so the value is inherited;
they get a warning diagnostic with quick fixes. The manifest itself rejects
unknown ids in `defaults`.

Exception: an ancestor with effective `include: false` excludes its whole
subtree from export, even when a descendant says `include: true`. `resolveMeta`
reports the outermost ancestor whose own front matter says `include: false` as
`excludedBy`, and the outermost cause (that ancestor, or section or project
defaults) as `excludedVia`.

## Round-trip rules

- Use the `yaml` package's `Document` API so comments and key order survive
  edits. Never re-serialize from a plain object.
- `updateManifestDocument(document, manifest)` compares the new manifest with
  the one the document holds and writes only the values that changed. Comments
  and key order survive outside `sections`. Inside `sections`, items that move
  (reorder, new parent, other section, trash and restore) reuse their existing
  YAML node, so their comments and unknown keys travel with them. Unknown keys
  on sections, nodes, statuses and presets are never dropped. Comments between
  items of a rewritten stretch of a list can still be lost. Defaults the file
  never spelled out are not added.
- Style of written nodes: leaves in flow style (`{ id: k3f9, file: a.md }`),
  nodes with children in block style. Restyling switches an existing node
  between flow and block instead of rebuilding it. Anything that would not fit
  in 80 columns, or contains a list of maps, is written in block style.
- Flow spacing follows prettier: `{ a: 1 }` for maps, `[a, b]` for lists.
- Unchanged scalars print exactly as written (`src/core/yamlText.ts`): `0012`,
  `0x1F`, long lines and `>`/`|` blocks survive any edit elsewhere. New values
  are never wrapped. Parse with `parseYaml` and print with `stringifyYaml` for
  this to work; it applies to the manifest and to front matter.
- Writes are atomic: write to a temp file in the same folder, then rename.
- Every write is judged on where it lands once links are resolved
  (`assertWritable`/`checkWrite` in `src/extension/fsUtil.ts`, rules in
  `writeProblem`, `src/core/writePolicy.ts`): inside the project folder, in no
  folder whose name starts with a dot, and not on the manifest unless it is the
  manifest write. A section folder that is a symlink to a folder elsewhere, or
  to `.git` in the project, is read, but `writeTextAtomic`, `writeNewFile`,
  `applyEdit` (folders, new files, rewrites, moves, deletes), saving an open
  scribble and Delete Section's folder cleanup refuse to write through it.
  `applyEdit` checks every target before it writes anything. A write that
  replaces a directory entry (atomic rename, exclusive create, move, delete:
  mode `replace`) resolves only the folders on the way, so a link at the path
  itself is replaced, not followed; one that follows it (saving an editor,
  creating a folder: mode `follow`) resolves the whole path. Rewriting a
  scribble (`applyEdit` rewrites and their undo, metadata and a restored version
  on a closed file) passes `links: 'follow'` to `writeTextAtomic`: a scribble
  that is itself a link is checked in `follow` mode and written through, temp
  file and rename next to its destination, so it stays a link as when its editor
  saves it. Exports and settings files still replace a link at their path. A
  link whose destination does not exist yet counts as that destination. When a
  link cannot be resolved (a loop, no permission) the write is refused with the
  error code. The one exception to the dot rule is the record of a Word export:
  a JSON file right in `.scribbler/exports`, reached without a link on the way
  (`recordWriteProblem`, `assertRecordWritable`).

## Settings that touch scribble text

`scribbler.wikilinks.enabled` (VS Code setting, not in the manifest, default
`true`) turns off the wikilink editor features only: completion, document links,
hover, warnings. What the text holds is read the same either way
(`src/core/wikilinks.ts`).

`scribbler.review.author` (VS Code setting, default empty) is the author of the
tracked changes, and of comments without an `@Name`, in a `critic: word` export;
empty falls back to git's `user.name` when git may run (`GitProject.userName`).
