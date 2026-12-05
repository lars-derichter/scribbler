/** A replacement of `text[start, end)` by `insert`. */
export interface TextChange {
  start: number;
  end: number;
  insert: string;
}

/**
 * The smallest single replacement that turns `before` into `after`: common
 * prefix and suffix are kept, so an editor keeps its cursor and undo history
 * outside the changed part. Undefined when the texts are equal.
 */
export function minimalChange(
  before: string,
  after: string,
): TextChange | undefined {
  if (before === after) {
    return undefined;
  }
  let prefix = 0;
  const max = Math.min(before.length, after.length);
  while (prefix < max && before[prefix] === after[prefix]) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < max - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix++;
  }
  return {
    start: prefix,
    end: before.length - suffix,
    insert: after.slice(prefix, after.length - suffix),
  };
}

const LINE_BREAK = /\r\n|\r|\n/g;

/** Whether two texts are the same apart from their line endings. */
export function sameIgnoringEol(a: string, b: string): boolean {
  return a === b || a.replace(LINE_BREAK, '\n') === b.replace(LINE_BREAK, '\n');
}

/**
 * Maps `offset` in `from` onto `to`, the same text with other line endings:
 * the same line and column.
 */
export function mapOffset(from: string, to: string, offset: number): number {
  const target = lineStarts(to);
  let line = 0;
  let start = 0;
  for (const match of from.matchAll(LINE_BREAK)) {
    const end = match.index + match[0].length;
    if (end > offset) {
      break;
    }
    line++;
    start = end;
  }
  return Math.min((target[line] ?? to.length) + offset - start, to.length);
}

/** The offset where each line of `text` starts. */
function lineStarts(text: string): number[] {
  const starts = [0];
  for (const match of text.matchAll(LINE_BREAK)) {
    starts.push(match.index + match[0].length);
  }
  return starts;
}
