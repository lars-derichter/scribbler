import { describe, expect, it } from 'vitest';
import {
  applyLineEdits,
  bodyWikilinks,
  canHoldLink,
  editsStillApplying,
  findWikilinks,
  inverseEdits,
  isLinkableTitle,
  linkTargets,
  normalizeTitle,
  retargetEdits,
  retitleEdits,
  TitleIndex,
  type Wikilink,
} from './wikilinks';

/** Each link as `line:start-end target|shown`. */
function show(links: readonly Wikilink[]): string[] {
  return links.map(
    (link) =>
      `${link.line}:${link.start}-${link.end} ${link.target}${link.shown === undefined ? '' : `|${link.shown}`}`,
  );
}

/** The text of each link's target range, to check the columns. */
function targets(text: string, links: readonly Wikilink[]): string[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  return links.map((link) =>
    (lines[link.line] ?? '').slice(link.targetStart, link.targetEnd),
  );
}

describe('findWikilinks', () => {
  it('finds links with and without shown text', () => {
    const text = 'See [[The Storm]] and [[Calm|the calm one]].\n';
    expect(show(findWikilinks(text))).toEqual([
      '0:4-17 The Storm',
      '0:22-43 Calm|the calm one',
    ]);
    expect(targets(text, findWikilinks(text))).toEqual(['The Storm', 'Calm']);
  });

  it('returns nothing quickly for text without links', () => {
    expect(findWikilinks('Just [text] here.')).toEqual([]);
    expect(bodyWikilinks('Plain.')).toEqual([]);
  });

  it('counts lines from the top of the file, past front matter and a BOM', () => {
    const text =
      '\uFEFF---\ntitle: "[[Not a link]]"\n---\n# Start\n\nGo to [[End]].\n';
    expect(show(findWikilinks(text))).toEqual(['5:6-13 End']);
    expect(targets(text, findWikilinks(text))).toEqual(['End']);
  });

  it('reads CRLF and CR line endings', () => {
    const crlf = '# A\r\n\r\nOne [[B]]\r\ntwo [[C|c]]\r\n';
    expect(show(findWikilinks(crlf))).toEqual(['2:4-9 B', '3:4-11 C|c']);
    expect(show(findWikilinks('x\r[[D]]'))).toEqual(['1:0-5 D']);
  });

  it('skips code spans, fenced and indented code', () => {
    const text = [
      'Code `[[A]]` and ``x [[B]] y`` but [[C]].',
      '',
      '```',
      '[[D]]',
      '```',
      '',
      '    [[E]]',
      '',
      '~~~md',
      '[[F]]',
      '~~~',
    ].join('\n');
    expect(show(findWikilinks(text))).toEqual(['0:35-40 C']);
  });

  it('finds the link after a code span holding the same text', () => {
    const text = 'Not `[[A]]` but [[A]].';
    expect(show(findWikilinks(text))).toEqual(['0:16-21 A']);
  });

  it('lets a code span that starts inside win over the closing brackets', () => {
    expect(findWikilinks('[[a `]]` b')).toEqual([]);
    expect(show(findWikilinks('[[a `x` b]]'))).toEqual(['0:0-11 a `x` b']);
    expect(show(findWikilinks('[[a ` b]]'))).toEqual(['0:0-9 a ` b']);
  });

  it('skips HTML blocks, inline HTML and comments', () => {
    const text = [
      '<div>',
      '[[A]]',
      '</div>',
      '',
      '<!-- [[B]] -->',
      '',
      'An <span title="[[C]]">x</span> and [[D]].',
    ].join('\n');
    expect(show(findWikilinks(text))).toEqual(['6:36-41 D']);
  });

  it('leaves out embeds, escaped brackets and empty targets', () => {
    expect(findWikilinks('![[image.png]] and ![[Note]]')).toEqual([]);
    expect(findWikilinks('\\[[Not a link]]')).toEqual([]);
    expect(findWikilinks('[[]] [[ ]] [[|shown]]')).toEqual([]);
    expect(show(findWikilinks('\\![[Note]]'))).toEqual(['0:2-10 Note']);
  });

  it('needs the link on one line, without another [[ inside', () => {
    expect(findWikilinks('[[split\nover lines]]')).toEqual([]);
    expect(show(findWikilinks('[[a [[b]]'))).toEqual(['0:4-9 b']);
    expect(show(findWikilinks('[[a]b]] [[c]]]'))).toEqual([
      '0:0-7 a]b',
      '0:8-13 c',
    ]);
  });

  it('finds links in lists, quotes and continuation lines', () => {
    const text = [
      '- one [[A]]',
      '  - two [[B]]',
      '',
      '> quote [[C]]',
      '> > deeper [[D]]',
      '',
      'para',
      '   indented [[E]]  ',
      '1. [[F|f]]',
    ].join('\n');
    const links = findWikilinks(text);
    expect(show(links)).toEqual([
      '0:6-11 A',
      '1:8-13 B',
      '3:8-13 C',
      '4:11-16 D',
      '7:12-17 E',
      '8:3-10 F|f',
    ]);
    expect(targets(text, links)).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
  });

  it('finds links in footnotes, their further paragraphs too', () => {
    const text = [
      'A claim.[^1]',
      '',
      '[^1]: [[A]]',
      '',
      '    See [[B]] and',
      '    [[C]].',
      '',
      '[[D]]',
    ].join('\n');
    const links = findWikilinks(text);
    expect(show(links)).toEqual(['2:6-11 A', '4:8-13 B', '5:4-9 C', '7:0-5 D']);
    expect(targets(text, links)).toEqual(['A', 'B', 'C', 'D']);
  });

  it('finds links in headings, with a closing sequence too', () => {
    const text = ['# On [[A]] #', '', 'Set [[B]]', '===', '', '## [[C]]'].join(
      '\n',
    );
    expect(show(findWikilinks(text))).toEqual([
      '0:5-10 A',
      '2:4-9 B',
      '5:3-8 C',
    ]);
  });

  it('finds links in table cells, with an escaped pipe', () => {
    const text = [
      '| a | b |',
      '|---|---|',
      '| [[X]] | [[X]] |',
      '| [[Y\\|why]] | z |',
    ].join('\n');
    const links = findWikilinks(text);
    expect(show(links)).toEqual(['2:2-7 X', '2:10-15 X', '3:2-12 Y|why']);
    expect(targets(text, links)).toEqual(['X', 'X', 'Y']);
  });

  it('skips image alt text; marks a link in the text of a markdown link', () => {
    const text = '[see [[A]]](url) and ![alt [[B]]](img.png), [[C]]';
    const links = findWikilinks(text);
    expect(show(links)).toEqual(['0:5-10 A', '0:44-49 C']);
    expect(links.map((link) => link.inLink)).toEqual([true, undefined]);
  });

  it('gives way to a markdown link that starts at the same bracket', () => {
    // CommonMark: a link with the text `[A]`.
    expect(show(findWikilinks('[[A]](b.md)'))).toEqual([]);
    expect(show(findWikilinks('[[A]](<b c.md> "title")'))).toEqual([]);
    expect(show(findWikilinks('[[A]]()'))).toEqual([]);
    // Not a link destination: the wikilink stays.
    expect(show(findWikilinks('[[A]] (b.md)'))).toEqual(['0:0-5 A']);
    expect(show(findWikilinks('[[A]](b.md'))).toEqual(['0:0-5 A']);
    expect(show(findWikilinks('[[A]](b c.md)'))).toEqual(['0:0-5 A']);
  });

  it('gives way to a reference link with a defined label', () => {
    const defined = '[[A]][ref] and [[B]][]\n\n[ref]: b.md\n';
    expect(show(findWikilinks(defined))).toEqual(['0:15-20 B']);
    // Not defined: no markdown link, so the wikilink stays.
    expect(show(findWikilinks('[[A]][nope]'))).toEqual(['0:0-5 A']);
    expect(show(findWikilinks('[[A]][[B]]'))).toEqual(['0:0-5 A', '0:5-10 B']);
  });

  it('skips TeX math as pandoc reads it', () => {
    expect(show(findWikilinks('Inline $[[B]]$ here.'))).toEqual([]);
    expect(show(findWikilinks('Display $$x [[B]] y$$ here.'))).toEqual([]);
    expect(show(findWikilinks('$$\n[[B]]\n$$'))).toEqual([]);
    expect(show(findWikilinks('$a$ then [[B]] and $c$'))).toEqual(['0:9-14 B']);
    expect(show(findWikilinks('Escaped $\\$ [[B]]$'))).toEqual([]);
  });

  it('reads dollars that are no math as text', () => {
    // A space after the opening `$`, before the closing one, or a digit
    // after it: no math.
    expect(show(findWikilinks('$5 and [[B]] cost $10'))).toEqual(['0:7-12 B']);
    expect(show(findWikilinks('$ [[B]]$'))).toEqual(['0:2-7 B']);
    expect(show(findWikilinks('$[[B]] $'))).toEqual(['0:1-6 B']);
    expect(show(findWikilinks('\\$[[B]]$'))).toEqual(['0:2-7 B']);
    expect(show(findWikilinks('$$ and [[B]]'))).toEqual(['0:7-12 B']);
    expect(show(findWikilinks('`$`[[B]]`$`'))).toEqual(['0:3-8 B']);
  });

  it('finds the same link twice on one line', () => {
    expect(show(findWikilinks('[[A]] and [[A]]'))).toEqual([
      '0:0-5 A',
      '0:10-15 A',
    ]);
  });

  it('keeps odd titles as typed', () => {
    const text = 'To [[Take #1: the *Big* one!]] and [[Ünïcödé — ok]].';
    expect(findWikilinks(text).map((link) => link.target)).toEqual([
      'Take #1: the *Big* one!',
      'Ünïcödé — ok',
    ]);
  });

  it('reads a body without front matter as it is', () => {
    const body = '---\nnot: front matter\n---\n\n[[A]]\n';
    expect(show(bodyWikilinks(body))).toEqual(['4:0-5 A']);
    expect(show(findWikilinks(body))).toEqual(['4:0-5 A']);
    expect(show(bodyWikilinks('<!-- scribble:k3f9 -->\n# T\n\n[[A]]'))).toEqual(
      ['3:0-5 A'],
    );
  });
});

