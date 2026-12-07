import { describe, expect, it } from 'vitest';
import {
  bodyOf,
  FrontMatterError,
  frontMatterKeyLines,
  readScribbleMeta,
  replaceBody,
  setFrontMatter,
  splitFrontMatter,
} from './frontmatter';

const ALIAS_BOMB = [
  'a: &a [x, x, x, x, x, x, x, x, x, x]',
  'b: &b [*a, *a, *a, *a, *a, *a, *a, *a, *a, *a]',
  'c: &c [*b, *b, *b, *b, *b, *b, *b, *b, *b, *b]',
  'd: &d [*c, *c, *c, *c, *c, *c, *c, *c, *c, *c]',
  'e: [*d, *d, *d, *d, *d, *d, *d, *d, *d, *d]',
].join('\n');

describe('splitFrontMatter', () => {
  it('returns the whole text as body without front matter', () => {
    expect(splitFrontMatter('# Title\n\nText.\n')).toEqual({
      data: {},
      body: '# Title\n\nText.\n',
      raw: null,
      bodyOffsetLines: 0,
    });
  });

  it('splits a leading block', () => {
    expect(
      splitFrontMatter('---\ntitle: The Storm\nstatus: draft\n---\n# Body\n'),
    ).toEqual({
      data: { title: 'The Storm', status: 'draft' },
      body: '# Body\n',
      raw: 'title: The Storm\nstatus: draft\n',
      bodyOffsetLines: 4,
    });
  });

  it('accepts ... as the closing fence and trailing spaces on fences', () => {
    const result = splitFrontMatter('--- \na: 1\n...  \nBody');
    expect(result.data).toEqual({ a: 1 });
    expect(result.body).toBe('Body');
  });

  it('handles an empty block', () => {
    expect(splitFrontMatter('---\n---\nBody')).toEqual({
      data: {},
      body: 'Body',
      raw: '',
      bodyOffsetLines: 2,
    });
  });

  it('handles a block with only comments', () => {
    const result = splitFrontMatter('---\n# nothing yet\n---\nBody');
    expect(result.data).toEqual({});
    expect(result.error).toBeUndefined();
  });

  it('handles a block at the end of the file', () => {
    expect(splitFrontMatter('---\na: 1\n---')).toEqual({
      data: { a: 1 },
      body: '',
      raw: 'a: 1\n',
      bodyOffsetLines: 3,
    });
  });

  it('reports an opening fence without a closing one', () => {
    const text = '---\na: 1\nno closing fence\n';
    expect(splitFrontMatter(text)).toEqual({
      data: {},
      body: text,
      raw: null,
      bodyOffsetLines: 0,
      error: 'The front matter has an opening --- line but no closing --- line',
      errorKind: 'unclosed',
    });
    expect(frontMatterKeyLines(text)).toEqual({});
  });

  it('handles CRLF and a byte order mark', () => {
    const result = splitFrontMatter('﻿---\r\na: 1\r\n---\r\nBody\r\n');
    expect(result.data).toEqual({ a: 1 });
    expect(result.body).toBe('Body\r\n');
    expect(result.bodyOffsetLines).toBe(3);
  });

  it.each([
    ['text', 'Intro\n---\na: 1\n---\n'],
    ['a lone fence', '---'],
    ['a fence with text', '--- a\nb: 1\n---\n'],
    ['four dashes', '----\na: 1\n----\n'],
  ])('ignores a block after %s', (_, text) => {
    expect(splitFrontMatter(text)).toEqual({
      data: {},
      body: text,
      raw: null,
      bodyOffsetLines: 0,
    });
  });

  it('reports malformed YAML without throwing', () => {
    const result = splitFrontMatter('---\ntitle: [unclosed\n---\nBody');
    expect(result.data).toEqual({});
    expect(result.body).toBe('Body');
    expect(result.error).toMatch(/^Invalid front matter: /);
    expect(result.errorKind).toBe('invalid');
  });

  it('reports an alias without an anchor without throwing', () => {
    const result = splitFrontMatter('---\ntitle: *Storm*\n---\nBody');
    expect(result.data).toEqual({});
    expect(result.body).toBe('Body');
    expect(result.errorKind).toBe('invalid');
    expect(result.error).toMatch(
      /^Invalid front matter: a value, '\*Storm\*', starts with \*/,
    );
    expect(result.error).toContain('Put quotes around a value');
  });

  it('reports an alias bomb without throwing', () => {
    const result = splitFrontMatter(`---\n${ALIAS_BOMB}\n---\nBody`);
    expect(result.data).toEqual({});
    expect(result.errorKind).toBe('invalid');
    expect(result.error).toMatch(/^Invalid front matter: it repeats YAML/);
  });

  it('reports a block that is not a map', () => {
    const result = splitFrontMatter('---\n- a\n- b\n---\nBody');
    expect(result.data).toEqual({});
    expect(result.error).toBe('Front matter must be a map of keys and values');
    expect(result.errorKind).toBe('notMap');
  });
});

