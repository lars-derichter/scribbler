import { describe, expect, it } from 'vitest';
import { BOM, decodeUtf8 } from './encoding';

const bytes = (...values: number[]) => new Uint8Array(values);
const utf8 = (text: string) => new TextEncoder().encode(text);

describe('decodeUtf8', () => {
  it('decodes UTF-8 without a byte order mark', () => {
    expect(decodeUtf8(utf8('Café\n'))).toEqual({
      text: 'Café\n',
      bom: '',
    });
  });

  it('splits off a byte order mark, so it can be written back', () => {
    const result = decodeUtf8(bytes(0xef, 0xbb, 0xbf, 0x2d, 0x2d, 0x2d));
    expect(result).toEqual({ text: '---', bom: BOM });
  });

  it('keeps a second byte order mark as text', () => {
    expect(decodeUtf8(utf8(`${BOM}${BOM}a`))).toEqual({
      text: `${BOM}a`,
      bom: BOM,
    });
  });

  it('refuses Latin-1 and other non-UTF-8 bytes', () => {
    // "Café" in Latin-1: 0xe9 alone is not valid UTF-8.
    expect(decodeUtf8(bytes(0x43, 0x61, 0x66, 0xe9))).toBeUndefined();
    // UTF-16 LE with its byte order mark.
    expect(decodeUtf8(bytes(0xff, 0xfe, 0x61, 0x00))).toBeUndefined();
  });

  it('decodes an empty file', () => {
    expect(decodeUtf8(bytes())).toEqual({ text: '', bom: '' });
  });
});
