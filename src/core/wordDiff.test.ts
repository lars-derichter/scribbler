import { describe, expect, it } from 'vitest';
import { diffWords, normalizeWord } from './wordDiff';

describe('normalizeWord', () => {
  it('reads what smart punctuation and autocorrect change as the same', () => {
    expect(normalizeWord('“It’s')).toBe(normalizeWord('"It\'s'));
    expect(normalizeWord('a--b')).toBe(normalizeWord('a–b'));
    expect(normalizeWord('a---b')).toBe(normalizeWord('a—b'));
    expect(normalizeWord('wait…')).toBe(normalizeWord('wait...'));
    expect(normalizeWord('para\u00adgraph')).toBe('paragraph');
    expect(normalizeWord('ﬁne')).toBe('fine');
    expect(normalizeWord('Sea')).not.toBe(normalizeWord('sea'));
    expect(normalizeWord('a-b')).not.toBe(normalizeWord('a--b'));
    // Word's non-breaking hyphen, the hyphen and the minus sign.
    for (const dash of ['\u2010', '\u2011', '\u2212']) {
      expect(normalizeWord(`well${dash}known`)).toBe('well-known');
    }
  });
});

/** The words of `b` that line up with words of `a`, as text. */
function common(a: string, b: string): string {
  const x = a.split(' ');
  const y = b.split(' ');
  const matches = diffWords(x, y);
  for (const [i, j] of matches) {
    expect(x[i]).toBe(y[j]);
  }
  for (let k = 1; k < matches.length; k++) {
    expect(matches[k]?.[0]).toBeGreaterThan(matches[k - 1]?.[0] ?? -1);
    expect(matches[k]?.[1]).toBeGreaterThan(matches[k - 1]?.[1] ?? -1);
  }
  return matches.map(([i]) => x[i]).join(' ');
}

/** The length of a longest common subsequence, the slow way. */
function lcs(a: string[], b: string[]): number {
  const table = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i]![j] =
        a[i] === b[j]
          ? table[i + 1]![j + 1]! + 1
          : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
    }
  }
  return table[0]![0]!;
}

describe('diffWords', () => {
  it('lines up the words two texts share', () => {
    expect(common('the sea was dark', 'the sea was very dark')).toBe(
      'the sea was dark',
    );
    expect(common('a b c d e', 'a x c y e')).toBe('a c e');
    expect(common('one two', 'three four')).toBe('');
    expect(diffWords([], ['a'])).toEqual([]);
    expect(diffWords(['a'], [])).toEqual([]);
  });

  it('lines up repeated words', () => {
    expect(common('the the the cat the', 'the cat the the')).toBe(
      'the cat the',
    );
    expect(common('a b a b a b', 'b a b a')).toBe('b a b a');
  });

  it('finds a longest common run of words', () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const words = ['a', 'b', 'c', 'd', 'the', 'sea'];
    for (let round = 0; round < 200; round++) {
      const x = Array.from(
        { length: Math.floor(random() * 12) },
        () => words[Math.floor(random() * words.length)] as string,
      );
      const y = Array.from(
        { length: Math.floor(random() * 12) },
        () => words[Math.floor(random() * words.length)] as string,
      );
      const matches = diffWords(x, y);
      for (const [i, j] of matches) {
        expect(x[i]).toBe(y[j]);
      }
      expect(matches.length).toBe(lcs(x, y));
    }
  });

  it('anchors a long text on words that occur once', () => {
    // Too big to line up word by word: the unique words split it.
    const x = Array.from({ length: 1000 }, (_, i) => `w${i}`);
    const y = [...x.slice(0, 500), 'new', ...x.slice(501)].reverse();
    y.reverse();
    const matches = diffWords([...x, 'tail'], ['head', ...y]);
    expect(matches.length).toBe(999);
  });

  it('lines up a long text with a few edits quickly', () => {
    const text = Array.from({ length: 50000 }, (_, i) => `w${i % 997}`);
    const edited = [...text];
    edited.splice(100, 3, 'new', 'words');
    edited.splice(40000, 0, 'more');
    const started = Date.now();
    const matches = diffWords(text, edited);
    expect(matches.length).toBe(text.length - 3);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('falls back on anchors where the exact diff takes too long', () => {
    // Small enough for Myers alone, but more than its steps apart: ten
    // shared words in 200 and in 1200.
    const x = Array.from({ length: 200 }, (_, i) =>
      i % 20 === 10 ? `k${i / 20}` : `a${i}`,
    );
    const y = Array.from({ length: 1200 }, (_, i) =>
      i % 120 === 60 ? `k${(i - 60) / 120 + 0.5}` : `b${i}`,
    );
    expect(diffWords(x, y).map(([i]) => x[i])).toEqual(
      Array.from({ length: 10 }, (_, i) => `k${i + 0.5}`),
    );
  });

  it('gives up on two texts that have nothing in order', () => {
    const x = Array.from({ length: 3000 }, (_, i) => `a${i % 2}`);
    const y = Array.from({ length: 3000 }, (_, i) => `b${i % 2}`);
    expect(diffWords(x, y)).toEqual([]);
  });
});
