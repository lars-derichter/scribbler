import { describe, expect, it } from 'vitest';
import { parseTarget } from './wordTarget';

describe('parseTarget', () => {
  it('reads whole numbers with separators', () => {
    expect(parseTarget('1500')).toEqual({ ok: true, value: 1500 });
    expect(parseTarget(' 80,000 ')).toEqual({ ok: true, value: 80000 });
    expect(parseTarget('1.000')).toEqual({ ok: true, value: 1000 });
    expect(parseTarget('2 500')).toEqual({ ok: true, value: 2500 });
  });

  it('reads empty as no target', () => {
    expect(parseTarget('  ')).toEqual({ ok: true, value: null });
  });

  it('rejects other input', () => {
    for (const text of ['0', '-5', 'lots', '12a', '1e3']) {
      expect(parseTarget(text).ok).toBe(false);
    }
    expect(parseTarget('9'.repeat(20))).toEqual({
      ok: false,
      error: 'That number is too large.',
    });
  });
});
