import { describe, expect, it } from 'vitest';
import {
  baselineOf,
  buildRecord,
  documentState,
  isRecordName,
  parseRecord,
  RECORD_VERSION,
  recordFileName,
  recordStem,
  recordsToRemove,
  recordTime,
  withoutReadBack,
  withReadBack,
} from './exportRecord';

const result = {
  markdown: '# Calm\n\nThe sea.\n',
  parts: [
    {
      id: 'k3f9',
      path: 'draft/calm.md',
      start: 0,
      end: 17,
      body: '# Calm\n\nThe sea.\n',
    },
  ],
  spans: [{ kind: 'insertion' as const, start: 9, end: 12, text: 'The' }],
};

describe('baselineOf', () => {
  it('keeps each word with its block and the change it is in', () => {
    expect(
      baselineOf({
        words: [
          { text: 'The', block: 0 },
          { text: 'very', block: 0, inserted: { author: 'Anna' } },
          { text: 'sea.', block: 1, deleted: {} },
        ],
        comments: [],
        blocks: [{}, {}],
      }),
    ).toEqual({
      words: [
        ['The', 0],
        ['very', 0, 'i'],
        ['sea.', 1, 'd'],
      ],
    });
  });

  it('keeps the code blocks too, when the document has them read', () => {
    expect(
      baselineOf({
        words: [{ text: 'After.', block: 0 }],
        comments: [],
        blocks: [{}],
        code: [{ text: 'let x;', at: 0 }],
      }),
    ).toEqual({ words: [['After.', 0]], code: [['let x;', 0]] });
  });
});

describe('buildRecord', () => {
  it('keeps what the export wrote and where each scribble went', () => {
    const record = buildRecord({
      time: new Date('2026-12-09T14:03:22.456Z'),
      preset: undefined,
      docx: 'exports/book.docx',
      critic: 'accept',
      result,
      titles: new Map([['k3f9', 'Calm']]),
    });
    expect(record).toEqual({
      version: RECORD_VERSION,
      time: '2026-12-09T14:03:22Z',
      preset: null,
      docx: 'exports/book.docx',
      critic: 'accept',
      markdown: result.markdown,
      scribbles: [
        {
          id: 'k3f9',
          path: 'draft/calm.md',
          title: 'Calm',
          body: '# Calm\n\nThe sea.\n',
          start: 0,
          end: 17,
        },
      ],
      marks: [],
    });
    const withBaseline = buildRecord({
      time: new Date(0),
      preset: 'Editor',
      docx: 'exports/book.docx',
      critic: 'accept',
      result,
      titles: new Map(),
      baseline: { problem: 'pandoc was not found' },
    });
    expect(withBaseline.baseline).toEqual({ problem: 'pandoc was not found' });
  });

  it('keeps the Word marks of a critic: word export', () => {
    const record = buildRecord({
      time: new Date(0),
      preset: 'Editor',
      docx: 'book.docx',
      critic: 'word',
      result,
      titles: new Map(),
    });
    expect(record.preset).toBe('Editor');
    expect(record.marks).toEqual(result.spans);
    expect(record.scribbles[0]?.title).toBe('draft/calm.md');
  });

  it('reads back what it wrote', () => {
    const record = buildRecord({
      time: new Date(0),
      preset: 'Editor',
      docx: 'book.docx',
      critic: 'word',
      result,
      titles: new Map(),
    });
    expect(parseRecord(JSON.stringify(record))).toEqual({ ok: true, record });
  });
});

describe('record names', () => {
  it('names a record by time and document', () => {
    expect(recordTime(new Date('2026-12-09T14:03:22.9Z'))).toBe(
      '2026-12-09T14:03:22Z',
    );
    expect(recordFileName('2026-12-09T14:03:22Z', 'exports/book.docx')).toBe(
      '2026-12-09T14-03-22Z-book.json',
    );
    expect(recordFileName('2026-12-09T14:03:22Z', 'book.DOCX', 2)).toBe(
      '2026-12-09T14-03-22Z-book-2.json',
    );
    expect(recordStem('out/Mijn boek (v2).docx')).toBe('Mijn-boek-v2');
    expect(recordStem('été.docx')).toBe('t');
    expect(recordStem('…….docx')).toBe('document');
  });

  it('tells a record from other files', () => {
    expect(isRecordName('2026-12-09T14-03-22Z-book.json')).toBe(true);
    expect(isRecordName('2026-12-09T14-03-22Z-book-2.json')).toBe(true);
    expect(isRecordName('notes.json')).toBe(false);
    expect(
      isRecordName('.2026-12-09T14-03-22Z-book.json.x.scribbler-tmp'),
    ).toBe(false);
  });
});

