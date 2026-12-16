import { describe, expect, it } from 'vitest';
import type { Section } from './manifest/types';
import {
  addSection,
  moveSection,
  removeSection,
  renameSection,
} from './sections';

function outline(): Section[] {
  return [
    {
      id: 'draft',
      title: 'Draft',
      folder: 'draft',
      children: [{ id: 'a', file: 'a.md' }],
    },
    { id: 'notes', title: 'Notes', folder: 'notes', children: [] },
    {
      id: 'trash',
      title: 'Trash',
      folder: 'trash',
      kind: 'trash',
      children: [],
    },
  ];
}

const ids = (sections: readonly Section[]) =>
  sections.map((section) => section.id);

describe('addSection', () => {
  it('keeps its folder off the one for exports', () => {
    expect(addSection(outline(), 'Exports').section).toMatchObject({
      id: 'exports',
      folder: 'exports-2',
    });
  });

  it('adds an empty section before the trash', () => {
    const before = outline();
    const { sections, section } = addSection(before, '  Research  Notes ');
    expect(section).toEqual({
      id: 'research-notes',
      title: 'Research Notes',
      folder: 'research-notes',
      children: [],
    });
    expect(ids(sections)).toEqual([
      'draft',
      'notes',
      'research-notes',
      'trash',
    ]);
    expect(ids(before)).toEqual(['draft', 'notes', 'trash']);
  });

  it('makes the id and the folder unique', () => {
    const { section } = addSection(outline(), 'Notes', new Set(['NOTES-2']));
    expect(section.id).toBe('notes-2');
    expect(section.folder).toBe('notes-3');
    const withNodeId = addSection(outline(), 'A');
    expect(withNodeId.section.id).toBe('a-2');
    expect(withNodeId.section.folder).toBe('a');
  });

  it('appends without a trash and names untitled sections', () => {
    const noTrash = outline().slice(0, 2);
    const { sections, section } = addSection(noTrash, '   ');
    expect(section.title).toBe('Untitled');
    expect(ids(sections)).toEqual(['draft', 'notes', 'untitled']);
  });
});

describe('renameSection', () => {
  it('changes the title only', () => {
    const result = renameSection(outline(), 'notes', ' Research ');
    expect(result.ok && result.sections[1]).toEqual({
      id: 'notes',
      title: 'Research',
      folder: 'notes',
      children: [],
    });
  });

  it('returns the input when the title is the same', () => {
    const before = outline();
    const result = renameSection(before, 'notes', 'Notes');
    expect(result.ok && result.sections).toBe(before);
  });

  it('refuses the trash, empty titles and unknown ids', () => {
    expect(renameSection(outline(), 'trash', 'Bin')).toEqual({
      ok: false,
      error: 'The Trash cannot be renamed.',
    });
    expect(renameSection(outline(), 'notes', '  ').ok).toBe(false);
    expect(renameSection(outline(), 'nope', 'X').ok).toBe(false);
  });
});

describe('removeSection', () => {
  it('removes an empty section', () => {
    const result = removeSection(outline(), 'notes');
    expect(result.ok && ids(result.sections)).toEqual(['draft', 'trash']);
  });

  it('refuses a section with scribbles', () => {
    expect(removeSection(outline(), 'draft')).toEqual({
      ok: false,
      error:
        'Draft still holds scribbles. Move them to another section or to the Trash first.',
    });
  });

  it('refuses the trash, the last section and unknown ids', () => {
    expect(removeSection(outline(), 'trash').ok).toBe(false);
    const last = outline().filter((section) => section.id !== 'draft');
    expect(removeSection(last, 'notes')).toEqual({
      ok: false,
      error: 'A project needs at least one section besides the Trash.',
    });
    expect(removeSection(outline(), 'nope').ok).toBe(false);
  });
});

describe('moveSection', () => {
  it('swaps with a neighbour', () => {
    expect(ids(moveSection(outline(), 'notes', -1))).toEqual([
      'notes',
      'draft',
      'trash',
    ]);
    expect(ids(moveSection(outline(), 'draft', 1))).toEqual([
      'notes',
      'draft',
      'trash',
    ]);
  });

  it('keeps the trash in place', () => {
    const before = outline();
    expect(moveSection(before, 'notes', 1)).toBe(before);
    expect(moveSection(before, 'trash', -1)).toBe(before);
    expect(moveSection(before, 'draft', -1)).toBe(before);
    expect(moveSection(before, 'nope', 1)).toBe(before);
  });
});
