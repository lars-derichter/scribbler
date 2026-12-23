import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  NotADocument,
  parseReviewedDocument,
  readReviewedDocument,
  type ReviewedDocument,
} from './docxReview';

const FIXTURES = join(__dirname, '__fixtures__/docx');

/** A fixture: pandoc 3.14's JSON of a docx in `__fixtures__/docx`. */
function fixture(name: string): string {
  return readFileSync(join(FIXTURES, `${name}.json`), 'utf8');
}

/** Words as `block:text`, `+` inserted, `-` deleted, `` ` `` in code. */
function words(document: ReviewedDocument): string[] {
  return document.words.map(
    (word) =>
      `${word.block}:${word.text}${word.inserted ? `+${word.inserted.author ?? ''}` : ''}${word.deleted ? `-${word.deleted.author ?? ''}` : ''}${word.code ? '`' : ''}`,
  );
}

const ed = { author: 'Ed', date: '2026-12-09T10:00:00Z' };

describe('readReviewedDocument', () => {
  // basic.docx was made by pandoc 3.14 from markdown with insertion,
  // deletion and comment spans (see the fixture's words below).
  const basic = parseReviewedDocument(fixture('basic'));

  it('reads words with tracked changes, a word changed inside as two', () => {
    expect(words(basic)).toEqual([
      '0:The',
      '0:Storm',
      '1:The',
      '1:sea',
      '1:was',
      '1:very+Ed',
      '1:dark',
      '1:that',
      '1:night,-Ed',
      '1:day,+Ed',
      '1:the',
      // colo{--u--}r, by Unknown: no author.
      '1:colour-',
      '1:color+',
      '1:of',
      '1:ink.',
      '1:She',
      '1:saw',
      '1:the',
      '1:light`',
      '1:at',
      '1:last.',
      '2:Second',
      '2:para',
      '2:with',
      '2:a',
      '2:note',
      // The footnote, where its reference is, as a block of its own.
      '3:The',
      '3:note',
      '3:text.',
      '2:and',
      '2:“quotes”.',
      '4:item',
      '4:one',
      '5:item',
      '5:two',
      '6:quoted',
      '6:text',
      '7:A',
      '8:B',
      '9:cell',
      '10:more',
    ]);
    expect(basic.blocks[3]).toEqual({ note: true });
    expect(basic.words[5]?.inserted).toEqual(ed);
  });

  it('reads comments, a reply over the same words and one at a point', () => {
    expect(basic.comments).toEqual([
      {
        id: '0',
        author: 'Ed',
        date: '2026-12-09T10:02:00Z',
        note: 'Which light?',
        start: 17,
        end: 19,
      },
      {
        id: '1',
        author: 'Anna',
        date: '2026-12-09T10:03:00Z',
        note: 'The lamp.',
        start: 17,
        end: 19,
      },
      // Unknown, the author a Word export writes for none, is no author.
      {
        id: '2',
        date: '2026-12-09T10:04:00Z',
        note: 'Point note',
        start: 21,
        end: 21,
      },
    ]);
  });

  it("reads pandoc 3.7's comment ids", () => {
    const old = parseReviewedDocument(
      fixture('basic').replace(/"comment-id"/g, '"id"'),
    );
    expect(old.comments).toEqual(basic.comments);
    expect(old.words).toEqual(basic.words);
  });

  it('reads what real Word writes: split runs, moves, spaces, a comment over two paragraphs', () => {
    // hand.docx is a pandoc docx with its XML edited by hand: a word in
    // two runs, a soft hyphen, a non-breaking space, a removed paragraph
    // break, a comment from one paragraph into the next, a moved word
    // (w:moveFrom, w:moveTo) and an inserted paragraph.
    const hand = parseReviewedDocument(fixture('hand'));
    expect(words(hand)).toEqual([
      '0:First',
      '0:para\u00adgraph',
      '0:has',
      '0:words.',
      '1:Second',
      '1:paragraph',
      '1:here.-Ed',
      '2:Third',
      '2:here+Ed',
      '2:one.',
      '3:A+Ed',
      '3:whole+Ed',
      '3:new+Ed',
      '3:paragraph.+Ed',
    ]);
    expect(hand.comments).toEqual([
      {
        id: '5',
        ...ed,
        note: 'Across two paragraphs.',
        start: 4,
        end: 10,
      },
    ]);
    expect(hand.blocks).toEqual([
      { breakDeleted: ed },
      {},
      {},
      { breakInserted: ed },
    ]);
  });

  it('refuses what is not a pandoc document', () => {
    expect(() => readReviewedDocument([])).toThrow(NotADocument);
    expect(() => readReviewedDocument({ meta: {} })).toThrow(NotADocument);
    expect(() => parseReviewedDocument('{')).toThrow(NotADocument);
  });
});

