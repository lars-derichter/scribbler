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
 * `text` from outside Scribbler (a file name, a title, a path) made safe
 * to put in a notification or the output channel, which show text as
 * typed. Control characters, line breaks and bidirectional controls
 * become U+FFFD, so the text can't start a line of its own (and pass for a
 * line of a plan) or reorder what follows it. `[` and `]` are escaped, and
 * so is a `(` right after a `]`: no `](` is left, which a notification
 * needs to show a link, `command:` links included. A `\` stays as it is,
 * so a Windows path shows as written. Not for a markdown document, where
 * a `\` could undo an escape: use `markdownSafe` there.
 */
export function displaySafe(text: string): string {
  return text
    .replace(UNSAFE_CHARS, '\uFFFD')
    .replace(/[[\]]/g, '\\$&')
    .replace(/\\\]\(/g, '\\]\\(');
}

/**
 * `text` from outside Scribbler made safe to put in a markdown document
 * (the Import Plan): as `displaySafe`, and `\` and `<` are escaped too, so
 * no escape is undone (`\[u\]` would otherwise read as a link to a
 * definition `[u\\]`) and no autolink (`<command:x>`) or HTML forms; `*`
 * and `_` too, so a name like `snake_case_title` or `*draft*` stays as it is.
 */
export function markdownSafe(text: string): string {
  return text
    .replace(UNSAFE_CHARS, '\uFFFD')
    .replace(/[\\[\]<*_]/g, '\\$&')
    .replace(/\\\]\(/g, '\\]\\(');
}

/**
 * Whether a file name is a markdown file: `.md` or `.markdown`, any case.
 * The one test for every way in (import, drag and drop, Unlisted files,
 * Delete Section's check), so they all agree.
 */
export function isMarkdownName(name: string): boolean {
  return markdownExtension(name) !== undefined;
}

/** The markdown extension of a file name, lowercase (`.md`, `.markdown`). */
export function markdownExtension(
  name: string,
): '.md' | '.markdown' | undefined {
  const match = /\.(md|markdown)$/i.exec(name);
  return match
    ? (`.${match[1]?.toLowerCase()}` as '.md' | '.markdown')
    : undefined;
}

/**
 * `Promise.all(items.map(work))` with at most `limit` calls of `work` in
 * flight at once; results in the order of `items`. Rejects with the first
 * error, after which no new call starts.
 */
export async function mapLimited<T, R>(
  items: readonly T[],
  limit: number,
  work: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  let failed = false;
  const worker = async (): Promise<void> => {
    while (!failed && next < items.length) {
      const index = next++;
      try {
        results[index] = await work(items[index] as T, index);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  const workers = Array.from(
    { length: Math.max(1, Math.min(limit, items.length)) },
    worker,
  );
  await Promise.all(workers);
  return results;
}