describe('parseRecord', () => {
  const good = {
    version: 1,
    time: 'T',
    preset: null,
    docx: 'a.docx',
    critic: 'keep',
    markdown: 'abc',
    scribbles: [
      { id: 'a', path: 'd/a.md', title: 'A', body: 'abc', start: 0, end: 3 },
    ],
  };

  it('reads a record without marks', () => {
    const parsed = parseRecord(JSON.stringify(good));
    expect(parsed.ok && parsed.record.marks).toEqual([]);
  });

  it("reads a record of version 1, without the document's own words", () => {
    const parsed = parseRecord(JSON.stringify(good));
    expect(parsed.ok && parsed.record.version).toBe(1);
    expect(parsed.ok && parsed.record.baseline).toBeUndefined();
  });

  it("reads the document's own words, or why there are none", () => {
    const words = [
      ['The', 0],
      ['very', 0, 'i'],
      ['sea.', 1, 'd'],
    ];
    const parsed = parseRecord(
      JSON.stringify({ ...good, version: 2, baseline: { words } }),
    );
    expect(parsed.ok && parsed.record.baseline).toEqual({ words });
    const code = [['let x;', 2]];
    const withCode = parseRecord(
      JSON.stringify({ ...good, version: 2, baseline: { words, code } }),
    );
    expect(withCode.ok && withCode.record.baseline).toEqual({ words, code });
    const problem = parseRecord(
      JSON.stringify({ ...good, version: 2, baseline: { problem: 'No.' } }),
    );
    expect(problem.ok && problem.record.baseline).toEqual({ problem: 'No.' });
    for (const baseline of [
      [],
      { words: [['The']] },
      { words: [['The', 0, 'x']] },
      { words: [[1, 0]] },
      { words: [['The', 0.5]] },
      { words, code: [['x']] },
      { words, code: [[0, 0]] },
      { words, code: {} },
      {},
    ]) {
      expect(
        parseRecord(JSON.stringify({ ...good, version: 2, baseline })).ok,
      ).toBe(false);
    }
  });

  it('keeps the documents read back against it', () => {
    const hash = 'ab'.repeat(32);
    const parsed = parseRecord(
      JSON.stringify({ ...good, readBack: [hash, 'not a hash', 3] }),
    );
    expect(parsed.ok && parsed.record.readBack).toEqual([hash]);
    if (!parsed.ok) {
      return;
    }
    const once = withReadBack(parsed.record, 'cd'.repeat(32));
    expect(once.readBack).toEqual([hash, 'cd'.repeat(32)]);
    expect(withReadBack(once, hash)).toBe(once);
    expect(withoutReadBack(once, hash).readBack).toEqual(['cd'.repeat(32)]);
    expect(withoutReadBack(parsed.record, 'ef'.repeat(32))).toBe(parsed.record);
    expect(
      withReadBack({ ...once, readBack: undefined }, hash).readBack,
    ).toEqual([hash]);
  });

  it('keeps the fingerprint of the document as written', () => {
    const written = 'ab'.repeat(32);
    const parsed = parseRecord(JSON.stringify({ ...good, written }));
    expect(parsed.ok && parsed.record.written).toBe(written);
    const bad = parseRecord(JSON.stringify({ ...good, written: 'x' }));
    expect(bad.ok && 'written' in bad.record).toBe(false);
  });

  it('refuses what is not a record', () => {
    expect(parseRecord('{')).toEqual({
      ok: false,
      reason: 'it is not valid JSON',
    });
    expect(parseRecord('[]')).toEqual({
      ok: false,
      reason: 'it is not a record of an export',
    });
    expect(
      parseRecord(JSON.stringify({ ...good, version: RECORD_VERSION + 1 })),
    ).toEqual({
      ok: false,
      reason: 'a newer version of Scribbler wrote it',
      newer: true,
    });
    for (const bad of [
      { ...good, version: 0 },
      { ...good, version: -1 },
      { ...good, version: 1.5 },
      { ...good, version: '1' },
      { ...good, version: undefined },
      { ...good, critic: 'maybe' },
      { ...good, preset: 3 },
      { ...good, markdown: 1 },
      { ...good, scribbles: [{ ...good.scribbles[0], end: 9 }] },
      { ...good, scribbles: [{ ...good.scribbles[0], start: 2, end: 1 }] },
      { ...good, scribbles: [{ ...good.scribbles[0], id: 1 }] },
      { ...good, marks: {} },
    ]) {
      expect(parseRecord(JSON.stringify(bad)).ok).toBe(false);
    }
  });

  it('drops marks it can not read', () => {
    const parsed = parseRecord(
      JSON.stringify({
        ...good,
        marks: [
          { kind: 'insertion', start: 0, end: 1, text: 'a' },
          { kind: 'move', start: 0, end: 1, text: 'a' },
          { kind: 'comment', start: 0, end: 9, text: 'a' },
          {
            kind: 'comment',
            start: 1,
            end: 1,
            text: '',
            note: 'n',
            author: 'E',
          },
        ],
      }),
    );
    expect(parsed.ok && parsed.record.marks.map((mark) => mark.kind)).toEqual([
      'insertion',
      'comment',
    ]);
  });
});

