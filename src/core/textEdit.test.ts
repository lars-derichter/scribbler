import { describe, expect, it } from 'vitest';
import { minimalChange, type TextChange } from './textEdit';

function apply(text: string, change: TextChange | undefined): string {
  return change
    ? text.slice(0, change.start) + change.insert + text.slice(change.end)
    : text;
}

describe('minimalChange', () => {
  it('is undefined for equal texts', () => {
    expect(minimalChange('abc', 'abc')).toBeUndefined();
  });

  it('replaces only the changed middle', () => {
    const before = '# Old title\n\nBody text.\n';
    const after = '# New title\n\nBody text.\n';
    expect(minimalChange(before, after)).toEqual({
      start: 2,
      end: 5,
      insert: 'New',
    });
  });

  it.each([
    ['', 'abc'],
    ['abc', ''],
    ['abc', 'abcd'],
    ['abcd', 'abc'],
    ['aaa', 'aa'],
    ['xay', 'xaay'],
    ['---\ntitle: A\n---\n', '---\ntitle: B\n---\n'],
  ])('turns %j into %j', (before, after) => {
    expect(apply(before, minimalChange(before, after))).toBe(after);
  });
});
