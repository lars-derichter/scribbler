import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseDocument } from 'yaml';
import { parseManifest } from './parse';
import { createManifest, updateManifestDocument } from './serialize';
import type { Manifest, Section } from './types';
import { moveDown } from '../tree';

const fixture = readFileSync(
  join(__dirname, '../__fixtures__/manifest/commented.yaml'),
  'utf8',
);

/** Parses `text`, applies `change` to a copy of the manifest, serializes. */
function edit(text: string, change: (manifest: Manifest) => void): string {
  const result = parseManifest(text);
  if (!result.ok) {
    throw new Error(JSON.stringify(result.errors));
  }
  const manifest = structuredClone(result.manifest);
  change(manifest);
  const output = updateManifestDocument(result.document, manifest);
  // Whatever we write must parse back to the same manifest.
  const reparsed = parseManifest(output);
  expect(reparsed.ok && reparsed.manifest).toEqual(manifest);
  return output;
}

function section(manifest: Manifest, id: string): Section {
  const found = manifest.sections.find((s) => s.id === id);
  if (!found) {
    throw new Error(`no section ${id}`);
  }
  return found;
}

function draft(manifest: Manifest): Section {
  return section(manifest, 'draft');
}

/** Replaces exactly one occurrence, failing loudly if the text is not there. */
function replaceOnce(text: string, search: string, replacement: string) {
  expect(text.split(search)).toHaveLength(2);
  return text.replace(search, replacement);
}

