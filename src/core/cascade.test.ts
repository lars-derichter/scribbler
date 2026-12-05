import { describe, expect, it } from 'vitest';
import { type CascadeInput, isExported, resolveMeta } from './cascade';
import { DEFAULT_STATUSES } from './manifest/types';

const statuses = DEFAULT_STATUSES;

describe('resolveMeta', () => {
  it('falls back to the built-in values', () => {
    expect(resolveMeta({ statuses })).toEqual({
      status: { value: 'todo', source: { kind: 'builtin' } },
      label: { value: undefined, source: { kind: 'builtin' } },
      include: { value: true, source: { kind: 'builtin' } },
      exported: true,
    });
  });

  it('has no built-in status without statuses', () => {
    expect(resolveMeta({}).status.value).toBeUndefined();
  });

  it('uses project defaults', () => {
    const resolved = resolveMeta({
      statuses,
      project: { status: 'draft', label: 'anna', include: false },
    });
    expect(resolved.status).toEqual({
      value: 'draft',
      source: { kind: 'project' },
    });
    expect(resolved.label).toEqual({
      value: 'anna',
      source: { kind: 'project' },
    });
    expect(resolved.include).toEqual({
      value: false,
      source: { kind: 'project' },
    });
    expect(resolved.exported).toBe(false);
    expect(resolved.excludedBy).toBeUndefined();
  });

  it('lets section defaults override project defaults', () => {
    expect(
      resolveMeta({
        statuses,
        project: { status: 'draft' },
        section: { status: 'final' },
      }).status,
    ).toEqual({ value: 'final', source: { kind: 'section' } });
  });

  it('lets the nearest ancestor win', () => {
    const resolved = resolveMeta({
      statuses,
      section: { status: 'final', label: 'x' },
      ancestors: [
        { id: 'root', meta: { status: 'draft', label: 'anna' } },
        { id: 'mid', meta: { status: 'revised' } },
      ],
    });
    expect(resolved.status).toEqual({
      value: 'revised',
      source: { kind: 'ancestor', nodeId: 'mid' },
    });
    expect(resolved.label).toEqual({
      value: 'anna',
      source: { kind: 'ancestor', nodeId: 'root' },
    });
  });

  it('lets the node itself win', () => {
    const input: CascadeInput = {
      statuses,
      project: { status: 'draft' },
      ancestors: [{ id: 'a', meta: { status: 'revised' } }],
      self: { status: 'final' },
      selfId: 'me',
    };
    expect(resolveMeta(input).status).toEqual({
      value: 'final',
      source: { kind: 'self', nodeId: 'me' },
    });
    delete input.selfId;
    expect(resolveMeta(input).status.source).toEqual({ kind: 'self' });
  });

  it('passes unknown ids through', () => {
    expect(
      resolveMeta({ statuses, self: { status: 'wip' } }).status.value,
    ).toBe('wip');
  });
});

describe('isExported', () => {
  it('is true by default', () => {
    expect(isExported({})).toBe(true);
  });

  it('follows the node itself', () => {
    expect(isExported({ self: { include: false } })).toBe(false);
    expect(
      isExported({ project: { include: false }, self: { include: true } }),
    ).toBe(true);
  });

  it('excludes a node whose ancestor is excluded, even if it says include: true', () => {
    const input: CascadeInput = {
      ancestors: [
        { id: 'chapter', meta: { include: false } },
        { id: 'part', meta: {} },
      ],
      self: { include: true },
      selfId: 'scene',
    };
    expect(isExported(input)).toBe(false);
    const resolved = resolveMeta(input);
    // The node's own include is still reported as true for the inspector.
    expect(resolved.include).toEqual({
      value: true,
      source: { kind: 'self', nodeId: 'scene' },
    });
    expect(resolved.excludedBy).toBe('chapter');
    expect(resolved.excludedVia).toEqual({
      kind: 'ancestor',
      nodeId: 'chapter',
    });
  });

  it('names the outermost excluded ancestor', () => {
    expect(
      resolveMeta({
        ancestors: [
          { id: 'a', meta: {} },
          { id: 'b', meta: { include: false } },
          { id: 'c', meta: { include: false } },
        ],
      }).excludedBy,
    ).toBe('b');
  });

  it('blames no ancestor when section defaults exclude (QC repro)', () => {
    const resolved = resolveMeta({
      section: { include: false },
      ancestors: [{ id: 'chap', meta: {} }],
      self: {},
      selfId: 'scene',
    });
    expect(resolved.exported).toBe(false);
    expect(resolved.excludedBy).toBeUndefined();
    expect(resolved.excludedVia).toEqual({ kind: 'section' });
  });

  it('blames no ancestor for a depth-1 node excluded by its section (QC repro)', () => {
    const resolved = resolveMeta({
      section: { include: false },
      ancestors: [],
      self: {},
      selfId: 'chap',
    });
    expect(resolved.exported).toBe(false);
    expect(resolved.excludedBy).toBeUndefined();
    expect(resolved.excludedVia).toBeUndefined();
    expect(resolved.include.source).toEqual({ kind: 'section' });
  });

  it('excludes via project defaults even when the node includes itself', () => {
    const resolved = resolveMeta({
      project: { include: false },
      ancestors: [{ id: 'chap', meta: {} }],
      self: { include: true },
    });
    expect(resolved.exported).toBe(false);
    expect(resolved.excludedVia).toEqual({ kind: 'project' });
    expect(resolved.excludedBy).toBeUndefined();
  });

  it('reports an explicit exclusion under a defaults exclusion', () => {
    const resolved = resolveMeta({
      section: { include: false },
      ancestors: [
        { id: 'part', meta: {} },
        { id: 'chapter', meta: { include: false } },
      ],
    });
    expect(resolved.excludedBy).toBe('chapter');
    expect(resolved.excludedVia).toEqual({ kind: 'section' });
  });

  it('includes a node whose ancestor re-includes itself', () => {
    expect(
      isExported({
        project: { include: false },
        ancestors: [{ id: 'chapter', meta: { include: true } }],
      }),
    ).toBe(true);
  });

  it('includes a direct child that overrides a section exclusion', () => {
    expect(
      isExported({ section: { include: false }, self: { include: true } }),
    ).toBe(true);
  });
});

describe('label none', () => {
  it('clears an inherited label, keeping its source', () => {
    const resolved = resolveMeta({
      statuses,
      project: { label: 'anna' },
      ancestors: [{ id: 'ch1', meta: { label: 'none' } }],
    });
    expect(resolved.label).toEqual({
      value: undefined,
      source: { kind: 'ancestor', nodeId: 'ch1' },
    });
  });

  it('clears a label for the node itself', () => {
    expect(
      resolveMeta({
        statuses,
        section: { label: 'anna' },
        self: { label: 'none' },
        selfId: 'a',
      }).label,
    ).toEqual({ value: undefined, source: { kind: 'self', nodeId: 'a' } });
  });

  it('can be overridden below', () => {
    expect(
      resolveMeta({
        statuses,
        ancestors: [{ id: 'ch1', meta: { label: 'none' } }],
        self: { label: 'ben' },
      }).label.value,
    ).toBe('ben');
  });
});
