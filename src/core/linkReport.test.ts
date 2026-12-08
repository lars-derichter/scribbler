import { describe, expect, it } from 'vitest';
import { plural, quotedNames, undoReport } from './linkReport';

describe('quotedNames and plural', () => {
  it('names a few and counts the rest', () => {
    expect(quotedNames([])).toBe('');
    expect(quotedNames(['A'])).toBe("'A'");
    expect(quotedNames(['A', 'B'])).toBe("'A' and 'B'");
    expect(quotedNames(['A', 'B', 'C'])).toBe("'A', 'B' and 'C'");
    expect(quotedNames(['A', 'B', 'C', 'D'])).toBe("'A', 'B' and 2 more");
    expect(plural(1, 'link')).toBe('1 link');
    expect(plural(3, 'link')).toBe('3 links');
  });
});

describe('undoReport', () => {
  it('says what it put back, and what it left', () => {
    expect(
      undoReport({ undone: 2, scribbles: 2, changed: 0, held: [] }),
    ).toEqual({ level: 'info', text: 'Put back 2 links in 2 scribbles.' });
    expect(
      undoReport({ undone: 1, scribbles: 1, changed: 2, held: ['Notes'] }).text,
    ).toBe(
      "Put back 1 link in 1 scribble. 2 links that changed since were left as they are. Links in 'Notes' were left as they are: a Scroll with unsaved changes shows it.",
    );
  });

  it('says in one sentence why there is nothing to undo', () => {
    expect(
      undoReport({ undone: 0, scribbles: 0, changed: 1, held: [] }),
    ).toEqual({
      level: 'warning',
      text: 'Nothing to undo: the link changed since.',
    });
    expect(
      undoReport({ undone: 0, scribbles: 0, changed: 2, held: ['A', 'B'] })
        .text,
    ).toBe(
      "Nothing to undo: the 2 links changed since, and a Scroll with unsaved changes shows 'A' and 'B'.",
    );
    expect(
      undoReport({ undone: 0, scribbles: 0, changed: 0, held: [] }).text,
    ).toBe('Nothing to undo: the links are gone.');
  });
});