describe('updateManifestDocument', () => {
  it('throws a clear error for a document it cannot convert', () => {
    const result = parseManifest(fixture);
    if (!result.ok) {
      throw new Error(JSON.stringify(result.errors));
    }
    const broken = parseDocument(`note: *Storm*\n${fixture}`);
    expect(() => updateManifestDocument(broken, result.manifest)).toThrow(
      /^Cannot update scribbler\.yaml: a value, '\*[^']*', starts with \*/,
    );
  });

  it('leaves an unchanged manifest byte for byte', () => {
    expect(edit(fixture, () => {})).toBe(fixture);
  });

  it('changes one node with a one-line diff (round trip)', () => {
    const output = edit(fixture, (m) => {
      draft(m).children[0]!.children![0]!.file = 'storm.md';
    });
    expect(output).toBe(
      replaceOnce(
        fixture,
        '{ id: p2q8, file: the-storm.md }',
        '{ id: p2q8, file: storm.md }',
      ),
    );
    expect(output).toContain("# My novel's manifest.");
    expect(output).toContain('# working title');
    expect(output).toContain('# after the first pass');
    expect(output).toContain('# pushes are manual');
    expect(output).toContain('# A key from a future version');
  });

  it('changes a block node file in place', () => {
    const output = edit(fixture, (m) => {
      draft(m).children[0]!.file = 'start.md';
    });
    expect(output).toBe(
      replaceOnce(fixture, 'file: opening.md', 'file: start.md'),
    );
  });

  it('inserts a node with a one-line diff', () => {
    const output = edit(fixture, (m) => {
      draft(m).children[0]!.children!.splice(1, 0, {
        id: 'n3w1',
        file: 'new.md',
      });
    });
    expect(output).toBe(
      replaceOnce(
        fixture,
        '          - { id: m7x1',
        '          - { id: n3w1, file: new.md }\n          - { id: m7x1',
      ),
    );
  });

  it('removes a node with a one-line diff', () => {
    const output = edit(fixture, (m) => {
      draft(m).children[0]!.children!.splice(0, 1);
    });
    expect(output).toBe(
      replaceOnce(
        fixture,
        '          - { id: p2q8, file: the-storm.md }\n',
        '',
      ),
    );
  });

  it('turns a leaf into a block node when it gets children', () => {
    const output = edit(fixture, (m) => {
      draft(m).children[1]!.children = [{ id: 'c1d2', file: 'scene.md' }];
    });
    expect(output).toBe(
      replaceOnce(
        fixture,
        '      - { id: z9a0, file: chapter-two.md }\n',
        [
          '      - id: z9a0',
          '        file: chapter-two.md',
          '        children:',
          '          - { id: c1d2, file: scene.md }',
          '',
        ].join('\n'),
      ),
    );
  });

  it('turns a block node back into a flow leaf when it loses its children', () => {
    const output = edit(fixture, (m) => {
      delete draft(m).children[0]!.children;
    });
    expect(output).toBe(
      replaceOnce(
        fixture,
        [
          '      - id: k3f9',
          '        file: opening.md',
          '        children:',
          '          - { id: p2q8, file: the-storm.md }',
          '          - { id: m7x1, file: the-harbour.md }',
          '',
        ].join('\n'),
        '      - { id: k3f9, file: opening.md }\n',
      ),
    );
  });

  it('turns a flow section into a block section when it gets children', () => {
    const output = edit(fixture, (m) => {
      section(m, 'notes').children.push({ id: 'r5s6', file: 'research.md' });
    });
    expect(output).toBe(
      replaceOnce(
        fixture,
        '  - { id: notes, title: Notes, folder: notes, children: [] }\n',
        [
          '  - id: notes',
          '    title: Notes',
          '    folder: notes',
          '    children:',
          '      - { id: r5s6, file: research.md }',
          '',
        ].join('\n'),
      ),
    );
  });

  it('moves a node between sections', () => {
    const output = edit(fixture, (m) => {
      const [moved] = draft(m).children.splice(1, 1);
      section(m, 'trash').children.push({
        ...moved!,
        trashedFrom: { section: 'draft', parent: null, index: 1 },
      });
    });
    expect(output).toContain(
      [
        '  - id: trash',
        '    title: Trash',
        '    folder: trash',
        '    kind: trash',
        '    children:',
        '      - id: z9a0',
        '        file: chapter-two.md',
        '        trashedFrom: { section: draft, parent: null, index: 1 }',
        '',
      ].join('\n'),
    );
    expect(output).not.toContain('      - { id: z9a0');
  });

  it('writes long leaves in block style', () => {
    const file = `${'a-very-long-slug'.repeat(4)}.md`;
    const output = edit(fixture, (m) => {
      draft(m).children.push({ id: 'l0ng', file });
    });
    expect(output).toContain(`      - id: l0ng\n        file: ${file}\n`);
  });

  it('quotes ids that YAML would read as numbers or booleans', () => {
    const output = edit(fixture, (m) => {
      draft(m).children.push({ id: '0012', file: 'a.md' });
      draft(m).children.push({ id: 'true', file: 'b.md' });
    });
    expect(output).toContain('{ id: "0012", file: a.md }');
    expect(output).toContain('{ id: "true", file: b.md }');
  });

  it('does not refold unchanged long lines or block scalars (QC repro)', () => {
    const long =
      'This is a very long abstract that goes on and on and on past the eighty column limit for sure yes';
    const text = `version: 1
title: T
metadata:
  abstract: ${long}
  summary: >
    folded text
    more
sections:
  - { id: draft, folder: draft, children: [] }
`;
    expect(
      edit(text, (m) => {
        m.title = 'U';
      }),
    ).toBe(text.replace('title: T', 'title: U'));
  });

  it('keeps numeric ids and their comments in a round trip (QC repro)', () => {
    const text = `version: 1
title: T
sections:
  - id: draft
    folder: draft
    children:
      - id: 0012 # numeric id comment
        file: a.md
        children:
          - { id: abcd, file: b.md } # keep me
      - { id: 1e10, file: c.md }
`;
    expect(edit(text, () => {})).toBe(text);
    expect(
      edit(text, (m) => {
        m.title = 'New';
      }),
    ).toBe(text.replace('title: T', 'title: New'));
    expect(
      edit(text, (m) => {
        draft(m).children[1]!.file = 'd.md';
      }),
    ).toBe(text.replace('file: c.md', 'file: d.md'));
  });

  it('keeps comments when changing a scalar', () => {
    const output = edit(fixture, (m) => {
      m.title = 'The Storm';
      m.titleMode = 'frontmatter';
    });
    expect(output).toBe(
      fixture
        .replace(
          'title: My Novel # working title',
          'title: The Storm # working title',
        )
        .replace('titleMode: heading #', 'titleMode: frontmatter #'),
    );
  });

  it('changes one key inside a flow map', () => {
    const output = edit(fixture, (m) => {
      m.git.autosave = false;
    });
    expect(output).toBe(
      replaceOnce(
        fixture,
        'git: { autosave: true, intervalMinutes: 10 } # pushes are manual',
        'git: { autosave: false, intervalMinutes: 10 } # pushes are manual',
      ),
    );
  });

  it('does not write defaulted values that did not change', () => {
    const output = edit(fixture, (m) => {
      m.git.intervalMinutes = 5;
    });
    expect(output).toContain('git: { autosave: true, intervalMinutes: 5 }');
    expect(output).not.toContain('pullOnOpen');
  });

  it('adds and removes keys in a block map', () => {
    const output = edit(fixture, (m) => {
      m.metadata = { author: 'Lars De Richter', date: '2026' };
    });
    expect(output).toBe(
      replaceOnce(fixture, '  lang: nl-BE\n', '  date: "2026"\n'),
    );
  });

  it('appends a status', () => {
    const output = edit(fixture, (m) => {
      m.statuses.push({ id: 'done', label: 'Done', icon: 'check-all' });
    });
    expect(output).toBe(
      replaceOnce(
        fixture,
        '  - { id: final, label: Final, icon: pass-filled }\n',
        '  - { id: final, label: Final, icon: pass-filled }\n  - { id: done, label: Done, icon: check-all }\n',
      ),
    );
  });

  it('edits an export preset, numeric heading keys included', () => {
    const output = edit(fixture, (m) => {
      m.exports[0]!.headings = { baseLevel: 2, emit: { 3: true, 4: false } };
      m.exports[0]!.select = ['draft', 'notes'];
    });
    expect(output).toContain(
      '    headings: { baseLevel: 2, emit: { 3: true, 4: false } }',
    );
    expect(output).toContain('    select: [draft, notes]');
  });

  it('changes one item of a plain list in place', () => {
    const output = edit(fixture, (m) => {
      m.exports[0]!.pandoc = { args: ['-o', 'exports/novel.docx'] };
    });
    expect(output).toBe(
      replaceOnce(fixture, 'exports/manuscript.docx', 'exports/novel.docx'),
    );
  });

  it('writes a new export preset in block style', () => {
    const output = edit(fixture, (m) => {
      m.exports.push({
        name: 'Notes',
        select: ['notes'],
        output: 'exports/notes.md',
        headings: { emit: { 2: false } },
      });
    });
    expect(output).toContain(
      [
        '  - name: Notes',
        '    select: [notes]',
        '    output: exports/notes.md',
        '    headings: { emit: { 2: false } }',
      ].join('\n'),
    );
  });

  it('removes and changes unknown top-level keys', () => {
    expect(
      edit(fixture, (m) => {
        m.extra = {};
      }),
    ).not.toContain('plugins');
    expect(
      edit(fixture, (m) => {
        m.extra = { plugins: ['wordcloud', 'timeline'] };
      }),
    ).toContain('  - timeline\n');
  });

  it('adds a section', () => {
    const output = edit(fixture, (m) => {
      m.sections.splice(2, 0, {
        id: 'research',
        title: 'Research',
        folder: 'research',
        defaults: { include: false },
        children: [],
      });
    });
    expect(output).toBe(
      replaceOnce(
        fixture,
        '  - { id: trash',
        [
          '  - id: research',
          '    title: Research',
          '    folder: research',
          '    defaults: { include: false }',
          '    children: []',
          '  - { id: trash',
        ].join('\n'),
      ),
    );
  });

  it('writes only the changed part of a map missing from the file', () => {
    const output = edit('sections: [{ id: d, folder: d }]\n', (m) => {
      m.git.pullOnOpen = true;
      m.defaults.status = 'draft';
    });
    expect(output).toBe(
      'sections: [{ id: d, folder: d }]\ndefaults: { status: draft }\ngit: { pullOnOpen: true }\n',
    );
  });

  it('rewrites a flow list of sections in block style', () => {
    const output = edit('sections: [{ id: d, folder: d }]\n', (m) => {
      m.sections.push({ id: 'n', title: 'N', folder: 'n', children: [] });
    });
    expect(output).toBe(
      [
        'sections:',
        '  - { id: d, folder: d }',
        '  - { id: n, title: N, folder: n, children: [] }',
        '',
      ].join('\n'),
    );
  });

  it('writes a key that was missing from the file', () => {
    const output = edit('sections: [{ id: d, folder: d }]\n', (m) => {
      m.labels = [{ id: 'anna', label: 'POV Anna', color: 'charts.red' }];
    });
    expect(output).toBe(
      'sections: [{ id: d, folder: d }]\nlabels:\n  - { id: anna, label: POV Anna, color: charts.red }\n',
    );
  });
});

