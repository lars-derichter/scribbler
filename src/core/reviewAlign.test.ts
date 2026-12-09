import { describe, expect, it } from 'vitest';
import { type CompileFile, type CompileOptions, compile } from './compile';
import type {
  DocBlock,
  DocComment,
  DocWord,
  ReviewedDocument,
} from './docxReview';
import { type ExportRecord, buildRecord } from './exportRecord';
import { parseManifest } from './manifest';
import type { CriticExport } from './manifest/types';
import {
  type AlignedReview,
  type ScribbleReview,
  alignReview,
  matchScore,
} from './reviewAlign';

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
function exported(
  a: string,
  b: string,
  critic: CriticExport = 'accept',
  options: CompileOptions = {},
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
    docx: 'build/book.docx',
    critic,
    result,
    titles: new Map([
      ['a', 'A'],
      ['b', 'B'],
    ]),
  });
}

/**
 * A document, one block a line. Words: `+word` inserted and `-word`
 * deleted by Ed (`+Anna:word` by Anna), `<n` and `n>` around comment
 * `n`'s words (a point when nothing is between them). A line `^ …` is a
 * footnote's paragraph, `3| …` goes on in block 3.
 */
function doc(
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
function edits(review: ScribbleReview | undefined): string[] {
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

/** The recorded words `[from, to)` of a scribble. */
function bodyText(
  review: ScribbleReview | undefined,
  from: number,
  to: number,
): string {
  return (review?.body.words ?? [])
    .slice(from, to)
    .map((word) => word.text)
    .join(' ');
}

function scribble(aligned: AlignedReview, id: string) {
  return aligned.scribbles.find((review) => review.scribble.id === id);
}

const A =
  '# A\n\nThe night was dark and cold.\n\nThe keeper climbed the stairs.\n';
const B = '# B\n\nShe saw [[A|the light]] at last.[^1]\n\n[^1]: A note here.\n';
const BOOK = exported(A, B);
const CLEAN = [
  'A',
  'The night was dark and cold.',
  'The keeper climbed the stairs.',
  'B',
  'She saw the light at last.',
  '^ A note here.',
].join('\n');

describe('alignReview', () => {
  it('finds nothing in a document as it was exported', () => {
    const aligned = alignReview(doc(CLEAN), BOOK);
    expect(aligned.matched).toBe(aligned.total);
    expect(aligned.unplaced).toEqual([]);
    for (const review of aligned.scribbles) {
      expect(review.edits).toEqual([]);
      expect(review.comments).toEqual([]);
      expect(review.unplaced).toEqual([]);
    }
    expect(matchScore(doc(CLEAN), BOOK)).toBe(1);
    expect(matchScore(doc('Something else entirely.'), BOOK)).toBe(0);
  });

  it('puts tracked changes in the words of the recorded text', () => {
    const aligned = alignReview(
      doc(
        CLEAN.replace(
          'The night was dark and cold.',
          'The night was +very dark -and -cold. +warm.',
        ),
      ),
      BOOK,
    );
    const a = scribble(aligned, 'a');
    expect(edits(a)).toEqual(['[4,4) "very" Ed', '[5,7) "warm." Ed']);
    expect(bodyText(a, 5, 7)).toBe('and cold.');
    expect(a?.edits[1]?.deleted).toBe('and cold.');
    expect(a?.edits[0]?.context).toEqual({
      before: 'A The night was',
      text: 'very',
      after: 'dark warm. The keeper climbed the stairs. B',
    });
    expect(edits(scribble(aligned, 'b'))).toEqual([]);
  });

  it('finds what the editor changed without tracking', () => {
    const aligned = alignReview(
      doc(
        CLEAN.replace('dark and cold.', 'black and cold.').replace(
          'climbed the',
          'climbed up the',
        ),
      ),
      BOOK,
    );
    expect(edits(scribble(aligned, 'a'))).toEqual([
      '[4,5) "black" untracked',
      '[10,10) "up" untracked',
    ]);
  });

  it('places comments on words and at points', () => {
    const aligned = alignReview(
      doc(
        CLEAN.replace(
          'The night was dark and cold.',
          'The <1 night was 1> dark and cold. <2 2>',
        ),
        { 1: { note: 'Which?', author: 'Ed' }, 2: { note: 'More here.' } },
      ),
      BOOK,
    );
    const a = scribble(aligned, 'a');
    expect(
      a?.comments.map(({ from, to, note, author }) => ({
        from,
        to,
        note,
        author,
      })),
    ).toEqual([
      { from: 2, to: 4, note: 'Which?', author: 'Ed' },
      { from: 7, to: 7, note: 'More here.', author: undefined },
    ]);
    expect(bodyText(a, 2, 4)).toBe('night was');
  });

  it('reads through headings, wikilinks and footnotes', () => {
    const aligned = alignReview(
      doc(
        CLEAN.replace('B\n', '-B +Bee\n')
          .replace('the light', 'the -light +lamp')
          .replace('A note here.', 'A -note +remark here.'),
      ),
      BOOK,
    );
    const b = scribble(aligned, 'b');
    expect(edits(b)).toEqual([
      '[0,1) "Bee" Ed',
      '[4,5) "lamp" Ed',
      '[8,9) "remark" Ed',
    ]);
    expect(bodyText(b, 4, 5)).toBe('light');
    expect(bodyText(b, 8, 9)).toBe('note');
    expect(b?.body.blocks[b.body.words[8]?.block ?? -1]?.note).toBe(true);
  });

  it('keeps a citation as the export wrote it', () => {
    const record = exported(A, '# B\n\nAs [@doe2020, p. 3] says.\n');
    const aligned = alignReview(
      doc(
        [
          'A',
          'The night was dark and cold.',
          'The keeper climbed the stairs.',
          'B',
          'As [@doe2020, p. 3] -says. +writes.',
        ].join('\n'),
      ),
      record,
    );
    expect(edits(scribble(aligned, 'b'))).toEqual(['[5,6) "writes." Ed']);
  });

  it('takes a paragraph of its own for one inserted whole', () => {
    const aligned = alignReview(
      doc(CLEAN.replace('The keeper', '+A +new +paragraph.\nThe keeper')),
      BOOK,
    );
    expect(edits(scribble(aligned, 'a'))).toEqual([
      '[7,7) "A new paragraph." paragraph Ed',
    ]);
  });

  it('lists a paragraph split or joined, tracked or not', () => {
    const split = alignReview(
      doc(CLEAN.replace('was dark', 'was\ndark')),
      BOOK,
    );
    expect(
      scribble(split, 'a')?.unplaced.map(({ kind, reason }) => [kind, reason]),
    ).toEqual([['split', 'split']]);
    const joined = alignReview(
      doc(CLEAN.replace('cold.\nThe keeper', 'cold. The keeper')),
      BOOK,
    );
    expect(
      scribble(joined, 'a')?.unplaced.map(({ kind, reason }) => [kind, reason]),
    ).toEqual([['join', 'join']]);
    // Word's tracked join: the paragraph mark deleted.
    const tracked = doc(CLEAN);
    const block = tracked.blocks[1] as DocBlock;
    block.breakDeleted = { author: 'Ed' };
    expect(
      scribble(alignReview(tracked, BOOK), 'a')?.unplaced.map(
        ({ kind, author }) => [kind, author],
      ),
    ).toEqual([['join', 'Ed']]);
  });

  it('lists changes to what the export made itself', () => {
    const record = exported(A, B, 'accept', { sectionTitles: true });
    const aligned = alignReview(doc(`-Draft +Book\n${CLEAN}`), record);
    expect(
      aligned.unplaced.map(({ kind, reason, text }) => [kind, reason, text]),
    ).toEqual([['substitution', 'outside', 'Draft → Book']]);
    // A title from a file name is in no scribble's text.
    const untitled = exported(A, 'Just text.\n');
    const generated = alignReview(
      doc(
        [
          'A',
          'The night was dark and cold.',
          'The keeper climbed the stairs.',
          '-B +Bee',
          'Just text.',
        ].join('\n'),
      ),
      untitled,
    );
    expect(
      scribble(generated, 'b')?.unplaced.map(({ kind, reason }) => [
        kind,
        reason,
      ]),
    ).toEqual([['substitution', 'generated']]);
  });

  describe('a Word export', () => {
    const marked = '# A\n\nThe night was {++very ++}dark.{>>@Ed: Why?<<}\n';
    const record = exported(marked, '# B\n\nThe end.\n', 'word');
    const rest = 'B\nThe end.';

    it('skips its own changes and comments coming back unchanged', () => {
      const aligned = alignReview(
        doc(`A\nThe night was +Anna:very dark. <1 1>\n${rest}`, {
          1: { note: 'Why?', author: 'Ed' },
        }),
        record,
      );
      const a = scribble(aligned, 'a');
      expect(a?.edits).toEqual([]);
      expect(a?.comments).toEqual([]);
      expect(a?.gone).toBe(0);
    });

    it('counts its changes and comments accepted, rejected or removed', () => {
      const accepted = alignReview(
        doc(`A\nThe night was very dark.\n${rest}`),
        record,
      );
      const a = scribble(accepted, 'a');
      expect(a?.edits).toEqual([]);
      expect(a?.comments).toEqual([]);
      expect(a?.gone).toBe(2);
      const rejected = alignReview(
        doc(`A\nThe night was dark. <1 1>\n${rest}`, {
          1: { note: 'Why?', author: 'Ed' },
        }),
        record,
      );
      expect(scribble(rejected, 'a')?.gone).toBe(1);
      expect(scribble(rejected, 'a')?.edits).toEqual([]);
    });

    it('still finds the editor’s own changes beside them', () => {
      const aligned = alignReview(
        doc(`A\nThe night was +Anna:very -dark. +black. <1 1>\n${rest}`, {
          1: { note: 'Why?', author: 'Ed' },
        }),
        record,
      );
      const a = scribble(aligned, 'a');
      expect(edits(a)).toEqual(['[5,6) "black." Ed']);
      expect(bodyText(a, 5, 6)).toBe('dark.');
      expect(a?.gone).toBe(0);
    });
  });
});