describe('reading the AST defensively', () => {
  const doc = (...blocks: unknown[]) =>
    words(readReviewedDocument({ 'pandoc-api-version': [1, 20], blocks }));
  const str = (c: string) => ({ t: 'Str', c });
  const space = { t: 'Space' };

  it('walks block quotes, lists, divs and definition lists in order', () => {
    expect(
      doc(
        { t: 'BlockQuote', c: [{ t: 'Para', c: [str('a')] }] },
        {
          t: 'OrderedList',
          c: [
            [1, { t: 'Decimal' }, { t: 'Period' }],
            [[{ t: 'Plain', c: [str('b')] }]],
          ],
        },
        { t: 'Div', c: [['', [], []], [{ t: 'Para', c: [str('c')] }]] },
        {
          t: 'DefinitionList',
          c: [[[str('term')], [[{ t: 'Plain', c: [str('def')] }]]]],
        },
        { t: 'LineBlock', c: [[str('one')], [str('two')]] },
        { t: 'CodeBlock', c: [['', [], []], 'code'] },
        { t: 'RawBlock', c: ['html', '<p>x</p>'] },
        { t: 'HorizontalRule' },
      ),
    ).toEqual(['0:a', '1:b', '2:c', '3:term', '4:def', '5:one', '5:two']);
  });

  it('keeps code blocks apart from the words, with where they are', () => {
    const read = readReviewedDocument({
      blocks: [
        { t: 'Para', c: [str('Before'), space, str('it.')] },
        { t: 'CodeBlock', c: [['', ['js'], []], 'let x = 1;  \r\nlet y;\n\n'] },
        { t: 'Para', c: [str('After.')] },
        { t: 'CodeBlock', c: [['', [], []], 'last'] },
        { t: 'CodeBlock', c: 'not a code block' },
      ],
    });
    expect(read.code).toEqual([
      { text: 'let x = 1;\nlet y;', at: 2 },
      { text: 'last', at: 3 },
    ]);
  });

  it('finds the text of tables and figures of any shape', () => {
    // A table as pandoc before 2.10 wrote it, and a block it does not know.
    expect(
      doc(
        {
          t: 'Table',
          c: [
            [str('cap')],
            [{ t: 'AlignDefault' }],
            [0],
            [[{ t: 'Plain', c: [str('h')] }]],
            [[[{ t: 'Plain', c: [str('x')] }]]],
          ],
        },
        {
          t: 'Figure',
          c: [['', [], []], [null, [{ t: 'Plain', c: [str('caption')] }]], []],
        },
        { t: 'FutureBlock', c: { inner: [{ t: 'Para', c: [str('later')] }] } },
      ),
    ).toEqual(['0:cap', '1:h', '2:x', '3:caption', '4:later']);
  });

  it('reads inlines as plain text, code marked, images and raw HTML left out', () => {
    expect(
      doc({
        t: 'Para',
        c: [
          { t: 'Quoted', c: [{ t: 'SingleQuote' }, [str('hi')]] },
          space,
          { t: 'Quoted', c: [{ t: 'DoubleQuote' }, [str('there')]] },
          space,
          { t: 'Cite', c: [[], [str('[@doe]')]] },
          space,
          { t: 'Math', c: [{ t: 'InlineMath' }, 'x^2'] },
          { t: 'RawInline', c: ['html', '<br>'] },
          { t: 'Image', c: [['', [], []], [str('alt')], ['a.png', '']] },
          space,
          { t: 'SmallCaps', c: [str('caps')] },
          { t: 'LineBreak' },
          { t: 'Code', c: [['', [], []], 'a b'] },
          { t: 'Span', c: [['', ['smallcaps'], []], [str('span')]] },
          space,
          { t: 'NewInline', c: [[str('new')]] },
          'junk',
        ],
      }),
    ).toEqual([
      '0:‘hi’',
      '0:“there”',
      '0:[@doe]',
      '0:x^2',
      '0:caps',
      '0:a`',
      '0:bspan',
      '0:new',
    ]);
  });

  it('keeps a comment that is never closed at its start, and drops an end without a start', () => {
    const document = readReviewedDocument({
      blocks: [
        {
          t: 'Para',
          c: [
            str('a'),
            space,
            {
              t: 'Span',
              c: [
                [
                  '',
                  ['comment-start'],
                  [
                    ['id', '7'],
                    ['author', 'Ed'],
                  ],
                ],
                [str('note')],
              ],
            },
            str('b'),
            { t: 'Span', c: [['', ['comment-end'], [['id', '9']]], []] },
          ],
        },
      ],
    });
    expect(document.comments).toEqual([
      { id: '7', author: 'Ed', note: 'note', start: 1, end: 1 },
    ]);
  });

  it('takes a comment id from the span itself when it has no attribute', () => {
    const document = readReviewedDocument({
      blocks: [
        {
          t: 'Para',
          c: [
            {
              t: 'Span',
              c: [
                ['c1', ['comment-start'], []],
                [{ t: 'Emph', c: [str('note')] }],
              ],
            },
            str('word'),
            { t: 'Span', c: [['c1', ['comment-end'], []], []] },
          ],
        },
      ],
    });
    expect(document.comments).toEqual([
      { id: 'c1', note: 'note', start: 0, end: 1 },
    ]);
  });

  it('marks a word inserted and deleted again as deleted', () => {
    expect(
      doc({
        t: 'Para',
        c: [
          {
            t: 'Span',
            c: [
              ['', ['insertion'], [['author', 'Ed']]],
              [
                {
                  t: 'Span',
                  c: [['', ['deletion'], [['author', 'Anna']]], [str('gone')]],
                },
              ],
            ],
          },
        ],
      }),
    ).toEqual(['0:gone-Anna']);
  });
});
