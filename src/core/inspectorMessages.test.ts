import { describe, expect, it } from 'vitest';
import { type KnownIds, parseWebviewMessage } from './inspectorMessages';

const lists: KnownIds = {
  statuses: ['todo', 'final'],
  labels: ['anna'],
  hasScribble: (id) => id === 'a' || id === 'b',
};
const known = (key: string) => (key === 'p' ? lists : undefined);
const parse = (raw: unknown) => parseWebviewMessage(raw, known);
const meta = (field: unknown, value: unknown) =>
  parse({ type: 'setMeta', projectKey: 'p', ids: ['a'], field, value });

describe('parseWebviewMessage', () => {
  it('accepts ready', () => {
    expect(parse({ type: 'ready', extra: 1 })).toEqual({
      ok: true,
      message: { type: 'ready' },
    });
  });

  it('refuses what is not a known message', () => {
    for (const raw of [null, 'ready', [], 42, { type: 'runCommand' }, {}]) {
      expect(parse(raw).ok).toBe(false);
    }
    expect(parse({ type: 'evil' })).toEqual({
      ok: false,
      reason: 'unknown type "evil"',
    });
  });

  it('refuses a missing or unknown project', () => {
    expect(parse({ type: 'setTitle', id: 'a', title: 'T' })).toEqual({
      ok: false,
      reason: 'setTitle: projectKey must be text',
    });
    expect(
      parse({ type: 'setTitle', projectKey: 'q', id: 'a', title: 'T' }),
    ).toEqual({ ok: false, reason: 'setTitle: no open project "q"' });
  });

  it('accepts a title and rebuilds the message from known keys', () => {
    expect(
      parse({ type: 'setTitle', projectKey: 'p', id: 'a', title: 'T', x: 1 }),
    ).toEqual({
      ok: true,
      message: { type: 'setTitle', projectKey: 'p', id: 'a', title: 'T' },
    });
    expect(
      parse({ type: 'setTitle', projectKey: 'p', id: '', title: 'T' }),
    ).toMatchObject({ ok: false });
    expect(
      parse({ type: 'setTitle', projectKey: 'p', id: 'a', title: 5 }).ok,
    ).toBe(false);
  });

  it('accepts opening a scribble of the project only', () => {
    expect(
      parse({ type: 'openScribble', projectKey: 'p', id: 'b', uri: 'x' }),
    ).toEqual({
      ok: true,
      message: { type: 'openScribble', projectKey: 'p', id: 'b' },
    });
    expect(parse({ type: 'openScribble', projectKey: 'p', id: 'zz' })).toEqual({
      ok: false,
      reason: 'openScribble: no scribble "zz"',
    });
    expect(parse({ type: 'openScribble', projectKey: 'p', id: 7 })).toEqual({
      ok: false,
      reason: 'openScribble: id must be text',
    });
    expect(parse({ type: 'openScribble', projectKey: 'q', id: 'a' }).ok).toBe(
      false,
    );
  });

  it('accepts known statuses and labels, none and inherit', () => {
    expect(meta('status', 'final')).toEqual({
      ok: true,
      message: {
        type: 'setMeta',
        projectKey: 'p',
        ids: ['a'],
        field: 'status',
        value: 'final',
      },
    });
    expect(meta('label', 'anna').ok).toBe(true);
    expect(meta('label', 'none').ok).toBe(true);
    // New Label is a message of its own, not a label value.
    expect(meta('label', '$new').ok).toBe(false);
    expect(meta('status', '$new').ok).toBe(false);
    expect(meta('status', null)).toMatchObject({ message: { value: null } });
    expect(meta('label', '')).toMatchObject({ message: { value: null } });
  });

  it('refuses unknown ids and values of the wrong type', () => {
    expect(meta('status', 'wip')).toEqual({
      ok: false,
      reason: 'setMeta: invalid status "wip"',
    });
    expect(meta('status', 'none').ok).toBe(false);
    expect(meta('label', 'ben').ok).toBe(false);
    expect(meta('label', 3).ok).toBe(false);
    expect(meta('include', 'maybe').ok).toBe(false);
    expect(meta('include', 'exclude').ok).toBe(true);
    expect(meta('title', 'x')).toEqual({
      ok: false,
      reason: 'setMeta: unknown field "title"',
    });
  });

  it('accepts New Label for a list of scribbles', () => {
    expect(
      parse({ type: 'newLabel', projectKey: 'p', ids: ['a', 'b'], x: 1 }),
    ).toEqual({
      ok: true,
      message: { type: 'newLabel', projectKey: 'p', ids: ['a', 'b'] },
    });
    expect(parse({ type: 'newLabel', projectKey: 'p', ids: [] })).toEqual({
      ok: false,
      reason: 'newLabel: ids must be a list of scribble ids',
    });
    expect(parse({ type: 'newLabel', projectKey: 'q', ids: ['a'] }).ok).toBe(
      false,
    );
  });

  it('accepts synopsis text and positive whole targets only', () => {
    expect(meta('synopsis', 'Line\nline').ok).toBe(true);
    expect(meta('synopsis', null).ok).toBe(true);
    expect(meta('synopsis', 7).ok).toBe(false);
    expect(meta('target', 1500).ok).toBe(true);
    expect(meta('target', null).ok).toBe(true);
    for (const bad of [0, -5, 2.5, '100', Number.MAX_SAFE_INTEGER + 1, NaN]) {
      expect(meta('target', bad).ok).toBe(false);
    }
  });

  it('checks the scribble ids', () => {
    const base = { type: 'setMeta', projectKey: 'p', field: 'status' };
    for (const ids of [undefined, [], 'a', [1], ['a', '']]) {
      expect(parse({ ...base, ids, value: 'final' })).toEqual({
        ok: false,
        reason: 'setMeta: ids must be a list of scribble ids',
      });
    }
  });

  it('accepts a synopsis draft', () => {
    const draft = (ids: unknown, value: unknown) =>
      parse({ type: 'draftSynopsis', projectKey: 'p', ids, value });
    expect(draft(['a'], 'Typ')).toEqual({
      ok: true,
      message: {
        type: 'draftSynopsis',
        projectKey: 'p',
        ids: ['a'],
        value: 'Typ',
      },
    });
    expect(draft([], 'Typ')).toEqual({
      ok: false,
      reason: 'draftSynopsis: ids must be a list of scribble ids',
    });
    expect(draft(['a'], null)).toEqual({
      ok: false,
      reason: 'draftSynopsis: value must be text',
    });
  });

  it('checks project targets', () => {
    const target = (target: unknown, value: unknown) =>
      parse({ type: 'setProjectTarget', projectKey: 'p', target, value });
    expect(target('session', 100)).toEqual({
      ok: true,
      message: {
        type: 'setProjectTarget',
        projectKey: 'p',
        target: 'session',
        value: 100,
      },
    });
    expect(target('project', null).ok).toBe(true);
    expect(target('daily', 100).ok).toBe(false);
    expect(target('project', -1)).toEqual({
      ok: false,
      reason: 'setProjectTarget: invalid value -1',
    });
  });

  it('shortens long values in the reason', () => {
    const result = meta('status', 'x'.repeat(200));
    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason.length).toBeLessThan(100);
  });
});
