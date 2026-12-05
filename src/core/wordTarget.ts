/**
 * Word target input rules, shared by the Set Word Target input box and the
 * Inspector webview, so it must not import anything.
 */

/**
 * Plain digits, or digits grouped in threes by one separator: a comma,
 * point, apostrophe or (no-break) space, as number formats write them.
 */
const WHOLE_NUMBER =
  /^(?:\d+|\d{1,3}(?:([,.'\u2019 \u00a0\u202f])\d{3})(?:\1\d{3})*)$/;

/**
 * Reads a word target typed by the writer: a whole number above 0, with
 * optional thousands separators. A separator anywhere else is refused, so
 * 2.5 is an error rather than 25. Empty means no target (`null`).
 */
export function parseTarget(
  text: string,
): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = text.trim();
  if (trimmed === '') {
    return { ok: true, value: null };
  }
  const value = WHOLE_NUMBER.test(trimmed)
    ? Number(trimmed.replace(/\D/g, ''))
    : 0;
  if (value <= 0) {
    return {
      ok: false,
      error: 'Enter a whole number of words, such as 1500, or leave it empty.',
    };
  }
  if (!Number.isSafeInteger(value)) {
    return { ok: false, error: 'That number is too large.' };
  }
  return { ok: true, value };
}
