import { describe, expect, it } from 'vitest';
import { detectEol } from './util';

describe('detectEol', () => {
  it('prefers CRLF, then LF, then CR, and defaults to LF', () => {
    expect(detectEol('a\nb\r\nc')).toBe('\r\n');
    expect(detectEol('a\nb\rc')).toBe('\n');
    expect(detectEol('a\rb\r')).toBe('\r');
    expect(detectEol('one line')).toBe('\n');
  });
});
