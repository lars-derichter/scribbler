import { describe, expect, it } from 'vitest';
import {
  buildHistory,
  formatDate,
  formatWordDelta,
  gitGate,
  relativeTime,
  savePoints,
} from './history';
import type { CommitInfo } from './parse';

let counter = 0;
function commit(
  kind: 'save' | 'auto' | 'delete' | 'other',
  subject: string,
  path = 'book',
): CommitInfo {
  counter++;
  const sha = counter.toString(16).padStart(40, '0');
  return {
    sha,
    parents: [(counter + 1000).toString(16).padStart(40, '0')],
    time: counter,
    subject,
    body:
      kind === 'save'
        ? `About it\n\nScribbler-Save-Point: ${path}\n`
        : kind === 'auto'
          ? `Scribbler-Autosave: ${path}\n`
          : kind === 'delete'
            ? `Scribbler-Before-Delete: ${path}\n`
            : 'Fixed a typo\n',
    savePoint: kind === 'save' ? [path] : [],
    autosave: kind === 'auto' ? [path] : [],
    beforeDelete: kind === 'delete' ? [path] : [],
  };
}

describe('buildHistory', () => {
  it('groups autosaves under the newer save point and keeps pending ones', () => {
    const a3 = commit('auto', 'Autosave');
    const s2 = commit('save', 'Chapter 2');
    const a1 = commit('auto', 'Autosave');
    const o1 = commit('other', 'Outside');
    const s1 = commit('save', 'Start');
    const elsewhere = commit('other', 'Code change');
    const history = buildHistory(
      [a3, s2, a1, o1, s1, elsewhere],
      'book',
      new Set([o1.sha]),
    );
    expect(history.pending.map((e) => e.sha)).toEqual([a3.sha]);
    expect(history.entries.map((e) => [e.kind, e.name])).toEqual([
      ['savePoint', 'Chapter 2'],
      ['outside', 'Outside'],
      ['savePoint', 'Start'],
    ]);
    expect(history.entries[0]?.autosaves.map((e) => e.sha)).toEqual([a1.sha]);
    expect(history.entries[0]?.description).toBe('About it');
    expect(history.entries[1]?.description).toBe('Fixed a typo');
    expect(history.lastSavePoint?.sha).toBe(s2.sha);
    expect(history.lastSaved?.sha).toBe(a3.sha);
    expect(savePoints(history).map((e) => e.name)).toEqual([
      'Chapter 2',
      'Start',
    ]);
  });

  it('shows a before-delete copy as an entry that is no save point', () => {
    const a2 = commit('auto', 'Autosave');
    const d1 = commit('delete', "Before deleting 'Storm'");
    const a1 = commit('auto', 'Autosave');
    const s1 = commit('save', 'Start');
    const history = buildHistory([a2, d1, a1, s1], 'book', new Set());
    expect(history.pending.map((e) => e.sha)).toEqual([a2.sha]);
    expect(history.entries.map((e) => [e.kind, e.name, e.description])).toEqual(
      [
        ['beforeDelete', "Before deleting 'Storm'", ''],
        ['savePoint', 'Start', 'About it'],
      ],
    );
    expect(history.entries[0]?.autosaves.map((e) => e.sha)).toEqual([a1.sha]);
    expect(history.lastSavePoint?.sha).toBe(s1.sha);
    expect(history.lastSaved?.sha).toBe(a2.sha);
    expect(savePoints(history).map((e) => e.name)).toEqual(['Start']);
    // Without autosaves after it, the last save is still the save point.
    expect(buildHistory([d1, s1], 'book', new Set()).lastSaved?.sha).toBe(
      s1.sha,
    );
  });

  it("shows another project's commits only when they touch this one", () => {
    const other = commit('save', 'Other book', 'other');
    const auto = commit('auto', 'Autosave', 'other');
    const history = buildHistory([other, auto], 'book', new Set([auto.sha]));
    expect(history.entries.map((e) => e.kind)).toEqual(['outside']);
    expect(history.lastSaved).toBeUndefined();
  });
});

describe('formatting', () => {
  it('formats word deltas with a real minus sign', () => {
    expect(formatWordDelta(345, 'en')).toBe('+345 words');
    expect(formatWordDelta(-20, 'en')).toBe('−20 words');
    expect(formatWordDelta(1, 'en')).toBe('+1 word');
    expect(formatWordDelta(1234, 'en')).toBe('+1,234 words');
    expect(formatWordDelta(0, 'en')).toBeUndefined();
  });

  it('says how long ago something was', () => {
    const now = Date.UTC(2026, 11, 6, 12);
    const ago = (ms: number) => relativeTime(now - ms, now, 'en');
    expect(ago(10_000)).toBe('just now');
    expect(ago(-5000)).toBe('just now');
    expect(ago(4 * 60_000)).toBe('4 min ago');
    expect(ago(60 * 60_000)).toBe('1 hour ago');
    expect(ago(5 * 60 * 60_000)).toBe('5 hours ago');
    expect(ago(30 * 60 * 60_000)).toBe('yesterday');
    expect(ago(3 * 24 * 60 * 60_000)).toBe('3 days ago');
    expect(ago(30 * 24 * 60 * 60_000)).toBe(
      formatDate(now - 30 * 24 * 60 * 60_000, 'en', { dateOnly: true }),
    );
  });

  it('formats dates, falling back to English for a bad locale', () => {
    const time = Date.UTC(2026, 0, 2, 12);
    expect(formatDate(time, 'en')).toMatch(/2026/);
    expect(formatDate(time, 'not a locale!')).toMatch(/2026/);
  });
});

describe('gitGate', () => {
  it('runs git only when enabled and trusted', () => {
    expect(gitGate({ enabled: true, trusted: true })).toBe('on');
    expect(gitGate({ enabled: true, trusted: false })).toBe('untrusted');
    expect(gitGate({ enabled: false, trusted: false })).toBe('disabled');
    expect(gitGate({ enabled: false, trusted: true })).toBe('disabled');
  });
});
