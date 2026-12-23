import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { manifestFromValue, parseManifest, type ParseResult } from './parse';
import { DEFAULT_STATUSES } from './types';
import { stringifyYaml } from '../yamlText';

const fixture = readFileSync(
  join(__dirname, '../__fixtures__/manifest/commented.yaml'),
  'utf8',
);

const MINIMAL = `sections:
  - { id: draft, title: Draft, folder: draft, children: [] }
`;

function ok(result: ParseResult) {
  if (!result.ok) {
    throw new Error(`Expected ok, got ${JSON.stringify(result.errors)}`);
  }
  return result.manifest;
}

function errors(text: string) {
  const result = parseManifest(text);
  if (result.ok) {
    throw new Error('Expected errors');
  }
  return result.errors;
}

function messages(text: string): string[] {
  return errors(text).map((error) => error.message);
}

describe('parseManifest', () => {
  it('parses the commented fixture', () => {
    const result = parseManifest(fixture);
    const manifest = ok(result);
    expect(manifest.title).toBe('My Novel');
    expect(manifest.titleMode).toBe('heading');
    expect(manifest.metadata).toEqual({
      author: 'Lars De Richter',
      lang: 'nl-BE',
    });
    expect(manifest.defaults).toEqual({ status: 'todo', include: true });
    expect(manifest.labels).toEqual([
      { id: 'anna', label: 'POV Anna', color: 'charts.red' },
    ]);
    expect(manifest.sections.map((s) => s.id)).toEqual([
      'draft',
      'notes',
      'trash',
    ]);
    expect(manifest.sections[0]).toEqual({
      id: 'draft',
      title: 'Draft',
      folder: 'draft',
      defaults: {},
      children: [
        {
          id: 'k3f9',
          file: 'opening.md',
          children: [
            { id: 'p2q8', file: 'the-storm.md' },
            { id: 'm7x1', file: 'the-harbour.md' },
          ],
        },
        { id: 'z9a0', file: 'chapter-two.md' },
      ],
    });
    expect(manifest.sections[2]?.kind).toBe('trash');
    expect(manifest.exports).toEqual([
      {
        name: 'Full manuscript',
        select: ['draft'],
        output: 'exports/manuscript.md',
        headings: { baseLevel: 1, emit: { 3: false } },
        pandoc: { args: ['-o', 'exports/manuscript.docx'] },
      },
    ]);
    expect(manifest.git).toEqual({
      autosave: true,
      intervalMinutes: 10,
      pushOnSavePoint: false,
      pullOnOpen: false,
    });
    expect(result.ok && stringifyYaml(result.document)).toBe(fixture);
  });

  it('keeps unknown top-level keys', () => {
    expect(ok(parseManifest(fixture)).extra).toEqual({
      plugins: ['wordcloud'],
    });
  });

  it('fills in defaults for a minimal manifest', () => {
    const manifest = ok(parseManifest(MINIMAL));
    expect(manifest).toEqual({
      version: 1,
      title: 'Untitled',
      titleMode: 'heading',
      metadata: {},
      defaults: {},
      statuses: DEFAULT_STATUSES,
      labels: [],
      sections: [
        { id: 'draft', title: 'Draft', folder: 'draft', children: [] },
      ],
      exports: [],
      targets: {},
      git: {
        autosave: true,
        intervalMinutes: 10,
        pushOnSavePoint: false,
        pullOnOpen: false,
      },
      extra: {},
    });
  });

  it('reads the git settings, with defaults for missing keys', () => {
    expect(
      ok(
        parseManifest(
          `git: { autosave: false, intervalMinutes: 2.5, pushOnSavePoint: true, pullOnOpen: true }\n${MINIMAL}`,
        ),
      ).git,
    ).toEqual({
      autosave: false,
      intervalMinutes: 2.5,
      pushOnSavePoint: true,
      pullOnOpen: true,
    });
    expect(
      ok(parseManifest(`git: { pullOnOpen: true }\n${MINIMAL}`)).git,
    ).toEqual({
      autosave: true,
      intervalMinutes: 10,
      pushOnSavePoint: false,
      pullOnOpen: true,
    });
    expect(ok(parseManifest(`git:\n${MINIMAL}`)).git.autosave).toBe(true);
  });

  it('reads project and session targets', () => {
    expect(
      ok(parseManifest(`targets: { project: 80000, session: 500 }\n${MINIMAL}`))
        .targets,
    ).toEqual({ project: 80000, session: 500 });
    expect(
      ok(parseManifest(`targets: { session: 500 }\n${MINIMAL}`)).targets,
    ).toEqual({ session: 500 });
    expect(ok(parseManifest(`targets:\n${MINIMAL}`)).targets).toEqual({});
  });

  it('reads the wrap width', () => {
    expect(ok(parseManifest(`wrap: 76\n${MINIMAL}`)).wrap).toBe(76);
    expect(ok(parseManifest(MINIMAL))).not.toHaveProperty('wrap');
    expect(ok(parseManifest(`wrap:\n${MINIMAL}`))).not.toHaveProperty('wrap');
  });

  it.each(['19', '201', '76.5', 'wide', '[76]'])(
    'refuses the wrap width %s',
    (value) => {
      expect(errors(`wrap: ${value}\n${MINIMAL}`)).toEqual([
        {
          message: 'wrap must be a whole number of columns from 20 to 200',
          line: 1,
        },
      ]);
    },
  );

  it('reads the sections in the word count', () => {
    expect(
      ok(parseManifest(`inWordCount: [draft, notes]\n${MINIMAL}`)).inWordCount,
    ).toEqual(['draft', 'notes']);
    expect(
      ok(parseManifest(`inWordCount: []\n${MINIMAL}`)).inWordCount,
    ).toEqual([]);
    expect(ok(parseManifest(MINIMAL))).not.toHaveProperty('inWordCount');
    expect(ok(parseManifest(`inWordCount:\n${MINIMAL}`))).not.toHaveProperty(
      'inWordCount',
    );
  });

  it.each(['draft', '{ draft: true }', '[[draft]]'])(
    'refuses inWordCount %s',
    (value) => {
      expect(errors(`inWordCount: ${value}\n${MINIMAL}`)).toEqual([
        {
          message: 'inWordCount must be a list of section ids, such as [draft]',
          line: 1,
        },
      ]);
    },
  );

  it('accepts label none in defaults', () => {
    const manifest = ok(
      parseManifest(`sections:
  - { id: draft, folder: draft, defaults: { label: none } }
`),
    );
    expect(manifest.sections[0]?.defaults).toEqual({ label: 'none' });
  });

  it('does not share the default status objects', () => {
    const manifest = ok(parseManifest(MINIMAL));
    expect(manifest.statuses[0]).not.toBe(DEFAULT_STATUSES[0]);
  });

  it('defaults optional fields of statuses, labels and sections', () => {
    const manifest = ok(
      parseManifest(`statuses: [{ id: wip }]
labels: [{ id: red }]
sections:
  - { id: draft, folder: draft/ }
`),
    );
    expect(manifest.statuses).toEqual([
      { id: 'wip', label: 'wip', icon: 'circle-outline' },
    ]);
    expect(manifest.labels).toEqual([
      { id: 'red', label: 'red', color: 'foreground' },
    ]);
    expect(manifest.sections[0]).toEqual({
      id: 'draft',
      title: 'draft',
      folder: 'draft',
      children: [],
    });
  });

  it('keeps the source text of numeric ids', () => {
    const manifest = ok(
      parseManifest(`sections:
  - id: draft
    folder: draft
    children:
      - { id: 0012, file: a.md }
      - { id: 1e10, file: b.md }
`),
    );
    expect(manifest.sections[0]?.children.map((n) => n.id)).toEqual([
      '0012',
      '1e10',
    ]);
  });

  it('accepts numeric titles', () => {
    expect(ok(parseManifest(`title: 1984\n${MINIMAL}`)).title).toBe('1984');
  });

  it('drops empty children lists', () => {
    const manifest = ok(
      parseManifest(`sections:
  - id: draft
    folder: draft
    children:
      - { id: a1, file: a.md, children: [] }
`),
    );
    expect(manifest.sections[0]?.children[0]).toEqual({
      id: 'a1',
      file: 'a.md',
    });
  });

  it('reads trashedFrom', () => {
    const manifest = ok(
      parseManifest(`sections:
  - id: trash
    folder: trash
    kind: trash
    children:
      - { id: a1, file: a.md, trashedFrom: { section: draft, parent: null, index: 2 } }
      - { id: b2, file: b.md, trashedFrom: { section: draft, index: 0 } }
      - { id: c3, file: c.md, trashedFrom: { section: draft, parent: k3f9, index: 1 } }
`),
    );
    expect(manifest.sections[0]?.children.map((n) => n.trashedFrom)).toEqual([
      { section: 'draft', parent: null, index: 2 },
      { section: 'draft', parent: null, index: 0 },
      { section: 'draft', parent: 'k3f9', index: 1 },
    ]);
  });

  it('reads section titles, yamlHeader and metadata of a preset', () => {
    const manifest = ok(
      parseManifest(`exports:
  - name: Book
    select: [draft]
    output: exports/book.md
    headings: { baseLevel: 2, sectionTitles: true }
    yamlHeader: false
    links: text
    metadata: { lang: nl-BE, toc: true }
${MINIMAL}`),
    );
    expect(manifest.exports).toEqual([
      {
        name: 'Book',
        select: ['draft'],
        output: 'exports/book.md',
        headings: { baseLevel: 2, sectionTitles: true },
        yamlHeader: false,
        links: 'text',
        metadata: { lang: 'nl-BE', toc: true },
      },
    ]);
  });

  it('refuses a links value other than crossref or text', () => {
    const result = errors(`exports:
  - name: Book
    select: [draft]
    output: exports/book.md
    links: wiki
${MINIMAL}`);
    expect(result.map((error) => error.message)).toContain(
      "Export preset 'Book' has an invalid links value; expected crossref or text",
    );
  });

  it('reads what a preset makes of CriticMarkup', () => {
    for (const critic of ['accept', 'reject', 'keep'] as const) {
      const manifest = ok(
        parseManifest(`exports:
  - name: Book
    select: [draft]
    output: exports/book.md
    critic: ${critic}
${MINIMAL}`),
      );
      expect(manifest.exports[0]?.critic).toBe(critic);
    }
  });

  it('reads critic: word only with a pandoc step that writes a .docx', () => {
    const preset = (pandoc: string) => `exports:
  - name: Book
    select: [draft]
    output: exports/book.md
    critic: word
${pandoc}${MINIMAL}`;
    const manifest = ok(
      parseManifest(preset('    pandoc: { args: [-o, exports/Book.DOCX] }\n')),
    );
    expect(manifest.exports[0]?.critic).toBe('word');
    const message =
      "Export preset 'Book' has critic: word, which needs a pandoc step that writes a .docx file, such as pandoc: { args: [-o, exports/book.docx] }";
    expect(errors(preset('')).map((error) => error.message)).toContain(message);
    expect(
      errors(preset('    pandoc: { args: [-o, exports/book.epub] }\n')).map(
        (error) => error.message,
      ),
    ).toContain(message);
  });

  it('refuses a critic value it does not know', () => {
    const result = errors(`exports:
  - name: Book
    select: [draft]
    output: exports/book.md
    critic: yes
${MINIMAL}`);
    expect(result.map((error) => error.message)).toContain(
      "Export preset 'Book' has an invalid critic value; expected accept, reject, keep, word",
    );
  });

  describe('errors', () => {
    it('reports YAML syntax errors with a line', () => {
      const result = errors('title: a\ntitle: b\nsections: []\n');
      expect(result[0]?.message).toMatch(/^YAML syntax error: /);
      expect(result[0]?.message).not.toMatch(/line \d/);
      expect(result[0]?.line).toBe(2);
    });

    it('reports YAML that cannot be converted instead of throwing', () => {
      const alias = errors(`title: *Storm*\n${MINIMAL}`);
      expect(alias).toHaveLength(1);
      expect(alias[0]?.message).toMatch(
        /^YAML error: a value, '\*[^']*', starts with \*.*Put quotes around/,
      );
      const bomb = [
        'a: &a [x, x, x, x, x, x, x, x, x, x]',
        'b: &b [*a, *a, *a, *a, *a, *a, *a, *a, *a, *a]',
        'c: &c [*b, *b, *b, *b, *b, *b, *b, *b, *b, *b]',
        'd: &d [*c, *c, *c, *c, *c, *c, *c, *c, *c, *c]',
        'e: [*d, *d, *d, *d, *d, *d, *d, *d, *d, *d]',
      ].join('\n');
      expect(messages(`${bomb}\n${MINIMAL}`)[0]).toMatch(
        /^YAML error: it repeats YAML references/,
      );
    });

    it('rejects an empty file', () => {
      expect(messages('')).toContain('The manifest is empty');
    });

    it('rejects a non-map root', () => {
      expect(messages('- a\n- b\n')).toContain(
        'The manifest must be a map of keys and values',
      );
    });

    it('requires sections', () => {
      expect(messages('title: x\n')).toEqual(['The manifest has no sections']);
    });

    it('reports a section without folder, with its line', () => {
      const result = errors(`title: x
sections:
  - { id: notes, folder: notes }
  - id: draft
    title: Draft
`);
      expect(result).toEqual([
        { message: "Section 'draft' has no folder", line: 4 },
      ]);
    });

    it('reports duplicate node ids at the duplicate', () => {
      const result = errors(`sections:
  - id: draft
    folder: draft
    children:
      - { id: k3f9, file: a.md }
      - id: x1
        file: b.md
        children:
          - { id: k3f9, file: c.md }
`);
      expect(result).toEqual([
        { message: "Duplicate node id 'k3f9'", line: 9 },
      ]);
    });

    it('reports unknown statuses and labels in defaults', () => {
      expect(
        messages(`defaults: { status: wip, label: blue }\n${MINIMAL}`),
      ).toEqual([
        "Unknown status 'wip' in defaults",
        "Unknown label 'blue' in defaults",
      ]);
    });

    it('rejects invalid targets', () => {
      expect(
        messages(`targets: { project: -5, session: lots }\n${MINIMAL}`),
      ).toEqual([
        'targets project must be a whole number of words above 0',
        'targets session must be a whole number of words above 0',
      ]);
      expect(messages(`targets: 500\n${MINIMAL}`)).toEqual([
        'targets must be a map, such as { project: 80000 }',
      ]);
    });

    it('reserves the label id none', () => {
      expect(
        messages(`labels:\n  - { id: none, label: Nobody }\n${MINIMAL}`),
      ).toEqual([
        "The label id 'none' is reserved: label: none means no label. Use another id",
      ]);
    });

    it('reserves ids that start with $ for the pickers', () => {
      expect(
        messages(
          `labels:\n  - { id: $new, label: New }\nstatuses:\n  - { id: $inherit, label: Inherit }\n${MINIMAL}`,
        ),
      ).toEqual([
        "The status id '$inherit' starts with $, which is reserved for Scribbler. Use another id",
        "The label id '$new' starts with $, which is reserved for Scribbler. Use another id",
      ]);
      // Plain new and inherit are ordinary ids.
      const parsed = parseManifest(
        `labels:\n  - { id: new, label: New, color: charts.red }\nstatuses:\n  - { id: inherit, label: Inherit, icon: circle }\n${MINIMAL}`,
      );
      expect(parsed.ok).toBe(true);
    });

    it('reports unknown statuses in section defaults', () => {
      expect(
        messages(`sections:
  - { id: draft, folder: draft, defaults: { status: wip } }
`),
      ).toEqual(["Unknown status 'wip' in defaults of section 'draft'"]);
    });

    it('checks the types of cascading defaults', () => {
      expect(
        messages(
          `defaults: { status: 1, label: true, include: yes }\n${MINIMAL}`,
        ),
      ).toEqual([
        'status in defaults must be text',
        'label in defaults must be text',
        'include in defaults must be true or false',
      ]);
      expect(messages(`defaults: [a]\n${MINIMAL}`)).toEqual([
        'Defaults must be a map',
      ]);
    });

    it('collects several errors at once', () => {
      expect(
        messages(`version: 2
titleMode: chapters
sections:
  - { id: draft }
  - { id: draft, folder: other }
`),
      ).toEqual([
        'This manifest uses version 2, but this version of Scribbler reads version 1. Update the extension.',
        "Unknown titleMode 'chapters'; use heading or frontmatter",
        "Section 'draft' has no folder",
        "Duplicate section id 'draft'",
      ]);
    });

    it.each([
      ['version: x', 'version must be a whole number, such as 1'],
      ['version: 1.5', 'version must be a whole number, such as 1'],
      ['title: [a]', 'title must be text'],
      [
        'titleMode: [a]',
        'Unknown titleMode \'["a"]\'; use heading or frontmatter',
      ],
      ['metadata: [a]', 'metadata must be a map of keys and values'],
      ['statuses: []', 'statuses must list at least one status'],
      ['statuses: x', 'statuses must be a list'],
      ['statuses: [x]', 'Each status must be a map with an id'],
      ['statuses: [{ label: x }]', 'A status has no id'],
      ['statuses: [{ id: a }, { id: a }]', "Duplicate status id 'a'"],
      ['statuses: [{ id: a, icon: [x] }]', "icon of status 'a' must be text"],
      ['labels: [{ id: a, label: {} }]', "label of label 'a' must be text"],
      ['labels: [{ id: a, color: true }]', "color of label 'a' must be text"],
      ['labels: [{ id: a }, { id: a }]', "Duplicate label id 'a'"],
      ['git: x', 'git must be a map'],
      ['git: { autosave: yes }', 'git autosave must be true or false'],
      [
        'git: { intervalMinutes: 0 }',
        'git intervalMinutes must be a number from 1 to 1440 (a day)',
      ],
      [
        'git: { intervalMinutes: 0.5 }',
        'git intervalMinutes must be a number from 1 to 1440 (a day)',
      ],
      [
        'git: { intervalMinutes: 1441 }',
        'git intervalMinutes must be a number from 1 to 1440 (a day)',
      ],
      [
        'git: { intervalMinutes: 99999999 }',
        'git intervalMinutes must be a number from 1 to 1440 (a day)',
      ],
      [
        'git: { intervalMinutes: .inf }',
        'git intervalMinutes must be a number from 1 to 1440 (a day)',
      ],
      ['exports: x', 'exports must be a list'],
      ['exports: [x]', 'Export preset 1 must be a map'],
      ['exports: [{ select: [], output: o }]', 'Export preset 1 has no name'],
      [
        'exports: [{ name: a, output: o }]',
        "Export preset 'a' needs a select list of section or scribble ids",
      ],
      [
        'exports: [{ name: a, select: [] }]',
        "Export preset 'a' has no output path",
      ],
      [
        'exports: [{ name: a, select: [], output: o }, { name: a, select: [], output: o }]',
        "Duplicate export preset name 'a'",
      ],
      [
        'exports: [{ name: a, select: [], output: o, headings: { baseLevel: 7 } }]',
        "Export preset 'a' has invalid headings; expected { baseLevel: 1-6, emit: { depth: true/false }, sectionTitles: true/false }",
      ],
      [
        'exports: [{ name: a, select: [], output: o, headings: { emit: { x: false } } }]',
        "Export preset 'a' has invalid headings; expected { baseLevel: 1-6, emit: { depth: true/false }, sectionTitles: true/false }",
      ],
      [
        'exports: [{ name: a, select: [], output: o, headings: { emit: [] } }]',
        "Export preset 'a' has invalid headings; expected { baseLevel: 1-6, emit: { depth: true/false }, sectionTitles: true/false }",
      ],
      [
        'exports: [{ name: a, select: [], output: o, headings: x }]',
        "Export preset 'a' has invalid headings; expected { baseLevel: 1-6, emit: { depth: true/false }, sectionTitles: true/false }",
      ],
      [
        'exports: [{ name: a, select: [], output: o, pandoc: { args: [{}] } }]',
        "Export preset 'a' has invalid pandoc settings; expected { args: [...] }",
      ],
      [
        'exports: [{ name: a, select: [], output: o, headings: { sectionTitles: 1 } }]',
        "Export preset 'a' has invalid headings; expected { baseLevel: 1-6, emit: { depth: true/false }, sectionTitles: true/false }",
      ],
      [
        'exports: [{ name: a, select: [], output: o, yamlHeader: no }]',
        "Export preset 'a' has an invalid yamlHeader; expected true or false",
      ],
      [
        'exports: [{ name: a, select: [], output: o, metadata: [x] }]',
        "Export preset 'a' has invalid metadata; expected a map of keys and values",
      ],
      [
        'exports: [{ name: a, select: [], output: o, pandoc: x }]',
        "Export preset 'a' has invalid pandoc settings; expected { args: [...] }",
      ],
    ])('rejects %s', (line, message) => {
      expect(messages(`${line}\n${MINIMAL}`)).toEqual([message]);
    });

    it.each([
      ['sections: x', 'sections must be a list'],
      ['sections: [x]', 'Section 1 must be a map'],
      ['sections: [{ folder: a }]', 'Section 1 has no id'],
      [
        'sections: [{ id: a, folder: 3 }]',
        "Folder of section 'a' must be text",
      ],
      [
        'sections: [{ id: a, folder: ../x }]',
        "Section 'a' has an invalid folder '../x'; use a folder inside the project",
      ],
      [
        'sections: [{ id: a, folder: /abs }]',
        "Section 'a' has an invalid folder '/abs'; use a folder inside the project",
      ],
      [
        "sections: [{ id: a, folder: 'C:\\x' }]",
        "Section 'a' has an invalid folder 'C:\\x'; use a folder inside the project",
      ],
      [
        'sections: [{ id: a, folder: .git }]',
        "Section 'a' has an invalid folder '.git'; a folder whose name starts with a dot is hidden, and Scribbler won't write there",
      ],
      [
        'sections: [{ id: a, folder: book/.vscode/x }]',
        "Section 'a' has an invalid folder 'book/.vscode/x'; a folder whose name starts with a dot is hidden, and Scribbler won't write there",
      ],
      [
        'sections: [{ id: a, folder: x }, { id: b, folder: X/ }]',
        "Sections 'a' and 'b' use the same folder 'X'",
      ],
      [
        'sections: [{ id: a, folder: a, kind: bin }]',
        "Unknown kind 'bin' for section 'a'; the only kind is trash",
      ],
      [
        'sections: [{ id: a, folder: a, kind: trash }, { id: b, folder: b, kind: trash }]',
        "Sections 'a' and 'b' are both trash; only one trash section is allowed",
      ],
      [
        'sections: [{ id: a, folder: a, title: [x] }]',
        "title of section 'a' must be text",
      ],
      [
        'sections: [{ id: a, folder: a, children: x }]',
        "children in section 'a' must be a list",
      ],
      [
        'sections: [{ id: a, folder: a, children: [x] }]',
        "Expected a scribble with an id and a file in section 'a'",
      ],
      [
        'sections: [{ id: a, folder: a, children: [{ file: x.md }] }]',
        "A scribble in section 'a' has no id",
      ],
      [
        'sections: [{ id: a, folder: a, children: [{ id: n1 }] }]',
        "Scribble 'n1' has no file",
      ],
      [
        'sections: [{ id: a, folder: a, children: [{ id: n1, file: 3 }] }]',
        "File of scribble 'n1' must be text",
      ],
      [
        'sections: [{ id: a, folder: a, children: [{ id: n1, file: x/y.md }] }]',
        "Scribble 'n1' has an invalid file name 'x/y.md'; files live directly in the section folder",
      ],
      [
        "sections: [{ id: a, folder: a, children: [{ id: n1, file: '.notes.md' }] }]",
        "Scribble 'n1' has an invalid file name '.notes.md'; a file whose name starts with a dot is hidden, and Scribbler won't write there",
      ],
      [
        "sections: [{ id: a, folder: a, children: [{ id: n1, file: '._chapter.md' }] }]",
        "Scribble 'n1' has an invalid file name '._chapter.md'; a file whose name starts with a dot is hidden, and Scribbler won't write there",
      ],
      [
        'sections: [{ id: a, folder: a, children: [{ id: n1, file: x.md }, { id: n2, file: X.md }] }]',
        "Duplicate file 'X.md' in section 'a'",
      ],
      [
        'sections: [{ id: a, folder: a, children: [{ id: a, file: x.md }] }]',
        "Node id 'a' is also used by a section",
      ],
      [
        'sections: [{ id: a, folder: a, children: [{ id: n1, file: x.md, trashedFrom: { section: a } }] }]',
        "Scribble 'n1' has an invalid trashedFrom; expected { section, parent, index }",
      ],
      [
        'sections: [{ id: a, folder: a, children: [{ id: n1, file: x.md, trashedFrom: x }] }]',
        "Scribble 'n1' has an invalid trashedFrom; expected { section, parent, index }",
      ],
    ])('rejects %s', (text, message) => {
      expect(messages(text)).toEqual([message]);
    });

    it('normalizes . segments before comparing folders (QC repro)', () => {
      expect(
        messages(`sections:
  - { id: a, folder: ./draft }
  - { id: b, folder: draft }
  - { id: c, folder: . }
`),
      ).toEqual([
        "Sections 'a' and 'b' use the same folder 'draft'",
        "Section 'c' has an invalid folder '.'; use a folder inside the project",
      ]);
    });

    it.each(['./', './/.', '/', 'a/../b'])(
      'rejects the folder %j',
      (folder) => {
        expect(messages(`sections: [{ id: a, folder: '${folder}' }]`)).toEqual([
          `Section 'a' has an invalid folder '${folder}'; use a folder inside the project`,
        ]);
      },
    );

    it('stores the normalized folder', () => {
      const result = parseManifest(
        "sections: [{ id: a, folder: './parts//one/./' }]",
      );
      expect(result.ok && result.manifest.sections[0]?.folder).toBe(
        'parts/one',
      );
    });

    it('allows the same file name in different sections', () => {
      ok(
        parseManifest(`sections:
  - { id: a, folder: a, children: [{ id: n1, file: x.md }] }
  - { id: b, folder: b, children: [{ id: n2, file: x.md }] }
`),
      );
    });
  });
});

describe('manifestFromValue', () => {
  it('works without source information', () => {
    const { manifest, errors } = manifestFromValue({
      sections: [
        { id: 'd', folder: 'd', children: [{ id: 12, file: 'a.md' }] },
      ],
    });
    expect(errors).toEqual([]);
    expect(manifest.sections[0]?.children[0]?.id).toBe('12');
  });

  it('reports errors without lines', () => {
    expect(manifestFromValue({ sections: [{ id: 'd' }] }).errors).toEqual([
      { message: "Section 'd' has no folder" },
    ]);
  });
});
