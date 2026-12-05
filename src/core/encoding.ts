/** A UTF-8 byte order mark, as a character. */
export const BOM = '\uFEFF';

/** The text of a UTF-8 file, with its byte order mark split off. */
export interface Utf8Text {
  text: string;
  /** `BOM` when the file starts with one, else ''. Write it back unchanged. */
  bom: string;
}

const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/**
 * Decodes bytes that must be UTF-8, to rewrite them without loss. Returns
 * undefined for anything else: a lossy decode would replace every invalid
 * byte with U+FFFD, and writing that back destroys the original text.
 */
export function decodeUtf8(bytes: Uint8Array): Utf8Text | undefined {
  let decoded: string;
  try {
    decoded = strict.decode(bytes);
  } catch {
    return undefined;
  }
  return decoded.startsWith(BOM)
    ? { text: decoded.slice(BOM.length), bom: BOM }
    : { text: decoded, bom: '' };
}
