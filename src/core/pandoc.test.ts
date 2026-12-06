import { describe, expect, it } from 'vitest';
import { commandLine, pandocArgs, pandocOutput, pandocStep } from './pandoc';

describe('pandocStep', () => {
  const preset = { pandoc: { args: ['-o', 'book.docx'] } };

  it('runs a preset pandoc step only in a trusted workspace', () => {
    expect(pandocStep(preset, true)).toEqual({
      kind: 'run',
      args: ['-o', 'book.docx'],
    });
    expect(pandocStep(preset, false)).toEqual({ kind: 'untrusted' });
  });

  it('has nothing to run without a pandoc step', () => {
    expect(pandocStep({}, true)).toEqual({ kind: 'none' });
    expect(pandocStep({}, false)).toEqual({ kind: 'none' });
    expect(pandocStep(undefined, true)).toEqual({ kind: 'none' });
  });
});

describe('pandocOutput', () => {
  it('reads every spelling of the output option', () => {
    expect(pandocOutput(['-o', 'a.docx'])).toBe('a.docx');
    expect(pandocOutput(['-oa.docx'])).toBe('a.docx');
    expect(pandocOutput(['--output', 'b.pdf'])).toBe('b.pdf');
    expect(pandocOutput(['--output=c.epub'])).toBe('c.epub');
    expect(
      pandocOutput(['--toc', '-o', 'first.docx', '--output=last.docx']),
    ).toBe('last.docx');
  });

  it('is undefined without an output file', () => {
    expect(pandocOutput([])).toBeUndefined();
    expect(pandocOutput(['--toc', '--standalone'])).toBeUndefined();
    expect(pandocOutput(['-o', '-'])).toBeUndefined();
    expect(pandocOutput(['-o'])).toBeUndefined();
  });
});

describe('commandLine', () => {
  it('quotes arguments that need it', () => {
    expect(
      commandLine('pandoc', [
        'build/a.md',
        '-o',
        'My Book.docx',
        "it's",
        '',
        '--metadata=title:x',
      ]),
    ).toBe(
      `pandoc build/a.md -o 'My Book.docx' 'it'\\''s' '' --metadata=title:x`,
    );
  });
});

describe('pandocArgs', () => {
  it("puts the exported file's folder on the resource path", () => {
    expect(pandocArgs('build/a.md', ['-o', 'build/a.docx'], ':')).toEqual([
      'build/a.md',
      '--resource-path=build:.',
      '-o',
      'build/a.docx',
    ]);
    expect(pandocArgs('out/x/a.md', [], ';')).toEqual([
      'out/x/a.md',
      '--resource-path=out/x;.',
    ]);
  });

  it('leaves the resource path to the preset, or the root', () => {
    expect(pandocArgs('build/a.md', ['--resource-path', 'img'], ':')).toEqual([
      'build/a.md',
      '--resource-path',
      'img',
    ]);
    expect(pandocArgs('build/a.md', ['--resource-path=img'], ':')).toEqual([
      'build/a.md',
      '--resource-path=img',
    ]);
    expect(pandocArgs('a.md', ['-o', 'a.pdf'], ':')).toEqual([
      'a.md',
      '-o',
      'a.pdf',
    ]);
  });
});
