import { describe, expect, it } from 'vitest';
import {
  commandLine,
  pandocArgs,
  pandocOutput,
  pandocOutputProblem,
  pandocOutputs,
  pandocStep,
} from './pandoc';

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
      './build/a.md',
      '--resource-path=build:.',
      '-o',
      'build/a.docx',
    ]);
    expect(pandocArgs('out/x/a.md', [], ';')).toEqual([
      './out/x/a.md',
      '--resource-path=out/x;.',
    ]);
  });

  it('leaves the resource path to the preset, or the root', () => {
    expect(pandocArgs('build/a.md', ['--resource-path', 'img'], ':')).toEqual([
      './build/a.md',
      '--resource-path',
      'img',
    ]);
    expect(pandocArgs('build/a.md', ['--resource-path=img'], ':')).toEqual([
      './build/a.md',
      '--resource-path=img',
    ]);
    expect(pandocArgs('a.md', ['-o', 'a.pdf'], ':')).toEqual([
      './a.md',
      '-o',
      'a.pdf',
    ]);
  });
});

describe('pandocArgs and file names', () => {
  it('passes a file name starting with a dash as a path', () => {
    expect(pandocArgs('-draft.md', ['-o', 'x.html'], ':')).toEqual([
      './-draft.md',
      '-o',
      'x.html',
    ]);
  });
});

describe('pandocOutputProblem', () => {
  const manifest = {
    sections: [
      {
        id: 'draft',
        title: 'Draft',
        folder: 'draft',
        children: [{ id: 'a', file: 'a.md' }],
      },
    ],
  };

  it('lists every output and checks each one', () => {
    expect(
      pandocOutputs(['-o', 'a.docx', '--output=b.pdf', '-oc.epub', '-o', '-']),
    ).toEqual(['a.docx', 'b.pdf', 'c.epub']);
    expect(
      pandocOutputProblem(['-o', 'build/a.docx'], manifest),
    ).toBeUndefined();
    expect(pandocOutputProblem(['--toc'], manifest)).toBeUndefined();
  });

  it('refuses outputs a preset could not write either', () => {
    expect(pandocOutputProblem(['-o', 'scribbles.yaml'], manifest)).toMatch(
      /^Pandoc's output: The export would overwrite scribbles\.yaml/,
    );
    expect(pandocOutputProblem(['--output=draft/a.md'], manifest)).toMatch(
      /overwrite the scribble draft\/a\.md/,
    );
    expect(pandocOutputProblem(['-o', 'draft/a.docx'], manifest)).toMatch(
      /can't go into draft\//,
    );
    expect(pandocOutputProblem(['-o', '../x.docx'], manifest)).toBe(
      "Pandoc's output ../x.docx must be a path inside the project folder, such as build/book.docx.",
    );
    expect(pandocOutputProblem(['-o', '/tmp/x.docx'], manifest)).toMatch(
      /inside the project folder/,
    );
    expect(
      pandocOutputProblem(['-o', 'build/ok.docx', '-o.git/config'], manifest),
    ).toMatch(/starts with a dot/);
  });
});
