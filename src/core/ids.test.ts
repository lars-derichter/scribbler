import { describe, expect, it } from 'vitest';
import { newId } from './ids';

/** A random source that replays `values`, then repeats the last one. */
function sequence(...values: number[]): () => number {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)] ?? 0;
}

describe('newId', () => {
  it('makes a 4-character lowercase base-36 id', () => {
    for (let i = 0; i < 50; i++) {
      expect(newId(new Set())).toMatch(/^[0-9a-z]{4}$/);
    }
  });

  it('maps the random source onto the alphabet', () => {
    expect(newId(new Set(), sequence(0))).toBe('0000');
    expect(newId(new Set(), sequence(0.9999))).toBe('zzzz');
    expect(newId(new Set(), sequence(10 / 36, 11 / 36, 12 / 36, 35 / 36))).toBe(
      'abcz',
    );
  });

  it('tolerates a source that returns out-of-range values', () => {
    expect(newId(new Set(), sequence(1))).toBe('zzzz');
    expect(newId(new Set(), sequence(-1))).toBe('0000');
  });

  it('retries on a collision', () => {
    const random = sequence(0, 0, 0, 0, 0, 0, 0, 1 / 36);
    expect(newId(new Set(['0000']), random)).toBe('0001');
  });

  it('grows to 5 and then 6 characters after repeated collisions', () => {
    expect(newId(new Set(['0000']), sequence(0))).toBe('00000');
    expect(newId(new Set(['0000', '00000']), sequence(0))).toBe('000000');
  });

  it('throws when the random source never finds a free id', () => {
    expect(() =>
      newId(new Set(['0000', '00000', '000000']), sequence(0)),
    ).toThrow('Could not find a free scribble id');
  });
});
