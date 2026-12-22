import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  blankBeforeHeadings,
  deriveTitle,
  escapeHeadingText,
  getHeadings,
  getTitleHeading,
  inlineText,
  removeScribbleMarkers,
  removeTitleHeading,
  setHeadingLevel,
  setTitle,
  shiftHeadings,
  titleFromFileName,
  titleText,
  withTitleHeading,
} from './markdown';

function fixture(name: string): string {
  return readFileSync(join(__dirname, '__fixtures__/markdown', name), 'utf8');
}

const crlf = (text: string) => text.replace(/\n/g, '\r\n');

describe('getHeadings', () => {
  it('finds top-level headings and ignores code, quotes and HTML', () => {
    expect(getHeadings(fixture('headings.md'))).toEqual([
      { level: 1, text: 'Opening', startLine: 0, endLine: 0, kind: 'atx' },
      {
        level: 1,
        text: 'Chapter One',
        startLine: 4,
        endLine: 5,
        kind: 'setext',
      },
      { level: 2, text: 'Scene', startLine: 18, endLine: 19, kind: 'setext' },
      { level: 3, text: 'Deep', startLine: 21, endLine: 21, kind: 'atx' },
      {
        level: 2,
        text: 'After a marker',
        startLine: 30,
        endLine: 30,
        kind: 'atx',
      },
      { level: 6, text: 'Six', startLine: 32, endLine: 32, kind: 'atx' },
      { level: 1, text: '', startLine: 34, endLine: 34, kind: 'atx' },
    ]);
  });

  it('reports the same lines for CRLF input', () => {
    expect(getHeadings(crlf(fixture('headings.md')))).toEqual(
      getHeadings(fixture('headings.md')),
    );
  });

  it('joins multi-line setext headings', () => {
    expect(getHeadings('Foo\n  bar  \n===\n')).toEqual([
      { level: 1, text: 'Foo bar', startLine: 0, endLine: 2, kind: 'setext' },
    ]);
  });

  it('keeps inline markdown and drops a closing sequence', () => {
    expect(getHeadings('## The *Storm* ##\n')[0]?.text).toBe('The *Storm*');
    expect(getHeadings('## C#\n')[0]?.text).toBe('C#');
  });

  it('returns nothing for a body without headings', () => {
    expect(getHeadings('')).toEqual([]);
    expect(getHeadings('Just text.\n\n---\n')).toEqual([]);
  });
});

describe('getTitleHeading', () => {
  it('returns the first block when it is a heading', () => {
    expect(getTitleHeading('\n\n## The Storm\n\nText')).toMatchObject({
      level: 2,
      text: 'The Storm',
      startLine: 2,
    });
  });

  it('skips leading HTML comments (QC repro)', () => {
    expect(
      getTitleHeading('<!-- todo: rewrite -->\n# Old\n\nText\n'),
    ).toMatchObject({ text: 'Old', startLine: 1 });
    expect(
      getTitleHeading('<!-- a -->\n\n<!--\nb\n-->\nTitle\n===\n'),
    ).toMatchObject({ text: 'Title', kind: 'setext', startLine: 5 });
  });

  it('does not skip other HTML blocks', () => {
    expect(getTitleHeading('<div>x</div>\n\n# Later\n')).toBeUndefined();
    expect(getTitleHeading('<!-- a --> text\n\n# Later\n')).toBeUndefined();
  });

  it('returns nothing when text comes first', () => {
    expect(getTitleHeading('Intro.\n\n# Later\n')).toBeUndefined();
    expect(getTitleHeading('```\n# code\n```\n# Later\n')).toBeUndefined();
    expect(getTitleHeading('')).toBeUndefined();
  });
});