describe('normalizeTitle', () => {
  it('ignores case, repeated whitespace and curly quotes', () => {
    expect(normalizeTitle('  The   Storm\t')).toBe('the storm');
    expect(normalizeTitle('Anna’s “Song”')).toBe(
      normalizeTitle(`anna's "song"`),
    );
    expect(normalizeTitle('‚Low‘ „double“ ‛x‟ ʼa')).toBe(
      `'low' "double" 'x" 'a`,
    );
    expect(normalizeTitle('ÉCOLE')).toBe('école');
  });

  it('leaves out an attribute block at the end', () => {
    expect(normalizeTitle('Appendix {.unnumbered}')).toBe('appendix');
    const index = new TitleIndex([
      { id: 'a', title: 'Appendix', trash: false },
    ]);
    expect(index.target('Appendix {-}')).toBe('a');
  });

  it('applies NFKC', () => {
    expect(normalizeTitle('ﬁle Ｔｅｓｔ')).toBe('file test');
    expect(normalizeTitle('é')).toBe('é');
  });

  it('keeps other punctuation', () => {
    expect(normalizeTitle('The End.')).not.toBe(normalizeTitle('The End'));
    expect(normalizeTitle('A-B')).not.toBe(normalizeTitle('A B'));
  });
});

describe('isLinkableTitle', () => {
  it('refuses titles a link cannot hold', () => {
    expect(isLinkableTitle('Chapter One')).toBe(true);
    expect(isLinkableTitle('A | B')).toBe(false);
    expect(isLinkableTitle('A [[B')).toBe(false);
    expect(isLinkableTitle('A ]] B')).toBe(false);
    expect(isLinkableTitle('A\nB')).toBe(false);
    expect(isLinkableTitle('  ')).toBe(false);
    expect(isLinkableTitle('A [B] C')).toBe(true);
  });
});

