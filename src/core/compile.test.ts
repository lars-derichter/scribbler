import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import {
  type CompileFile,
  type CompileOptions,
  autoIdentifier,
  compile,
  emptyExport,
  emptyExportReason,
  exportSummary,
  yamlHeader,
} from './compile';
import { type Manifest, parseManifest } from './manifest';
import { walk } from './tree';
import { countWords } from './wordcount';

const FIXTURES = join(__dirname, '__fixtures__/compile');

/** A fixture project: its manifest and every listed file as on disk. */
function project(name: string): {
  manifest: Manifest;
  files: Map<string, CompileFile>;
} {
  const dir = join(FIXTURES, name);
  const parsed = parseManifest(
    readFileSync(join(dir, 'scribbler.yaml'), 'utf8'),
  );
  if (!parsed.ok) {
    throw new Error(parsed.errors.map((error) => error.message).join('\n'));
  }
  const { manifest } = parsed;
  const files = new Map<string, CompileFile>();
  const folders = new Map(manifest.sections.map((s) => [s.id, s.folder]));
  walk(manifest.sections, ({ node, sectionId }) => {
    const path = join(dir, folders.get(sectionId) ?? '', node.file);
    files.set(
      node.id,
      existsSync(path)
        ? { text: readFileSync(path, 'utf8'), exists: true }
        : { text: '', exists: false },
    );
  });
  return { manifest, files };
}

/**
 * Compares with `expected/<name>.md`. Run with UPDATE_GOLDENS=1 to write
 * the files instead, then review every change by eye.
 */
function expectGolden(name: string, actual: string): void {
  const path = join(FIXTURES, 'expected', `${name}.md`);
  if (process.env.UPDATE_GOLDENS) {
    writeFileSync(path, actual);
  }
  expect(actual).toBe(readFileSync(path, 'utf8'));
}

function run(name: string, selection: string[], options?: CompileOptions) {
  const { manifest, files } = project(name);
  return compile({ manifest, files, selection, options });
}

