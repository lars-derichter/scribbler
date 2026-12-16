/** Helpers for the tests of reading a reviewed Word file back. */
import { type CompileFile, type CompileOptions, compile } from '../compile';
import type {
  DocBlock,
  DocComment,
  DocWord,
  ReviewedDocument,
} from '../docxReview';
import { type Baseline, type ExportRecord, buildRecord } from '../exportRecord';
import { parseManifest } from '../manifest';
import type { CriticExport } from '../manifest/types';
import type { ScribbleReview } from '../reviewAlign';

const MANIFEST = `version: 1
title: Book
titleMode: heading
sections:
  - id: draft
    title: Draft
    folder: draft
    children:
      - { id: a, file: a.md }
      - { id: b, file: b.md }
  - { id: trash, title: Trash, folder: trash, kind: trash, children: [] }
`;

/** The record of an export of scribbles `a` and `b`. */
export function exported(
  a: string,
  b: string,
  critic: CriticExport = 'accept',
  options: CompileOptions = {},
  baseline?: Baseline,
): ExportRecord {
  const parsed = parseManifest(MANIFEST);
  if (!parsed.ok) {
    throw new Error('bad manifest');
  }
  const files = new Map<string, CompileFile>([
    ['a', { text: a, exists: true }],
    ['b', { text: b, exists: true }],
  ]);
  const result = compile({
    manifest: parsed.manifest,
    files,
    selection: ['draft'],
    options: { ...options, critic },
    review: { author: 'Anna', date: '2026-12-09T10:00:00Z' },
  });
  return buildRecord({
    time: new Date('2026-12-09T10:00:00Z'),
    preset: 'Editor',
    docx: 'exports/book.docx',
    critic,
    result,
    titles: new Map([
      ['a', 'A'],
      ['b', 'B'],
    ]),
    ...(baseline ? { baseline } : {}),
  });
}

/**
 * Scribbles with what pandoc renders differently from the markdown. The
 * fixtures `docx/rendered-*.json` are pandoc 3.14's JSON (`-f docx
 * --track-changes=all -t json`) of Word documents made from their export
 * (`exported(RENDERED_A, RENDERED_B)`) with `--citeproc --bibliography`
 * (Smith 2020, a book; Doe and Roe 2019, an article), `--number-sections`
 * and a one-pixel `lighthouse.png`: `base` unchanged, `edited` with
 * `very` inserted as a tracked change before `dark` and `climbed`
 * changed to `walked up` without tracking.
 */
export const RENDERED_A = `# Opening

As shown before [@smith2020, p. 4], the night was dark and cold.

![A lighthouse at night](lighthouse.png)

::: {custom-style="Poetry"}
Roses are red
:::

Math $x^2$ and superscript^2^ and H~2~O here.

A note inline^[An inline note.] ends the line.

Term
: Definition text here.

The keeper climbed the stairs.
`;

export const RENDERED_B = `# Harbour

The harbour lay still, as @doe2019 wrote.
`;

/**
 * A document, one block a line. Words: `+word` inserted and `-word`
 * deleted by Ed (`+Anna:word` by Anna), `<n` and `n>` around comment
 * `n`'s words (a point when nothing is between them). A line `^ …` is a
 * footnote's paragraph, `3| …` goes on in block 3.
 */
export function doc(
  text: string,
  notes: Record<string, { note: string; author?: string }> = {},
): ReviewedDocument {
  const words: DocWord[] = [];
  const blocks: DocBlock[] = [];
  const comments = new Map<string, DocComment>();
  for (const line of text.split('\n')) {
    let rest = line;
    let block = blocks.length;
    const own = /^(\d+)\| /.exec(rest);
    if (own) {
      block = Number(own[1]);
      rest = rest.slice(own[0].length);
    } else if (rest.startsWith('^ ')) {
      blocks.push({ note: true });
      rest = rest.slice(2);
    } else {
      blocks.push({});
    }
    for (const token of rest.split(' ').filter(Boolean)) {
      const start = /^<(\w+)$/.exec(token);
      const end = /^(\w+)>$/.exec(token);
      if (start) {
        const id = start[1] as string;
        const { note, author } = notes[id] ?? { note: id };
        comments.set(id, {
          id,
          note,
          ...(author ? { author } : {}),
          start: words.length,
          end: words.length,
        });
        continue;
      }
      if (end) {
        const comment = comments.get(end[1] as string);
        if (comment) {
          comment.end = words.length;
        }
        continue;
      }
      const change = /^([+-])(?:(\w+):)?(.+)$/.exec(token);
      if (change) {
        const revision = { author: change[2] ?? 'Ed' };
        words.push({
          text: change[3] as string,
          block,
          ...(change[1] === '+'
            ? { inserted: revision }
            : { deleted: revision }),
        });
      } else {
        words.push({ text: token, block });
      }
    }
  }
  return { words, blocks, comments: [...comments.values()] };
}

/** A scribble's edits, short: `[from, to) insert` with what's special. */
export function edits(review: ScribbleReview | undefined): string[] {
  return (review?.edits ?? []).map((edit) => {
    const flags = [
      edit.side === 'before' ? 'before' : '',
      edit.paragraph ? 'paragraph' : '',
      edit.untracked ? 'untracked' : '',
      edit.authors.join(','),
    ].filter(Boolean);
    return `[${edit.from},${edit.to}) ${JSON.stringify(edit.insert)}${flags.length > 0 ? ` ${flags.join(' ')}` : ''}`;
  });
}