describe('withTitleHeading', () => {
  it.each([
    // Front matter whose closing fence ends the file without a newline.
    ['---\ntitle: x\n---', '---\ntitle: x\n---\n# Storm\n'],
    ['---\r\ntitle: x\r\n---', '---\r\ntitle: x\r\n---\r\n# Storm\r\n'],
    ['---\ntitle: x\n...', '---\ntitle: x\n...\n# Storm\n'],
    ['---\ntitle: x\n...\n', '---\ntitle: x\n...\n# Storm\n'],
    ['\uFEFF---\na: 1\n---', '\uFEFF---\na: 1\n---\n# Storm\n'],
    ['\uFEFF# Old\r\n\r\nText\r\n', '\uFEFF# Storm\r\n\r\nText\r\n'],
    ['---\na: 1\n---\n# Old\n\nText\n', '---\na: 1\n---\n# Storm\n\nText\n'],
    [
      '---\r\na: 1\r\n---\r\nText\r\n',
      '---\r\na: 1\r\n---\r\n# Storm\r\n\r\nText\r\n',
    ],
    // No front matter.
    ['', '# Storm\n'],
    ['Text\n', '# Storm\n\nText\n'],
    ['# Old\n', '# Storm\n'],
  ])('sets the title in %j', (text, expected) => {
    expect(withTitleHeading(text, 'Storm')).toBe(expected);
  });
});

describe('setTitle', () => {
  it.each([
    ['# Old\n\nText\n', '# New\n\nText\n'],
    ['\n### Old\nText', '\n### New\nText'],
    ['   ## Old ##  \n', '   ## New ##  \n'],
    ['## C#\n', '## New\n'],
    ['#\n\nText', '# New\n\nText'],
    ['Old\n===\n\nText', 'New\n===\n\nText'],
    ['Old\ntitle\n---\n', 'New\n---\n'],
    ['# Old\r\n\r\nText\r\n', '# New\r\n\r\nText\r\n'],
  ])('replaces the title in %j', (body, expected) => {
    expect(setTitle(body, 'New')).toBe(expected);
  });

  it.each([
    ['# Old {-}\n', '# New {-}\n'],
    ['## Old {.unnumbered #old} ##\n', '## New {.unnumbered #old} ##\n'],
    ['Old {-}\n===\n', 'New {-}\n===\n'],
  ])("keeps the heading's attribute block in %j", (body, expected) => {
    expect(setTitle(body, 'New')).toBe(expected);
  });

  it('takes the attribute block a new title brings', () => {
    expect(setTitle('# Old {-}\n', 'New {.unnumbered}')).toBe(
      '# New {.unnumbered}\n',
    );
  });

  it('replaces a title after a leading comment instead of adding one (QC repro)', () => {
    expect(setTitle('<!-- todo: rewrite -->\n# Old\n\nText\n', 'New')).toBe(
      '<!-- todo: rewrite -->\n# New\n\nText\n',
    );
    expect(
      deriveTitle({
        titleMode: 'heading',
        body: '<!-- todo -->\n# Old\n',
        data: {},
        fileName: 'old-file.md',
      }),
    ).toBe('Old');
  });

  it.each([
    ['1. The Beginning', 'Old\n===\n\nText\n', '# 1. The Beginning\n\nText\n'],
    ['- Prologue', 'Old\n---\n\nText\n', '## - Prologue\n\nText\n'],
    ['> Quote', 'Old\n===\n', '# > Quote\n'],
    ['# Hash', 'Old\n===\n', '# # Hash\n'],
    ['<div>', 'Old\n===\n', '# <div>\n'],
  ])(
    'writes a setext title %j that would change the block as ATX (QC repro)',
    (title, body, expected) => {
      const result = setTitle(body, title);
      expect(result).toBe(expected);
      expect(getTitleHeading(result)?.text).toBe(title.trim());
    },
  );

  it('keeps setext style for titles that stay headings', () => {
    expect(setTitle('Old\n===\n', '+1 Chapter')).toBe('+1 Chapter\n===\n');
    expect(setTitle('Old\n---\n', '===')).toBe('===\n---\n');
  });

  it('inserts a title when there is none', () => {
    expect(setTitle('Text.\n', 'The Storm')).toBe('# The Storm\n\nText.\n');
    expect(setTitle('', 'The Storm')).toBe('# The Storm\n');
    expect(setTitle('Text.\r\nMore.', 'The Storm')).toBe(
      '# The Storm\r\n\r\nText.\r\nMore.',
    );
  });

  it('collapses whitespace in the title', () => {
    expect(setTitle('# Old\n', '  The\n  Storm ')).toBe('# The Storm\n');
  });

  it('escapes a trailing # that would read as a closing sequence', () => {
    const body = setTitle('# Old\n', 'Take #');
    expect(body).toBe('# Take \\#\n');
    expect(getTitleHeading(body)?.text).toBe('Take \\#');
    expect(setTitle('', '###')).toBe('# \\###\n');
    expect(getTitleHeading(setTitle('', '###'))?.text).toBe('\\###');
  });

  it('leaves an empty heading for an empty title', () => {
    expect(setTitle('## Old ##\n', '')).toBe('## ##\n');
    expect(setTitle('Old\n---\nText', ' ')).toBe('##\nText');
  });
});