describe('compile in heading mode', () => {
  it('keeps the footnotes of scribbles with the same names apart', () => {
    const { manifest, files } = project('novel');
    const note = (id: string, text: string) =>
      files.set(id, {
        text: `# ${id}\n\nText.[^1]\n\n[^1]: ${text}\n`,
        exists: true,
      });
    note('s1', 'The first note.');
    note('s2', 'The second note.');
    const { markdown, warnings } = compile({
      manifest,
      files,
      selection: ['s1', 's2'],
    });
    expect(markdown).toBe(
      '# s1\n\nText.[^1]\n\n[^1]: The first note.\n\n# s2\n\nText.[^1-2]\n\n[^1-2]: The second note.\n',
    );
    expect(warnings).toEqual([]);
  });

  it('compiles a section with titles at their depth', () => {
    const result = run('novel', ['draft']);
    expectGolden('novel-draft', result.markdown);
    expect(result.stats.scribbles).toBe(7);
    expect(result.stats.skipped).toEqual([
      { id: 'part2', reason: 'excluded' },
      { id: 'ch3', reason: 'excluded' },
      { id: 'gone', reason: 'missing' },
    ]);
    expect(result.warnings).toEqual([
      "'Scene two' has headings but does not open with one, so its title came from the file name: is a paragraph above its title heading?",
      'Skipped draft/missing.md: the file is missing',
    ]);
  });

  it('counts the words of the exported scribbles as the outline does', () => {
    const { files } = project('novel');
    const words = (id: string) => countWords(files.get(id)?.text ?? '');
    expect(run('novel', ['ch2']).stats.words).toBe(words('ch2') + words('s3'));
    expect(run('novel', ['ch1']).stats.words).toBe(
      words('ch1') + words('s1') + words('s2'),
    );
  });

  it('starts at baseLevel', () => {
    expectGolden(
      'novel-base2',
      run('novel', ['draft'], { baseLevel: 2 }).markdown,
    );
  });

  it('drops the titles of one depth with emit false', () => {
    expectGolden(
      'novel-emit3',
      run('novel', ['draft'], { emit: { 3: false } }).markdown,
    );
  });

  it('emits section titles above their scribbles', () => {
    const result = run('novel', ['draft', 'notes'], { sectionTitles: true });
    expectGolden('novel-section-titles', result.markdown);
    expect(result.stats.skipped).toContainEqual({
      id: 'n1',
      reason: 'excluded',
    });
  });

  it('makes a selected chapter depth 1', () => {
    const result = run('novel', ['ch1']);
    expectGolden('novel-chapter', result.markdown);
    expect(result.stats.scribbles).toBe(3);
  });

  it('emits a chapter and one of its scenes once, in outline order', () => {
    const both = run('novel', ['s2', 'ch1', 's2']);
    expect(both.markdown).toBe(run('novel', ['ch1']).markdown);
    expect(both.stats.scribbles).toBe(3);
  });

  it('keeps outline order across selected scribbles', () => {
    const result = run('novel', ['s3', 's1']);
    expect(result.markdown.indexOf('# Scene One')).toBeLessThan(
      result.markdown.indexOf('# Scene Three'),
    );
    expect(result.markdown.startsWith('# Scene One\n')).toBe(true);
  });

  it('skips an included child of an excluded parent', () => {
    const result = run('novel', ['ch3']);
    expect(result.markdown).toBe('');
    expect(result.stats).toEqual({
      scribbles: 0,
      words: 0,
      skipped: [{ id: 'ch3', reason: 'excluded' }],
      critic: { changes: 0, comments: 0, broken: 0 },
    });
  });

  it('keeps the children of a missing file at their depth', () => {
    const result = run('novel', ['gone']);
    expect(result.markdown).toBe(
      "## Orphan\n\nIts parent's file is missing.\n",
    );
    expect(result.warnings).toEqual([
      'Skipped draft/missing.md: the file is missing',
    ]);
  });

  it('counts files without an entry as missing', () => {
    const { manifest } = project('novel');
    const result = compile({ manifest, files: new Map(), selection: ['s1'] });
    expect(result.stats.skipped).toEqual([{ id: 's1', reason: 'missing' }]);
  });

  it('flattens headings deeper than 6 with one warning per scribble', () => {
    const result = run('novel', ['draft'], { baseLevel: 4 });
    expectGolden('novel-clamped', result.markdown);
    expect(result.warnings).toEqual([
      "Headings in 'Scene One' deeper than level 6 were flattened",
      "'Scene two' has headings but does not open with one, so its title came from the file name: is a paragraph above its title heading?",
      "Headings in 'Scene two' deeper than level 6 were flattened",
      'Skipped draft/missing.md: the file is missing',
    ]);
  });

  it('warns about clamping only for headings that are emitted', () => {
    const { manifest } = project('novel');
    const files = new Map<string, CompileFile>([
      ['ch2', { text: '## Chapter Two\n\nWeeks pass.\n', exists: true }],
      ['s3', { text: '# Scene Three\n\nShort scene.\n', exists: true }],
    ]);
    const result = compile({
      manifest,
      files,
      selection: ['ch2'],
      options: { baseLevel: 6, emit: { 2: false } },
    });
    expect(result.markdown).toBe(
      '###### Chapter Two\n\nWeeks pass.\n\nShort scene.\n',
    );
    expect(result.warnings).toEqual([]);
  });

  it('shifts and clamps headings in block quotes and lists too', () => {
    const result = run('novel', ['ch2'], { baseLevel: 6, emit: { 2: false } });
    expect(result.markdown).toBe(
      '###### Chapter Two\n\nWeeks pass.\n\n> ###### A quoted heading moves too\n\nShort scene.\n',
    );
    expect(result.warnings).toEqual([
      "Headings in 'Scene Three: Take' deeper than level 6 were flattened",
    ]);
  });

  it('warns about headings above the title level', () => {
    const { manifest } = project('novel');
    const files = new Map<string, CompileFile>([
      ['ch2', { text: '### A\n\n## Weird\n\n#### Sub\n', exists: true }],
    ]);
    const result = compile({ manifest, files, selection: ['ch2'] });
    expect(result.markdown).toBe('# A\n\n# Weird\n\n## Sub\n');
    expect(result.warnings).toContain(
      "Headings in 'A' are above its title's level, so in the export they do not sit under its title",
    );
  });

  it('warns about unknown ids in the selection', () => {
    const result = run('novel', ['nope', 'ch2']);
    expect(result.warnings).toEqual([
      "The selection names 'nope', which is not in the outline",
    ]);
    expect(result.stats.scribbles).toBe(2);
  });

  it('normalizes line endings and a byte order mark', () => {
    const { manifest, files } = project('novel');
    const crlf = new Map(
      [...files].map(([id, file]) => [
        id,
        { ...file, text: `\uFEFF${file.text.replace(/\n/g, '\r\n')}` },
      ]),
    );
    const result = compile({ manifest, files: crlf, selection: ['draft'] });
    expect(result.markdown).toBe(run('novel', ['draft']).markdown);
  });

  it('removes Scroll markers but keeps other comments', () => {
    const result = run('novel', ['s1']);
    expect(result.markdown).not.toContain('scribble:');
    expect(result.markdown).toContain('<!-- a note to self -->');
  });

  it('puts a blank line before headings that follow text, as pandoc needs', () => {
    const { manifest } = project('novel');
    const files = new Map<string, CompileFile>([
      ['ch2', { text: '# Chapter Two\n\nPara\n# Sub\n', exists: true }],
      [
        's3',
        {
          text: '# Scene\n\nfirst\n<!-- scribble:x -->\nsecond\n<!-- scribble:y -->\n## Deep\n',
          exists: true,
        },
      ],
    ]);
    expect(compile({ manifest, files, selection: ['ch2'] }).markdown).toBe(
      '# Chapter Two\n\nPara\n\n# Sub\n\n## Scene\n\nfirst\n\nsecond\n\n### Deep\n',
    );
  });

  it('rewrites relative links to work from the output folder', () => {
    const { manifest } = project('novel');
    const files = new Map<string, CompileFile>([
      [
        'ch2',
        {
          text: '# Two\n\n![Map](img/map.png) [web](https://x.org)\n',
          exists: true,
        },
      ],
      ['s3', { text: '# Three\n\n[a](a.md) and `](a.md)`\n', exists: true }],
    ]);
    const result = compile({
      manifest,
      files,
      selection: ['ch2'],
      paths: { project: '/p/novel', output: '/p/novel/build' },
    });
    expect(result.markdown).toBe(
      '# Two\n\n![Map](../draft/img/map.png) [web](https://x.org)\n\n## Three\n\n[a](a.md) and `](a.md)`\n',
    );
    expect(result.warnings).toEqual([
      'draft/scene-three.md: the link to a.md could not be told apart in the text, so it was left as written',
    ]);
  });

  it('returns nothing for an empty selection', () => {
    expect(run('novel', []).markdown).toBe('');
  });

  it('emits no section title for a section that exports nothing', () => {
    expect(run('novel', ['notes'], { sectionTitles: true }).markdown).toBe('');
    expect(
      run('novel', ['draft', 'notes'], { sectionTitles: true }).markdown,
    ).not.toContain('Notes & Ideas');
  });

  it('leaves out a scribble with no text and no emitted title', () => {
    const { manifest } = project('novel');
    const files = new Map<string, CompileFile>([
      ['ch2', { text: '## Chapter Two\n', exists: true }],
      ['s3', { text: '# Scene Three\n\n\n', exists: true }],
    ]);
    const result = compile({
      manifest,
      files,
      selection: ['ch2'],
      options: { emit: { 1: false, 2: false } },
    });
    expect(result.markdown).toBe('');
    expect(result.stats.scribbles).toBe(2);
  });
});