describe('targets', () => {
  it('adds targets in flow style', () => {
    const output = edit('sections: [{ id: d, folder: d }]\n', (m) => {
      m.targets = { project: 80000 };
    });
    expect(output).toBe(
      'sections: [{ id: d, folder: d }]\ntargets: { project: 80000 }\n',
    );
  });

  it('changes and removes one target', () => {
    const text =
      'targets: { project: 80000, session: 500 }\nsections: [{ id: d, folder: d }]\n';
    expect(
      edit(text, (m) => {
        m.targets.session = 750;
      }),
    ).toBe(text.replace('500', '750'));
    expect(
      edit(text, (m) => {
        delete m.targets.session;
      }),
    ).toBe(text.replace(', session: 500', ''));
  });

  it('does not write empty targets', () => {
    const text = 'sections: [{ id: d, folder: d }]\n';
    expect(
      edit(text, (m) => {
        m.title = 'Book';
      }),
    ).toBe(`${text}title: Book\n`);
  });
});

describe('unknown keys and comments on moved items', () => {
  const text = `version: 1
sections:
  - id: draft
    folder: draft
    color: blue # unknown section key
    children:
      - { id: aaaa, file: a.md, note: keep this }
      # comment before bbbb
      - id: bbbb
        file: b.md
        pinned: true
        children:
          - { id: dddd, file: d.md, note: nested } # trailing comment
      - { id: cccc, file: c.md }
  - { id: notes, folder: notes, children: [], icon: book }
statuses:
  - { id: todo, label: To do, icon: circle-outline, hint: first }
  - { id: done, label: Done, icon: check }
exports:
  - name: A
    select: [draft]
    output: a.md
    owner: lars
  - { name: B, select: [notes], output: b.md }
`;

  it('keeps unknown keys through tree.moveDown (QC repro, verbatim)', () => {
    const qc = `version: 1
sections:
  - id: draft
    folder: draft
    children:
      - { id: aaaa, file: a.md, note: keep this }
      - { id: bbbb, file: b.md }
      - { id: cccc, file: c.md }
    color: blue
`;
    const output = edit(qc, (m) => {
      m.sections = moveDown(m.sections, ['aaaa']);
    });
    expect(output).toBe(
      qc.replace(
        '      - { id: aaaa, file: a.md, note: keep this }\n      - { id: bbbb, file: b.md }\n',
        '      - { id: bbbb, file: b.md }\n      - { id: aaaa, file: a.md, note: keep this }\n',
      ),
    );
  });

  it('keeps an unknown node key through moveDown (QC repro)', () => {
    const output = edit(text, (m) => {
      const [first] = draft(m).children.splice(0, 1);
      draft(m).children.splice(1, 0, first!);
    });
    expect(output).toContain('{ id: aaaa, file: a.md, note: keep this }');
    expect(output).toContain('# comment before bbbb');
    expect(output.indexOf('id: aaaa')).toBeGreaterThan(
      output.indexOf('id: bbbb'),
    );
  });

  it('keeps unknown keys and comments when a node moves to another section', () => {
    const output = edit(text, (m) => {
      const bbbb = draft(m).children.splice(1, 1)[0]!;
      section(m, 'notes').children.push(bbbb);
    });
    expect(output).toContain(
      [
        '  - id: notes',
        '    folder: notes',
        '    children:',
        '      # comment before bbbb',
        '      - id: bbbb',
        '        file: b.md',
        '        pinned: true',
        '        children:',
        '          - { id: dddd, file: d.md, note: nested } # trailing comment',
        '    icon: book',
      ].join('\n'),
    );
  });

  it('keeps unknown keys when a node changes parent and style', () => {
    const output = edit(text, (m) => {
      const dddd = draft(m).children[1]!.children!.splice(0, 1)[0]!;
      delete draft(m).children[1]!.children;
      draft(m).children[0]!.children = [dddd];
    });
    expect(output).toContain(
      [
        '      - id: aaaa',
        '        file: a.md',
        '        note: keep this',
        '        children:',
        '          - { id: dddd, file: d.md, note: nested } # trailing comment',
      ].join('\n'),
    );
    expect(output).toContain('      - { id: bbbb, file: b.md, pinned: true }');
  });

  it('keeps unknown keys when a node is edited', () => {
    const output = edit(text, (m) => {
      draft(m).children[0]!.file = 'z.md';
      section(m, 'draft').title = 'Manuscript';
    });
    expect(output).toContain('{ id: aaaa, file: z.md, note: keep this }');
    expect(output).toContain('color: blue # unknown section key');
  });

  it('keeps unknown keys on reordered sections, statuses and presets', () => {
    const output = edit(text, (m) => {
      m.sections.reverse();
      m.statuses.reverse();
      m.exports.reverse();
    });
    expect(output).toContain('color: blue # unknown section key');
    expect(output).toContain('icon: book');
    expect(output).toContain(
      '{ id: todo, label: To do, icon: circle-outline, hint: first }',
    );
    expect(output).toContain('owner: lars');
    expect(output.indexOf('name: B')).toBeLessThan(output.indexOf('name: A'));
  });

  it('keeps unknown preset keys when a preset changes', () => {
    const output = edit(text, (m) => {
      m.exports[0]!.output = 'exports/a.md';
      m.exports[0]!.headings = { sectionTitles: true };
    });
    expect(output).toContain('    owner: lars');
    expect(output).toContain('    headings: { sectionTitles: true }');
  });

  it('writes and removes yamlHeader and metadata on a preset', () => {
    const added = edit(text, (m) => {
      m.exports[1]!.yamlHeader = false;
      m.exports[1]!.links = 'text';
      m.exports[1]!.critic = 'accept';
      m.exports[1]!.metadata = { lang: 'nl-BE', title: 'Notes: all of them' };
    });
    expect(added).toContain(
      '  - name: B\n    select: [notes]\n    output: b.md\n    yamlHeader: false\n    links: text\n    critic: accept\n    metadata: { lang: nl-BE, title: "Notes: all of them" }\n',
    );
    const removed = edit(added, (m) => {
      delete m.exports[1]!.yamlHeader;
      delete m.exports[1]!.links;
      delete m.exports[1]!.critic;
      delete m.exports[1]!.metadata;
    });
    expect(removed).not.toContain('yamlHeader');
    expect(removed).not.toContain('links:');
    expect(removed).not.toContain('critic:');
    expect(removed).not.toContain('Notes: all');
  });

  it('keeps unknown keys through trash and restore', () => {
    const withTrash = `${text.replace('statuses:', '  - { id: trash, folder: trash, kind: trash, children: [] }\nstatuses:')}`;
    const trashed = edit(withTrash, (m) => {
      const aaaa = draft(m).children.splice(0, 1)[0]!;
      aaaa.trashedFrom = { section: 'draft', parent: null, index: 0 };
      section(m, 'trash').children.push(aaaa);
    });
    expect(trashed).toContain('note: keep this');
    const restored = edit(trashed, (m) => {
      const aaaa = section(m, 'trash').children.splice(0, 1)[0]!;
      delete aaaa.trashedFrom;
      draft(m).children.unshift(aaaa);
    });
    expect(restored).toContain('{ id: aaaa, file: a.md, note: keep this }');
  });
});

