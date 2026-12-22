import { describe, expect, it } from 'vitest';
import type { Section } from './manifest/types';
import {
  countedSections,
  countedSuffix,
  formatNumber,
  formatPercent,
  progress,
  projectWords,
  scribbleAccessibleLabel,
  scribbleDescription,
  sectionDescription,
  withSectionCounted,
  wordTotals,
} from './words';

const sections: Section[] = [
  {
    id: 'draft',
    title: 'Draft',
    folder: 'draft',
    children: [
      {
        id: 'a',
        file: 'a.md',
        children: [
          { id: 'b', file: 'b.md', children: [{ id: 'c', file: 'c.md' }] },
          { id: 'd', file: 'd.md' },
        ],
      },
      { id: 'e', file: 'e.md' },
    ],
  },
  { id: 'notes', title: 'Notes', folder: 'notes', children: [] },
  {
    id: 'trash',
    title: 'Trash',
    folder: 'trash',
    kind: 'trash',
    children: [{ id: 't', file: 't.md' }],
  },
];

const words: Record<string, number> = {
  a: 1,
  b: 10,
  c: 100,
  d: 1000,
  e: 5,
  t: 7,
};

describe('wordTotals', () => {
  const totals = wordTotals(sections, (id) => words[id] ?? 0);

  it('adds up subtrees', () => {
    expect(totals.nodes.get('a')).toBe(1111);
    expect(totals.nodes.get('b')).toBe(110);
    expect(totals.nodes.get('c')).toBe(100);
    expect(totals.nodes.get('e')).toBe(5);
  });

  it('adds up sections', () => {
    expect(totals.sections.get('draft')).toBe(1116);
    expect(totals.sections.get('notes')).toBe(0);
    expect(totals.sections.get('trash')).toBe(7);
  });

  it('counts the draft section without inWordCount', () => {
    expect(projectWords({ sections }, totals.sections)).toBe(1116);
  });
});

describe('countedSections', () => {
  const ids = (scope: Parameters<typeof countedSections>[0]) =>
    countedSections(scope).map((section) => section.id);
  const part2: Section = {
    id: 'part2',
    title: 'Part Two',
    folder: 'part2',
    children: [],
  };

  it('falls back to the section with id draft', () => {
    expect(ids({ sections })).toEqual(['draft']);
  });

  it('falls back to every section but the trash without a draft', () => {
    const others = sections.filter((section) => section.id !== 'draft');
    expect(ids({ sections: [part2, ...others] })).toEqual(['part2', 'notes']);
  });

  it('counts exactly the listed sections, in outline order', () => {
    expect(
      ids({ sections: [...sections, part2], inWordCount: ['part2', 'draft'] }),
    ).toEqual(['draft', 'part2']);
  });

  it('counts nothing for an empty list', () => {
    expect(ids({ sections, inWordCount: [] })).toEqual([]);
  });

  it('ignores unknown ids and the trash', () => {
    expect(
      ids({ sections, inWordCount: ['notes', 'missing', 'trash'] }),
    ).toEqual(['notes']);
  });

  it('adds up the listed sections only', () => {
    const totals = new Map([
      ['draft', 100],
      ['notes', 20],
      ['trash', 3],
    ]);
    expect(projectWords({ sections }, totals)).toBe(100);
    expect(
      projectWords({ sections, inWordCount: ['draft', 'notes'] }, totals),
    ).toBe(120);
  });
});

describe('progress', () => {
  it('is the fraction of the target', () => {
    expect(progress(350, 1000)).toBe(0.35);
    expect(progress(1500, 1000)).toBe(1.5);
    expect(progress(-20, 1000)).toBe(0);
  });

  it('is undefined without a target', () => {
    expect(progress(10, undefined)).toBeUndefined();
    expect(progress(10, 0)).toBeUndefined();
  });
});

describe('formatting', () => {
  it('groups digits per locale', () => {
    expect(formatNumber(1234567, 'en')).toBe('1,234,567');
    expect(formatNumber(1234567, 'de')).toBe('1.234.567');
    expect(formatNumber(1234, 'not a locale!')).toBe('1,234');
  });

  it('floors percentages', () => {
    expect(formatPercent(0.999, 'en')).toBe('99%');
    expect(formatPercent(1.5, 'en')).toBe('150%');
  });
});