describe('replaceBody', () => {
  it.each([
    ['---\na: 1\n---\nOld\n', 'New\n', '---\na: 1\n---\nNew\n'],
    ['---\na: 1\n---', 'New\n', '---\na: 1\n---\nNew\n'],
    ['---\na: 1\n---', '', '---\na: 1\n---'],
    ['---\r\na: 1\r\n---', 'New\r\n', '---\r\na: 1\r\n---\r\nNew\r\n'],
    ['---\na: 1\n...\nOld', 'New', '---\na: 1\n...\nNew'],
    ['\uFEFF---\na: 1\n---\nOld', 'New', '\uFEFF---\na: 1\n---\nNew'],
    ['\uFEFFOld\n', 'New\n', '\uFEFFNew\n'],
    ['Old\n', 'New\n', 'New\n'],
    // A body that would open with front matter stays text.
    ['Old\n', '---\na: 1\n---\n', '\n---\na: 1\n---\n'],
    ['Old\r\n', '---\r\na\r\n---\r\n', '\r\n---\r\na\r\n---\r\n'],
  ])('replaces the body of %j', (text, body, expected) => {
    expect(replaceBody(text, body)).toBe(expected);
  });

  it('reads the body after a byte order mark and front matter', () => {
    expect(bodyOf('\uFEFF---\na: 1\n---\nBody\n')).toBe('Body\n');
    expect(bodyOf('\uFEFFBody')).toBe('Body');
  });
});

