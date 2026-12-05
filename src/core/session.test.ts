import { describe, expect, it } from 'vitest';
import { formatSigned, localDay, sessionWords, statusBarText } from './session';

describe('localDay', () => {
  it('uses the local calendar day', () => {
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(localDay(new Date(2026, 11, 31, 0, 0))).toBe('2026-12-31');
  });
});

describe('sessionWords', () => {
  it('starts a session at the first count of the day', () => {
    expect(sessionWords(undefined, '2026-12-05', 1200)).toEqual({
      record: { day: '2026-12-05', baseline: 1200 },
      words: 0,
    });
  });

  it('counts the net words since the baseline, also negative', () => {
    const record = { day: '2026-12-05', baseline: 1200 };
    expect(sessionWords(record, '2026-12-05', 1545)).toEqual({
      record,
      words: 345,
    });
    expect(sessionWords(record, '2026-12-05', 1180).words).toBe(-20);
  });

  it('starts over on a new day', () => {
    expect(
      sessionWords({ day: '2026-12-04', baseline: 10 }, '2026-12-05', 1545),
    ).toEqual({ record: { day: '2026-12-05', baseline: 1545 }, words: 0 });
  });

  it('starts over on a broken record', () => {
    expect(
      sessionWords({ day: '2026-12-05', baseline: NaN }, '2026-12-05', 7).words,
    ).toBe(0);
  });
});

describe('formatSigned', () => {
  it('shows the sign', () => {
    expect(formatSigned(345, 'en')).toBe('+345');
    expect(formatSigned(-1020, 'en')).toBe('−1,020');
    expect(formatSigned(0, 'en')).toBe('0');
  });
});

describe('statusBarText', () => {
  it('shows words, or progress toward a target', () => {
    expect(statusBarText(1234, undefined, 'en')).toBe('$(pencil) 1,234 words');
    expect(statusBarText(1, undefined, 'en')).toBe('$(pencil) 1 word');
    expect(statusBarText(350, 1000, 'en')).toBe('$(pencil) 350 / 1,000');
  });
});