describe('front matter that cannot be read', () => {
  const one = (text: string, mode: 'heading' | 'frontmatter' = 'heading') => {
    const { manifest } = project(mode === 'heading' ? 'novel' : 'essays');
    const id = mode === 'heading' ? 'ch2' : 'e2';
    const files = new Map([[id, { text, exists: true }]]);
    return compile({
      manifest: { ...manifest, metadata: {} },
      files,
      selection: [id],
    });
  };

  it('keeps prose between two --- lines, with the fences as scene breaks', () => {
    const result = one(
      '---\nIt was night.\n\nShe left without a word.\n---\n\nThe end.\n',
    );
    expect(result.markdown).toBe(
      '# Chapter two\n\n* * *\nIt was night.\n\nShe left without a word.\n\n* * *\n\nThe end.\n',
    );
    expect(result.warnings.slice(0, 1)).toEqual([
      'draft/chapter-two.md: the block between the --- lines at the top is not a map of keys and values, so it was exported as text',
    ]);
  });

  it('exports front matter without a closing fence as text, with a warning', () => {
    const result = one('---\ntitle: Alpha\nstatus: draft\n\n# A\n\ntext\n');
    expect(result.markdown).toContain('title: Alpha');
    expect(result.markdown).toContain('text');
    expect(result.warnings.slice(0, 1)).toEqual([
      'draft/chapter-two.md: the front matter has no closing --- line, so all of it was exported as text',
    ]);
  });

  it('leaves out invalid YAML with a warning, and keeps a frontmatter title', () => {
    const result = one(
      '---\ntitle: Alpha: The Start\n---\ntext\n',
      'frontmatter',
    );
    expect(result.markdown).toBe('# Alpha: The Start\n\ntext\n');
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatch(
      /^draft\/untitled-thoughts\.md: the front matter is not valid YAML \(Invalid front matter: .*\), so it was left out and its metadata ignored$/,
    );
    expect(
      one("---\ntitle: 'Quoted: x'\nbad: [\n---\ntext\n", 'frontmatter')
        .markdown,
    ).toBe('# Quoted: x\n\ntext\n');
  });
});

describe('the worked example in docs/export-and-pandoc.md', () => {
  it('gives the output the docs show', () => {
    const parsed = parseManifest(`sections:
  - id: draft
    folder: draft
    children:
      - id: p
        file: part-one.md
        children:
          - id: a
            file: arrival.md
            children: [{ id: b, file: the-boat.md }]
          - { id: s, file: the-storm.md }
`);
    if (!parsed.ok) {
      throw new Error('example does not parse');
    }
    const text = (t: string): CompileFile => ({ text: t, exists: true });
    const files = new Map([
      ['p', text('# Part One\n')],
      ['a', text('# Arrival\n\n## The harbour\n')],
      ['b', text('# The Boat\n')],
      ['s', text('### The Storm\n')],
    ]);
    expect(
      compile({ manifest: parsed.manifest, files, selection: ['draft'] })
        .markdown,
    ).toBe(
      '# Part One\n\n## Arrival\n\n### The harbour\n\n### The Boat\n\n## The Storm\n',
    );
  });
});