describe('createManifest', () => {
  it('produces a valid manifest with the three standard sections', () => {
    const text = createManifest({ title: 'My Novel' });
    const result = parseManifest(text);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.manifest.title).toBe('My Novel');
    expect(result.manifest.sections).toEqual([
      { id: 'draft', title: 'Draft', folder: 'draft', children: [] },
      { id: 'notes', title: 'Notes', folder: 'notes', children: [] },
      {
        id: 'trash',
        title: 'Trash',
        folder: 'trash',
        kind: 'trash',
        children: [],
      },
    ]);
    expect(text).toMatch(/^# Scribbler project manifest/);
    expect(text).not.toMatch(/—/);
  });

  it.each([
    ['true', 'title: "true"'],
    ['Part 1: The Storm', 'title: "Part 1: The Storm"'],
    ['  spaced\n out  ', 'title: spaced out'],
    ['', 'title: Untitled'],
  ])('writes the title %j safely', (title, line) => {
    const text = createManifest({ title });
    expect(text).toContain(`${line}\n`);
    const result = parseManifest(text);
    expect(result.ok).toBe(true);
  });

  it('turns autosave on, with every git setting spelled out', () => {
    const result = parseManifest(createManifest({ title: 'X' }));
    expect(result.ok && result.manifest.git).toEqual({
      autosave: true,
      intervalMinutes: 10,
      pushOnSavePoint: false,
      pullOnOpen: false,
    });
  });

  it('writes changed git settings in place', () => {
    const output = edit(createManifest({ title: 'X' }), (m) => {
      m.git = {
        autosave: false,
        intervalMinutes: 5,
        pushOnSavePoint: true,
        pullOnOpen: true,
      };
    });
    expect(output).toContain(
      'git:\n  autosave: false\n  intervalMinutes: 5\n  pushOnSavePoint: true\n  pullOnOpen: true\n',
    );
  });

  it('sets the wrap width to 76 columns', () => {
    const result = parseManifest(createManifest({ title: 'X' }));
    expect(result.ok && result.manifest.wrap).toBe(76);
  });

  it('changes, adds and removes the wrap width', () => {
    const text = createManifest({ title: 'X' });
    expect(
      edit(text, (m) => {
        m.wrap = 72;
      }),
    ).toContain('\nwrap: 72\n');
    const without = edit(text, (m) => {
      delete m.wrap;
    });
    expect(without).not.toMatch(/^wrap:/m);
    expect(
      edit(without, (m) => {
        m.wrap = 80;
      }),
    ).toMatch(/^wrap: 80$/m);
  });

  it('counts the draft section in the word count', () => {
    const text = createManifest({ title: 'X' });
    const result = parseManifest(text);
    expect(result.ok && result.manifest.inWordCount).toEqual(['draft']);
    expect(text).toMatch(/today's session.*\ninWordCount: \[draft\]$/m);
  });

  it('changes, adds and removes the sections in the word count', () => {
    const text = createManifest({ title: 'X' });
    const both = edit(text, (m) => {
      m.inWordCount = ['draft', 'notes'];
    });
    // The comment above the key stays.
    expect(both).toMatch(/today's session.*\ninWordCount: \[draft, notes\]$/m);
    const without = edit(text, (m) => {
      delete m.inWordCount;
    });
    expect(without).not.toMatch(/^inWordCount:/m);
    expect(
      edit(without, (m) => {
        m.inWordCount = ['notes'];
      }),
    ).toMatch(/^inWordCount:/m);
  });

  it('round-trips without changes', () => {
    const text = createManifest({ title: 'X' });
    expect(edit(text, () => {})).toBe(text);
  });
});
