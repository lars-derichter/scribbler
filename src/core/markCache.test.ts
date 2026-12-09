import { describe, expect, it } from 'vitest';
import { MarkCache } from './markCache';

/** A document whose text can change, counting how often it is read. */
function document(text: string) {
  return {
    version: 1,
    text,
    reads: 0,
    getText() {
      this.reads++;
      return this.text;
    },
    type(text: string) {
      this.text = text;
      this.version++;
    },
  };
}

describe('MarkCache', () => {
  it('scans a document once per version', () => {
    const cache = new MarkCache();
    const doc = document('a {++b++} c');
    const first = cache.marks(doc, true);
    expect(first.marks).toHaveLength(1);
    expect(cache.marks(doc, true)).toBe(first);
    expect(cache.marks(doc, true)).toBe(first);
    expect(doc.reads).toBe(1);
    expect(cache.scansOf(doc)).toBe(1);

    doc.type('a {++b++} {--c--}');
    expect(cache.marks(doc, true).marks).toHaveLength(2);
    expect(doc.reads).toBe(2);
  });

  it('keeps the two readings of front matter apart', () => {
    const cache = new MarkCache();
    const doc = document('---\nx: "{++y++}"\n---\nText.\n');
    expect(cache.marks(doc, true).marks).toHaveLength(0);
    expect(cache.marks(doc, false).marks).toHaveLength(1);
    expect(cache.marks(doc, true).marks).toHaveLength(0);
    expect(cache.scansOf(doc)).toBe(2);
  });

  it('keeps documents apart', () => {
    const cache = new MarkCache();
    const one = document('{++a++}');
    const two = document('plain');
    expect(cache.marks(one, true).marks).toHaveLength(1);
    expect(cache.marks(two, true).marks).toHaveLength(0);
    expect(cache.scansOf(one)).toBe(1);
    expect(cache.scansOf(two)).toBe(1);
  });
});
