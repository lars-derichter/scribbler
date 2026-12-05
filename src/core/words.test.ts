import { describe, expect, it } from 'vitest';
import type { Section } from './manifest/types';
import {
  formatNumber,
  formatPercent,
  progress,
  projectWords,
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

  it('leaves the trash out of the project total', () => {
    expect(projectWords(sections, totals.sections)).toBe(1116);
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
