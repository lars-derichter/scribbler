import { describe, expect, it } from 'vitest';
import { uniqueFootnotes } from './footnoteLabels';

/** The texts after renaming, in order. */
function unique(...bodies: string[]): string[] {
  const texts = bodies.map((body, i) => ({ id: `s${i}`, body }));
  const result = uniqueFootnotes(texts);
  expect(result.kept.size).toBe(0);
  return texts.map(({ id, body }) => result.bodies.get(id) ?? body);
}

describe('uniqueFootnotes', () => {
  it('gives a taken name a suffix, in the note and its references', () => {
    expect(
      unique('One[^1]\n\n[^1]: first\n', 'Two[^1] and[^1]\n\n[^1]: second\n'),
    ).toEqual([
      'One[^1]\n\n[^1]: first\n',
      'Two[^1-2] and[^1-2]\n\n[^1-2]: second\n',
    ]);
  });

  it('changes nothing when every name is used once', () => {
    const texts = [
      { id: 'a', body: 'One[^1]\n\n[^1]: first\n' },
      { id: 'b', body: 'Two[^lamp]\n\n[^lamp]: second\n' },
      { id: 'c', body: 'No notes.\n' },
    ];
    expect(uniqueFootnotes(texts).bodies.size).toBe(0);
  });

  it('counts on per name, past names that are there already', () => {
    expect(
      unique(
        '[^1]: a\n',
        'x[^1] y[^1-2]\n\n[^1]: b\n\n[^1-2]: c\n',
        'z[^1]\n\n[^1]: d\n',
      ),
    ).toEqual([
      '[^1]: a\n',
      'x[^1-3] y[^1-2]\n\n[^1-3]: b\n\n[^1-2]: c\n',
      'z[^1-4]\n\n[^1-4]: d\n',
    ]);
  });

  it('keeps names apart that differ in case, as pandoc does', () => {
    const bodies = ['a[^A]\n\n[^A]: x\n', 'b[^a]\n\n[^a]: y\n'];
    expect(unique(...bodies)).toEqual(bodies);
  });

  it('reads notes without a blank line between them', () => {
    expect(
      unique(
        'a[^1] b[^2]\n\n[^1]: one\n[^2]: two\n',
        'c[^1] d[^2]\n\n[^1]: three\n[^2]: four\n',
      )[1],
    ).toBe('c[^1-2] d[^2-2]\n\n[^1-2]: three\n[^2-2]: four\n');
  });

  it('leaves code and escaped brackets as written', () => {
    expect(
      unique(
        '[^1]: a\n',
        'x[^1] `[^1]` \\[^1]\n\n```\n[^1]: code\n```\n\n[^1]: b\n',
      )[1],
    ).toBe('x[^1-2] `[^1]` \\[^1]\n\n```\n[^1]: code\n```\n\n[^1-2]: b\n');
  });

  it('finds references in link texts, captions, headings and tables', () => {
    expect(
      unique(
        '[^1]: a\n',
        '# T[^1]\n\n![cap[^1]](a.png) [see[^1]](b.md)\n\n| a[^1] | b |\n| --- | --- |\n| x\\|y[^1] | z[^1] |\n\n[^1]: b\n',
      )[1],
    ).toBe(
      '# T[^1-2]\n\n![cap[^1-2]](a.png) [see[^1-2]](b.md)\n\n| a[^1-2] | b |\n| --- | --- |\n| x\\|y[^1-2] | z[^1-2] |\n\n[^1-2]: b\n',
    );
  });

  it('finds notes in quotes and lists, and references in marks', () => {
    expect(
      unique(
        '[^1]: a\n\n[^2]: a\n',
        '> q[^1]\n>\n> [^1]: in quote\n\n- {++item[^2]++}\n\n    [^2]: in list\n',
      )[1],
    ).toBe(
      '> q[^1-2]\n>\n> [^1-2]: in quote\n\n- {++item[^2-2]++}\n\n    [^2-2]: in list\n',
    );
  });

  it('leaves a reference to a note in another scribble alone', () => {
    const bodies = ['far[^1]\n', '[^1]: the note\n', 'again[^1]\n'];
    expect(unique(...bodies)).toEqual(bodies);
  });

  it('follows a split: the note is in the next scribble', () => {
    expect(
      unique(
        'a[^1]\n\n[^1]: a\n',
        'b[^1] more\n',
        'c[^2]\n\n[^1]: b\n\n[^2]: c\n',
      ),
    ).toEqual([
      'a[^1]\n\n[^1]: a\n',
      'b[^1-2] more\n',
      'c[^2]\n\n[^1-2]: b\n\n[^2]: c\n',
    ]);
  });

  it('never gives a missing note the name of a new one', () => {
    expect(unique('a[^1-2]\n\n[^1]: a\n', 'b[^1]\n\n[^1]: b\n')[1]).toBe(
      'b[^1-3]\n\n[^1-3]: b\n',
    );
  });
});