describe('compile in frontmatter mode', () => {
  it('generates titles from the front matter and shifts the body', () => {
    const result = run('essays', ['draft']);
    expectGolden('essays-draft', result.markdown);
    expect(result.warnings).toEqual([]);
  });

  it('shifts the body as if the title were there when it is dropped', () => {
    expect(
      run('essays', ['e1'], { emit: { 1: false }, yamlHeader: false }).markdown,
    ).toBe(
      '# A heading in the body\n\nWalking is thinking.\n\n## Smaller\n\nWith the feet.\n\n## The First Mile\n\nThe first mile is the hardest.\n\n## Why\n\nBecause.\n',
    );
  });
});

describe('the YAML header', () => {
  it('opens the document when the project has metadata', () => {
    const result = run('essays', ['e2']);
    expectGolden('essays-header', result.markdown);
  });

  it('survives tricky strings: quotes, colons, # and multi-line values', () => {
    const { manifest } = project('essays');
    const header = yamlHeader(manifest);
    const inner = header.replace(/^---\n/, '').replace(/---$/, '');
    expect(parse(inner)).toEqual({ title: 'Essays', ...manifest.metadata });
    expect(manifest.metadata).toMatchObject({
      subtitle: 'Notes: on "walking", and other things',
      rights: '# not a comment',
      date: '2026-12-06',
    });
  });

  it('round-trips any string through a header', () => {
    const tricky = [
      'Colon: here',
      'It\'s "quoted"',
      '---',
      '...',
      'line one\nline two\n',
      '- looks like a list',
      '{ flow: map }',
      'yes',
      '0012',
      '  leading spaces',
      'trailing # hash',
      '\ttab',
    ];
    for (const text of tricky) {
      const header = yamlHeader({ title: text, metadata: { other: text } });
      const lines = header.split('\n');
      expect(lines[0]).toBe('---');
      expect(lines.at(-1)).toBe('---');
      // Only the fences sit at the start of a line as --- or ...
      expect(
        lines.slice(1, -1).some((line) => /^(---|\.\.\.)\s*$/.test(line)),
      ).toBe(false);
      expect(parse(lines.slice(1, -1).join('\n'))).toEqual({
        title: text,
        other: text,
      });
    }
  });

  it('uses the project title unless the metadata sets one', () => {
    expect(yamlHeader({ title: 'Book', metadata: { lang: 'en' } })).toBe(
      '---\ntitle: Book\nlang: en\n---',
    );
    expect(yamlHeader({ title: 'Book', metadata: { title: 'Other' } })).toBe(
      '---\ntitle: Other\n---',
    );
  });

  it('merges metadata overrides key by key', () => {
    expect(
      yamlHeader(
        { title: 'Book', metadata: { lang: 'en', author: 'A' } },
        { metadata: { lang: 'nl-BE', toc: true } },
      ),
    ).toBe('---\ntitle: Book\nlang: nl-BE\nauthor: A\ntoc: true\n---');
  });

  it('is left out without metadata, unless yamlHeader is true', () => {
    expect(yamlHeader({ title: 'Book', metadata: {} })).toBe('');
    expect(
      yamlHeader({ title: 'Book', metadata: {} }, { yamlHeader: true }),
    ).toBe('---\ntitle: Book\n---');
    expect(run('novel', ['ch2'], { yamlHeader: true }).markdown).toMatch(
      /^---\ntitle: The Novel\n---\n\n# Chapter Two\n/,
    );
  });

  it('is left out with yamlHeader false', () => {
    const result = run('essays', ['e2'], { yamlHeader: false });
    expect(result.markdown).toBe(
      '# Untitled thoughts\n\nNo title in the front matter, so the file name gives one.\n',
    );
  });

  it('is the whole document when nothing is exported', () => {
    expect(run('essays', [], {}).markdown).toBe(
      `${yamlHeader(project('essays').manifest)}\n`,
    );
  });
});

describe('scribbles in the Trash', () => {
  /** The novel with Chapter Two (and its scene) moved to the Trash. */
  function trashed() {
    const fixture = project('novel');
    const draft = fixture.manifest.sections[0];
    const trash = fixture.manifest.sections[2];
    const part1 = draft?.children[0];
    const ch2 = part1?.children?.pop();
    if (!trash || !ch2) {
      throw new Error('fixture changed');
    }
    trash.children.push(ch2);
    return fixture;
  }

  it('leaves a selected scribble in the Trash out, with a warning', () => {
    const { manifest, files } = trashed();
    const result = compile({ manifest, files, selection: ['ch2', 's1'] });
    expect(result.warnings).toContain(
      'Skipped trash/chapter-two.md: it is in the Trash',
    );
    expect(result.stats.skipped).toEqual([{ id: 'ch2', reason: 'trash' }]);
    expect(result.markdown).not.toContain('Chapter Two');
    expect(result.stats.scribbles).toBe(1);
    expect(
      emptyExport(
        manifest.sections,
        ['ch2'],
        compile({
          manifest,
          files,
          selection: ['ch2'],
        }).stats,
      ),
    ).toBe('trash');
  });

  it('exports the Trash when the Trash section is selected', () => {
    const { manifest, files } = trashed();
    const result = compile({ manifest, files, selection: ['trash'] });
    expect(result.warnings).toEqual([]);
    expect(result.stats.scribbles).toBe(2);
  });
});

