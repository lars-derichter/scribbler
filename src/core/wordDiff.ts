/**
 * Lining up two lists of words: which words of one are the same words of
 * the other, in order. A patience diff (words that occur once in both
 * anchor the rest) with Myers' diff between the anchors, so a long text
 * with a few edits lines up quickly. Where Myers takes too many steps,
 * the anchors split the stretch again; a stretch without any lines up
 * nothing, so a text compared with the wrong one does not take ages.
 */

/**
 * A word made comparable: Unicode NFKC, case kept, curly quotes and
 * apostrophes as straight ones, `--`, `---` and the en and em dash as one
 * dash, Unicode's hyphens and minus sign as `-`, the ellipsis as `...`
 * (NFKC), soft hyphens and zero-width characters left out. What pandoc's
 * smart punctuation and Word's autocorrect change is the same word.
 */
export function normalizeWord(word: string): string {
  return word
    .normalize('NFKC')
    .replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, '')
    .replace(/[‘’\u201a\u201b\u2032]/g, "'")
    .replace(/[“”\u201e\u201f\u2033]/g, '"')
    .replace(/---|--|[\u2012-\u2015]/g, '—')
    .replace(/[\u2010\u2011\u2212]/g, '-');
}

/** Of a pair, the index in the first list and the one in the second. */
export type Match = [number, number];

/**
 * Up to how many word pairs (words of one stretch times words of the
 * other) a stretch is lined up by Myers' diff alone, without anchors.
 */
const EXACT_SIZE = 250_000;

/** How many steps Myers' diff takes before it gives up on a stretch. */
const MAX_STEPS = 1000;

/**
 * The words of `a` and `b` that line up, as pairs of indices, in order
 * in both lists. Words are compared as given: normalise them first.
 */
export function diffWords(a: readonly string[], b: readonly string[]): Match[] {
  const matches: Match[] = [];
  const stack: [number, number, number, number][] = [
    [0, a.length, 0, b.length],
  ];
  while (stack.length > 0) {
    let [a0, a1, b0, b1] = stack.pop() as [number, number, number, number];
    // The same words at both ends line up.
    while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) {
      matches.push([a0++, b0++]);
    }
    while (a0 < a1 && b0 < b1 && a[a1 - 1] === b[b1 - 1]) {
      matches.push([--a1, --b1]);
    }
    if (a0 === a1 || b0 === b1) {
      continue;
    }
    // Small stretches get the exact diff; anchors split big ones, and
    // small ones that take Myers too many steps.
    const small = (a1 - a0) * (b1 - b0) <= EXACT_SIZE;
    const exact = small ? myers(a, a0, a1, b, b0, b1) : undefined;
    if (exact) {
      matches.push(...exact);
      continue;
    }
    const anchors = uniqueAnchors(a, a0, a1, b, b0, b1);
    if (anchors.length === 0) {
      matches.push(
        ...((small ? undefined : myers(a, a0, a1, b, b0, b1)) ?? []),
      );
      continue;
    }
    let ai = a0;
    let bi = b0;
    for (const [x, y] of anchors) {
      stack.push([ai, x, bi, y]);
      matches.push([x, y]);
      ai = x + 1;
      bi = y + 1;
    }
    stack.push([ai, a1, bi, b1]);
  }
  return matches.sort((p, q) => p[0] - q[0]);
}

/**
 * Words that occur once in both stretches, as pairs, the longest run of
 * them that is in order in both.
 */
function uniqueAnchors(
  a: readonly string[],
  a0: number,
  a1: number,
  b: readonly string[],
  b0: number,
  b1: number,
): Match[] {
  const counts = new Map<
    string,
    { a: number; b: number; ai: number; bi: number }
  >();
  for (let i = a0; i < a1; i++) {
    const word = a[i] as string;
    const entry = counts.get(word) ?? { a: 0, b: 0, ai: i, bi: -1 };
    entry.a++;
    counts.set(word, entry);
  }
  for (let j = b0; j < b1; j++) {
    const entry = counts.get(b[j] as string);
    if (entry) {
      entry.b++;
      entry.bi = j;
    }
  }
  const pairs: Match[] = [];
  for (const entry of counts.values()) {
    if (entry.a === 1 && entry.b === 1) {
      pairs.push([entry.ai, entry.bi]);
    }
  }
  pairs.sort((p, q) => p[0] - q[0]);
  return longestIncreasing(pairs);
}

/** The longest run of `pairs` (sorted by first index) whose second index grows. */
function longestIncreasing(pairs: readonly Match[]): Match[] {
  const tails: number[] = [];
  const previous: number[] = new Array<number>(pairs.length).fill(-1);
  pairs.forEach(([, y], i) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((pairs[tails[middle] as number] as Match)[1] < y) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    if (low > 0) {
      previous[i] = tails[low - 1] as number;
    }
    tails[low] = i;
  });
  const result: Match[] = [];
  let at = tails.at(-1) ?? -1;
  while (at >= 0) {
    result.push(pairs[at] as Match);
    at = previous[at] as number;
  }
  return result.reverse();
}

/**
 * Myers' diff of two stretches: the pairs of a longest common
 * subsequence, or undefined when it takes more than `MAX_STEPS` edits.
 */
function myers(
  a: readonly string[],
  a0: number,
  a1: number,
  b: readonly string[],
  b0: number,
  b1: number,
): Match[] | undefined {
  const n = a1 - a0;
  const m = b1 - b0;
  const max = Math.min(n + m, MAX_STEPS);
  const offset = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = -1;
  for (let d = 0; d <= max && found < 0; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d ||
        (k !== d &&
          (v[offset + k - 1] as number) < (v[offset + k + 1] as number))
          ? (v[offset + k + 1] as number)
          : (v[offset + k - 1] as number) + 1;
      let y = x - k;
      while (x < n && y < m && a[a0 + x] === b[b0 + y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        found = d;
        break;
      }
    }
  }
  if (found < 0) {
    return undefined;
  }
  const matches: Match[] = [];
  let x = n;
  let y = m;
  for (let d = found; d > 0; d--) {
    const before = trace[d] as Int32Array;
    const k = x - y;
    const down =
      k === -d ||
      (k !== d &&
        (before[offset + k - 1] as number) <
          (before[offset + k + 1] as number));
    const previousK = down ? k + 1 : k - 1;
    const previousX = before[offset + previousK] as number;
    const previousY = previousX - previousK;
    // The diagonal run after the edit of this step.
    const runStart = down ? previousX : previousX + 1;
    while (x > runStart) {
      x--;
      y--;
      matches.push([a0 + x, b0 + y]);
    }
    x = previousX;
    y = previousY;
  }
  while (x > 0 && y > 0) {
    x--;
    y--;
    matches.push([a0 + x, b0 + y]);
  }
  return matches.reverse();
}
