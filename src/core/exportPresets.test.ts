import { describe, expect, it } from 'vitest';
import {
  addPreset,
  builtInFormat,
  describeSelection,
  formatOutput,
  formatStep,
  movePresetsToExports,
  outsideExports,
  presetFor,
  presetNameProblem,
  presetOptions,
  setPresetCritic,
} from './exportPresets';
import {
  type Manifest,
  parseManifest,
  updateManifestDocument,
} from './manifest';

const TEXT = `version: 1
title: Book
# Comments survive Save as Preset.
sections:
  - id: draft
    title: Draft
    folder: draft
    children:
      - id: ch1
        file: one.md
        children:
          - { id: s1, file: scene.md }
  - { id: notes, title: Notes, folder: notes, children: [] }
exports: []
`;

function parsed() {
  const result = parseManifest(TEXT);
  if (!result.ok) {
    throw new Error('fixture does not parse');
  }
  return result;
}

describe('presetOptions', () => {
  it('maps headings, yamlHeader and metadata to compile options', () => {
    expect(
      presetOptions({
        name: 'a',
        select: [],
        output: 'o.md',
        headings: { baseLevel: 2, emit: { 3: false }, sectionTitles: true },
        yamlHeader: false,
        links: 'text',
        critic: 'accept',
        metadata: { lang: 'en' },
        pandoc: { args: [] },
      }),
    ).toEqual({
      baseLevel: 2,
      emit: { 3: false },
      sectionTitles: true,
      yamlHeader: false,
      links: 'text',
      critic: 'accept',
      metadata: { lang: 'en' },
    });
    expect(presetOptions({ name: 'a', select: [], output: 'o.md' })).toEqual(
      {},
    );
    expect(
      presetOptions({ name: 'a', select: [], output: 'o.md', headings: {} }),
    ).toEqual({});
  });
});

describe('presetFor', () => {
  it('is the inverse of presetOptions', () => {
    const options = {
      baseLevel: 3,
      emit: { 2: false },
      sectionTitles: false,
      yamlHeader: true,
      links: 'text' as const,
      critic: 'reject' as const,
      metadata: { toc: true },
    };
    const preset = presetFor({
      name: '  Chapters ',
      select: ['ch1'],
      output: 'exports/x.md',
      options,
    });
    expect(preset.name).toBe('Chapters');
    expect(presetOptions(preset)).toEqual(options);
  });

  it('writes only name, select and output for default options', () => {
    expect(
      presetFor({ name: 'Ad hoc', select: ['draft'], output: 'exports/b.md' }),
    ).toEqual({ name: 'Ad hoc', select: ['draft'], output: 'exports/b.md' });
  });
});

describe('presetNameProblem', () => {
  it('refuses empty and taken names', () => {
    const presets = [{ name: 'Book' }];
    expect(presetNameProblem('  ', presets)).toBe(
      'Enter a name for the preset.',
    );
    expect(presetNameProblem(' Book ', presets)).toBe(
      "A preset called 'Book' already exists. Pick another name.",
    );
    expect(presetNameProblem('book', presets)).toBeUndefined();
  });
});

describe('addPreset', () => {
  it('appends a preset that the serializer writes back', () => {
    const { manifest, document } = parsed();
    const added = addPreset(
      manifest,
      presetFor({ name: 'Selection', select: ['ch1'], output: 'exports/b.md' }),
    );
    expect(added.ok).toBe(true);
    const text = updateManifestDocument(
      document,
      (added as { manifest: Manifest }).manifest,
    );
    expect(text).toContain('# Comments survive Save as Preset.');
    expect(text).toContain(
      'exports:\n  - { name: Selection, select: [ch1], output: exports/b.md }\n',
    );
    const reparsed = parseManifest(text);
    expect(reparsed.ok && reparsed.manifest.exports).toEqual([
      { name: 'Selection', select: ['ch1'], output: 'exports/b.md' },
    ]);
  });

  it('refuses a name that is taken', () => {
    const { manifest } = parsed();
    const preset = { name: 'A', select: [], output: 'a.md' };
    const once = addPreset(manifest, preset);
    const twice = once.ok && addPreset(once.manifest, preset);
    expect(twice).toEqual({
      ok: false,
      error: "A preset called 'A' already exists. Pick another name.",
    });
  });
});

describe('setPresetCritic', () => {
  it('sets critic on the named preset, which the serializer writes back', () => {
    const { manifest, document } = parsed();
    const added = addPreset(manifest, {
      name: 'Book',
      select: ['draft'],
      output: 'exports/book.md',
    });
    const set = added.ok && setPresetCritic(added.manifest, 'Book', 'reject');
    expect(set && set.ok).toBe(true);
    const text = updateManifestDocument(
      document,
      (set as { manifest: Manifest }).manifest,
    );
    expect(text).toContain(
      '  - { name: Book, select: [draft], output: exports/book.md, critic: reject }\n',
    );
  });

  it('refuses word for a preset without a .docx pandoc step', () => {
    const { manifest } = parsed();
    const added = addPreset(manifest, {
      name: 'Book',
      select: ['draft'],
      output: 'exports/book.md',
    });
    expect(added.ok && setPresetCritic(added.manifest, 'Book', 'word')).toEqual(
      {
        ok: false,
        error:
          "The export preset 'Book' has no pandoc step that writes a .docx file, so it can't make Word tracked changes. Scribbler saved nothing.",
      },
    );
    const docx = addPreset(manifest, {
      name: 'Word',
      select: ['draft'],
      output: 'exports/book.md',
      pandoc: { args: ['-o', 'exports/book.docx'] },
    });
    expect(docx.ok && setPresetCritic(docx.manifest, 'Word', 'word').ok).toBe(
      true,
    );
  });

  it('refuses a preset that is gone', () => {
    const { manifest } = parsed();
    expect(setPresetCritic(manifest, 'Book', 'keep')).toEqual({
      ok: false,
      error:
        "There is no export preset 'Book' in scribbler.yaml anymore, so Scribbler saved nothing.",
    });
  });
});