describe('emptyExport', () => {
  const why = (selection: string[], files?: Map<string, CompileFile>) => {
    const fixture = project('novel');
    const result = compile({
      manifest: fixture.manifest,
      files: files ?? fixture.files,
      selection,
    });
    return emptyExport(fixture.manifest.sections, selection, result.stats);
  };

  it('lets an export with a scribble in it go ahead', () => {
    expect(why(['ch2'])).toBeUndefined();
    expect(why(['nope', 'ch2'])).toBeUndefined();
  });

  it('stops when every root is unknown', () => {
    expect(why(['nope', 'gone too'])).toBe('unknown');
  });

  it('stops when no scribble could be read', () => {
    expect(why(['ch3'], new Map())).toBe('unreadable');
    // One root gone as well: both causes are named.
    expect(why(['nope', 'ch3'], new Map())).toBe('mixed');
  });

  it('stops when everything is excluded, or nothing is selected', () => {
    expect(why(['notes'])).toBe('excluded');
    expect(why(['trash'])).toBe('empty');
    expect(why([])).toBe('empty');
  });

  it('counts each cause when there is more than one', () => {
    const parsed = parseManifest(`version: 1
title: T
sections:
  - id: draft
    title: Draft
    folder: draft
    children: []
  - id: trash
    title: Trash
    folder: trash
    kind: trash
    children:
      - { id: tttt, file: storm.md }
`);
    if (!parsed.ok) {
      throw new Error(JSON.stringify(parsed.errors));
    }
    const { sections } = parsed.manifest;
    const stats = {
      scribbles: 0,
      words: 0,
      skipped: [{ id: 'tttt', reason: 'trash' as const }],
    };
    // One root gone, one in the Trash: not "every scribble is in the Trash".
    expect(emptyExport(sections, ['gone', 'tttt'], stats)).toBe('mixed');
    expect(emptyExportReason(sections, ['gone', 'tttt'], stats)).toBe(
      'This export holds none of its scribbles: 1 scribble or section it names is no longer in the outline and 1 scribble is in the Trash',
    );
    // One root gone, one an empty section.
    const none = { scribbles: 0, words: 0, skipped: [] };
    expect(emptyExport(sections, ['gone', 'draft'], none)).toBe('mixed');
    expect(emptyExportReason(sections, ['gone', 'draft'], none)).toBe(
      'This export holds none of its scribbles: 1 scribble or section it names is no longer in the outline and the rest holds no scribbles',
    );
    // A single cause keeps its own wording.
    expect(emptyExportReason(sections, ['tttt'], stats)).toBe(
      'Every scribble this export names is in the Trash',
    );
  });
});

describe('exportSummary', () => {
  it('counts scribbles and words, singular for one', () => {
    expect(
      exportSummary({ scribbles: 12, words: 4321 }, 'exports/novel.md', 'en'),
    ).toBe('Exported 12 scribbles (4,321 words) to exports/novel.md');
    expect(exportSummary({ scribbles: 1, words: 1 }, 'a.md', 'en')).toBe(
      'Exported 1 scribble (1 word) to a.md',
    );
    expect(exportSummary({ scribbles: 0, words: 0 }, 'a.md', 'en')).toBe(
      'Exported 0 scribbles (0 words) to a.md',
    );
  });
});