describe('removeTitleHeading', () => {
  it.each([
    ['# Title\n\nText\n', 'Text\n'],
    ['# Title\nText\n', 'Text\n'],
    ['# Title\n\n\nText', '\nText'],
    ['Title\n=====\n\nText', 'Text'],
    ['\n\n## Title\n\nText', '\n\nText'],
    ['<!-- note -->\n# Title\n\nText', '<!-- note -->\nText'],
    ['# Title\r\n\r\nText\r\n', 'Text\r\n'],
    ['# Title\n', ''],
    ['# Title', ''],
  ])('removes the title from %j', (body, expected) => {
    expect(removeTitleHeading(body)).toBe(expected);
  });

  it('returns the body when there is no title heading', () => {
    const body = 'Intro.\n\n# Later\n';
    expect(removeTitleHeading(body)).toBe(body);
    expect(removeTitleHeading('')).toBe('');
  });
});

describe('escapeHeadingText', () => {
  it.each([
    ['Take #', 'Take \\#'],
    ['Take ##', 'Take \\##'],
    ['###', '\\###'],
    ['C#', 'C#'],
    ['# middle # ok', '# middle # ok'],
  ])('escapes %j as %j', (text, escaped) => {
    expect(escapeHeadingText(text)).toBe(escaped);
  });
});

describe('shiftHeadings', () => {
  it('shifts every heading one level deeper (golden file)', () => {
    expect(shiftHeadings(fixture('headings.md'), 1)).toBe(
      fixture('headings.plus1.md'),
    );
  });

  it('shifts every heading one level up (golden file)', () => {
    expect(shiftHeadings(fixture('headings.md'), -1)).toBe(
      fixture('headings.minus1.md'),
    );
  });

  it('keeps CRLF line endings (golden file)', () => {
    expect(shiftHeadings(crlf(fixture('headings.md')), 1)).toBe(
      crlf(fixture('headings.plus1.md')),
    );
  });

  it('clamps at 1 and 6', () => {
    expect(shiftHeadings('# A\n\n## B\n', -3)).toBe('# A\n\n# B\n');
    expect(shiftHeadings('#### A\n', 5)).toBe('###### A\n');
  });

  it('skips headings on the given lines', () => {
    expect(shiftHeadings('# Title\n\n## Sub\n', 2, { skipLines: [0] })).toBe(
      '# Title\n\n#### Sub\n',
    );
  });

  it('returns the body unchanged for delta 0', () => {
    const body = 'Title\n=====\n';
    expect(shiftHeadings(body, 0)).toBe(body);
  });

  it('escapes a setext text ending in # when it becomes ATX', () => {
    expect(shiftHeadings('Take #\n---\n', 1)).toBe('### Take \\#\n');
  });
});

describe('setHeadingLevel', () => {
  const body = '# Title\n\nScene\n-----\n\nText\n';

  it('changes the level of one heading', () => {
    expect(setHeadingLevel(body, 0, 3)).toBe(
      '### Title\n\nScene\n-----\n\nText\n',
    );
    expect(setHeadingLevel(body, 2, 4)).toBe('# Title\n\n#### Scene\n\nText\n');
  });

  it('keeps a setext heading at its own level', () => {
    expect(setHeadingLevel(body, 2, 2)).toBe(body);
  });

  it('clamps the level', () => {
    expect(setHeadingLevel(body, 0, 9)).toBe(
      '###### Title\n\nScene\n-----\n\nText\n',
    );
    expect(setHeadingLevel(body, 0, 0)).toBe(body);
  });

  it('ignores lines without a heading', () => {
    expect(setHeadingLevel(body, 5, 2)).toBe(body);
    expect(setHeadingLevel(body, 3, 2)).toBe(body);
  });
});

