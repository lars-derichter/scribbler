import { describe, expect, it } from 'vitest';
import {
  mapOffset,
  minimalChange,
  sameIgnoringEol,
  type TextChange,
} from './textEdit';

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

describe('sameIgnoringEol', () => {
  it('ignores the kind of line break, nothing else', () => {
    expect(sameIgnoringEol('a\nb\r\nc\r', 'a\r\nb\r\nc\r\n')).toBe(true);
    expect(sameIgnoringEol('a\nb', 'a\n\nb')).toBe(false);
    expect(sameIgnoringEol('a b', 'a  b')).toBe(false);
  });
});

describe('mapOffset', () => {
  it('keeps the line and column', () => {
    // What VS Code shows (all CRLF) and what is on disk (mixed).
    const shown = '# T\r\n\r\none\r\ntwo\r\nend\r\n';
    const disk = '# T\r\n\r\none\ntwo\r\nend\r';
    for (const word of ['# T', 'one', 'two', 'wo', 'end']) {
      expect(disk.slice(mapOffset(shown, disk, shown.indexOf(word)))).toBe(
        disk.slice(disk.indexOf(word)),
      );
    }
    expect(mapOffset(shown, disk, shown.length)).toBe(disk.length);
    expect(mapOffset(shown, disk, 0)).toBe(0);
  });
});