describe('TitleIndex', () => {
  const index = new TitleIndex([
    { id: 'a', title: 'The Storm', trash: false },
    { id: 'b', title: 'Calm', trash: false },
    { id: 'c', title: 'calm', trash: true },
    { id: 'd', title: 'Cut Scene', trash: true },
    { id: 'e', title: 'Twin', trash: false },
    { id: 'f', title: 'twin', trash: false },
    { id: 'g', title: 'Twin', trash: true },
    { id: 'h', title: 'Old', trash: true },
    { id: 'i', title: 'old', trash: true },
  ]);

  it('resolves unique, trashed, ambiguous and missing targets', () => {
    expect(index.resolve('the  storm')).toEqual({ kind: 'unique', id: 'a' });
    expect(index.resolve('Cut scene')).toEqual({ kind: 'trash', id: 'd' });
    expect(index.resolve('Nowhere')).toEqual({ kind: 'missing' });
  });

  it('lets one scribble outside the Trash win over any in it', () => {
    expect(index.resolve('CALM')).toEqual({ kind: 'unique', id: 'b' });
    // Two outside the Trash are ambiguous; the one in it does not count.
    expect(index.resolve('twin')).toEqual({
      kind: 'ambiguous',
      ids: ['e', 'f'],
    });
    // Only in the Trash: the first of them.
    expect(index.resolve('OLD')).toEqual({ kind: 'trash', id: 'h' });
  });

  it('gives the target id, counts titles and lists candidates', () => {
    expect(index.target('The Storm')).toBe('a');
    expect(index.target('Cut Scene')).toBe('d');
    expect(index.target('Calm')).toBe('b');
    expect(index.target('Twin')).toBeUndefined();
    expect(index.target('x')).toBeUndefined();
    expect(index.count('calm')).toBe(2);
    expect(index.count('x')).toBe(0);
    expect(index.candidate('b')?.title).toBe('Calm');
    expect(index.all().map(({ id }) => id)).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
      'f',
      'g',
      'h',
      'i',
    ]);
  });
});