describe('titleText', () => {
  it('reads a heading as it stands before any suggestion', () => {
    expect(titleText('{==Calm==}{>>Better title?<<}')).toBe('Calm');
    expect(titleText('The {~~Storm~>Gale~~}')).toBe('The Storm');
    expect(titleText('{++New ++}Title')).toBe('Title');
    expect(titleText('Old{-- part--}')).toBe('Old part');
    expect(titleText('Calm {>>a note<<}')).toBe('Calm');
    // Nothing that looks like a list or a quote is read as one.
    expect(titleText('1. Intro {++now++}')).toBe('1. Intro');
    expect(titleText('Plain [[Link]]')).toBe('Plain [[Link]]');
  });

  it('leaves out a pandoc attribute block at the end', () => {
    expect(titleText('Appendix {.unnumbered}')).toBe('Appendix');
    expect(titleText('Credits {-}')).toBe('Credits');
    expect(titleText('Given {#mine .x key="a b"}')).toBe('Given');
    expect(titleText('Old{-- part--} {-}')).toBe('Old part');
    // Braces that are no attribute block, or not at the end, stay.
    expect(titleText('Sets {a, b}')).toBe('Sets {a, b}');
    expect(titleText('{-} first')).toBe('{-} first');
    expect(titleText('{-}')).toBe('');
  });
});

describe('deriveTitle', () => {
  it('leaves suggestions and comments in the title heading out', () => {
    expect(
      deriveTitle({
        titleMode: 'heading',
        body: '# {==Calm==}{>>Better title?<<}\n\nText.\n',
        data: {},
        fileName: 'calm.md',
      }),
    ).toBe('Calm');
    expect(
      deriveTitle({
        titleMode: 'heading',
        body: '# {++Calm++}\n',
        data: {},
        fileName: 'calm-sea.md',
      }),
    ).toBe('Calm sea');
  });

  it('uses the title heading in heading mode', () => {
    expect(
      deriveTitle({
        titleMode: 'heading',
        body: '# The Storm\n',
        data: { title: 'Ignored' },
        fileName: 'storm.md',
      }),
    ).toBe('The Storm');
  });

  it('uses the front matter title in frontmatter mode', () => {
    expect(
      deriveTitle({
        titleMode: 'frontmatter',
        body: '# Ignored\n',
        data: { title: ' The Storm ' },
        fileName: 'storm.md',
      }),
    ).toBe('The Storm');
  });

  it('falls back to the file name', () => {
    expect(
      deriveTitle({
        titleMode: 'heading',
        body: 'No heading.\n',
        data: {},
        fileName: 'the-storm_at-sea.md',
      }),
    ).toBe('The storm at sea');
    expect(
      deriveTitle({
        titleMode: 'heading',
        body: '#\n',
        data: {},
        fileName: 'empty.md',
      }),
    ).toBe('Empty');
    expect(
      deriveTitle({
        titleMode: 'frontmatter',
        body: '',
        data: { title: 42.5e300 * 1e10 },
        fileName: 'draft/the-storm-2.md',
      }),
    ).toBe('The storm 2');
  });
});

describe('titleFromFileName', () => {
  it.each([
    ['opening.md', 'Opening'],
    ['notes\\café-ideas.markdown', 'Café ideas'],
    ['no-extension', 'No extension'],
    ['.md', 'Untitled'],
    ['---.md', 'Untitled'],
    ['v1.2-final.md', 'V1.2 final'],
  ])('turns %j into %j', (fileName, title) => {
    expect(titleFromFileName(fileName)).toBe(title);
  });
});

