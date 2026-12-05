import { describe, expect, it } from 'vitest';
import { resolveMeta } from './cascade';
import type { CascadingMeta, Manifest, Section } from './manifest/types';
import { DEFAULT_STATUSES } from './manifest/types';
import {
  cascadeInputFor,
  defaultSection,
  newScribbleTarget,
  newScribbleText,
} from './project';

const sections: Section[] = [
  {
    id: 'draft',
    title: 'Draft',
    folder: 'draft',
    defaults: { status: 'draft' },
    children: [
      {
        id: 'ch1',
        file: 'ch1.md',
        children: [
          {
            id: 'sc1',
            file: 'sc1.md',
            children: [{ id: 'b1', file: 'b1.md' }],
          },
        ],
      },
    ],
  },
  { id: 'notes', title: 'Notes', folder: 'notes', children: [] },
  { id: 'trash', title: 'Trash', folder: 'trash', kind: 'trash', children: [] },
];

const manifest: Pick<Manifest, 'statuses' | 'defaults' | 'sections'> = {
  statuses: [...DEFAULT_STATUSES],
  defaults: { include: true },
  sections,
};

describe('cascadeInputFor', () => {
  it('collects defaults, ancestors and own metadata', () => {
    const meta = new Map<string, CascadingMeta & { title?: string }>([
      ['ch1', { label: 'anna', title: 'Chapter' }],
      ['sc1', { include: false }],
      ['b1', { status: 'final' }],
    ]);
    const input = cascadeInputFor(manifest, meta, 'b1');
    expect(input).toEqual({
      statuses: DEFAULT_STATUSES,
      project: { include: true },
      section: { status: 'draft' },
      ancestors: [
        { id: 'ch1', meta: { label: 'anna' } },
        { id: 'sc1', meta: { include: false } },
      ],
      self: { status: 'final' },
      selfId: 'b1',
    });
    const resolved = resolveMeta(input ?? {});
    expect(resolved.status.value).toBe('final');
    expect(resolved.label.source).toEqual({ kind: 'ancestor', nodeId: 'ch1' });
    expect(resolved.exported).toBe(false);
    expect(resolved.excludedBy).toBe('sc1');
  });

  it('treats nodes without metadata as empty', () => {
    const input = cascadeInputFor(manifest, new Map(), 'ch1');
    expect(input?.ancestors).toEqual([]);
    expect(input?.self).toEqual({});
    expect(resolveMeta(input ?? {}).status).toEqual({
      value: 'draft',
      source: { kind: 'section' },
    });
  });

  it('uses empty section defaults when the section has none', () => {
    const withNode = sections.map((section) =>
      section.id === 'notes'
        ? { ...section, children: [{ id: 'n1', file: 'n1.md' }] }
        : section,
    );
    const input = cascadeInputFor(
      { ...manifest, sections: withNode },
      new Map(),
      'n1',
    );
    expect(input?.section).toEqual({});
  });

  it('returns undefined for unknown ids', () => {
    expect(cascadeInputFor(manifest, new Map(), 'nope')).toBeUndefined();
  });
});

describe('defaultSection', () => {
  it('prefers the draft section', () => {
    const reordered = [sections[1], sections[0], sections[2]] as Section[];
    expect(defaultSection(reordered)?.id).toBe('draft');
  });

  it('falls back to the first section that is not the trash', () => {
    const noDraft = sections.slice(1);
    expect(defaultSection(noDraft)?.id).toBe('notes');
    expect(defaultSection(sections.slice(2))).toBeUndefined();
  });
});

describe('newScribbleText', () => {
  it('writes a title heading in heading mode', () => {
    expect(newScribbleText('heading', 'The Storm')).toEqual({
      text: '# The Storm\n\n',
      cursorLine: 2,
    });
  });

  it('escapes a closing hash sequence', () => {
    expect(newScribbleText('heading', 'Take #').text).toBe('# Take \\#\n\n');
  });

  it('writes front matter in frontmatter mode', () => {
    expect(newScribbleText('frontmatter', '  The   Storm ')).toEqual({
      text: '---\ntitle: The Storm\n---\n\n',
      cursorLine: 4,
    });
  });

  it('uses the given line ending', () => {
    expect(newScribbleText('heading', 'A', '\r\n').text).toBe('# A\r\n\r\n');
    expect(newScribbleText('frontmatter', 'A', '\r\n')).toEqual({
      text: '---\r\ntitle: A\r\n---\r\n\r\n',
      cursorLine: 4,
    });
  });
});

describe('newScribbleTarget', () => {
  const withTrash: Section[] = sections.map((section) =>
    section.kind === 'trash'
      ? { ...section, children: [{ id: 't1', file: 't1.md' }] }
      : section,
  );

  it('puts a sibling right after the scribble', () => {
    expect(
      newScribbleTarget(sections, { kind: 'scribble', id: 'sc1' }),
    ).toEqual({ sectionId: 'draft', parentId: 'ch1', index: 1 });
    expect(
      newScribbleTarget(sections, { kind: 'scribble', id: 'ch1' }),
    ).toEqual({ sectionId: 'draft', parentId: null, index: 1 });
  });

  it('puts a child at the end of the scribble', () => {
    expect(
      newScribbleTarget(sections, { kind: 'scribble', id: 'ch1' }, true),
    ).toEqual({ sectionId: 'draft', parentId: 'ch1', index: Infinity });
  });

  it('appends to a section', () => {
    expect(
      newScribbleTarget(sections, { kind: 'section', id: 'notes' }),
    ).toEqual({ sectionId: 'notes', parentId: null, index: Infinity });
  });

  it('falls back to the default section', () => {
    const fallback = { sectionId: 'draft', parentId: null, index: Infinity };
    expect(newScribbleTarget(sections, undefined)).toEqual(fallback);
    expect(
      newScribbleTarget(withTrash, { kind: 'section', id: 'trash' }),
    ).toEqual(fallback);
    expect(
      newScribbleTarget(withTrash, { kind: 'scribble', id: 't1' }),
    ).toEqual(fallback);
    expect(
      newScribbleTarget(sections, { kind: 'scribble', id: 'gone' }),
    ).toEqual(fallback);
  });

  it('has no place for a child without a live scribble', () => {
    expect(newScribbleTarget(sections, undefined, true)).toBeUndefined();
    expect(
      newScribbleTarget(withTrash, { kind: 'scribble', id: 't1' }, true),
    ).toBeUndefined();
    expect(
      newScribbleTarget(sections, { kind: 'section', id: 'draft' }, true),
    ).toBeUndefined();
  });

  it('has no place without a section for scribbles', () => {
    expect(newScribbleTarget(sections.slice(2), undefined)).toBeUndefined();
  });
});
