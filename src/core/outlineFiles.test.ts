import { describe, expect, it } from 'vitest';
import type { Section } from './manifest/types';
import { unlistedFiles, unwrapNode } from './outlineFiles';

const draft: Section = {
  id: 'draft',
  title: 'Draft',
  folder: 'draft',
  children: [
    {
      id: 'a',
      file: 'a.md',
      children: [
        { id: 'b', file: 'b.md' },
        { id: 'c', file: 'c.md' },
      ],
    },
    { id: 'd', file: 'D.md' },
  ],
};

describe('unlistedFiles', () => {
  it('lists markdown files the section does not list', () => {
    expect(
      unlistedFiles(draft, [
        'b.md',
        'zeta.md',
        'd.md',
        'notes.txt',
        'Alpha.MD',
        'beta.markdown',
        'gamma.mdx',
      ]),
    ).toEqual(['Alpha.MD', 'beta.markdown', 'zeta.md']);
  });

  it('leaves out hidden files, which the manifest cannot list', () => {
    expect(
      unlistedFiles(draft, ['._b.md', '.notes.md', '._zeta.md', 'zeta.md']),
    ).toEqual(['zeta.md']);
  });

  it('is empty when everything is listed', () => {
    expect(unlistedFiles(draft, ['a.md', 'b.md'])).toEqual([]);
  });
});

describe('unwrapNode', () => {
  const sections = [draft];

  it('puts the children in the node’s place', () => {
    const result = unwrapNode(sections, 'a');
    expect(result[0]?.children.map((node) => node.id)).toEqual(['b', 'c', 'd']);
    expect(sections[0]?.children.map((node) => node.id)).toEqual(['a', 'd']);
  });

  it('removes a leaf', () => {
    expect(unwrapNode(sections, 'c')[0]?.children[0]?.children).toEqual([
      { id: 'b', file: 'b.md' },
    ]);
    expect(
      unwrapNode(sections, 'd')[0]?.children.map((node) => node.id),
    ).toEqual(['a']);
  });

  it('returns the input for unknown ids', () => {
    expect(unwrapNode(sections, 'x')).toBe(sections);
  });
});