describe('setFrontMatter', () => {
  it('writes LF fences into a CR-only text, so they still parse', () => {
    const text = setFrontMatter('# T\rBody\r', { status: 'draft' });
    expect(text).toBe('---\nstatus: draft\n---\n# T\rBody\r');
    expect(splitFrontMatter(text).data).toEqual({ status: 'draft' });
  });

  const doc = [
    '---',
    '# Scene metadata',
    'title: The Storm # working title',
    'status: draft',
    'tags: [sea, night]',
    '---',
    '# The Storm',
    '',
    'Text with trailing spaces  ',
    '',
  ].join('\n');

  it('changes a key and keeps comments, order and the body', () => {
    expect(setFrontMatter(doc, { status: 'final' })).toBe(
      doc.replace('status: draft', 'status: final'),
    );
  });

  it('keeps a comment on a changed scalar', () => {
    expect(setFrontMatter(doc, { title: 'Storm' })).toBe(
      doc.replace('title: The Storm #', 'title: Storm #'),
    );
  });

  it('adds new keys at the end', () => {
    expect(setFrontMatter(doc, { target: 1500 })).toBe(
      doc.replace('tags: [sea, night]\n', 'tags: [sea, night]\ntarget: 1500\n'),
    );
  });

  it('removes keys set to undefined', () => {
    expect(setFrontMatter(doc, { status: undefined })).toBe(
      doc.replace('status: draft\n', ''),
    );
  });

  it('returns the text unchanged when nothing changes', () => {
    const messy = '---\ntitle:    Spaced\n---\nBody';
    expect(setFrontMatter(messy, { title: 'Spaced', other: undefined })).toBe(
      messy,
    );
    expect(setFrontMatter(doc, { tags: ['sea', 'night'] })).toBe(doc);
  });

  it('removes the block when the last key goes', () => {
    expect(
      setFrontMatter('---\nstatus: draft\n---\n# Body\n', {
        status: undefined,
      }),
    ).toBe('# Body\n');
  });

  it('keeps a byte order mark when removing the block', () => {
    expect(setFrontMatter('﻿---\na: 1\n---\nBody', { a: undefined })).toBe(
      '﻿Body',
    );
  });

  it('creates a block only when there is something to write', () => {
    expect(setFrontMatter('# Body\n', { status: undefined })).toBe('# Body\n');
    expect(
      setFrontMatter('# Body\n', { status: 'draft', label: undefined }),
    ).toBe('---\nstatus: draft\n---\n# Body\n');
  });

  it('creates a block after a byte order mark', () => {
    expect(setFrontMatter('﻿Body', { a: 1 })).toBe('﻿---\na: 1\n---\nBody');
  });

  it('fills an empty block', () => {
    expect(setFrontMatter('---\n---\nBody', { include: false })).toBe(
      '---\ninclude: false\n---\nBody',
    );
  });

  it('keeps CRLF line endings and the body byte for byte', () => {
    const crlf = '---\r\ntitle: A\r\n---\r\nLine one  \r\nLine two\r\n';
    expect(setFrontMatter(crlf, { synopsis: 'Short' })).toBe(
      '---\r\ntitle: A\r\nsynopsis: Short\r\n---\r\nLine one  \r\nLine two\r\n',
    );
    expect(setFrontMatter('Body\r\n', { a: 1 })).toBe(
      '---\r\na: 1\r\n---\r\nBody\r\n',
    );
  });

  it('keeps the closing fence style and a block at the end of the file', () => {
    expect(setFrontMatter('---\na: 1\n...\nBody', { a: 2 })).toBe(
      '---\na: 2\n...\nBody',
    );
    expect(setFrontMatter('---\na: 1\n---', { a: 2 })).toBe('---\na: 2\n---');
  });

  it('keeps long lines, block scalars and number formats as written (QC repro)', () => {
    const long =
      'This is a very long abstract that goes on and on and on past the eighty column limit for sure yes';
    const text = [
      '---',
      `synopsis: ${long}`,
      'notes: >',
      '  folded text',
      '  more',
      'poem: |',
      '  line one',
      '    indented',
      'hex: 0x1F',
      'float: 1.10',
      'date: 2024-01-01',
      '---',
      'body',
      '',
    ].join('\n');
    expect(setFrontMatter(text, { status: 'draft' })).toBe(
      text.replace('date: 2024-01-01\n', 'date: 2024-01-01\nstatus: draft\n'),
    );
  });

  it('keeps a folded block in a CRLF file', () => {
    const text = '---\r\nnotes: >\r\n  a\r\n  b\r\n---\r\nbody\r\n';
    expect(setFrontMatter(text, { status: 'draft' })).toBe(
      '---\r\nnotes: >\r\n  a\r\n  b\r\nstatus: draft\r\n---\r\nbody\r\n',
    );
  });

  it('quotes values that would change type', () => {
    expect(setFrontMatter('Body', { status: 'true', title: '1984' })).toBe(
      '---\nstatus: "true"\ntitle: "1984"\n---\nBody',
    );
  });

  // QC regression cases for the M4 review.
  const unclosed = '---\ntitle: The Letter\nstatus: draft\n\n# The Letter\n';

  it('refuses an opening fence without a closing one', () => {
    expect(() => setFrontMatter(unclosed, { status: 'final' })).toThrow(
      'Cannot update front matter: The front matter has an opening --- line but no closing --- line',
    );
    try {
      setFrontMatter(unclosed, { status: 'final' });
    } catch (error) {
      expect(error).toBeInstanceOf(FrontMatterError);
      expect((error as FrontMatterError).reason).toBe('unclosed');
    }
  });

  it('refuses prose between two rules and duplicate keys', () => {
    const rules = '---\n\nSome prose after a rule.\n\n---\n\nMore prose.\n';
    expect(() => setFrontMatter(rules, { status: 'final' })).toThrow(
      FrontMatterError,
    );
    const duplicate = '---\nstatus: draft\nstatus: final\n---\nbody\n';
    expect(() => setFrontMatter(duplicate, { status: 'final' })).toThrow(
      /^Cannot update front matter: Map keys must be unique/,
    );
  });

  it('keeps comments, anchors and values that look like other types', () => {
    const changes = { status: 'final', synopsis: 'Line one\nline two' };
    expect(
      setFrontMatter('---\n# my note\nstatus: draft # inline\n---\nbody\n', {
        status: 'final',
      }),
    ).toBe('---\n# my note\nstatus: final # inline\n---\nbody\n');
    expect(setFrontMatter('---\na: &x 1\nb: *x\n---\nbody\n', changes)).toBe(
      '---\na: &x 1\nb: *x\nstatus: final\nsynopsis: |-\n  Line one\n  line two\n---\nbody\n',
    );
    expect(
      setFrontMatter(
        '---\ndate: 2024-01-01\ntitle: "Yes"\nflag: no\n---\nbody\n',
        { status: 'final' },
      ),
    ).toBe(
      '---\ndate: 2024-01-01\ntitle: "Yes"\nflag: no\nstatus: final\n---\nbody\n',
    );
    expect(setFrontMatter('---\n---\nbody\n', { status: 'final' })).toBe(
      '---\nstatus: final\n---\nbody\n',
    );
  });

  it('throws on malformed front matter instead of overwriting it', () => {
    expect(() => setFrontMatter('---\na: [x\n---\nBody', { a: 1 })).toThrow(
      /^Cannot update front matter: /,
    );
    expect(() => setFrontMatter('---\n- a\n---\nBody', { a: 1 })).toThrow(
      'Cannot update front matter: it is not a map of keys and values',
    );
  });

  it('throws a FrontMatterError for YAML that cannot be converted', () => {
    for (const raw of ['title: *Storm*', ALIAS_BOMB]) {
      let caught: unknown;
      try {
        setFrontMatter(`---\n${raw}\n---\nBody`, { status: 'final' });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(FrontMatterError);
      expect((caught as FrontMatterError).reason).toBe('invalid');
      expect((caught as Error).message).toMatch(
        /^Cannot update front matter: .*Put quotes around/,
      );
      expect((caught as FrontMatterError).detail).toMatch(/^(a value|it)/);
    }
  });
});

describe('readScribbleMeta', () => {
  it('reads every known key', () => {
    expect(
      readScribbleMeta({
        title: 'The Storm',
        synopsis: 'Anna reaches the harbour.',
        status: 'draft',
        label: 'anna',
        include: false,
        target: 1500,
        other: 'ignored',
      }),
    ).toEqual({
      title: 'The Storm',
      synopsis: 'Anna reaches the harbour.',
      status: 'draft',
      label: 'anna',
      include: false,
      target: 1500,
    });
  });

  it('accepts numbers as titles and synopses', () => {
    expect(readScribbleMeta({ title: 1984, synopsis: 42 })).toEqual({
      title: '1984',
      synopsis: '42',
    });
  });

  it('ignores wrong types and empty ids', () => {
    expect(
      readScribbleMeta({
        title: ['x'],
        synopsis: null,
        status: 3,
        label: ' ',
        include: 'yes',
        target: -5,
      }),
    ).toEqual({});
    expect(readScribbleMeta({ target: 2.5 })).toEqual({});
    expect(readScribbleMeta({ target: '1000' })).toEqual({});
    expect(readScribbleMeta({ title: Number.NaN })).toEqual({});
  });

  it('trims status and label ids', () => {
    expect(readScribbleMeta({ status: ' draft ', label: 'anna ' })).toEqual({
      status: 'draft',
      label: 'anna',
    });
  });
});

describe('frontMatterKeyLines', () => {
  it('gives the file line of each top-level key', () => {
    const text = '---\ntitle: A\n# note\nstatus: wip\nlabel: x\n---\n# A\n';
    expect(frontMatterKeyLines(text)).toEqual({
      title: 1,
      status: 3,
      label: 4,
    });
  });

  it('counts lines the same with a BOM and CRLF', () => {
    expect(
      frontMatterKeyLines('\uFEFF---\r\nstatus: wip\r\n---\r\nText\r\n'),
    ).toEqual({ status: 1 });
  });

  it('is empty without a valid block', () => {
    expect(frontMatterKeyLines('# A\n')).toEqual({});
    expect(frontMatterKeyLines('---\nstatus: [\n---\n')).toEqual({});
    expect(frontMatterKeyLines('---\n- a\n---\n')).toEqual({});
  });
});
