import { describe, expect, it } from 'vitest';
import { dropInsertTarget, planDrop } from './drop';
import type { Section } from './manifest/types';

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
          { id: 'b', file: 'b.md' },
          { id: 'c', file: 'c.md' },
        ],
      },
      { id: 'd', file: 'd.md' },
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

describe('dropInsertTarget', () => {
  it('places before a scribble, among its siblings', () => {
    expect(dropInsertTarget(sections, { kind: 'scribble', id: 'c' })).toEqual({
      sectionId: 'draft',
      parentId: 'a',
      index: 1,
    });
  });

  it('appends to a section', () => {
    expect(
      dropInsertTarget(sections, { kind: 'section', id: 'notes' }),
    ).toEqual({ sectionId: 'notes', parentId: null, index: Infinity });
  });

  it('is undefined for unknown targets', () => {
    expect(
      dropInsertTarget(sections, { kind: 'scribble', id: 'x' }),
    ).toBeUndefined();
    expect(
      dropInsertTarget(sections, { kind: 'section', id: 'x' }),
    ).toBeUndefined();
  });
});

describe('planDrop', () => {
  it('moves before the target scribble', () => {
    expect(planDrop(sections, ['d'], { kind: 'scribble', id: 'b' })).toEqual({
      kind: 'move',
      ids: ['d'],
      target: { sectionId: 'draft', parentId: 'a', index: 0 },
    });
  });

  it('appends to a section', () => {
    expect(
      planDrop(sections, ['b', 'd'], { kind: 'section', id: 'notes' }),
    ).toEqual({
      kind: 'move',
      ids: ['b', 'd'],
      target: { sectionId: 'notes', parentId: null, index: Infinity },
    });
  });

  it('leaves out descendants of dragged scribbles and unknown ids', () => {
    expect(
      planDrop(sections, ['a', 'b', 'zz'], { kind: 'section', id: 'notes' }),
    ).toMatchObject({ kind: 'move', ids: ['a'] });
  });

  it('does nothing when dropped on itself or inside its subtree', () => {
    expect(planDrop(sections, ['a'], { kind: 'scribble', id: 'a' })).toEqual({
      kind: 'none',
    });
    expect(planDrop(sections, ['a'], { kind: 'scribble', id: 'c' })).toEqual({
      kind: 'none',
    });
  });

  it('does nothing without scribbles or target', () => {
    expect(planDrop(sections, [], { kind: 'section', id: 'notes' })).toEqual({
      kind: 'none',
    });
    expect(planDrop(sections, ['d'], { kind: 'section', id: 'gone' })).toEqual({
      kind: 'none',
    });
  });

  it('trashes live scribbles dropped into the trash', () => {
    expect(planDrop(sections, ['d'], { kind: 'section', id: 'trash' })).toEqual(
      {
        kind: 'trash',
        ids: ['d'],
      },
    );
    expect(
      planDrop(sections, ['d', 't'], { kind: 'scribble', id: 't' }),
    ).toEqual({ kind: 'none' });
    expect(
      planDrop(sections, ['b', 't'], { kind: 'section', id: 'trash' }),
    ).toEqual({ kind: 'trash', ids: ['b'] });
  });

  it('reorders inside the trash', () => {
    const withTwo = sections.map((section) =>
      section.kind === 'trash'
        ? {
            ...section,
            children: [...section.children, { id: 'u', file: 'u.md' }],
          }
        : section,
    );
    expect(planDrop(withTwo, ['u'], { kind: 'scribble', id: 't' })).toEqual({
      kind: 'move',
      ids: ['u'],
      target: { sectionId: 'trash', parentId: null, index: 0 },
    });
  });

  it('moves trashed scribbles out of the trash', () => {
    expect(planDrop(sections, ['t'], { kind: 'scribble', id: 'd' })).toEqual({
      kind: 'move',
      ids: ['t'],
      target: { sectionId: 'draft', parentId: null, index: 1 },
    });
  });
});
