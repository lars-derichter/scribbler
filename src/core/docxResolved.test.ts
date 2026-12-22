import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { ReviewedDocument } from './docxReview';
import {
  resolvedCommentIds,
  resolvedComments,
  withoutResolved,
  zipTexts,
} from './docxResolved';

/** A zip archive of `files`, deflated or stored, without checksums. */
function zip(files: Record<string, string>, deflate = true): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = Buffer.from(name, 'utf8');
    const raw = Buffer.from(text, 'utf8');
    const data = deflate ? deflateRawSync(raw) : raw;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(deflate ? 8 : 0, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    centrals.push(central, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, directory, end]));
}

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
