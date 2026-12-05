import { describe, expect, it } from 'vitest';
import { parseTarget } from './wordTarget';

describe('parseTarget', () => {
  it('reads whole numbers with separators', () => {
    expect(parseTarget('1500')).toEqual({ ok: true, value: 1500 });
    expect(parseTarget(' 80,000 ')).toEqual({ ok: true, value: 80000 });
    expect(parseTarget('1.000')).toEqual({ ok: true, value: 1000 });
    expect(parseTarget('2 500')).toEqual({ ok: true, value: 2500 });
    expect(parseTarget("1'234'567")).toEqual({ ok: true, value: 1234567 });
    expect(parseTarget('80\u202f000')).toEqual({ ok: true, value: 80000 });
  });

  it('refuses separators outside thousands positions', () => {
    // QC regression: 2.5 used to become 25.
    for (const text of [
      '2.5',
      '1,5',
      '12,34',
      '1,0000',
      ',100',
      '100,',
      '1,000.000',
      '1 000,000',
      '1__000',
      '1_000',
    ]) {
      expect(parseTarget(text)).toEqual({
        ok: false,
        error:
          'Enter a whole number of words, such as 1500, or leave it empty.',
      });
    }
  });

  it('reads empty as no target', () => {
    expect(parseTarget('  ')).toEqual({ ok: true, value: null });
  });

  it('rejects other input', () => {
    for (const text of ['0', '000', '0,000', '-5', 'lots', '12a', '1e3']) {
      expect(parseTarget(text).ok).toBe(false);
    }
    expect(parseTarget('9'.repeat(20))).toEqual({
      ok: false,
      error: 'That number is too large.',
    });
  });
});
