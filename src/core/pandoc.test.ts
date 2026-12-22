import { describe, expect, it } from 'vitest';
import {
  commandLine,
  defaultsFileWrites,
  pandocArgs,
  pandocArgWrites,
  pandocExecutableProblem,
  pandocScriptProblem,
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
        'exports/a.md',
        '-o',
        'My Book.docx',
        "it's",
        '',
        '--metadata=title:x',
      ]),
    ).toBe(
      `pandoc exports/a.md -o 'My Book.docx' 'it'\\''s' '' --metadata=title:x`,
    );
  });
});

describe('pandocArgs', () => {
  it("puts the exported file's folder on the resource path", () => {
    expect(pandocArgs('exports/a.md', ['-o', 'exports/a.docx'], ':')).toEqual([
      './exports/a.md',
      '--resource-path=exports:.',
      '-o',
      'exports/a.docx',
    ]);
    expect(pandocArgs('out/x/a.md', [], ';')).toEqual([
      './out/x/a.md',
      '--resource-path=out/x;.',
    ]);
  });

  it('leaves the resource path to the preset, or the root', () => {
    expect(pandocArgs('exports/a.md', ['--resource-path', 'img'], ':')).toEqual(
      ['./exports/a.md', '--resource-path', 'img'],
    );
    expect(pandocArgs('exports/a.md', ['--resource-path=img'], ':')).toEqual([
      './exports/a.md',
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
      pandocOutputProblem(['-o', 'exports/a.docx'], manifest),
    ).toBeUndefined();
    expect(pandocOutputProblem(['--toc'], manifest)).toBeUndefined();
  });

  it('refuses outputs a preset could not write either', () => {
    expect(pandocOutputProblem(['-o', 'scribbler.yaml'], manifest)).toMatch(
      /^Pandoc's output scribbler\.yaml \(-o\): The export would overwrite scribbler\.yaml/,
    );
    expect(pandocOutputProblem(['--output=draft/a.md'], manifest)).toMatch(
      /overwrite the scribble draft\/a\.md/,
    );
    expect(pandocOutputProblem(['-o', 'draft/a.docx'], manifest)).toMatch(
      /can't go into draft\//,
    );
    expect(pandocOutputProblem(['-o', '../x.docx'], manifest)).toBe(
      "Pandoc's output ../x.docx (-o) must be a path inside the project folder, such as exports/book.docx.",
    );
    expect(pandocOutputProblem(['-o', 'build/x.docx'], manifest)).toBe(
      "Pandoc's output build/x.docx (-o) must be in exports/, where every export goes, such as exports/book.docx.",
    );
    expect(
      pandocOutputProblem(['--log=logs/pandoc.json'], manifest),
    ).toBeUndefined();
    expect(pandocOutputProblem(['-o', '/tmp/x.docx'], manifest)).toMatch(
      /inside the project folder/,
    );
    expect(
      pandocOutputProblem(['-o', 'exports/ok.docx', '-o.git/config'], manifest),
    ).toMatch(/starts with a dot/);
  });
});

// Every spelling below was tried with pandoc 3.14: the comment says what
// pandoc wrote.
describe('pandocArgWrites', () => {
  const outputs = (...args: string[]) =>
    pandocArgWrites(args).map((arg) => `${arg.kind}:${arg.path}`);

  it('reads abbreviated long options as pandoc does', () => {
    expect(outputs('--out=a.html')).toEqual(['output:a.html']);
    expect(outputs('--outp', 'a.html')).toEqual(['output:a.html']);
    expect(outputs('--o=a.html')).toEqual(['output:a.html']);
    // Ambiguous (--lof, --lot, --log...): pandoc stops with an error.
    expect(outputs('--lo=l.json')).toEqual([]);
    // --def could be --defaults or --default-image-extension.
    expect(outputs('--def', 'd.yaml')).toEqual([]);
  });

  it('reads bundled short options as pandoc does', () => {
    expect(outputs('-so', 'a.html')).toEqual(['output:a.html']);
    // -s, then -o with the rest of the cluster: pandoc wrote ut.html.
    expect(outputs('-sout.html')).toEqual(['output:ut.html']);
    expect(outputs('-sNo', 'a.html')).toEqual(['output:a.html']);
    // -o takes the rest of the cluster, = included: pandoc wrote =a.html.
    expect(outputs('-o=a.html')).toEqual(['output:=a.html']);
    // -M and -t take the rest as their value: no output.
    expect(outputs('-Mo', 'x.html')).toEqual([]);
    expect(outputs('-to', 'x.html')).toEqual([]);
    expect(outputs('-Mfoo=o')).toEqual([]);
    // -strue is -s with the value true.
    expect(outputs('-strue')).toEqual([]);
    expect(outputs('-sd', 'd.yaml')).toEqual(['defaults:d.yaml']);
  });

  it('takes an optional value only after =', () => {
    // pandoc read x.html as an input file.
    expect(outputs('--toc', 'x.html')).toEqual([]);
    expect(outputs('--toc=true', '-o', 'y.html')).toEqual(['output:y.html']);
  });

  it('finds logs, media folders and defaults files', () => {
    expect(
      pandocArgWrites([
        '--log',
        'l.json',
        '--extract-media=m',
        '-d',
        'd',
        '-dd2.yaml',
        '--defaults=d3.yaml',
        '--ex=m2',
      ]),
    ).toEqual([
      { kind: 'log', path: 'l.json', source: '--log' },
      { kind: 'extract-media', path: 'm', source: '--extract-media' },
      { kind: 'defaults', path: 'd' },
      { kind: 'defaults', path: 'd2.yaml' },
      { kind: 'defaults', path: 'd3.yaml' },
      { kind: 'extract-media', path: 'm2', source: '--extract-media' },
    ]);
  });

  it('stops at -- and skips standard output', () => {
    expect(outputs('--', '-o', 'x.html')).toEqual([]);
    expect(outputs('-o', '-', '--output', '-')).toEqual([]);
    expect(outputs('--table-of-contents', '--read', 'markdown')).toEqual([]);
    expect(outputs('--no-such-option', '-o', 'a.html')).toEqual([
      'output:a.html',
    ]);
  });
});

describe('defaultsFileWrites', () => {
  it('reads what a defaults file writes and pulls in, in order', () => {
    expect(
      defaultsFileWrites(
        'output-file: exports/a.html\nlog-file: ${.}/log.json\nextract-media: media\ndefaults: [more, other.yaml]\nstandalone: true\n',
        'presets/d.yaml',
      ),
    ).toEqual({
      ok: true,
      args: [
        {
          kind: 'output',
          path: 'exports/a.html',
          source: 'defaults file presets/d.yaml',
        },
        {
          kind: 'log',
          path: 'presets/log.json',
          source: 'defaults file presets/d.yaml',
        },
        {
          kind: 'extract-media',
          path: 'media',
          source: 'defaults file presets/d.yaml',
        },
        { kind: 'defaults', path: 'more' },
        { kind: 'defaults', path: 'other.yaml' },
      ],
    });
    expect(defaultsFileWrites('defaults: inner\n', 'd.yaml')).toEqual({
      ok: true,
      args: [{ kind: 'defaults', path: 'inner' }],
    });
    expect(
      defaultsFileWrites('output-file: ${.}/a.html\n', 'd.yaml'),
    ).toMatchObject({ ok: true, args: [{ path: './a.html' }] });
    expect(defaultsFileWrites('', 'd.yaml')).toEqual({ ok: true, args: [] });
    expect(defaultsFileWrites('output-file:\n', 'd.yaml')).toEqual({
      ok: true,
      args: [],
    });
  });

  it('refuses what it cannot check', () => {
    expect(defaultsFileWrites('[1, 2]\n', 'd.yaml')).toEqual({
      ok: false,
      error: 'it is not a map of options',
    });
    expect(defaultsFileWrites('output-file: [a]\n', 'd.yaml')).toEqual({
      ok: false,
      error: 'its output-file is not text',
    });
    expect(
      defaultsFileWrites('output-file: ${HOME}/a.html\n', 'd.yaml'),
    ).toEqual({
      ok: false,
      error:
        "its output-file uses a variable Scribbler can't check (${HOME}/a.html)",
    });
    const invalid = defaultsFileWrites('a: [\n', 'd.yaml');
    expect(invalid.ok ? '' : invalid.error).toMatch(/^it is not valid YAML/);
    const alias = defaultsFileWrites('a: *nope\n', 'd.yaml');
    expect(alias.ok ? '' : alias.error).toMatch(/^it can't be read: /);
  });
});

describe('pandocScriptProblem', () => {
  it('names the script on PATH and asks for pandoc.exe', () => {
    expect(pandocScriptProblem('C:\\Users\\a\\scoop\\shims\\pandoc.cmd')).toBe(
      "The pandoc on your PATH is pandoc.cmd. Scribbler doesn't run pandoc through a .cmd or .bat file: the command prompt would read pandoc's arguments again. Set scribbler.pandoc.path to pandoc.exe itself.",
    );
  });
});

describe('pandocExecutableProblem', () => {
  it('refuses a .cmd or .bat file on Windows, in any letter case', () => {
    for (const path of [
      'C:\\Tools\\pandoc.cmd',
      'C:\\Tools\\pandoc.BAT',
      'c:/tools/Pandoc.Cmd',
      'pandoc.bat',
      // Windows drops dots and spaces at the end of a name.
      'C:\\Tools\\pandoc.cmd. ',
      '  C:\\Tools\\pandoc.cmd  ',
    ]) {
      expect(pandocExecutableProblem(path, 'win32'), path).toMatch(
        /^scribbler\.pandoc\.path points to pandoc\.(cmd|bat)\. Scribbler doesn't run pandoc through a \.cmd or \.bat file: .+ Set scribbler\.pandoc\.path to pandoc\.exe itself\.$/i,
      );
    }
  });

  it('names the file only, safe to show', () => {
    expect(
      pandocExecutableProblem('C:\\Tools\\pan\u202Edoc.cmd', 'win32'),
    ).toMatch(/^scribbler\.pandoc\.path points to pan.doc\.cmd\./);
    expect(
      pandocExecutableProblem('C:\\Tools\\pan\u202Edoc.cmd', 'win32'),
    ).not.toContain('\u202E');
  });

  it('runs a program, and anything on other platforms', () => {
    for (const path of [
      'pandoc',
      'C:\\Program Files\\Pandoc\\pandoc.exe',
      'C:\\Tools\\pandoc.cmd.exe',
      'C:\\Tools\\cmd\\pandoc',
    ]) {
      expect(pandocExecutableProblem(path, 'win32'), path).toBeUndefined();
    }
    for (const platform of ['darwin', 'linux']) {
      expect(
        pandocExecutableProblem('/opt/pandoc.cmd', platform),
      ).toBeUndefined();
    }
  });
});
