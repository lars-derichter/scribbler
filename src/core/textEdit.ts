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
