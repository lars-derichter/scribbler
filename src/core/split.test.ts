import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  bodyLine,
  copiedMeta,
  headingTitle,
  lineStartOffset,
  splitAt,
  splitScribbleText,
  suggestTitle,
  withoutOpeningHeading,
} from './split';

function fixture(name: string): string {
  return readFileSync(join(__dirname, '__fixtures__/split', name), 'utf8');
}

const crlf = (text: string) => text.replace(/\n/g, '\r\n');
const heading = { titleMode: 'heading' } as const;
const frontmatter = { titleMode: 'frontmatter' } as const;

function ok(result: ReturnType<typeof splitAt>) {
  if (!result.ok) {
    throw new Error(`refused: ${result.message}`);
  }
  return result;
}

describe('splitAt', () => {
  it('splits a chapter before a heading (golden)', () => {
    const text = fixture('chapter.md');
    const result = ok(splitAt(text, text.indexOf('## Scene Two'), heading));
    expect(result.original).toBe(fixture('chapter.original.md'));
    expect(result.moved).toBe(fixture('chapter.moved.md'));
  });

  it('keeps CRLF line endings', () => {
    const text = crlf(fixture('chapter.md'));
    const result = ok(splitAt(text, text.indexOf('## Scene Two'), heading));
    expect(result.original).toBe(crlf(fixture('chapter.original.md')));
    expect(result.moved).toBe(crlf(fixture('chapter.moved.md')));
  });

  it('splits in the middle of a line, dropping the spaces at the cut', () => {
    const text = '# Title\n\nOne two three four.\n';
    const result = ok(splitAt(text, text.indexOf(' three'), heading));
    expect(result.original).toBe('# Title\n\nOne two\n');
    expect(result.moved).toBe('three four.\n');
  });

  it('splits right after the title: the whole body moves', () => {
    const text = '# Title\n\nAll of it.\n\nMore.';
    const result = ok(splitAt(text, '# Title'.length, heading));
    expect(result.original).toBe('# Title\n');
    expect(result.moved).toBe('All of it.\n\nMore.\n');
  });

  it('splits at the start of the body when there is no title heading', () => {
    const text = '---\nstatus: draft\n---\nJust text.\n';
    const result = ok(splitAt(text, text.indexOf('Just'), heading));
    expect(result.original).toBe('---\nstatus: draft\n---\n');
    expect(result.moved).toBe('Just text.\n');
  });

  it('splits a file without front matter or title at offset 0', () => {
    const result = ok(splitAt('Text.\n', 0, heading));
    expect(result.original).toBe('');
    expect(result.moved).toBe('Text.\n');
  });

  it('keeps the indentation of a line split at its start', () => {
    const text = '# T\n\nIntro.\n\n    code\n';
    const result = ok(splitAt(text, text.indexOf('    code'), heading));
    expect(result.moved).toBe('    code\n');
  });

  it('refuses at the end of the body', () => {
    const text = '# Title\n\nText.\n\n  \n';
    const result = splitAt(text, text.indexOf('Text.') + 5, heading);
    expect(result).toMatchObject({ ok: false, reason: 'empty' });
    expect(splitAt(text, text.length, heading)).toMatchObject({
      ok: false,
      reason: 'empty',
    });
  });

  it('refuses inside the front matter', () => {
    const text = fixture('chapter.md');
    expect(splitAt(text, text.indexOf('label'), heading)).toMatchObject({
      ok: false,
      reason: 'frontmatter',
    });
    expect(splitAt(text, 0, frontmatter)).toMatchObject({
      ok: false,
      reason: 'frontmatter',
    });
  });

  it('refuses when the front matter has no closing fence', () => {
    const result = splitAt('---\nstatus: draft\n\nText\n', 20, heading);
    expect(result).toMatchObject({ ok: false, reason: 'frontmatter' });
    expect(result.ok ? '' : result.message).toMatch(/closing ---/);
  });

  it('refuses inside or before the title heading in heading mode', () => {
    const text = '\n# The Storm\n\nText.\n';
    for (const offset of [0, 1, text.indexOf('Storm')]) {
      expect(splitAt(text, offset, heading)).toMatchObject({
        ok: false,
        reason: 'title',
      });
    }
    const setext = 'The Storm\n=========\n\nText.\n';
    expect(splitAt(setext, setext.indexOf('===='), heading)).toMatchObject({
      ok: false,
      reason: 'title',
    });
    expect(ok(splitAt(setext, setext.indexOf('Text'), heading)).original).toBe(
      'The Storm\n=========\n',
    );
  });

  it('allows splitting a heading line in frontmatter mode', () => {
    const text = '---\ntitle: Storm\n---\n# Part\n\nText.\n';
    const result = ok(splitAt(text, text.indexOf('# Part'), frontmatter));
    expect(result.original).toBe('---\ntitle: Storm\n---\n');
    expect(result.moved).toBe('# Part\n\nText.\n');
  });

  it('clamps offsets outside the text', () => {
    expect(ok(splitAt('Text.\n', -5, heading)).moved).toBe('Text.\n');
  });
});