describe('scribbleDescription', () => {
  const describeIt = (input: Parameters<typeof scribbleDescription>[0]) =>
    scribbleDescription(input, 'en');

  it('shows own words, or progress toward a target', () => {
    expect(describeIt({ words: 1234 })).toBe('1,234 words');
    expect(describeIt({ words: 1 })).toBe('1 word');
    expect(describeIt({ words: 350, target: 1000 })).toBe('350 / 1,000 words');
    expect(describeIt({ words: 0, target: 1 })).toBe('0 / 1 word');
  });

  it('appends the subtree total and excluded last', () => {
    expect(describeIt({ words: 1234, total: 5600 })).toBe(
      '1,234 words · 5,600 total',
    );
    expect(
      describeIt({ words: 350, target: 1000, total: 900, excluded: true }),
    ).toBe('350 / 1,000 words · 900 total · excluded');
  });

  it('hides zero counts', () => {
    expect(describeIt({ words: 0 })).toBeUndefined();
    expect(describeIt({ words: 0, total: 0 })).toBeUndefined();
    expect(describeIt({ words: 0, total: 40 })).toBe('40 total');
    expect(describeIt({ words: 0, excluded: true })).toBe('excluded');
  });

  it('follows the locale', () => {
    expect(scribbleDescription({ words: 1234, total: 5600 }, 'de')).toBe(
      '1.234 words · 5.600 total',
    );
  });
});

describe('sectionDescription', () => {
  it('shows the total, not zero', () => {
    expect(sectionDescription(5600, 'en')).toBe('5,600 words');
    expect(sectionDescription(0, 'en')).toBeUndefined();
  });
});

describe('scribbleAccessibleLabel', () => {
  it('says in words what the icon, colour and description show', () => {
    expect(
      scribbleAccessibleLabel(
        {
          title: 'The Storm',
          status: 'Draft',
          label: 'POV Anna',
          words: 350,
          target: 1000,
          excluded: true,
        },
        'en',
      ),
    ).toBe(
      'The Storm, status Draft, label POV Anna, 350 of 1,000 words, excluded from export',
    );
    expect(
      scribbleAccessibleLabel(
        { title: 'Part One', words: 1, total: 5600 },
        'en',
      ),
    ).toBe('Part One, 1 word, 5,600 words with its children');
    expect(
      scribbleAccessibleLabel(
        { title: 'Gone', status: 'Draft', words: 0, missing: true },
        'en',
      ),
    ).toBe('Gone, file missing');
  });
});

describe('withSectionCounted', () => {
  it('adds a section to the sections counted by default', () => {
    expect(withSectionCounted({ sections }, 'notes', true)).toEqual([
      'draft',
      'notes',
    ]);
  });

  it('keeps outline order', () => {
    expect(
      withSectionCounted({ sections, inWordCount: ['notes'] }, 'draft', true),
    ).toEqual(['draft', 'notes']);
  });

  it('takes a section out, down to none', () => {
    expect(withSectionCounted({ sections }, 'draft', false)).toEqual([]);
    expect(
      withSectionCounted(
        { sections, inWordCount: ['draft', 'notes', 'gone'] },
        'notes',
        false,
      ),
    ).toEqual(['draft']);
  });

  it('changes nothing for a section already so, the trash or an unknown id', () => {
    expect(withSectionCounted({ sections }, 'draft', true)).toBeUndefined();
    expect(withSectionCounted({ sections }, 'notes', false)).toBeUndefined();
    expect(withSectionCounted({ sections }, 'trash', true)).toBeUndefined();
    expect(withSectionCounted({ sections }, 'gone', true)).toBeUndefined();
  });
});

describe('countedSuffix', () => {
  it('names the counted sections, or says none counts', () => {
    expect(countedSuffix(['Draft'])).toBe(' in Draft');
    expect(countedSuffix(['Draft', 'Part Two'])).toBe(' in Draft, Part Two');
    expect(countedSuffix([])).toBe(', no section counts');
  });
});