describe('describeSelection', () => {
  const { manifest } = parsed();
  const titles: Record<string, string> = { ch1: 'Chapter One' };
  const title = (id: string) => titles[id];

  it('names sections and scribbles, and ids not in the outline', () => {
    expect(describeSelection(manifest, ['draft'], title)).toBe('Draft');
    expect(describeSelection(manifest, ['ch1', 's1', 'x'], title)).toBe(
      "Chapter One, s1, 'x' (not in the outline)",
    );
  });

  it('shortens long selections and says when nothing is selected', () => {
    expect(
      describeSelection(manifest, ['draft', 'notes', 'ch1', 's1'], title),
    ).toBe('Draft, Notes and 2 more');
    expect(describeSelection(manifest, [], title)).toBe('Nothing selected');
  });
});

describe('pandoc steps for Save as Preset', () => {
  it('writes the format next to the markdown', () => {
    expect(formatOutput('exports/manuscript.md', 'docx')).toBe(
      'exports/manuscript.docx',
    );
    expect(formatOutput('out/v1.2/book.markdown', 'epub')).toBe(
      'out/v1.2/book.epub',
    );
    expect(formatOutput('exports/.hidden', 'pdf')).toBe('exports/.hidden.pdf');
    expect(formatOutput('book', 'pdf')).toBe('book.pdf');
    expect(formatStep('exports/novel.md', 'pdf')).toEqual({
      args: ['-o', 'exports/novel.pdf'],
    });
  });
});

describe('builtInFormat', () => {
  it('recognizes the steps Save as Preset makes', () => {
    expect(builtInFormat('exports/a.md', ['-o', 'exports/a.docx'])).toBe(
      'docx',
    );
    expect(
      builtInFormat('exports/a.md', formatStep('exports/a.md', 'epub').args),
    ).toBe('epub');
  });

  it('leaves every other step alone', () => {
    expect(
      builtInFormat('exports/a.md', ['-o', 'exports/b.docx']),
    ).toBeUndefined();
    expect(
      builtInFormat('exports/a.md', ['-o', 'exports/a.html']),
    ).toBeUndefined();
    expect(
      builtInFormat('exports/a.md', ['-o', 'exports/a.docx', '--toc']),
    ).toBeUndefined();
    expect(
      builtInFormat('exports/a.md', ['--output=exports/a.docx']),
    ).toBeUndefined();
  });
});

describe('presets outside exports/', () => {
  const preset = (output: string, args?: string[]) => ({
    name: output,
    select: ['draft'],
    output,
    ...(args ? { pandoc: { args } } : {}),
  });

  it('finds the first file that goes elsewhere', () => {
    expect(outsideExports(preset('exports/a.md'))).toBeUndefined();
    expect(outsideExports(preset('./exports/sub/a.md'))).toBeUndefined();
    expect(
      outsideExports(preset('exports/a.md', ['-o', 'exports/a.docx'])),
    ).toBeUndefined();
    expect(outsideExports(preset('build/a.md'))).toBe('build/a.md');
    expect(outsideExports(preset('a.md'))).toBe('a.md');
    expect(outsideExports(preset('exports/a.md', ['-o', 'build/a.docx']))).toBe(
      'build/a.docx',
    );
    expect(outsideExports(preset('exports/../a.md'))).toBe('exports/../a.md');
  });

  it('moves the markdown and the pandoc output, in every spelling', () => {
    const moved = movePresetsToExports([
      preset('build/a.md', ['-o', 'build/a.docx', '--reference-doc=build/r']),
      preset('b.md', ['-sob.epub', '--toc']),
      preset('out/deep/c.md', ['--output=out/deep/c.pdf']),
      preset('../away/d.md'),
      preset('exports/e.md', ['-d', 'build/x.yaml']),
    ]);
    expect(moved.map(({ output, pandoc }) => [output, pandoc?.args])).toEqual([
      ['exports/a.md', ['-o', 'exports/a.docx', '--reference-doc=build/r']],
      ['exports/b.md', ['-soexports/b.epub', '--toc']],
      ['exports/deep/c.md', ['--output=exports/deep/c.pdf']],
      ['exports/d.md', undefined],
      ['exports/e.md', ['-d', 'build/x.yaml']],
    ]);
    expect(moved.map(outsideExports).filter(Boolean)).toEqual([]);
  });

  it('keeps the old folder where two files would get one path', () => {
    expect(
      movePresetsToExports([
        preset('build/a.md', ['-o', 'build/a.docx']),
        preset('out/a.md'),
      ]),
    ).toMatchObject([
      {
        output: 'exports/build/a.md',
        pandoc: { args: ['-o', 'exports/build/a.docx'] },
      },
      { output: 'exports/out/a.md' },
    ]);
    // Two presets that shared one file still do.
    expect(
      movePresetsToExports([preset('build/a.md'), preset('build/a.md')]).map(
        ({ output }) => output,
      ),
    ).toEqual(['exports/a.md', 'exports/a.md']);
  });

  it('leaves a hidden folder alone, which a run refuses', () => {
    expect(movePresetsToExports([preset('.git/config')])).toEqual([
      preset('.git/config'),
    ]);
  });
});