describe('lineStartOffset', () => {
  it('finds the start of the line', () => {
    const text = 'one\ntwo three\r\nfour';
    expect(lineStartOffset(text, text.indexOf('three'))).toBe(4);
    expect(lineStartOffset(text, text.indexOf('four'))).toBe(
      text.indexOf('four'),
    );
    expect(lineStartOffset(text, 2)).toBe(0);
  });
});

describe('headingTitle', () => {
  it('takes the opening heading at level 1 and shifts the rest', () => {
    expect(headingTitle(fixture('chapter.moved.md'))).toEqual({
      title: 'Scene Two',
      level: 2,
      body: fixture('chapter.new.md').split('---\n\n')[1],
    });
  });

  it('is undefined when the text opens with something else', () => {
    expect(headingTitle('Text.\n\n# Later\n')).toBeUndefined();
  });

  it('handles a setext heading', () => {
    expect(headingTitle('Scene\n-----\n\nText.\n')?.body).toBe(
      '# Scene\n\nText.\n',
    );
  });
});

describe('suggestTitle', () => {
  it('takes the first words of the first line with text', () => {
    expect(
      suggestTitle('\n> *The* wind [howled](x) all night and all day.\n'),
    ).toBe('The wind howled all night and');
    expect(suggestTitle('Short one.\n')).toBe('Short one');
    expect(suggestTitle('- item: here\n', 2)).toBe('item: here');
    expect(suggestTitle('  \n<!-- note -->\n')).toBe('');
  });
});

describe('splitScribbleText', () => {
  it('writes the copied metadata and a title heading (golden)', () => {
    const moved = headingTitle(fixture('chapter.moved.md'));
    expect(
      splitScribbleText({
        titleMode: 'heading',
        title: undefined,
        body: moved?.body ?? '',
        meta: copiedMeta(fixture('chapter.md')),
        eol: '\n',
      }),
    ).toBe(fixture('chapter.new.md'));
  });

  it('adds a title heading in heading mode', () => {
    expect(
      splitScribbleText({
        titleMode: 'heading',
        title: '  The   Calm ',
        body: 'Text.\n',
        meta: {},
        eol: '\n',
      }),
    ).toBe('# The Calm\n\nText.\n');
    expect(
      splitScribbleText({
        titleMode: 'heading',
        title: '',
        body: '',
        meta: {},
        eol: '\r\n',
      }),
    ).toBe('# Untitled\r\n');
  });

  it('puts the title in the front matter in frontmatter mode', () => {
    expect(
      splitScribbleText({
        titleMode: 'frontmatter',
        title: 'The Calm',
        body: '---\n\nA scene break first.\n',
        meta: { include: false },
        eol: '\n',
      }),
    ).toBe(
      '---\ntitle: The Calm\ninclude: false\n---\n\n---\n\nA scene break first.\n',
    );
    expect(
      splitScribbleText({
        titleMode: 'frontmatter',
        title: undefined,
        body: '',
        meta: {},
        eol: '\r\n',
      }),
    ).toBe('---\r\ntitle: Untitled\r\n---\r\n\r\n');
  });
});

describe('withoutOpeningHeading', () => {
  it('removes the opening heading and the blank lines after it', () => {
    expect(withoutOpeningHeading('# Scene\n\n\nText.\n')).toBe('Text.\n');
    expect(withoutOpeningHeading('# Scene\n')).toBe('');
  });
});

describe('copiedMeta', () => {
  it('copies only status, label and include', () => {
    expect(copiedMeta(fixture('chapter.md'))).toEqual({
      status: 'draft',
      label: 'anna',
    });
    expect(copiedMeta('---\ninclude: false\n---\n')).toEqual({
      include: false,
    });
    expect(copiedMeta('No front matter.\n')).toEqual({});
  });
});

describe('bodyLine', () => {
  it('skips front matter, the title heading and blank lines', () => {
    expect(bodyLine(fixture('chapter.new.md'), 'heading')).toBe(7);
    expect(bodyLine('---\ntitle: T\n---\n\nText\n', 'frontmatter')).toBe(4);
    expect(bodyLine('# Only a title\n', 'heading')).toBe(1);
    expect(bodyLine('', 'heading')).toBe(0);
  });
});