describe('linkTargets', () => {
  it('gives each normalised target once, sorted', () => {
    expect(linkTargets(findWikilinks('[[B]] [[a]] [[ b ]] [[A|x]]'))).toEqual([
      'a',
      'b',
    ]);
  });
});

describe('retargetEdits and applyLineEdits', () => {
  it('rewrites targets and keeps shown text', () => {
    const text = '\uFEFF# T\r\n\r\n[[old]] and [[Old|shown]] and [[other]]\r\n';
    const links = findWikilinks(text);
    const edits = retargetEdits(links, (link) =>
      normalizeTitle(link.target) === 'old' ? 'New Title' : undefined,
    );
    expect(applyLineEdits(text, edits)).toBe(
      '\uFEFF# T\r\n\r\n[[New Title]] and [[New Title|shown]] and [[other]]\r\n',
    );
  });

  it('keeps the table escape before a pipe', () => {
    const text = '| [[A\\|a]] |\n|---|\n';
    const edits = retargetEdits(findWikilinks(`x\n\n${text}`), () => 'B');
    expect(applyLineEdits(`x\n\n${text}`, edits)).toBe(
      `x\n\n| [[B\\|a]] |\n|---|\n`,
    );
  });

  it('leaves a link alone for a title it cannot hold or the same title', () => {
    const links = findWikilinks('[[A]] [[B]]');
    expect(retargetEdits(links, () => 'X | Y')).toEqual([]);
    expect(retargetEdits(links, (link) => link.target)).toEqual([]);
  });

  it('applies nothing for no edits and skips lines that are not there', () => {
    expect(applyLineEdits('abc', [])).toBe('abc');
    expect(
      applyLineEdits('abc', [{ line: 3, start: 0, end: 1, text: 'x' }]),
    ).toBe('abc');
  });
});

