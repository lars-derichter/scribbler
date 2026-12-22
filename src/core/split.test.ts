import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  bodyLine,
  copiedMeta,
  headingLevels,
  headingTitle,
  lineStartOffset,
  splitAt,
  splitByHeadings,
  splitLevels,
  splitScribbleText,
  splitTextByHeadings,
  suggestTitle,
  withoutOpeningHeading,
} from './split';

function fixture(name: string): string {
  return readFileSync(join(__dirname, '__fixtures__/split', name), 'utf8');
}

const crlf = (text: string) => text.replace(/\n/g, '\r\n');
/** The body of book.md: from its title heading on. */
const body = (text: string) => text.slice(text.indexOf('# The Book'));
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

  it('splits at the line start when only indentation precedes the offset', () => {
    const text = '# T\n\npara\n\n    code line\n    more\n';
    const result = ok(splitAt(text, text.indexOf('  code'), heading));
    expect(result.original).toBe('# T\n\npara\n');
    expect(result.moved).toBe('    code line\n    more\n');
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
    expect(headingTitle('## The {~~Storm~>Gale~~}\n\nText.\n')?.title).toBe(
      'The Storm',
    );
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

  it('skips code blocks, tables, thematic breaks and comments', () => {
    expect(suggestTitle('```js\nconst x = 1;\n```\nAfter the code.\n')).toBe(
      'After the code',
    );
    expect(suggestTitle('~~~~\n```\nnot this\n~~~~\nProse.\n')).toBe('Prose');
    expect(suggestTitle('| a | b |\n|---|---|\n| 1 | 2 |\n\nBelow.\n')).toBe(
      'Below',
    );
    expect(suggestTitle('Name | Age\n--- | ---\nAnn | 3\n\nText.\n')).toBe(
      'Text',
    );
    expect(suggestTitle('* * *\n\n___\nAfter the break.\n')).toBe(
      'After the break',
    );
    expect(suggestTitle('<!-- a\nlong note\n-->\nThe rest.\n')).toBe(
      'The rest',
    );
    expect(suggestTitle('<!-- never closed\nhidden\n')).toBe('');
    // A pipe in prose is not a table.
    expect(suggestTitle('Either this | or that.\n')).toBe(
      'Either this | or that',
    );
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

  it('never opens a text without front matter with a --- line', () => {
    expect(
      splitScribbleText({
        titleMode: 'heading',
        title: undefined,
        body: '---\n\nAfter the break.\n',
        meta: {},
        eol: '\n',
      }),
    ).toBe('\n---\n\nAfter the break.\n');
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

describe('splitByHeadings', () => {
  it('splits at headings of a level, ignoring code blocks (golden)', () => {
    const rest = body(fixture('book.md')).replace('# The Book\n', '');
    const { intro, parts } = splitByHeadings(rest, 2);
    expect(intro).toBe('\nIntro paragraph.\n\n');
    expect(parts).toEqual([
      {
        title: 'Chapter One',
        heading: 'Chapter One',
        body: fixture('book.chapter-one.md'),
      },
      { title: 'Chapter Two', heading: 'Chapter Two', body: 'Second.\n' },
      { title: 'Chapter Three', heading: 'Chapter Three', body: '' },
    ]);
  });

  it('returns the whole body when no heading has the level', () => {
    expect(splitByHeadings('Text.\n\n## Two\n', 3)).toEqual({
      intro: 'Text.\n\n## Two\n',
      parts: [],
    });
  });

  it('has an empty intro when the body opens with a heading', () => {
    const { intro, parts } = splitByHeadings('# One\nA\n# Two\nB', 1);
    expect(intro).toBe('');
    expect(parts).toEqual([
      { title: 'One', heading: 'One', body: 'A\n' },
      { title: 'Two', heading: 'Two', body: 'B\n' },
    ]);
  });

  it('titles a part without the attribute block its heading keeps', () => {
    expect(splitByHeadings('## Appendix {-}\nText\n', 2).parts).toEqual([
      { title: 'Appendix', heading: 'Appendix {-}', body: 'Text\n' },
    ]);
  });

  it('names a part without heading text Untitled', () => {
    expect(splitByHeadings('##\nText\n', 2).parts).toEqual([
      { title: 'Untitled', heading: 'Untitled', body: 'Text\n' },
    ]);
  });
});

describe('headingLevels and splitLevels', () => {
  it('counts the top-level headings per level', () => {
    expect(headingLevels(body(fixture('book.md')))).toEqual([
      { level: 1, count: 1 },
      { level: 2, count: 3 },
      { level: 3, count: 1 },
      { level: 4, count: 1 },
    ]);
  });

  it('leaves out the title heading in heading mode', () => {
    expect(splitLevels(fixture('book.md'), 'heading')).toEqual([
      { level: 2, count: 3 },
      { level: 3, count: 1 },
      { level: 4, count: 1 },
    ]);
    expect(
      splitLevels('---\ntitle: T\n---\n# A\n# B\n', 'frontmatter'),
    ).toEqual([{ level: 1, count: 2 }]);
    expect(splitLevels('---\nopen\n# A\n', 'heading')).toEqual([]);
  });
});

describe('splitTextByHeadings', () => {
  it('keeps the front matter, title and intro in the original (golden)', () => {
    const result = splitTextByHeadings(fixture('book.md'), 2, 'heading');
    expect(result).toEqual({
      ok: true,
      original: fixture('book.original.md'),
      parts: [
        {
          title: 'Chapter One',
          heading: 'Chapter One',
          body: fixture('book.chapter-one.md'),
        },
        { title: 'Chapter Two', heading: 'Chapter Two', body: 'Second.\n' },
        { title: 'Chapter Three', heading: 'Chapter Three', body: '' },
      ],
    });
  });

  it('keeps CRLF line endings', () => {
    const result = splitTextByHeadings(crlf(fixture('book.md')), 2, 'heading');
    expect(result.ok && result.original).toBe(
      crlf(fixture('book.original.md')),
    );
    expect(result.ok && result.parts[0]?.body).toBe(
      crlf(fixture('book.chapter-one.md')),
    );
  });

  it('keeps CR line endings', () => {
    expect(
      splitTextByHeadings('# T\r\rIntro\r\r## A\rx\r## B\ry', 2, 'heading'),
    ).toEqual({
      ok: true,
      original: '# T\r\rIntro\r',
      parts: [
        { title: 'A', heading: 'A', body: 'x\r' },
        { title: 'B', heading: 'B', body: 'y\r' },
      ],
    });
  });

  it('leaves an original with only its title when the intro is empty', () => {
    expect(splitTextByHeadings('# T\n\n## A\nx\n', 2, 'heading')).toEqual({
      ok: true,
      original: '# T\n',
      parts: [{ title: 'A', heading: 'A', body: 'x\n' }],
    });
    expect(
      splitTextByHeadings('---\ntitle: T\n---\n# A\nx\n', 1, 'frontmatter'),
    ).toEqual({
      ok: true,
      original: '---\ntitle: T\n---\n',
      parts: [{ title: 'A', heading: 'A', body: 'x\n' }],
    });
  });

  it('refuses without headings of the level or with unclosed front matter', () => {
    expect(splitTextByHeadings('# T\n\nText.\n', 2, 'heading')).toMatchObject({
      ok: false,
      message: expect.stringMatching(/no level 2 headings/) as unknown,
    });
    expect(splitTextByHeadings('---\nx: 1\n# A\n', 1, 'heading')).toMatchObject(
      { ok: false, message: expect.stringMatching(/closing ---/) as unknown },
    );
    // The title heading itself is never a part.
    expect(splitTextByHeadings('# T\n\nText.\n', 1, 'heading').ok).toBe(false);
  });
});
