# Backlog

Ideas, improvements and known bugs that are not scheduled yet. Each entry keeps
the original request, the reasoning and the decisions taken, so it can be picked
up later without redoing the discussion. When an entry becomes a milestone, move
it to [plan.md](plan.md) and leave a pointer here.

Status values: `idea` (not discussed), `decided` (scope agreed, not scheduled),
`planned` (assigned to a milestone), `open question` (needs a decision).

## Wikilinks for internal links

- **Status:** decided, after v0.1.0 (candidate for M11, release 0.2.0)
- **Requested:** 2026-12-06

### Request

> Could we add support for wikilinks as an easy to use implementation of
> internal links?

### Design

**Syntax and resolution.** `[[Title]]` and `[[Title|shown text]]`, resolved by
title within the project, ignoring case and repeated whitespace.

Resolution by title, because filenames change on every title rename and ids
(`k3f9`) are unreadable. Obsidian and Foam notes link the same way, so imported
notes work as they are.

- **Renaming a title** rewrites `[[Old]]` to `[[New]]` across the project, in
  the same transaction as the automatic file rename. It applies to unsaved
  editors as well (a `WorkspaceEdit`, not a disk write) and can be undone.
- **Two scribbles with the same title** make the link ambiguous. The link gets a
  warning, with a quick fix to choose the target.

**Editor (plain editors and the Scroll).**

- Completion after `[[` lists titles, with the section and parent as detail.
- Cmd/Ctrl+click opens the target (`DocumentLinkProvider`).
- Hover shows the target's synopsis, status and word count.
- A link to an unknown title gets a warning, with the quick fix _Create Scribble
  'X'_. The new scribble is created as a **sibling** of the scribble that holds
  the link.
- A link to a scribble in the Trash gets its own warning.
- The Inspector shows backlinks ("Linked from").

**Export.** Pandoc cannot turn `[[...]]` into anything useful (its
`wikilinks_title_after_pipe` extension makes links to a URL named after the
title). Each export preset gets a `links` option:

- `crossref` (**default**): `[shown](#heading-id)`, a link to the target's
  heading in the compiled document. It works in HTML, docx and PDF. If the
  target is not in the export, or is exported without a heading (`emit: false`
  at its depth), the link falls back to plain text.
- `text`: `[[Title|shown]]` becomes `shown`.

**Clashes with other extensions.** Foam, Markdown Memo and similar extensions
also complete `[[`. A setting, `scribbler.wikilinks.enabled` (default `true`),
avoids duplicate suggestions.

### Decisions

| Question                     | Decision                       |
| ---------------------------- | ------------------------------ |
| Timing                       | After v0.1.0                   |
| Resolution                   | By title, rewrite on rename    |
| Export default               | `crossref`                     |
| Where _Create Scribble_ goes | Sibling of the current one     |
| `[[Title#Heading]]` links    | Left out until someone asks    |
| Id-based links (`[[k3f9]]`)  | Rejected: cannot be hand-typed |

### Open details for the milestone brief

- The exact normalisation for title matching (Unicode case folding, typographic
  quotes, a trailing period).
- Whether the heading ids for `crossref` follow pandoc's `auto_identifiers`
  rules or are written explicitly as `{#id}` on the exported heading. Explicit
  ids are safer when two headings share a title.
- How rename rewriting behaves for links inside code spans and fences (it should
  skip them, like heading detection does).
- A size estimate: about M8 (completion, links, hover, diagnostics, rename
  rewriting, export transform, backlinks).

## Revising and commenting on text

- **Status:** idea
- **Requested:** 2026-12-07

### Request

> One more for the backlog: a workflow (and format) for revising and commenting
> on text.

### First thoughts (not discussed yet)

**What Scrivener offers:** inline annotations, comments linked to a range of
text, revision mode (new text coloured per revision round) and snapshots of a
document before a rewrite.

