import { describe, expect, it } from 'vitest';
import type { DocBlock, DocWord } from './docxReview';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseReviewedDocument } from './docxReview';
import { baselineOf } from './exportRecord';
import { placeReview } from './reviewPlace';
import {
  doc,
  edits,
  exported,
  RENDERED_A,
  RENDERED_B,
} from './__fixtures__/review';
import {
  type AlignedReview,
  type ScribbleReview,
  alignReview,
  alignSteps,
  codeChanges,
  diffBlocks,
  matchScore,
  quickScore,
} from './reviewAlign';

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

  it('estimates the match quickly, ranking records as the full one does', () => {
    expect(quickScore(doc(CLEAN), BOOK)).toBe(1);
    expect(quickScore(doc('Something else entirely.'), BOOK)).toBe(0);
    const edited = doc(CLEAN.replace('dark and cold', 'black and warm'));
    const other = exported(A, '# B\n\nA different ending altogether.\n');
    expect(quickScore(edited, BOOK)).toBeLessThan(1);
    expect(quickScore(edited, BOOK)).toBeGreaterThan(quickScore(edited, other));
    expect(matchScore(edited, BOOK)).toBeGreaterThan(matchScore(edited, other));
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

  it('tells the footnotes of two scribbles with one name apart', () => {
    const record = exported(
      '# A\n\nThe storm came.[^1]\n\n[^1]: The log says so.\n',
      '# B\n\nThe lamp was lit.[^1]\n\n[^1]: The keeper wrote it.\n',
    );
    const aligned = alignReview(
      doc(
        [
          'A',
          'The storm came.',
          '^ The -log +book says so.',
          'B',
          'The lamp was lit.',
          '^ The keeper -wrote +noted it.',
        ].join('\n'),
      ),
      record,
    );
    expect(aligned.unplaced).toEqual([]);
    expect(edits(scribble(aligned, 'a'))).toEqual(['[5,6) "book" Ed']);
    expect(edits(scribble(aligned, 'b'))).toEqual(['[7,8) "noted" Ed']);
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

    it('knows its comments by text and place when Word renamed the authors', () => {
      const aligned = alignReview(
        doc(`A\nThe night was +Author:very dark. <1 1>\n${rest}`, {
          1: { note: 'Why?', author: 'Author' },
        }),
        record,
      );
      const a = scribble(aligned, 'a');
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

describe("alignReview against the Word document's own words", () => {
  const fixture = (name: string) =>
    parseReviewedDocument(
      readFileSync(
        join(__dirname, '__fixtures__/docx', `${name}.json`),
        'utf8',
      ),
    );
  const base = fixture('rendered-base');
  const record = exported(
    RENDERED_A,
    RENDERED_B,
    'accept',
    {},
    baselineOf(base),
  );
  /** Each scribble's text with what lands in it, and what doesn't. */
  const placed = (aligned: ReturnType<typeof alignReview>) =>
    aligned.scribbles.map((review) => {
      const result = placeReview(review, review.scribble.body, 'accept');
      return {
        text: result.text,
        unplaced: result.unplaced.map((item) => `${item.kind} ${item.reason}`),
      };
    });

  it('finds nothing in an unchanged copy, whatever pandoc rendered', () => {
    // Citations, a bibliography, a caption, a styled div, math, super- and
    // subscript, an inline note, a definition list, section numbers.
    const aligned = alignReview(base, record);
    expect(aligned.fallback).toBeUndefined();
    expect(aligned.unplaced).toEqual([]);
    for (const review of aligned.scribbles) {
      expect(review.edits).toEqual([]);
      expect(review.comments).toEqual([]);
      expect(review.unplaced).toEqual([]);
    }
    expect(matchScore(base, record)).toBe(1);
  });

  it("finds exactly the editor's tracked and untracked edits", () => {
    const [a, b] = placed(alignReview(fixture('rendered-edited'), record));
    expect(a?.text).toBe(
      RENDERED_A.replace('was dark', 'was {++very ++}dark').replace(
        'keeper climbed',
        'keeper {~~climbed~>walked up~~}',
      ),
    );
    expect(a?.unplaced).toEqual([]);
    expect(b).toEqual({ text: RENDERED_B, unplaced: [] });
  });

  it('lists changes to what pandoc made, saying so', () => {
    const edited = structuredClone(base);
    const at = (text: string) =>
      edited.words.findIndex((word) => word.text === text);
    // In a rendered citation, a section number and the bibliography.
    (edited.words[at('4),')] as { text: string }).text = '5),';
    (edited.words[at('1')] as { text: string }).text = 'One';
    edited.words[at('Pub.')] = { ...edited.words[at('Pub.')]!, deleted: {} };
    const aligned = alignReview(edited, record);
    const [a] = placed(aligned);
    expect(a?.text).toBe(RENDERED_A);
    expect(a?.unplaced).toEqual([
      'substitution generated',
      'substitution generated',
    ]);
    expect(
      aligned.unplaced.map((item) => `${item.kind} ${item.reason}`),
    ).toEqual(['deletion generated']);
  });

  it('lists a change to a word pandoc renders differently', () => {
    const edited = fixture('rendered-base');
    for (const shown of ['H2O', 'x^{2}', 'superscript2']) {
      const at = edited.words.findIndex((word) => word.text === shown);
      expect(at).toBeGreaterThan(0);
      const word = edited.words[at] as DocWord;
      edited.words.splice(
        at,
        1,
        { ...word, deleted: { author: 'Ed' } },
        {
          ...word,
          text: 'water',
          inserted: { author: 'Ed' },
        },
      );
    }
    const [a] = placed(alignReview(edited, record));
    expect(a?.text).toBe(RENDERED_A);
    expect(a?.unplaced).toEqual([
      'substitution markup',
      'substitution markup',
      'substitution markup',
    ]);
  });

  it('keeps what a citation renders to at the citation', () => {
    // What citeproc adds at the end: the diff can't line up from there.
    const BIBLIOGRAPHY = 'Doe, John, and Rita Roe. 2019. An Article.';
    /** Scribble a's text after the edit, and what is listed. */
    const check = (source: string, rendered: string, edited: string) => {
      const record = exported(
        `# A\n\n${source}\n`,
        '# B\n\nEnd.\n',
        'accept',
        {},
        baselineOf(doc(`A\n${rendered}\nB\nEnd.\n${BIBLIOGRAPHY}`)),
      );
      return placed(
        alignReview(doc(`A\n${edited}\nB\nEnd.\n${BIBLIOGRAPHY}`), record),
      )[0];
    };
    const after = 'As Doe and Roe (2019) and others agree.';
    expect(
      check(
        'As @doe2019 and others agree.',
        after,
        after.replace('9) and', '9) -and +plus'),
      ),
    ).toEqual({
      text: '# A\n\nAs @doe2019 {~~and~>plus~~} others agree.\n',
      unplaced: [],
    });
    expect(
      check(
        'As @doe2019 and others agree.',
        after,
        after.replace('Doe and', 'Doe -and +&'),
      ),
    ).toEqual({
      text: '# A\n\nAs @doe2019 and others agree.\n',
      unplaced: ['substitution generated'],
    });
    // The same word before the citation.
    const before = 'Smith and Doe and Roe (2019) agree.';
    expect(
      check(
        'Smith and @doe2019 agree.',
        before,
        before.replace('Smith and', 'Smith -and +or'),
      ),
    ).toEqual({
      text: '# A\n\nSmith {~~and~>or~~} @doe2019 agree.\n',
      unplaced: [],
    });
    // Two citations in a row.
    const two = 'Doe and Roe (2019) Smith (2020) and more.';
    expect(
      check(
        '@doe2019 @smith2020 and more.',
        two,
        two.replace('0) and', '0) -and +plus'),
      ),
    ).toEqual({
      text: '# A\n\n@doe2019 @smith2020 {~~and~>plus~~} more.\n',
      unplaced: [],
    });
  });

  it('compares with the markdown when the record has no words of the document', () => {
    const old = exported(RENDERED_A, RENDERED_B);
    expect(alignReview(base, old).fallback).toBe('old');
    const failed = exported(
      RENDERED_A,
      RENDERED_B,
      'accept',
      {},
      {
        problem: 'pandoc was not found',
      },
    );
    const aligned = alignReview(base, failed);
    expect(aligned.fallback).toBe('problem');
    // Which is why a record keeps them: pandoc's citations read as edits.
    expect(aligned.scribbles.some((review) => review.edits.length > 0)).toBe(
      true,
    );
  });
});

describe('paragraphs changed without tracking', () => {
  const P =
    '# A\n\nHe waited.\n\nThe keeper climbed the stairs.\n\nHe waited.\n\nThe lamp was lit.\n';
  const record = exported(P, '# B\n\nThe harbour lay still.\n');
  /** Scribble a's text with what lands in it, and what is listed. */
  const placed = (...paragraphs: string[]) => {
    const aligned = alignReview(
      doc(['A', ...paragraphs, 'B', 'The harbour lay still.'].join('\n')),
      record,
    );
    const review = scribble(aligned, 'a') as ScribbleReview;
    const result = placeReview(review, review.scribble.body, 'accept');
    return [
      result.text,
      ...result.unplaced.map((item) => `${item.kind} ${item.reason}`),
    ];
  };

  it('deletes whole paragraphs, leaving no word of them behind', () => {
    expect(placed('He waited.', 'The lamp was lit.')).toEqual([
      '# A\n\nHe waited.\n\n{--The keeper climbed the stairs.--}\n\n{--He waited.--}\n\nThe lamp was lit.\n',
    ]);
    expect(placed('He waited.', 'The lamp was then lit.')).toEqual([
      '# A\n\nHe waited.\n\n{--The keeper climbed the stairs.--}\n\n{--He waited.--}\n\nThe lamp was {++then ++}lit.\n',
    ]);
  });

  it('adds new paragraphs as paragraphs of their own', () => {
    expect(
      placed(
        'He waited.',
        'The keeper climbed the ladder.',
        'A new paragraph here.',
        'And another one.',
        'He waited.',
        'The lamp was lit.',
      ),
    ).toEqual([
      '# A\n\nHe waited.\n\nThe keeper climbed the {~~stairs~>ladder~~}.\n\n{++A new paragraph here.++}\n\n{++And another one.++}\n\nHe waited.\n\nThe lamp was lit.\n',
    ]);
    // A paragraph rewritten as two: the first replaces it, in its place.
    expect(
      placed(
        'He waited.',
        'Something else entirely.',
        'And another one.',
        'He waited.',
        'The lamp was lit.',
      ),
    ).toEqual([
      '# A\n\nHe waited.\n\n{~~The keeper climbed the stairs~>Something else entirely~~}.\n\n{++And another one.++}\n\nHe waited.\n\nThe lamp was lit.\n',
    ]);
  });

  it('lists a paragraph split in two', () => {
    expect(
      placed(
        'He waited.',
        'The keeper climbed',
        'the stairs.',
        'He waited.',
        'The lamp was lit.',
      ),
    ).toEqual([P, 'split split']);
    // Split after a word that changed: the new paragraph is one.
    expect(
      placed(
        'He waited.',
        'The keeper climbed the stair.',
        'Slowly.',
        'He waited.',
        'The lamp was lit.',
      ),
    ).toEqual([
      '# A\n\nHe waited.\n\nThe keeper climbed the {~~stairs~>stair~~}.\n\n{++Slowly.++}\n\nHe waited.\n\nThe lamp was lit.\n',
    ]);
  });
});

describe('diffBlocks', () => {
  it('keeps a split or joined paragraph and one rewritten in place', () => {
    const words = 'the keeper climbed the stairs'.split(' ');
    // Split in two after "climbed".
    expect(diffBlocks(words, words, [0, 0, 0, 1, 1], [0, 0, 0, 0, 0])).toEqual(
      words.map((_, i) => [i, i]),
    );
    // Only "the" left of a paragraph rewritten in place.
    expect(
      diffBlocks(['the', 'gull', 'cried'], words, [0, 0, 0], [0, 0, 0, 0, 0]),
    ).toEqual([[0, 0]]);
  });
});

describe('inline notes', () => {
  const note = (text: string) =>
    `# A\n\nThe night ends.^[${text}] Then more.\n`;
  const clean = (text: string) =>
    [
      'A',
      'The night ends.',
      `^ ${text}`,
      '1| Then more.',
      'B',
      'She saw the light at last.',
      '^ A note here.',
    ].join('\n');
  /** What placing `edited` in scribble a gives, with and without a baseline. */
  const placedIn = (a: string, edited: string, unchanged: string) =>
    [
      exported(a, B, 'accept', {}, baselineOf(doc(unchanged))),
      exported(a, B),
    ].map((record) => {
      const review = scribble(alignReview(doc(edited), record), 'a');
      const result = placeReview(
        review as ScribbleReview,
        review?.scribble.body ?? '',
        'accept',
      );
      return {
        text: result.text,
        unplaced: result.unplaced.map((item) => `${item.kind} ${item.reason}`),
      };
    });

  it('finds nothing in a note as it was exported', () => {
    const a = note('See the other book.');
    for (const placed of placedIn(
      a,
      clean('See the other book.'),
      clean('See the other book.'),
    )) {
      expect(placed).toEqual({ text: a, unplaced: [] });
    }
  });

  it.each([
    [
      'its first word',
      'See the other book.',
      '-See +Read the other book.',
      '{~~See~>Read~~} the other book.',
    ],
    [
      'a middle word',
      'See the other book.',
      'See the -other +first book.',
      'See the {~~other~>first~~} book.',
    ],
    [
      'its last word',
      'See the other book.',
      'See the other -book. +volume.',
      'See the other {~~book~>volume~~}.',
    ],
    ['a one-word note', 'Ibid.', '-Ibid. +Idem.', '{~~Ibid~>Idem~~}.'],
    [
      'an insertion',
      'See the other book.',
      'See +also the other book.',
      'See {++also ++}the other book.',
    ],
  ])('places an edit in a note: %s', (_, text, edited, expected) => {
    const a = note(text);
    for (const placed of placedIn(a, clean(edited), clean(text))) {
      expect(placed).toEqual({ text: note(expected), unplaced: [] });
    }
  });

  it('places an edit to the word before the note outside it', () => {
    const a = note('Ibid.');
    const edited = clean('Ibid.').replace(
      'The night ends.',
      'The night -ends. +stops.',
    );
    for (const placed of placedIn(a, edited, clean('Ibid.'))) {
      expect(placed).toEqual({
        text: a.replace('ends.^', '{~~ends~>stops~~}.^'),
        unplaced: [],
      });
    }
  });
});

describe('code blocks', () => {
  const a = '# A\n\nThe night ends.\n\n```\nlet x = 1;\nlet y = 2;\n```\n';
  const b = '# B\n\n```\nfirst\n```\n\nShe saw the light.\n';
  const WORDS = 'A\nThe night ends.\nB\nShe saw the light.';
  const X = 'let x = 1;\nlet y = 2;';
  /** The document of `WORDS` with code blocks: text, index of the next word. */
  const withCode = (code: [string, number][], words = WORDS) => ({
    ...doc(words),
    code: code.map(([text, at]) => ({ text, at })),
  });
  const record = exported(
    a,
    b,
    'accept',
    {},
    baselineOf(
      withCode([
        [X, 4],
        ['first', 5],
      ]),
    ),
  );
  /** What is not placed, per scribble: kind, reason and text. */
  const unplaced = (aligned: AlignedReview) =>
    Object.fromEntries(
      [
        ...aligned.scribbles.map(
          (review) => [review.scribble.id, review.unplaced] as const,
        ),
        ['outside', aligned.unplaced] as const,
      ].map(([id, items]) => [
        id,
        items.map((item) => `${item.kind} ${item.reason}: ${item.text}`),
      ]),
    );

  it('finds nothing in code as it was exported', () => {
    const aligned = alignReview(
      withCode([
        [X, 4],
        ['first', 5],
      ]),
      record,
    );
    expect(unplaced(aligned)).toEqual({ a: [], b: [], outside: [] });
  });

  it('reports a changed code block, with the lines that changed', () => {
    const aligned = alignReview(
      withCode([
        ['let x = 1;\nlet y = 3;', 4],
        ['first', 5],
      ]),
      record,
    );
    expect(unplaced(aligned)).toEqual({
      a: ['substitution code: let y = 2; → let y = 3;'],
      b: [],
      outside: [],
    });
    expect(scribble(aligned, 'a')?.unplaced[0]?.context).toEqual({
      before: 'A The night ends.',
      text: '',
      after: 'B She saw the light.',
    });
  });

  it('reports a code block removed or added, in its scribble', () => {
    expect(unplaced(alignReview(withCode([[X, 4]]), record))).toEqual({
      a: [],
      b: ['deletion code: first'],
      outside: [],
    });
    expect(
      unplaced(
        alignReview(
          withCode([
            [X, 4],
            ['first', 5],
            ['more', 9],
          ]),
          record,
        ),
      ),
    ).toEqual({ a: [], b: ['insertion code: more'], outside: [] });
  });

  it('compares no code with a record that has none', () => {
    const changed = withCode([['other', 4]]);
    expect(
      unplaced(
        alignReview(
          changed,
          exported(a, b, 'accept', {}, baselineOf(doc(WORDS))),
        ),
      ),
    ).toEqual({ a: [], b: [], outside: [] });
    expect(unplaced(alignReview(changed, exported(a, b)))).toEqual({
      a: [],
      b: [],
      outside: [],
    });
  });

  it('pairs the code blocks that differ, in order', () => {
    const code = (text: string, at = 0) => ({ text, at });
    expect(
      codeChanges(
        [code('one'), code('two!'), code('three'), code('new')],
        [
          ['one', 0],
          ['two', 0],
          ['three', 0],
          ['four', 0],
          ['five', 0],
        ],
      ),
    ).toEqual([
      { doc: code('two!'), base: ['two', 0] },
      { doc: code('new'), base: ['four', 0] },
      { base: ['five', 0] },
    ]);
  });
});

describe('alignSteps', () => {
  it('stops between its steps and gives what alignReview gives', () => {
    const document = doc(CLEAN.replace('dark', '-dark +black'));
    const steps = alignSteps(document, BOOK);
    const said: string[] = [];
    let step = steps.next();
    while (!step.done) {
      said.push(step.value);
      step = steps.next();
    }
    expect(said).toEqual([
      'Lining up the words with the export',
      'Comparing the document with the export',
      'Lining up scribble 1 of 2',
      'Lining up scribble 2 of 2',
      'Sorting the changes and comments into the scribbles',
    ]);
    expect(step.value).toEqual(alignReview(document, BOOK));
    expect(edits(scribble(step.value, 'a'))).not.toEqual([]);
  });
});
