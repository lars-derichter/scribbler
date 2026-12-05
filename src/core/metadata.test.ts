import { describe, expect, it } from 'vitest';
import { resolveMeta } from './cascade';
import type { CascadingMeta, Manifest, Section } from './manifest/types';
import { DEFAULT_STATUSES } from './manifest/types';
import {
  exclusionPhrase,
  knownMeta,
  LABEL_COLORS,
  MetaResolver,
  nextLabelColor,
  sourcePhrase,
  unknownIds,
} from './metadata';

const lists = {
  statuses: [...DEFAULT_STATUSES],
  labels: [{ id: 'anna', label: 'POV Anna', color: 'charts.red' }],
};

const sections: Section[] = [
  {
    id: 'draft',
    title: 'Draft',
    folder: 'draft',
    children: [
      {
        id: 'ch1',
        file: 'ch1.md',
        children: [
          { id: 'sc1', file: 'sc1.md' },
          { id: 'sc2', file: 'sc2.md' },
        ],
      },
    ],
  },
  {
    id: 'notes',
    title: 'Notes',
    folder: 'notes',
    defaults: { include: false },
    children: [{ id: 'idea', file: 'idea.md' }],
  },
];

const manifest: Pick<
  Manifest,
  'statuses' | 'labels' | 'defaults' | 'sections'
> = { ...lists, defaults: {}, sections };

const name = (id: string) => `*${id}*`;

describe('unknownIds', () => {
  it('lists ids the manifest does not know', () => {
    expect(unknownIds({ status: 'wip', label: 'zed' }, lists)).toEqual([
      { key: 'status', id: 'wip' },
      { key: 'label', id: 'zed' },
    ]);
  });

  it('knows the reserved label none', () => {
    expect(unknownIds({ label: 'none' }, lists)).toEqual([]);
    expect(knownMeta({ label: 'none' }, lists)).toEqual({ label: 'none' });
  });

  it('is empty for known ids and missing keys', () => {
    expect(unknownIds({ status: 'draft', label: 'anna' }, lists)).toEqual([]);
    expect(unknownIds({ include: false }, lists)).toEqual([]);
  });
});

describe('knownMeta', () => {
  it('drops unknown ids and keeps include', () => {
    expect(
      knownMeta({ status: 'wip', label: 'anna', include: false }, lists),
    ).toEqual({ label: 'anna', include: false });
    expect(knownMeta({ status: 'final', label: 'zed' }, lists)).toEqual({
      status: 'final',
    });
  });
});

describe('MetaResolver', () => {
  const meta = new Map<string, CascadingMeta>([
    ['ch1', { status: 'draft', label: 'anna' }],
    ['sc1', { status: 'wip' }],
    ['sc2', { status: 'final', include: false }],
  ]);
  const resolver = new MetaResolver(manifest, meta);

  it('ignores unknown ids and inherits instead', () => {
    expect(resolver.resolve('sc1')?.status).toEqual({
      value: 'draft',
      source: { kind: 'ancestor', nodeId: 'ch1' },
    });
  });

  it('resolves own values and caches the result', () => {
    const first = resolver.resolve('sc2');
    expect(first?.status.value).toBe('final');
    expect(first?.exported).toBe(false);
    expect(resolver.resolve('sc2')).toBe(first);
  });

  it('is undefined for unknown nodes', () => {
    expect(resolver.resolve('nope')).toBeUndefined();
    expect(resolver.inherited('nope', 'status')).toBeUndefined();
  });

  it('tells what Inherit would give', () => {
    expect(resolver.inherited('sc2', 'status')).toEqual({
      value: 'draft',
      source: { kind: 'ancestor', nodeId: 'ch1' },
    });
    expect(resolver.inherited('ch1', 'status')).toEqual({
      value: 'todo',
      source: { kind: 'builtin' },
    });
    expect(resolver.inherited('idea', 'include')).toEqual({
      value: false,
      source: { kind: 'section' },
    });
  });
});

describe('sourcePhrase', () => {
  it('names where a value comes from', () => {
    expect(sourcePhrase({ kind: 'self' }, name)).toBeUndefined();
    expect(sourcePhrase({ kind: 'ancestor', nodeId: 'ch1' }, name)).toBe(
      'inherited from *ch1*',
    );
    expect(sourcePhrase({ kind: 'section' }, name)).toBe(
      'from the section defaults',
    );
    expect(sourcePhrase({ kind: 'project' }, name)).toBe(
      'from the project defaults',
    );
    expect(sourcePhrase({ kind: 'builtin' }, name)).toBe('by default');
  });
});

describe('exclusionPhrase', () => {
  const statuses = DEFAULT_STATUSES;

  it('is undefined for exported nodes', () => {
    expect(exclusionPhrase(resolveMeta({ statuses }), name)).toBeUndefined();
  });

  it('blames the node itself', () => {
    const resolved = resolveMeta({
      statuses,
      self: { include: false },
      selfId: 'a',
    });
    expect(exclusionPhrase(resolved, name)).toBe('Excluded from export');
  });

  it('blames the excluding ancestor', () => {
    const resolved = resolveMeta({
      statuses,
      ancestors: [{ id: 'part2', meta: { include: false } }],
      self: { include: true },
    });
    expect(exclusionPhrase(resolved, name)).toBe(
      'Excluded from export by *part2*',
    );
  });

  it('blames section and project defaults', () => {
    expect(
      exclusionPhrase(
        resolveMeta({ statuses, section: { include: false } }),
        name,
      ),
    ).toBe('Excluded from export by the section defaults');
    expect(
      exclusionPhrase(
        resolveMeta({
          statuses,
          project: { include: false },
          ancestors: [{ id: 'p', meta: {} }],
        }),
        name,
      ),
    ).toBe('Excluded from export by the project defaults');
  });
});

describe('nextLabelColor', () => {
  it('takes the first unused colour', () => {
    expect(nextLabelColor([])).toBe('charts.red');
    expect(
      nextLabelColor([{ color: 'charts.red' }, { color: 'charts.yellow' }]),
    ).toBe('charts.orange');
  });

  it('takes the least used colour when all are used', () => {
    const all = LABEL_COLORS.map((color) => ({ color }));
    expect(nextLabelColor([...all, { color: 'charts.red' }])).toBe(
      'charts.orange',
    );
  });
});
