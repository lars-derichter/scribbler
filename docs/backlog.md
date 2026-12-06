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

**Editor (plain editors and Scrivenings).**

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
also complete `[[`. A setting, `scribbles.wikilinks.enabled` (default `true`),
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

## One function for writing after front matter

- **Status:** idea
- **Raised:** 2026-12-06, in the M9 QC review

The same bug turned up twice: text written straight after a closing `---` that
has no line break after it, which turns the front matter into body text. M8
fixed it in the Scrivenings save, and M9 found it again in the import. Each fix
covers one place. Every place that writes a body, a title or a heading after
front matter (new scribble, split, merge, title change, Scrivenings save,
import) should go through one core function with one set of tests for LF, CRLF,
a BOM, `...` as the closing fence and a missing final line break.

## Rename the Outline view to Binder

- **Status:** open question
- **Raised:** 2026-12, in the M10 UX review

Scrivener calls its outliner the Binder, and writers coming from Scrivener look
for that name. The view is called "Outline" now, which also collides with VS
Code's own Outline view in the Explorer. For v0.1.0 the name stays "Outline";
the choice is for Lars.
