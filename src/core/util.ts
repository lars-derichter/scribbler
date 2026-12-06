/** Small helpers shared by the core modules. */

/** True for `{...}` objects (not arrays, not null, not class instances). */
export function isPlainObject(
  value: unknown,
): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

/**
 * Structural equality for JSON-like values. Object keys whose value is
 * `undefined` count as absent, so `{a: 1, b: undefined}` equals `{a: 1}`.
 */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => deepEqual(item, b[i]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = definedKeys(a);
    const keysB = definedKeys(b);
    return (
      keysA.length === keysB.length &&
      keysA.every((key) => key in b && deepEqual(a[key], b[key]))
    );
  }
  return false;
}

function definedKeys(object: Record<string, unknown>): string[] {
  return Object.keys(object).filter((key) => object[key] !== undefined);
}

/** A line ending. */
export type Eol = '\n' | '\r\n' | '\r';

/**
 * Detects the line ending of a text: CRLF if any line uses it, else LF if
 * any line uses it, else CR if any line uses it, else LF.
 */
export function detectEol(text: string): Eol {
  if (text.includes('\r\n')) {
    return '\r\n';
  }
  if (text.includes('\n')) {
    return '\n';
  }
  return text.includes('\r') ? '\r' : '\n';
}

/**
 * Control characters, line and paragraph separators, and the invisible
 * marks that reorder text (bidirectional controls).
 */
const UNSAFE_CHARS =
  /[\p{Cc}\u2028\u2029\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;

/**
 * `text` from outside Scribbles (a file name, a title, a link in an
 * imported file) made safe to put in a notification, the output channel
 * or a markdown document. Control characters, line breaks and
 * bidirectional controls become U+FFFD, so the text can't start a line of
 * its own (and pass for a line of a plan) or reorder what follows it. `\`,
 * `[` and `]` are escaped, and so is a `(` right after a `]`: no `](` is
 * left, which a notification needs to show a link, `command:` links
 * included.
 */
export function displaySafe(text: string): string {
  return text
    .replace(UNSAFE_CHARS, '\uFFFD')
    .replace(/[\\[\]]/g, '\\$&')
    .replace(/\\\]\(/g, '\\]\\(');
}
