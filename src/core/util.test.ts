import { describe, expect, it } from 'vitest';
import { detectEol, displaySafe } from './util';

describe('detectEol', () => {
  it('prefers CRLF, then LF, then CR, and defaults to LF', () => {
    expect(detectEol('a\nb\r\nc')).toBe('\r\n');
    expect(detectEol('a\nb\rc')).toBe('\n');
    expect(detectEol('a\rb\r')).toBe('\r');
    expect(detectEol('one line')).toBe('\n');
  });
});

describe('displaySafe', () => {
  it('leaves ordinary names alone', () => {
    for (const name of ['01-the-storm.md', 'Notes (old)', 'Café: Act 1']) {
      expect(displaySafe(name)).toBe(name);
    }
  });

  it('replaces control characters, line breaks and bidi controls', () => {
    expect(displaySafe('a\nb\r\nc\td\u0000e\u007f\u0085f')).toBe(
      'a\uFFFDb\uFFFD\uFFFDc\uFFFDd\uFFFDe\uFFFD\uFFFDf',
    );
    expect(displaySafe('x\u2028y\u2029z')).toBe('x\uFFFDy\uFFFDz');
    expect(displaySafe('evil\u202Edm.exe\u2066\u200F')).toBe(
      'evil\uFFFDdm.exe\uFFFD\uFFFD',
    );
  });

  it('escapes brackets so no link can form', () => {
    expect(displaySafe('[x]')).toBe('\\[x\\]');
    expect(displaySafe('a\\b')).toBe('a\\\\b');
    const crafted = displaySafe(
      '[Undo](command:workbench.action.reloadWindow)',
    );
    expect(crafted).toBe('\\[Undo\\]\\(command:workbench.action.reloadWindow)');
    // The link pattern VS Code applies to notification messages.
    const link =
      /\[([^\]]+)\]\(((?:https?:\/\/|command:|file:)[^)\s]+)(?: (["'])(.+?)(\3))?\)/i;
    for (const name of [
      '[a](command:x)',
      '\\[a\\](command:x)',
      '[a\\](command:x)',
      'x](command:y)',
    ]) {
      expect(`[ok] ${displaySafe(name)}`).not.toMatch(link);
    }
  });
});
