/**
 * Word target input rules, shared by the Set Word Target input box and the
 * Inspector webview, so it must not import anything.
 */

/**
 * Reads a word target typed by the writer: a whole number above 0, with
 * optional thousands separators. Empty means no target (`null`).
 */
export function parseTarget(
  text: string,
): { ok: true; value: number | null } | { ok: false; error: string } {
  const clean = text.trim().replace(/[\s,.'’_]/g, '');
  if (clean === '') {
    return { ok: true, value: null };
  }
  if (!/^\d+$/.test(clean) || Number(clean) <= 0) {
    return {
      ok: false,
      error: 'Enter a whole number of words, such as 1500, or leave it empty.',
    };
  }
  const value = Number(clean);
  if (!Number.isSafeInteger(value)) {
    return { ok: false, error: 'That number is too large.' };
  }
  return { ok: true, value };
}