describe('escaped pipes outside tables', () => {
  it('drops the backslash before the pipe from the target', () => {
    const text = 'See [[Y\\|why]].';
    const links = findWikilinks(text);
    expect(show(links)).toEqual(['0:4-14 Y|why']);
    expect(targets(text, links)).toEqual(['Y']);
  });
});

describe('canHoldLink', () => {
  const text = [
    '---',
    'title: x',
    '---',
    'Prose [[',
    '```',
    'code [[',
    '```',
    '<div>',
    '[[',
    '</div>',
    '',
    '    indented [[',
  ].join('\n');

  it('says no in front matter, code and HTML blocks', () => {
    expect(
      [0, 1, 2, 3, 4, 5, 7, 8, 10, 11].map((line) => canHoldLink(text, line)),
    ).toEqual([
      false,
      false,
      false,
      true,
      false,
      false,
      false,
      false,
      true,
      false,
    ]);
  });

  it('reads a body without front matter when asked', () => {
    expect(canHoldLink('---\n[[', 1, { frontMatter: false })).toBe(true);
  });
});

describe('retitleEdits', () => {
  const before = new TitleIndex([
    { id: 'a', title: 'Old', trash: false },
    { id: 'b', title: 'Twin', trash: false },
    { id: 'c', title: 'Twin', trash: false },
    { id: 'd', title: 'Gone', trash: true },
  ]);

  it('rewrites only links that led to that one scribble', () => {
    const text = '[[old]] [[Old|kept]] [[Twin]] [[Gone]] [[Other]]';
    const edits = retitleEdits(findWikilinks(text), before, [
      { fromId: 'a', fromTitle: 'Old', toTitle: 'New One' },
      { fromId: 'b', fromTitle: 'Twin', toTitle: 'Single' },
      { fromId: 'd', fromTitle: 'Gone', toTitle: 'Back' },
    ]);
    expect(applyLineEdits(text, edits)).toBe(
      '[[New One]] [[New One|kept]] [[Twin]] [[Back]] [[Other]]',
    );
  });
});

describe('inverseEdits and editsStillApplying', () => {
  it('undoes edits at their new places, several on one line', () => {
    const text = 'a [[x]] b [[x]]\n[[x]]';
    const edits = retargetEdits(findWikilinks(text), () => 'longer');
    const after = applyLineEdits(text, edits);
    expect(after).toBe('a [[longer]] b [[longer]]\n[[longer]]');
    const lines = text.split('\n');
    const inverse = inverseEdits(edits, (line) => lines[line] ?? '');
    expect(inverse.map((undo) => undo.expected)).toEqual([
      'longer',
      'longer',
      'longer',
    ]);
    expect(
      applyLineEdits(
        after,
        inverse.map((undo) => undo.edit),
      ),
    ).toBe(text);
    expect(editsStillApplying(after, inverse).changed).toBe(0);
  });

  it('applies only where the text is still what the edit wrote', () => {
    const edits = [
      { edit: { line: 0, start: 2, end: 8, text: 'x' }, expected: 'longer' },
      { edit: { line: 1, start: 2, end: 8, text: 'x' }, expected: 'longer' },
    ];
    expect(editsStillApplying('[[longer]]\r\n[[other]]', edits)).toEqual({
      apply: [edits[0]?.edit],
      changed: 1,
    });
  });
  it('finds what the edit wrote when typing moved it along the line', () => {
    const text = 'a [[x]] b [[x]]';
    const edits = retargetEdits(findWikilinks(text), () => 'longer');
    const after = applyLineEdits(text, edits);
    const inverse = inverseEdits(edits, () => text);
    const typed = `So ${after.replace(' b ', ' and b ')}`;
    const result = editsStillApplying(typed, inverse);
    expect(result.changed).toBe(0);
    expect(applyLineEdits(typed, result.apply)).toBe('So a [[x]] and b [[x]]');
    // Gone from the line: left, and counted.
    expect(editsStillApplying('a [[y]] b [[longer]]', inverse)).toMatchObject({
      changed: 1,
    });
  });
});