describe('removeScribbleMarkers', () => {
  it('removes marker lines and keeps other comments', () => {
    expect(
      removeScribbleMarkers(
        '<!-- scribble:a1 -->\n# A\n\nText.\n\n<!-- scribble:b2 -->\n\n<!-- keep -->\nMore.\n',
      ),
    ).toBe('# A\n\nText.\n\n<!-- keep -->\nMore.\n');
  });

  it('leaves a blank line where a marker separated two paragraphs', () => {
    expect(
      removeScribbleMarkers(
        'first para\n<!-- scribble:x -->\nsecond para\n<!-- scribble:y -->\n<!-- scribble:z -->\n# Sub\n',
      ),
    ).toBe('first para\n\nsecond para\n\n# Sub\n');
  });

  it('keeps markers in code and leaves other text on a marker line', () => {
    const code = '```\n<!-- scribble:a1 -->\n```\n';
    expect(removeScribbleMarkers(code)).toBe(code);
    expect(removeScribbleMarkers('<!-- scribble:a1 --><!-- keep -->\n')).toBe(
      '<!-- keep -->\n',
    );
    expect(removeScribbleMarkers('No markers.\n')).toBe('No markers.\n');
  });

  it('keeps CRLF line endings', () => {
    expect(removeScribbleMarkers('<!-- scribble:a1 -->\r\n# A\r\n')).toBe(
      '# A\r\n',
    );
  });
});

describe('nested headings', () => {
  it('are found only when asked for', () => {
    const body = '> # Quote\n\n- ## Item\n\n> > ### Deep\n';
    expect(getHeadings(body)).toEqual([]);
    expect(
      getHeadings(body, { nested: true }).map((h) => [h.level, h.text]),
    ).toEqual([
      [1, 'Quote'],
      [2, 'Item'],
      [3, 'Deep'],
    ]);
  });

  it('shift after their container prefix', () => {
    expect(
      shiftHeadings(
        '# Top\n\n> # Quote\n> text\n\n- ## Item\n- 1. # Numbered\n\n> > ### Deep\n\n  continued\n',
        1,
        { nested: true },
      ),
    ).toBe(
      '## Top\n\n> ## Quote\n> text\n\n- ### Item\n- 1. ## Numbered\n\n> > #### Deep\n\n  continued\n',
    );
  });

  it('turn setext into ATX inside a quote and clamp at 6', () => {
    expect(
      shiftHeadings('> Quote *title*\n> ===\n\n> ##### Five\n', 2, {
        nested: true,
      }),
    ).toBe('> ### Quote *title*\n\n> ###### Five\n');
  });

  it('stay as they are without nested', () => {
    const body = '> # Quote\n';
    expect(shiftHeadings(body, 1)).toBe(body);
  });
});

describe('blankBeforeHeadings', () => {
  it('separates a heading from the line of text above it', () => {
    expect(blankBeforeHeadings('# A\n\nPara\n## Sub\n\n- item\n# Sub2\n')).toBe(
      '# A\n\nPara\n\n## Sub\n\n- item\n\n# Sub2\n',
    );
  });

  it('keeps the quote prefix and leaves list marker lines alone', () => {
    expect(blankBeforeHeadings('> text\n> # Quoted\n\n- one\n- # Item\n')).toBe(
      '> text\n>\n> # Quoted\n\n- one\n- # Item\n',
    );
  });

  it('changes nothing when every heading has a blank line above', () => {
    const body = '# A\n\ntext\n\n## B\n\n```\nx\n# not a heading\n```\n';
    expect(blankBeforeHeadings(body)).toBe(body);
  });

  it('keeps CRLF line endings', () => {
    expect(blankBeforeHeadings('Para\r\n# H\r\n')).toBe('Para\r\n\r\n# H\r\n');
  });
});

describe('inlineText', () => {
  it('keeps the text and drops the formatting, as pandoc does', () => {
    expect(inlineText('*The* `Storm` [at sea](x.md) ![map](m.png)')).toBe(
      'The Storm at sea map',
    );
    expect(inlineText('A \\*star\\* &amp; <span>raw</span>')).toBe(
      'A *star* & raw',
    );
  });
});