describe('documentState', () => {
  const [first, second, edited] = ['ab', 'cd', 'ef'].map((s) => s.repeat(32));
  const record = (more: { written?: string; readBack?: string[] }) => ({
    ...buildRecord({
      time: new Date(0),
      preset: undefined,
      docx: 'exports/book.docx',
      critic: 'keep',
      result,
      titles: new Map(),
      written: more.written,
    }),
    ...(more.readBack ? { readBack: more.readBack } : {}),
  });

  it('knows the document of any export, and one changed since', () => {
    const records = [record({ written: second }), record({ written: first })];
    expect(documentState(records, second ?? '')).toBe('asWritten');
    expect(documentState(records, first ?? '')).toBe('asWritten');
    expect(documentState(records, edited ?? '')).toBe('changed');
  });

  it('knows a changed document that was read back', () => {
    const records = [record({ written: first, readBack: [edited ?? ''] })];
    expect(documentState(records, edited ?? '')).toBe('readBack');
    expect(documentState(records, second ?? '')).toBe('changed');
  });

  it('says nothing when no record kept a fingerprint', () => {
    expect(documentState([], edited ?? '')).toBe('unknown');
    expect(documentState([record({})], edited ?? '')).toBe('unknown');
  });
});

describe('recordsToRemove', () => {
  it('keeps the newest records of one document', () => {
    const entries = Array.from({ length: 12 }, (_, i) => ({
      name: `n${String(i).padStart(2, '0')}`,
      docx: 'a.docx',
      time: `2026-12-${String(i + 1).padStart(2, '0')}T00:00:00Z`,
    }));
    entries.push({
      name: 'other',
      docx: 'b/a.docx',
      time: '2000-01-01T00:00:00Z',
    });
    expect(recordsToRemove(entries, 'a.docx')).toEqual(['n01', 'n00']);
    expect(recordsToRemove(entries, 'b/a.docx')).toEqual([]);
    expect(recordsToRemove(entries, 'a.docx', 11)).toEqual(['n00']);
  });

  it('orders records of the same second by name', () => {
    const time = '2026-12-01T00:00:00Z';
    expect(
      recordsToRemove(
        [
          { name: 'x-2.json', docx: 'a', time },
          { name: 'x-10.json', docx: 'a', time },
          { name: 'x.json', docx: 'a', time },
        ],
        'a',
        1,
      ),
    ).toEqual(['x-2.json', 'x.json']);
  });
});