**Format.** The candidate is [CriticMarkup](https://criticmarkup.com), plain
text that survives any editor and diffs well in git:

| Mark                   | Meaning                    |
| ---------------------- | -------------------------- |
| `{++added++}`          | Insertion                  |
| `{--removed--}`        | Deletion                   |
| `{~~old~>new~~}`       | Substitution               |
| `{==text==}{>>note<<}` | Comment on a range of text |
| `{>>note<<}`           | Comment at a point         |

Alternatives: HTML comments (invisible in preview, but the Scroll already uses
`<!-- scribble:id -->` as its marker, so the two would have to stay apart), or
pandoc spans (`[text]{.comment-start}`), which are precise but hard to type.

**Workflow sketch.**

- Commands to comment on the selection, and to accept or reject one change or
  all changes in a scribble or a selection of scribbles.
- Decorations: insertions, deletions and comments coloured in the editor, the
  marks themselves dimmed.
- A list of open comments per project (a tree view or the Problems panel),
  showing the scribble each is in.
- Word counts and targets leave comments and deletions out.
- Save points already cover snapshots: "compare with a save point" could serve
  as the revision view.

**Export.** One option per preset: strip everything (accept insertions, drop
deletions and comments), keep the marks, or turn them into Word comments and
tracked changes. Pandoc's docx writer reads `comment-start`/`comment-end` and
`insertion`/`deletion` spans; that needs checking against the pandoc version in
use.

### Open questions

- Who comments: the writer alone, or an editor or co-author too? With an outside
  editor working in Word, the round trip (export to docx, import their tracked
  changes with `pandoc --track-changes=all`) becomes the main workflow.
- Is revision mode (colour per round) wanted, or only accept and reject?
- CriticMarkup, or another format?
- Does the Scroll need the same commands and decorations from the start?

## Public repository and Marketplace

- **Status:** decided, later
- **Raised:** 2026-12-07, in the M10 QC review

The repository is private, so for anyone without access the documentation links
in the extension (the welcome views, the README in the Extensions view) give a
404, and the GitHub release can't be downloaded. v0.1.0 ships that way, for
Lars's own use. Lars wants to try the extension in real life before it goes
further:

> You do not publish in vscode marketplace yet? I would like to wait until I
> have tried the extension in real life.

Before going public: make the repository public (the process log in
`docs/proces/` becomes public with it) or bundle the docs in the VSIX and open
them with the markdown preview, uncomment the README screenshots, and decide on
Marketplace publishing (`vsce publish`, a publisher account and a token in the
release workflow) and Open VSX.

## Follow-ups from M10

- **Status:** idea
- **Raised:** 2026-12-07, by the M10 implementation agent and QC reviewer

- **E2E tests that don't need window focus.** The Merge and Inspector
  multi-select tests use `list.expandSelectionDown`, and the auto-rename tests
  depend on focus-driven saves. They fail when someone works at the Mac while
  the suite runs. Selecting through the API would make them reliable locally.
- **Hide Undo when there is nothing to undo.** A context key for the undo store,
  so the palette hides _Undo Last Split, Merge or Import_ instead of showing it
  and saying there is nothing to undo.
- **Outer repository question every session.** Only a yes is stored; a no is
  asked again next time. Storing "not now" for the session or a "don't ask
  again" would be calmer.
- **AltGr on Windows layouts.** Ctrl+Alt+N and Ctrl+Alt+K are AltGr+N and
  AltGr+K, which type letters on some layouts (Polish AltGr+N is ń). The focus
  scope keeps editors safe; the outline keys could still surprise.
- **actionlint in CI**, so a broken workflow fails on push instead of on the
  first tag.

## Follow-ups from the audit (M12, M13)

- **Status:** idea
- **Raised:** 2026-12-08, by the M12 and M13 QC reviewers and agents

- **TypeScript 7** once typescript-eslint supports it (its peer range stops at
  6.1). Dependabot will propose it again.
- **@types/node 24** to match the Node in VS Code 1.140 (the project is on 22).
  Dependabot ignores @types/node majors so it doesn't propose the newest Node.
- **Moderate dev-only advisories** in glob and minimatch through @vscode/vsce,
  c8 and test-exclude; no fix released yet.
- **Files inside a Pandoc `--extract-media` folder** aren't checked one by one,
  and the manifest parser still accepts scribble file names that start with a
  dot.
- **A scribble that is itself a link** is replaced by a regular file when its
  editor is closed (atomic replace) but written through when it is open.
- **The Scroll as active editor**: palette commands still fall back to the
  outline selection.
- **Pandoc output shared by two presets** through a hand-written `-o` isn't
  serialized; only the Markdown output is.

## Follow-ups from M14 (Windows)

- **Status:** idea
- **Raised:** 2026-12-08, by the M14 implementation agent and QC reviewer

- **A pandoc found only as `pandoc.cmd` on PATH** gets "Pandoc was not found"
  instead of the message that asks for pandoc.exe.
- **Leftover `scribbler-index-*` folders** in the temp directory, left when
  Windows keeps one locked after a save point, are never swept.
- **Two export tests skip on Windows**: they need a pandoc stand-in that
  misbehaves in a set way, which today is a script. A small compiled stand-in
  would let them run there.
- **Other `uri.toString()` comparisons** are still case-sensitive beyond the
  drive letter and the UNC host; only `isInside` folds case on Windows.
- **The auto-rename wait after a manual save** (5 s) fails on a loaded machine;
  see also the focus item under the M10 follow-ups.
