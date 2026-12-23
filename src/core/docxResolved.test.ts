import { describe, expect, it } from 'vitest';
import type { ReviewedDocument } from './docxReview';
import {
  resolvedCommentIds,
  resolvedComments,
  withoutResolved,
  zipTexts,
} from './docxResolved';
import { zip } from './__fixtures__/zip';

const W = 'xmlns:w="w" xmlns:w14="w14"';
/** comments.xml with comments `[id, paraIds of its paragraphs]`. */
const commentsXml = (comments: [string, string[]][]) =>
  `<?xml version="1.0"?><w:comments ${W}>${comments
    .map(
      ([id, paras]) =>
        `<w:comment w:id="${id}" w:author="Ed">${paras
          .map(
            (para) =>
              `<w:p w14:paraId="${para}"><w:pPr><w:pStyle w:val="CommentText"/></w:pPr><w:r><w:t>Note</w:t></w:r></w:p>`,
          )
          .join('')}</w:comment>`,
    )
    .join('')}</w:comments>`;
const extendedXml = (entries: string[]) =>
  `<?xml version="1.0"?><w15:commentsEx xmlns:w15="w15">${entries.join('')}</w15:commentsEx>`;

describe('zipTexts', () => {
  it('reads deflated and stored entries, and skips the rest', () => {
    for (const deflate of [true, false]) {
      const bytes = zip({ 'a.xml': '<a/>', 'word/b.xml': 'é b' }, deflate);
      expect(zipTexts(bytes, ['word/b.xml', 'missing.xml'])).toEqual(
        new Map([['word/b.xml', 'é b']]),
      );
    }
  });

  it('gives nothing for bytes that are no zip archive', () => {
    expect(zipTexts(new TextEncoder().encode('not a zip'), ['a']).size).toBe(0);
    const broken = zip({ 'a.xml': '<a/>' }).slice(0, -5);
    expect(zipTexts(broken, ['a.xml']).size).toBe(0);
  });
});

describe('resolvedCommentIds', () => {
  it('finds a comment by the paraId of its last paragraph', () => {
    const comments = commentsXml([
      ['0', ['P1']],
      ['1', ['P2', 'P3']],
      ['2', ['P4']],
    ]);
    const extended = extendedXml([
      '<w15:commentEx w15:paraId="P1" w15:done="1"/>',
      // The first paragraph's flag says nothing: the last one counts.
      '<w15:commentEx w15:paraId="P2" w15:done="1"/>',
      '<w15:commentEx w15:paraId="P3" w15:done="0"/>',
      '<w15:commentEx w15:done="0" w15:paraId="P4"/>',
    ]);
    expect(resolvedCommentIds(comments, extended)).toEqual(new Set(['0']));
  });

  it('counts replies to a resolved comment as resolved', () => {
    const comments = commentsXml([
      ['0', ['P1']],
      ['1', ['P2']],
      ['2', ['P3']],
    ]);
    const extended = extendedXml([
      "<w15:commentEx w15:paraId='P1' w15:done='1'/>",
      '<w15:commentEx w15:paraId="P2" w15:paraIdParent="P1" w15:done="0"/>',
      // A loop of parents ends.
      '<w15:commentEx w15:paraId="P3" w15:paraIdParent="P3" w15:done="0"/>',
    ]);
    expect(resolvedCommentIds(comments, extended)).toEqual(new Set(['0', '1']));
  });

  it('finds none without paraIds', () => {
    expect(
      resolvedCommentIds(
        '<w:comments><w:comment w:id="0"><w:p><w:r><w:t>x</w:t></w:r></w:p></w:comment></w:comments>',
        extendedXml(['<w15:commentEx w15:paraId="P1" w15:done="1"/>']),
      ).size,
    ).toBe(0);
  });
});

describe('resolvedComments', () => {
  it('reads both parts of a .docx', () => {
    const docx = zip({
      'word/document.xml': '<w:document/>',
      'word/comments.xml': commentsXml([
        ['7', ['0A1B2C3D']],
        ['9', ['0A1B2C3E']],
      ]),
      'word/commentsExtended.xml': extendedXml([
        '<w15:commentEx w15:paraId="0A1B2C3D" w15:done="1"/>',
        '<w15:commentEx w15:paraId="0A1B2C3E" w15:done="0"/>',
      ]),
    });
    expect(resolvedComments(docx)).toEqual(new Set(['7']));
  });

  it('finds none in a .docx without commentsExtended.xml', () => {
    const docx = zip({ 'word/comments.xml': commentsXml([['7', ['P1']]]) });
    expect(resolvedComments(docx).size).toBe(0);
  });
});

describe('withoutResolved', () => {
  it('drops the resolved comments and counts them', () => {
    const document: ReviewedDocument = {
      words: [],
      blocks: [],
      comments: [
        { id: '7', note: 'Done', start: 0, end: 0 },
        { id: '9', note: 'Open', start: 0, end: 0 },
      ],
    };
    const result = withoutResolved(document, new Set(['7', '12']));
    expect(result.resolved).toBe(1);
    expect(result.document.comments.map((comment) => comment.id)).toEqual([
      '9',
    ]);
  });
});