describe('CriticMarkup in an export', () => {
  const chapter =
    '## Chapter {~~Two~>Deux~~}\n\nThe night was {++very ++}dark and {--quite --}cold.{>>check<<} She saw {==the light==}{>>@Ed: Which?<<}.\n';
  const scene = '# Scene Three\n\nThe end.\n';
  const one = (text: string, options?: CompileOptions) => {
    const { manifest } = project('novel');
    const files = new Map<string, CompileFile>([
      ['ch2', { text, exists: true }],
      ['s3', { text: scene, exists: true }],
    ]);
    return compile({
      manifest: { ...manifest, metadata: {} },
      files,
      selection: ['ch2'],
      options,
      review: { author: 'Anna', date: 'D' },
    });
  };

  it('keeps the marks as written by default, and counts them', () => {
    const result = one(chapter);
    expect(result.markdown).toBe(
      '# Chapter {~~Two~>Deux~~}\n\nThe night was {++very ++}dark and {--quite --}cold.{>>check<<} She saw {==the light==}{>>@Ed: Which?<<}.\n\n## Scene Three\n\nThe end.\n',
    );
    expect(result.stats.critic).toEqual({ changes: 3, comments: 2, broken: 0 });
    expect(one(chapter, { critic: 'keep' }).markdown).toBe(result.markdown);
  });

  it('accepts every change and drops comments, keeping highlighted text', () => {
    const result = one(chapter, { critic: 'accept' });
    expect(result.markdown).toBe(
      '# Chapter Deux\n\nThe night was very dark and cold. She saw the light.\n\n## Scene Three\n\nThe end.\n',
    );
    // Counted as written, whatever the export made of them.
    expect(result.stats.critic).toEqual({ changes: 3, comments: 2, broken: 0 });
  });

  it('rejects every change and drops comments', () => {
    expect(one(chapter, { critic: 'reject' }).markdown).toBe(
      '# Chapter Two\n\nThe night was dark and quite cold. She saw the light.\n\n## Scene Three\n\nThe end.\n',
    );
  });

  it('reads links from the text the marks leave', () => {
    const text = '## Chapter Two\n\nOn to {++[[Scene Three]]++}.\n';
    const accepted = one(text, { critic: 'accept' });
    expect(accepted.markdown).toContain('On to [Scene Three](#scene-three).');
    expect(accepted.markdown).toContain('## Scene Three {#scene-three}');
    const rejected = one(text, { critic: 'reject' });
    expect(rejected.markdown).toContain('On to.');
    expect(rejected.markdown).not.toContain('{#scene-three}');
  });

  it('writes Word tracked changes, comment ids unique in the export', () => {
    const { manifest } = project('novel');
    const files = new Map<string, CompileFile>([
      [
        'ch2',
        {
          text: '## Chapter Two\n\nA {++new++} line.{>>One<<}\n',
          exists: true,
        },
      ],
      [
        's3',
        {
          text: '# Scene Three\n\nThe {==end==}{>>@Ed: Two<<}.\n',
          exists: true,
        },
      ],
    ]);
    const result = compile({
      manifest: { ...manifest, metadata: {} },
      files,
      selection: ['ch2'],
      options: { critic: 'word' },
      review: { author: 'Anna', date: '2026-12-08T21:30:00Z' },
    });
    expect(result.markdown).toBe(
      '# Chapter Two\n\nA [new]{.insertion author="Anna" date="2026-12-08T21:30:00Z"} line.[One]{.comment-start id="0" author="Anna" date="2026-12-08T21:30:00Z"}[]{.comment-end id="0"}\n\n## Scene Three\n\nThe [Two]{.comment-start id="1" author="Ed" date="2026-12-08T21:30:00Z"}[end]{}[]{.comment-end id="1"}.\n',
    );
  });

  it('says where each scribble and each Word span went', () => {
    const { manifest } = project('novel');
    const files = new Map<string, CompileFile>([
      [
        'ch2',
        {
          text: '---\nstatus: draft\n---\n## Chapter Two\n\nA {++new++} line.{>>One<<}\n',
          exists: true,
        },
      ],
      [
        's3',
        {
          text: '# Scene Three\n\nThe {==end==}{>>@Ed: Two<<} {~~is~>was~~}.\n',
          exists: true,
        },
      ],
    ]);
    const result = compile({
      manifest: { ...manifest, metadata: { lang: 'en' } },
      files,
      selection: ['ch2'],
      options: { critic: 'word' },
      review: { author: 'Anna', date: 'D' },
    });
    const { markdown } = result;
    expect(result.parts.map(({ id, path }) => ({ id, path }))).toEqual([
      { id: 'ch2', path: 'draft/chapter-two.md' },
      { id: 's3', path: 'draft/scene-three.md' },
    ]);
    const [chapter, scene] = result.parts;
    expect(markdown.slice(chapter?.start, chapter?.end)).toMatch(
      /^# Chapter Two\n\nA \[new\][^\n]*\[\]\{\.comment-end id="0"\}$/,
    );
    expect(markdown.slice(scene?.start, scene?.end)).toMatch(
      /^## Scene Three\n\nThe .*\.$/,
    );
    expect(chapter?.body).toBe(
      '## Chapter Two\n\nA {++new++} line.{>>One<<}\n',
    );
    expect(
      result.spans.map(({ start, end, ...span }) => ({
        ...span,
        covered: markdown.slice(start, end),
      })),
    ).toEqual([
      { kind: 'insertion', text: 'new', covered: 'new' },
      { kind: 'comment', text: '', note: 'One', author: 'Anna', covered: '' },
      {
        kind: 'comment',
        text: 'end',
        note: 'Two',
        author: 'Ed',
        covered: 'end',
      },
      { kind: 'deletion', text: 'is', covered: 'is' },
      { kind: 'insertion', text: 'was', covered: 'was' },
    ]);
    const point = result.spans[1];
    expect(markdown.slice(point?.start)).toMatch(/^\[\]\{\.comment-end/);
  });

  it('records no spans outside a Word export', () => {
    const result = one('## Chapter Two\n\nA {++new++} line.\n', {
      critic: 'keep',
    });
    expect(result.spans).toEqual([]);
    expect(result.parts).toHaveLength(2);
  });

  it('writes Word spans after links, so links and citations in marks stay', () => {
    const result = one(
      '## Chapter Two\n\nOn to {++[[Scene Three]]++} and {--[[Scene Three|gone]]--}, as {++[@key]++} and {~~[@a]~>[@b]~~} say.\n',
      { critic: 'word' },
    );
    const by = 'author="Anna" date="D"';
    expect(result.markdown).toContain(
      `On to [[Scene Three](#scene-three)]{.insertion ${by}} and [[gone](#scene-three)]{.deletion ${by}}, as [[@key]]{.insertion ${by}} and [[@a]]{.deletion ${by}}[[@b]]{.insertion ${by}} say.`,
    );
    expect(result.markdown).toContain('## Scene Three {#scene-three}');
    expect(result.warnings).toEqual([]);
  });

  it('takes heading ids from the title as the critic mode leaves it', () => {
    const { manifest } = project('novel');
    const files = new Map<string, CompileFile>([
      [
        'ch2',
        {
          text: '## Chapter {~~Two~>Deux~~}{>>Hmm<<}\n\nText.\n',
          exists: true,
        },
      ],
      [
        's3',
        { text: '# Scene Three\n\nBack to [[Chapter Two]].\n', exists: true },
      ],
    ]);
    const run = (critic: CompileOptions['critic']) =>
      compile({
        manifest: { ...manifest, metadata: {} },
        files,
        selection: ['ch2'],
        options: { critic },
      }).markdown;
    expect(run('keep')).toContain(
      '# Chapter {~~Two~>Deux~~}{>>Hmm<<} {#chapter-two}',
    );
    expect(run('reject')).toContain('# Chapter Two {#chapter-two}');
    expect(run('accept')).toContain('# Chapter Deux {#chapter-deux}');
    expect(run('accept')).toContain('Back to [Chapter Two](#chapter-deux).');
  });

  it('warns about marks that are not marks, and exports them as written', () => {
    const result = one(
      '## Chapter Two\n\nAn {++open mark.\n\nA {++fine++} one.\n',
      {
        critic: 'accept',
      },
    );
    expect(result.markdown).toContain('An {++open mark.\n\nA fine one.');
    expect(result.stats.critic).toEqual({ changes: 1, comments: 0, broken: 1 });
    expect(result.warnings).toEqual([
      '1 CriticMarkup mark is not closed or holds another mark, so it was exported as written',
    ]);
  });
});

describe('wikilinks in an export', () => {
  it('links to the title headings of the scribbles they lead to', () => {
    const result = run('links', ['draft']);
    expectGolden('links-crossref', result.markdown);
    expect(result.warnings).toEqual([
      '1 wikilink leads to no scribble, so it became plain text',
      '1 wikilink names a title that several scribbles share, so it became plain text',
      '1 wikilink leads to a scribble in the Trash, so it became plain text',
      '2 wikilinks lead to scribbles outside this export, so they became plain text',
    ]);
  });

  it('keeps only the text in text mode, with no warnings', () => {
    const result = run('links', ['draft'], { links: 'text' });
    expectGolden('links-text', result.markdown);
    expect(result.markdown).not.toContain('{#');
    expect(result.warnings).toEqual([]);
  });

  it('leaves links plain to scribbles exported without their title', () => {
    const result = run('links', ['draft'], { emit: { 2: false } });
    expect(result.markdown).toContain(
      'It starts with The Storm, a \\[wild\\] night',
    );
    expect(result.markdown).toContain('# Chapter One {#chapter-one}');
    expect(result.warnings).toContain(
      '5 wikilinks lead to scribbles exported without their title heading, so they became plain text',
    );
  });

  it('resolves titles as the project does when it gives them', () => {
    const { manifest, files } = project('links');
    const result = compile({
      manifest,
      files,
      selection: ['draft'],
      // The Storm is called otherwise now: the link leads nowhere.
      titles: [
        { id: 'ch1', title: 'Chapter One', trash: false },
        { id: 'storm', title: 'The Gale', trash: false },
      ],
    });
    expect(result.markdown).toContain('It starts with The Storm, a \\[wild\\]');
    expect(result.markdown).toContain('Back to [the start](#chapter-one).');
  });

  it('puts the id into an attribute block the title heading has', () => {
    const files = new Map<string, CompileFile>([
      [
        'a',
        {
          text: '# Credits {-}\n\nSee [[B {.unnumbered #given}|B]].\n',
          exists: true,
        },
      ],
      [
        'b',
        {
          text: '# B {.unnumbered #given}\n\nBack to [[Credits {-}]].\n',
          exists: true,
        },
      ],
    ]);
    const sections: Manifest['sections'] = [
      {
        id: 'd',
        title: 'Draft',
        folder: 'draft',
        children: [
          { id: 'a', file: 'a.md' },
          { id: 'b', file: 'b.md' },
        ],
      },
    ];
    const { manifest } = project('links');
    const result = compile({
      manifest: { ...manifest, sections },
      files,
      selection: ['d'],
    });
    expect(result.markdown).toBe(
      '# Credits {- #credits}\n\nSee [B](#given).\n\n# B {.unnumbered #given}\n\nBack to [Credits {-}](#credits).\n',
    );
  });

  it('chooses ids pandoc does not give a heading of its own accord', () => {
    const files = new Map<string, CompileFile>([
      [
        'a',
        {
          text: '# Chapter\n\nSee [[The Storm]].\n\n## The Storm!\n\nWind.\n',
          exists: true,
        },
      ],
      ['b', { text: '# The Storm\n\nBack to [[Chapter]].\n', exists: true }],
      ['c', { text: '# Calm\n\n## The *Storm*\n\nAgain.\n', exists: true }],
    ]);
    const sections: Manifest['sections'] = [
      {
        id: 'd',
        title: 'Draft',
        folder: 'draft',
        children: [
          { id: 'a', file: 'a.md' },
          { id: 'b', file: 'b.md' },
          { id: 'c', file: 'c.md' },
        ],
      },
    ];
    const { manifest } = project('links');
    const result = compile({
      manifest: { ...manifest, sections },
      files,
      selection: ['d'],
    });
    // Pandoc makes the-storm and the-storm-1 of the other two.
    expect(result.markdown).toBe(
      '# Chapter {#chapter}\n\nSee [The Storm](#the-storm-2).\n\n## The Storm!\n\nWind.\n\n' +
        '# The Storm {#the-storm-2}\n\nBack to [Chapter](#chapter).\n\n' +
        '# Calm\n\n## The *Storm*\n\nAgain.\n',
    );
  });

  it("makes ids of heading text as pandoc's auto_identifiers do", () => {
    expect(autoIdentifier('The Storm!')).toBe('the-storm');
    expect(autoIdentifier('  Ça  va? ')).toBe('ça-va');
    expect(autoIdentifier('1.2 Snake_case and dots.')).toBe(
      'snake_case-and-dots.',
    );
    expect(autoIdentifier('2024')).toBe('section');
    expect(autoIdentifier('')).toBe('section');
  });

  it('writes links pandoc reads as links, and no link inside another', () => {
    const files = new Map<string, CompileFile>([
      [
        'a',
        {
          text: '# A\n\nSee [[B|a \\]], [see [[B]]](notes.md) and [[B]](b.md).\n',
          exists: true,
        },
      ],
      ['b', { text: '# B\n\nBack.\n', exists: true }],
    ]);
    const sections: Manifest['sections'] = [
      {
        id: 'd',
        title: 'Draft',
        folder: 'draft',
        children: [
          { id: 'a', file: 'a.md' },
          { id: 'b', file: 'b.md' },
        ],
      },
    ];
    const { manifest } = project('links');
    const result = compile({
      manifest: { ...manifest, sections },
      files,
      selection: ['d'],
    });
    expect(result.markdown).toBe(
      '# A\n\nSee [a \\\\](#b), [see B](notes.md) and [[B]](b.md).\n\n# B {#b}\n\nBack.\n',
    );
    expect(result.warnings).toEqual([]);
  });

  it('leaves brackets in TeX math alone', () => {
    const files = new Map<string, CompileFile>([
      [
        'a',
        {
          text: '# A\n\nSo $[[B]]$ and $$[[B]]$$, and [[B]].\n',
          exists: true,
        },
      ],
      ['b', { text: '# B\n\nBack.\n', exists: true }],
    ]);
    const sections: Manifest['sections'] = [
      {
        id: 'd',
        title: 'Draft',
        folder: 'draft',
        children: [
          { id: 'a', file: 'a.md' },
          { id: 'b', file: 'b.md' },
        ],
      },
    ];
    const { manifest } = project('links');
    const result = compile({
      manifest: { ...manifest, sections },
      files,
      selection: ['d'],
    });
    expect(result.markdown).toBe(
      '# A\n\nSo $[[B]]$ and $$[[B]]$$, and [B](#b).\n\n# B {#b}\n\nBack.\n',
    );
    expect(result.warnings).toEqual([]);
  });

  it('keeps an id the title heading has, and adds one in frontmatter mode', () => {
    const files = new Map<string, CompileFile>([
      ['a', { text: '# Given {#mine} #\n\nSee [[B]].\n', exists: true }],
      ['b', { text: '# B\n\nBack to [[Given {#mine}]].\n', exists: true }],
    ]);
    const sections: Manifest['sections'] = [
      {
        id: 'd',
        title: 'Draft',
        folder: 'draft',
        children: [
          { id: 'a', file: 'a.md' },
          { id: 'b', file: 'b.md' },
        ],
      },
    ];
    const { manifest } = project('links');
    const heading = compile({
      manifest: { ...manifest, sections },
      files,
      selection: ['d'],
    });
    expect(heading.markdown).toContain('# Given {#mine} #\n');
    expect(heading.markdown).toContain('Back to [Given {#mine}](#mine).');
    expect(heading.markdown).toContain('# B {#b}\n');

    const front = new Map<string, CompileFile>([
      ['a', { text: '---\ntitle: 1 Up\n---\nSee [[B]].\n', exists: true }],
      ['b', { text: '---\ntitle: B\n---\nBack to [[1 up]].\n', exists: true }],
    ]);
    const frontmatter = compile({
      manifest: { ...manifest, titleMode: 'frontmatter', sections },
      files: front,
      selection: ['d'],
    });
    expect(frontmatter.markdown).toBe(
      '# 1 Up {#scribble-1-up}\n\nSee [B](#b).\n\n# B {#b}\n\nBack to [1 up](#scribble-1-up).\n',
    );
  });
});
