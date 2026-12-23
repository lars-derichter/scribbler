import { describe, expect, it } from 'vitest';
import {
  atLineStart,
  escapeTyped,
  actionResult,
  applyMarks,
  countMarks,
  type CriticMark,
  excerpt,
  exportResult,
  findMarks,
  formatNote,
  isChange,
  markAt,
  type MarkChoice,
  markChanges,
  marksIn,
  markSummaries,
  markTextProblem,
  mayHoldMarks,
  deletionRange,
  newMarkChange,
  parseNote,
  type ReviewAction,
  spanText,
  UNKNOWN_AUTHOR,
  wordMarks,
  wordMarkSpans,
} from './critic';
import type { TextChange } from './textEdit';

/** Each mark as `kind "as written"`. */
function show(text: string): string[] {
  return findMarks(text).marks.map(
    (mark) =>
      `${mark.kind} ${JSON.stringify(text.slice(mark.start, mark.end))}`,
  );
}

function broken(text: string, frontMatter = true): string[] {
  return findMarks(text, { frontMatter }).broken.map(
    (mark) =>
      `${mark.kind} ${mark.reason} ${JSON.stringify(text.slice(mark.start, mark.end))}@${mark.start}`,
  );
}

/** Accept or reject the changes, resolve the comments. */
function decide(text: string, action: 'accept' | 'reject'): string {
  return applyMarks(text, findMarks(text).marks, (mark) =>
    exportResult(mark, action),
  );
}

function act(text: string, action: ReviewAction): string {
  return applyMarks(text, findMarks(text).marks, (mark) =>
    actionResult(mark, action),
  );
}

function applyChanges(text: string, changes: readonly TextChange[]): string {
  let result = text;
  for (const change of [...changes].reverse()) {
    result =
      result.slice(0, change.start) + change.insert + result.slice(change.end);
  }
  return result;
}

describe('findMarks', () => {
  it('finds the five marks with their parts', () => {
    const text =
      'A {++new++} and {--old--}, {~~this~>that~~}, {==this==}{>>@Ed: why?<<} and {>>a note<<}.';
    const { marks, broken: none } = findMarks(text);
    expect(none).toEqual([]);
    expect(marks.map((mark) => mark.kind)).toEqual([
      'insertion',
      'deletion',
      'substitution',
      'highlight',
      'comment',
    ]);
    const [insertion, deletion, substitution, highlight, comment] = marks as [
      CriticMark,
      CriticMark,
      CriticMark,
      CriticMark,
      CriticMark,
    ];
    expect(text.slice(insertion.start, insertion.end)).toBe('{++new++}');
    expect(insertion.text).toBe('new');
    expect(deletion.text).toBe('old');
    expect(substitution.text).toBe('this');
    expect(substitution.replacement).toBe('that');
    expect(highlight.text).toBe('this');
    expect(highlight.comment).toBe('@Ed: why?');
    expect(text.slice(highlight.start, highlight.end)).toBe(
      '{==this==}{>>@Ed: why?<<}',
    );
    expect(comment.text).toBe('a note');
    // Spans and delimiters point at the source.
    const slices = (mark: CriticMark) =>
      mark.delimiters.map((span) => text.slice(span.start, span.end));
    expect(slices(insertion)).toEqual(['{++', '++}']);
    expect(slices(substitution)).toEqual(['{~~', '~>', '~~}']);
    expect(slices(highlight)).toEqual(['{==', '==}', '{>>', '<<}']);
    expect(slices(comment)).toEqual(['{>>', '<<}']);
    const span = substitution.replacementSpan;
    expect(span && text.slice(span.start, span.end)).toBe('that');
    const note = highlight.commentSpan;
    expect(note && text.slice(note.start, note.end)).toBe('@Ed: why?');
    expect(text.slice(deletion.textSpan.start, deletion.textSpan.end)).toBe(
      'old',
    );
  });

  it('returns nothing quickly for text without marks', () => {
    expect(mayHoldMarks('Just {braces} and ++ here.')).toBe(false);
    expect(findMarks('Just {braces} and ++ here.')).toEqual({
      marks: [],
      broken: [],
    });
    expect(mayHoldMarks('a {++b')).toBe(true);
  });

  it('allows empty marks and a highlight without a comment', () => {
    expect(show('a {++++} b {==plain==} c')).toEqual([
      'insertion "{++++}"',
      'highlight "{==plain==}"',
    ]);
    expect(findMarks('{==plain==}').marks[0]?.comment).toBeUndefined();
  });

  it('keeps a highlight apart from a comment that is not right after it', () => {
    expect(show('{==a==} {>>b<<}')).toEqual([
      'highlight "{==a==}"',
      'comment "{>>b<<}"',
    ]);
  });

  it('counts offsets past a byte order mark and front matter', () => {
    const text = '﻿---\ntitle: "{++no++}"\n---\nBody {++yes++}.\n';
    const [mark] = findMarks(text).marks;
    expect(findMarks(text).marks).toHaveLength(1);
    expect(mark && text.slice(mark.start, mark.end)).toBe('{++yes++}');
  });

  it('reads front matter as text when asked not to skip it', () => {
    const text = '---\na {++b++}\n---\n';
    expect(findMarks(text).marks).toHaveLength(0);
    expect(findMarks(text, { frontMatter: false }).marks).toHaveLength(1);
  });

  it('reads CRLF and CR line endings', () => {
    const crlf = 'One {++a\r\nb++} two\r\n\r\nThree {--c--}\r\n';
    expect(show(crlf)).toEqual([
      'insertion "{++a\\r\\nb++}"',
      'deletion "{--c--}"',
    ]);
    expect(show('x\r{--y--}')).toEqual(['deletion "{--y--}"']);
  });

  it('finds no marks in code or HTML', () => {
    const text = [
      'Code `{++no++}` and ``{--no `--}` ``, <b title="{++no++}">x</b>.',
      '',
      '```',
      '{++no++}',
      '```',
      '',
      '    {--no--}',
      '',
      '<div>',
      '{++no++}',
      '</div>',
      '',
      '<!-- {++no++} -->',
      '',
      'Text <!-- {>>no<<} --> and {++yes++}.',
    ].join('\n');
    expect(show(text)).toEqual(['insertion "{++yes++}"']);
    expect(broken(text)).toEqual([]);
  });

  it('skips a code span inside a mark when looking for its closing', () => {
    expect(show('{++see `++}` here++} after')).toEqual([
      'insertion "{++see `++}` here++}"',
    ]);
  });

  it('opens no mark at an escaped brace', () => {
    expect(show('\\{++no++} and \\\\{++yes++}')).toEqual([
      'insertion "{++yes++}"',
    ]);
    expect(broken('\\{++ never closed')).toEqual([]);
  });

  it('spans lines in a paragraph, a quote and a list item', () => {
    expect(show('One {++two\nthree++} four.')).toEqual([
      'insertion "{++two\\nthree++}"',
    ]);
    const quote = '> A {--b\n> c--} d';
    const [mark] = findMarks(quote).marks;
    expect(mark?.text).toBe('b\n> c');
    expect(show('- a {==b\n  c==}{>>n<<}\n- d')).toEqual([
      'highlight "{==b\\n  c==}{>>n<<}"',
    ]);
  });

  it('finds marks in headings and table cells', () => {
    expect(
      show('# The {--Old--}{++New++} Storm\n\nSetext {++x++}\n---\n'),
    ).toEqual([
      'deletion "{--Old--}"',
      'insertion "{++New++}"',
      'insertion "{++x++}"',
    ]);
    const table = '| a | {++b++} |\n|---|---|\n| {--c--} | d \\| e {==f==} |\n';
    expect(show(table)).toEqual([
      'insertion "{++b++}"',
      'deletion "{--c--}"',
      'highlight "{==f==}"',
    ]);
  });

  it('finds marks in footnotes, their further paragraphs too', () => {
    const text = [
      'A claim.[^1] Another.[^2]',
      '',
      '[^1]: {++Source++}',
      '',
      '    More {--old--} text.',
      '',
      '[^2]:\t{==See==}{>>which?<<}',
      '  lazy {~~a~>b~~}',
      '',
      'After {++z++}.',
    ].join('\n');
    const spans = findMarks(text).marks.map((mark) =>
      text.slice(mark.start, mark.end),
    );
    expect(spans).toEqual([
      '{++Source++}',
      '{--old--}',
      '{==See==}{>>which?<<}',
      '{~~a~>b~~}',
      '{++z++}',
    ]);
  });

  it('keeps wikilinks inside marks', () => {
    expect(show('{++See [[The Storm]].++} [see {--[[Calm]]--}](a.md)')).toEqual(
      ['insertion "{++See [[The Storm]].++}"', 'deletion "{--[[Calm]]--}"'],
    );
  });

  it('reports an opening that is not closed in its block', () => {
    expect(broken('{++one\n\ntwo++}')).toEqual(['insertion unclosed "{++"@0']);
    expect(broken('# a {--b\n\nc--}')).toEqual(['deletion unclosed "{--"@4']);
    expect(broken('- a {==b\n- c==}')).toEqual(['highlight unclosed "{=="@4']);
    expect(broken('| a {>>b | c<<} |\n|---|---|\n')).toHaveLength(1);
  });

  it('reports a mark that holds another, and keeps the inner one', () => {
    expect(broken('{++a {--b--} c++}')).toEqual(['insertion nested "{++"@0']);
    expect(show('{++a {--b--} c++}')).toEqual(['deletion "{--b--}"']);
  });

  it('reports a substitution without ~>', () => {
    expect(broken('{~~a b~~}')).toEqual(['substitution separator "{~~"@0']);
  });

  it('lets a highlight stand alone when its comment is not closed', () => {
    const text = '{==a==}{>>b';
    expect(show(text)).toEqual(['highlight "{==a==}"']);
    expect(broken(text)).toEqual(['comment unclosed "{>>"@7']);
  });

  it('reads a Scroll: markers end marks', () => {
    const scroll =
      '<!-- scribble:a1 -->\nOne {++x\n<!-- scribble:b2 -->\ny++}\n';
    expect(broken(scroll, false)).toEqual(['insertion unclosed "{++"@25']);
  });
});

describe('notes and authors', () => {
  it('reads an author from @Name:', () => {
    expect(parseNote('@Ed: Cut this?')).toEqual({
      author: 'Ed',
      note: 'Cut this?',
    });
    expect(parseNote('@Ann Smith:no space')).toEqual({
      author: 'Ann Smith',
      note: 'no space',
    });
    expect(parseNote(' plain note ')).toEqual({ note: 'plain note' });
    expect(parseNote('@: empty')).toEqual({ note: '@: empty' });
    expect(parseNote('@   : blank')).toEqual({ note: '@   : blank' });
    expect(parseNote(`@${'x'.repeat(41)}: long`).author).toBeUndefined();
    expect(parseNote(`@${'x'.repeat(40)}: long`).author).toBe('x'.repeat(40));
    expect(parseNote('@a\nb: c').author).toBeUndefined();
    expect(parseNote('mail @Ed: no').author).toBeUndefined();
  });

  it('writes a note that parseNote reads back', () => {
    expect(formatNote('Cut this?')).toBe('Cut this?');
    expect(formatNote('Cut this?', 'Ed')).toBe('@Ed: Cut this?');
    expect(parseNote(formatNote('x', 'A: B\nC'))).toEqual({
      author: 'A B C',
      note: 'x',
    });
    expect(parseNote(formatNote('x', 'y'.repeat(50))).author).toBe(
      'y'.repeat(40),
    );
    expect(formatNote('x', ' : ')).toBe('x');
  });
});

describe('kinds, counts and places', () => {
  const text = '{++a++} {--b--} {~~c~>d~~} {==e==} {>>f<<}';
  const { marks } = findMarks(text);

  it('tells changes from comments', () => {
    expect(marks.map(isChange)).toEqual([true, true, true, false, false]);
    expect(countMarks(marks)).toEqual({ changes: 3, comments: 2 });
  });

  it('shortens text for a list', () => {
    expect(excerpt('  a\n  b  ')).toBe('a b');
    expect(excerpt('word '.repeat(20), 12)).toBe('word word…');
    expect(excerpt('exactly', 7)).toBe('exactly');
  });

  it('finds the mark at an offset, its edges included', () => {
    expect(markAt(marks, 0)?.kind).toBe('insertion');
    expect(markAt(marks, 7)?.kind).toBe('insertion');
    expect(markAt(marks, 8)?.kind).toBe('deletion');
    expect(markAt(marks, text.length + 5)).toBeUndefined();
  });

  it('finds the marks a range touches', () => {
    expect(marksIn(marks, 3, 10).map((mark) => mark.kind)).toEqual([
      'insertion',
      'deletion',
    ]);
    expect(marksIn(marks, 0, text.length)).toHaveLength(5);
    expect(marksIn(marks, 7, 7).map((mark) => mark.kind)).toEqual([
      'insertion',
    ]);
    expect(marksIn(marks, 7, 8)).toEqual([]);
  });
});

describe('markSummaries', () => {
  it('sums up each mark for a list, positions as an editor counts', () => {
    const text =
      '\uFEFF---\nstatus: draft\n---\r\nA {++new  words++} and {~~old~>new~~}.\r\n{==this==}{>>@Ed: Why?<<} {>>plain<<} {--x\r\ny--}\r\n';
    expect(markSummaries(text)).toEqual([
      {
        kind: 'insertion',
        start: { line: 3, character: 2 },
        end: { line: 3, character: 18 },
        excerpt: 'new words',
      },
      {
        kind: 'substitution',
        start: { line: 3, character: 23 },
        end: { line: 3, character: 37 },
        excerpt: 'old → new',
      },
      {
        kind: 'highlight',
        start: { line: 4, character: 0 },
        end: { line: 4, character: 25 },
        excerpt: 'this',
        note: 'Why?',
        author: 'Ed',
      },
      {
        kind: 'comment',
        start: { line: 4, character: 26 },
        end: { line: 4, character: 37 },
        excerpt: '',
        note: 'plain',
      },
      {
        kind: 'deletion',
        start: { line: 4, character: 38 },
        end: { line: 5, character: 4 },
        excerpt: 'x y',
      },
    ]);
    expect(markSummaries('No marks.')).toEqual([]);
  });
});

describe('accepting, rejecting and resolving', () => {
  it('gives each mark its result per action', () => {
    const text = '{++a++} {--b--} {~~c~>d~~} {==e==}{>>n<<} {==h==} {>>f<<}';
    const { marks } = findMarks(text);
    const results = (action: ReviewAction) =>
      marks.map((mark) => actionResult(mark, action) ?? null);
    expect(results('accept')).toEqual(['a', '', 'd', null, null, null]);
    expect(results('reject')).toEqual(['', 'b', 'c', null, null, null]);
    expect(results('resolve')).toEqual([null, null, null, 'e', 'h', '']);
    expect(marks.map((mark) => exportResult(mark, 'accept'))).toEqual([
      'a',
      '',
      'd',
      'e',
      'h',
      '',
    ]);
    expect(marks.map((mark) => exportResult(mark, 'reject'))).toEqual([
      '',
      'b',
      'c',
      'e',
      'h',
      '',
    ]);
  });

  it('accepts and rejects all changes, leaving comments', () => {
    const text = 'The {~~quick~>slow~~} fox {++really ++}jumps{>>why?<<}.';
    expect(act(text, 'accept')).toBe('The slow fox really jumps{>>why?<<}.');
    expect(act(text, 'reject')).toBe('The quick fox jumps{>>why?<<}.');
    expect(act(text, 'resolve')).toBe(
      'The {~~quick~>slow~~} fox {++really ++}jumps.',
    );
    expect(decide(text, 'accept')).toBe('The slow fox really jumps.');
  });

  it('never leaves two spaces between words', () => {
    expect(decide('one {--two--} three', 'accept')).toBe('one three');
    expect(decide('one {++two++} three', 'reject')).toBe('one three');
    expect(decide('a {>>x<<} b', 'accept')).toBe('a b');
    expect(decide('a {--x--} {--y--} b', 'accept')).toBe('a b');
    expect(decide('a {--x--}{--y--} b', 'accept')).toBe('a b');
  });

  it('never leaves a space before punctuation or at a line end', () => {
    expect(decide('the end {--here--}.', 'accept')).toBe('the end.');
    expect(decide('one {++two++}, three', 'reject')).toBe('one, three');
    expect(decide('(a {>>n<<})', 'accept')).toBe('(a)');
    expect(decide('the end {--here--}\nnext', 'accept')).toBe('the end\nnext');
  });

  it('never leaves a space at a line start or after an opening bracket', () => {
    expect(decide('{--Old--} start', 'accept')).toBe('start');
    expect(decide('a\n{--Old--} start', 'accept')).toBe('a\nstart');
    expect(decide('({--x--} y)', 'accept')).toBe('(y)');
  });

  it('reads quotes as brackets and a non-breaking space as a space', () => {
    expect(decide('He said "{--very--} good".', 'accept')).toBe(
      'He said "good".',
    );
    expect(decide('"yes {--indeed--}" he said', 'accept')).toBe(
      '"yes" he said',
    );
    expect(decide('say “{--x--} hi”', 'accept')).toBe('say “hi”');
    expect(decide('a\u00a0{--x--} b', 'accept')).toBe('a\u00a0b');
    expect(decide('mot {--x--}\u202f;', 'accept')).toBe('mot\u202f;');
    expect(decide('a"{--x--} b', 'accept')).toBe('a" b');
  });

  it('keeps the spaces that were there around the mark', () => {
    expect(decide('one{--two--} three', 'accept')).toBe('one three');
    expect(decide('one {--two--}three', 'accept')).toBe('one three');
    expect(decide('word{--s--}.', 'accept')).toBe('word.');
  });

  it('removes a line that only held the mark, never joining paragraphs', () => {
    expect(decide('A\n{--x--}\nB', 'accept')).toBe('A\nB');
    expect(decide('A\n\n{>>note<<}\n\nB', 'accept')).toBe('A\n\n\nB');
    expect(decide('A\n\n  {--x--}  \n\nB', 'accept')).toBe('A\n\n\nB');
    expect(decide('A\n{--x--}', 'accept')).toBe('A');
    expect(decide('A\r\n{--x--}', 'accept')).toBe('A');
    expect(decide('{--x--}\r\nB', 'accept')).toBe('B');
    expect(decide('{--x--}', 'accept')).toBe('');
    expect(decide('A {--x\ny--}\nB', 'accept')).toBe('A\nB');
  });

  it('removes a line left with nothing but its block markers', () => {
    expect(decide('Ingredients:\n- {--salt--}\n- pepper', 'accept')).toBe(
      'Ingredients:\n- pepper',
    );
    expect(decide('A\n> {--x--}\n> b', 'accept')).toBe('A\n> b');
    expect(decide('A\n> - [ ] {--x--}\nB', 'accept')).toBe('A\nB');
    expect(decide('A\n\n# {--Old--}\n\nB', 'accept')).toBe('A\n\n\nB');
    expect(decide('# {--Old--} #\r\nB', 'accept')).toBe('B');
    expect(decide('1. {++x++}\n2. y', 'reject')).toBe('2. y');
    expect(decide('- {--x--} {--y--}', 'accept')).toBe('');
  });

  it('keeps a marker that has text after the mark, or is text itself', () => {
    expect(decide('- {--salt--} and pepper', 'accept')).toBe('- and pepper');
    expect(decide('{--Chapter--} 1.', 'accept')).toBe('1.');
    expect(decide('# {--Old--} #hash', 'accept')).toBe('# #hash');
    expect(decide('a - {--b--}', 'accept')).toBe('a -');
  });

  it('keeps CRLF line endings', () => {
    expect(decide('one {--two--}\r\nthree {++four++}\r\n', 'accept')).toBe(
      'one\r\nthree four\r\n',
    );
  });

  it('keeps wikilinks, and drops those in removed text', () => {
    expect(decide('{++See [[A]].++} {--Not [[B]].--}', 'accept')).toBe(
      'See [[A]].',
    );
  });

  it('accepts multi-line marks in quotes and lists', () => {
    expect(decide('> a {++b\n> c++} d', 'accept')).toBe('> a b\n> c d');
    expect(decide('> a {++b\n> c++} d', 'reject')).toBe('> a d');
    expect(decide('- a {--b\n  c--}\n- d', 'accept')).toBe('- a\n- d');
  });

  it('leaves broken marks as text', () => {
    expect(decide('{++a\n\nb++} {--c--}', 'accept')).toBe('{++a\n\nb++}');
  });
});

describe('Word tracked changes', () => {
  const review = { author: 'Anna', date: '2026-12-08T21:30:00Z' };
  const word = (
    text: string,
    given: { author?: string; date: string } = review,
  ) => {
    return wordMarks(text, findMarks(text).marks, given, { next: 0 });
  };

  it('writes changes as insertion and deletion spans', () => {
    expect(word('A {++new++} and {--old--} word.')).toBe(
      'A [new]{.insertion author="Anna" date="2026-12-08T21:30:00Z"} and [old]{.deletion author="Anna" date="2026-12-08T21:30:00Z"} word.',
    );
    expect(word('The {~~wind~>gale~~}.', { author: 'Anna', date: '' })).toBe(
      'The [wind]{.deletion author="Anna"}[gale]{.insertion author="Anna"}.',
    );
  });

  it('names an unknown author when it finds none', () => {
    expect(UNKNOWN_AUTHOR).toBe('Unknown');
    expect(
      word('The {~~wind~>gale~~}.{>>Why?<<} {>>@Ed: Fine<<}', {
        author: '',
        date: '',
      }),
    ).toBe(
      'The [wind]{.deletion author="Unknown"}[gale]{.insertion author="Unknown"}.[Why?]{.comment-start id="0" author="Unknown"}[]{.comment-end id="0"} [Fine]{.comment-start id="1" author="Ed"}[]{.comment-end id="1"}',
    );
    expect(word('{++a++}', { date: '' })).toBe(
      '[a]{.insertion author="Unknown"}',
    );
  });

  it('writes comments as ranges with unique ids and their own author', () => {
    expect(
      word('See {==this==}{>>@Ed: Why?<<} and that.{>>Check<<}', {
        author: 'Anna',
        date: '',
      }),
    ).toBe(
      'See [Why?]{.comment-start id="0" author="Ed"}[this]{}[]{.comment-end id="0"} and that.[Check]{.comment-start id="1" author="Anna"}[]{.comment-end id="1"}',
    );
    // A highlight without a comment keeps its text.
    expect(word('A {==bright==} light.')).toBe('A bright light.');
  });

  it('escapes what could end a span or an attribute early', () => {
    expect(
      word('{++a ] b [c] d [++}', { author: 'Jo "J" \\ K', date: '' }),
    ).toBe('[a \\] b [c] d \\[]{.insertion author="Jo \\"J\\" \\\\ K"}');
    expect(spanText('see [[The Storm]] and `a]` and \\]')).toBe(
      'see [[The Storm]] and `a]` and \\]',
    );
    expect(spanText('ends in \\')).toBe('ends in \\\\');
    expect(spanText('`` a ` ] ``')).toBe('`` a ` ] ``');
    // A code span closes at a run of exactly its length: longer or
    // shorter runs on the way are code too, and nothing in it is escaped.
    expect(spanText('use `x``y [` here')).toBe('use `x``y [` here');
    expect(spanText('`a ``b`` [c` d')).toBe('`a ``b`` [c` d');
    expect(spanText('`` a ``` ] `` b')).toBe('`` a ``` ] `` b');
    // A run with no partner is plain backticks: the bracket after it is not
    // in code.
    expect(spanText('a `` b ] c')).toBe('a `` b \\] c');
    // The highlighted text of a comment too.
    expect(
      word('{==see [1] and ]==}{>>n<<} {==C:\\dir\\==}{>>m<<}', {
        author: 'A',
        date: '',
      }),
    ).toBe(
      '[n]{.comment-start id="0" author="A"}[see [1] and \\]]{}[]{.comment-end id="0"} [m]{.comment-start id="1" author="A"}[C:\\dir\\\\]{}[]{.comment-end id="1"}',
    );
  });

  it('keeps whitespace at the edges of a span as text pandoc cannot trim', () => {
    expect(
      word('The night was {++very ++}dark and {-- quite--}cold.', {
        author: 'A',
        date: '',
      }),
    ).toBe(
      'The night was [very&#32;]{.insertion author="A"}dark and [&#32;quite]{.deletion author="A"}cold.',
    );
    expect(word('A {~~big ~>small ~~}dog.', { author: 'A', date: '' })).toBe(
      'A [big&#32;]{.deletion author="A"}[small&#32;]{.insertion author="A"}dog.',
    );
    expect(word('Wait.{>> Why? <<}', { author: 'A', date: '' })).toBe(
      'Wait.[Why?]{.comment-start id="0" author="A"}[]{.comment-end id="0"}',
    );
    // Runs, tabs and line breaks become one space; inner ones stay.
    expect(spanText('\t a  b \n')).toBe('&#32;a  b&#32;');
    expect(spanText('   ')).toBe('&#32;');
    // An escaped space is a non-breaking space, not an edge.
    expect(spanText('a\\ ')).toBe('a\\ ');
    expect(spanText('a\\\\ ')).toBe('a\\\\&#32;');
    expect(spanText(' ends in \\ \n')).toBe('&#32;ends in \\ &#32;');
  });
});

describe('markChanges', () => {
  const cases = [
    'A {++new++} and {--old--} and {~~a~>b~~}.',
    'Line {--one--}\n\nfar\n\naway\n\n{--two--} end\n\nand {++three++}',
    'A\n{--x--}\nB\n{--y--}\nC',
    'x {--a--}\r\ny\r\nz\r\n\r\nw {++b++}\r\n',
    '{--x--}',
    'a\n\nb\n\nc {--d--}',
  ];

  it.each(cases)('changes %j as applyMarks does', (text) => {
    const { marks } = findMarks(text);
    for (const action of ['accept', 'reject'] as const) {
      const choose: MarkChoice = (mark) => exportResult(mark, action);
      const changes = markChanges(text, marks, choose);
      expect(applyChanges(text, changes)).toBe(applyMarks(text, marks, choose));
      for (let i = 1; i < changes.length; i++) {
        expect((changes[i] as TextChange).start).toBeGreaterThanOrEqual(
          (changes[i - 1] as TextChange).end,
        );
      }
    }
  });

  it('keeps changes small and apart', () => {
    const text = 'Line {--one--}\n\nfar\n\naway\n\n{--two--} end';
    const changes = markChanges(text, findMarks(text).marks, (mark) =>
      actionResult(mark, 'accept'),
    );
    expect(changes).toHaveLength(2);
    expect(changes[0]).toEqual({ start: 4, end: 14, insert: '' });
  });

  it('changes nothing when no mark is chosen', () => {
    const text = 'a {>>b<<}';
    expect(
      markChanges(text, findMarks(text).marks, (mark) =>
        actionResult(mark, 'accept'),
      ),
    ).toEqual([]);
  });
});

describe('writing marks', () => {
  const at = (start: number, end = start) => ({ start, end });
  const write = (
    text: string,
    range: { start: number; end: number },
    mark: Parameters<typeof newMarkChange>[2],
    options?: { frontMatter?: boolean },
  ) => {
    const result = newMarkChange(text, range, mark, options);
    return result.ok ? applyChanges(text, [result.change]) : result.reason;
  };

  it('writes each mark', () => {
    expect(write('one two', at(3), { kind: 'comment', note: 'n' })).toBe(
      'one{>>n<<} two',
    );
    expect(write('one two', at(4, 7), { kind: 'comment', note: 'n' })).toBe(
      'one {==two==}{>>n<<}',
    );
    expect(write('one two', at(4), { kind: 'insertion', text: 'new ' })).toBe(
      'one {++new ++}two',
    );
    expect(write('one two', at(0, 3), { kind: 'deletion' })).toBe(
      '{--one--} two',
    );
    expect(
      write('one two', at(0, 3), { kind: 'substitution', text: 'ONE' }),
    ).toBe('{~~one~>ONE~~} two');
  });

  it('leaves the block markers out of a deletion', () => {
    const range = (text: string, selected: string) => {
      const start = text.indexOf(selected);
      const found = deletionRange(text, {
        start,
        end: start + selected.length,
      });
      return found && text.slice(found.start, found.end);
    };
    const list = 'Ingredients:\n- salt\n- [ ] pepper\n';
    expect(range(list, '- salt')).toBe('salt');
    expect(range(list, '- salt\n')).toBe('salt');
    expect(range(list, '- salt\n- ')).toBe('salt');
    expect(range(list, '- [ ] pepper')).toBe('pepper');
    expect(range('> - # Head\n', '> - # Head')).toBe('Head');
    expect(range('1. one\r\n2. two', '1. one\r\n')).toBe('one');
    expect(range('> a\n> b', '> a\n> b')).toBe('a\n> b');
    expect(range('Text and more', 'and')).toBe('and');
    expect(range('*not* a list', '*not*')).toBe('*not*');
    expect(range(list, '- ')).toBeUndefined();
    expect(range('# \n', '# ')).toBeUndefined();
    const text = 'Ingredients:\n- salt\n';
    const at = text.indexOf('- salt');
    const found = deletionRange(text, { start: at, end: at + 6 });
    expect(found && write(text, found, { kind: 'deletion' })).toBe(
      'Ingredients:\n- {--salt--}\n',
    );
  });

  it('refuses a mark in or across another', () => {
    const text = 'a {++bc++} d';
    expect(write(text, at(5), { kind: 'comment', note: 'n' })).toMatch(
      /in or across a CriticMarkup mark/,
    );
    expect(write(text, at(0, 6), { kind: 'deletion' })).toMatch(/in or across/);
    // Right before or after a mark is fine.
    expect(write(text, at(2), { kind: 'comment', note: 'n' })).toBe(
      'a {>>n<<}{++bc++} d',
    );
    expect(write(text, at(10), { kind: 'comment', note: 'n' })).toBe(
      'a {++bc++}{>>n<<} d',
    );
  });

  it('refuses a mark in code, front matter or across paragraphs', () => {
    expect(write('`code`', at(2), { kind: 'comment', note: 'n' })).toMatch(
      /cannot go there/,
    );
    expect(write('---\nt: x\n---\nb', at(5), { kind: 'deletion' })).toMatch(
      /cannot go there/,
    );
    expect(write('a\n\nb', at(0, 4), { kind: 'deletion' })).toMatch(
      /cannot go there/,
    );
    expect(
      write(
        '---\nt: x\n---\nb',
        at(4, 5),
        { kind: 'deletion' },
        {
          frontMatter: false,
        },
      ),
    ).toBe('---\n{--t--}: x\n---\nb');
  });

  it('refuses a mark that would change the text around it', () => {
    const scroll = '<!-- scribble:a1 -->\n# Calm\n\nText <b title="t">x</b>.\n';
    const options = { frontMatter: false };
    expect(
      write(scroll, at(3), { kind: 'comment', note: 'n' }, options),
    ).toMatch(/cannot go there/);
    expect(
      write(scroll, at(21), { kind: 'comment', note: 'n' }, options),
    ).toMatch(/cannot go there/);
    expect(
      write(scroll, at(46), { kind: 'comment', note: 'n' }, options),
    ).toMatch(/cannot go there/);
    // Code and HTML that the selection holds go into the mark.
    expect(write('a `b` <i>c</i> d', at(2, 14), { kind: 'deletion' })).toBe(
      'a {--`b` <i>c</i>--} d',
    );
  });

  it('says when typed text holds mark characters', () => {
    expect(markTextProblem('plain', 'insertion')).toBeUndefined();
    expect(markTextProblem('a ++} b', 'insertion')).toMatch(
      /can't hold \+\+\}/,
    );
    expect(markTextProblem('a {== b', 'comment')).toMatch(/\{==/);
    expect(markTextProblem('a ~> b', 'substitution')).toMatch(/~>/);
    expect(markTextProblem('a ~> b', 'insertion')).toBeUndefined();
    expect(markTextProblem('a <<} b', 'comment')).toMatch(/<<\}/);
  });
});

describe('wordMarkSpans', () => {
  const review = { author: 'Anna', date: 'D' };
  const spans = (text: string) => {
    const written = wordMarkSpans(text, findMarks(text).marks, review, {
      next: 0,
    });
    return {
      text: written.text,
      covered: written.spans.map(
        (span) => `${span.kind}:${written.text.slice(span.start, span.end)}`,
      ),
    };
  };

  it('writes what wordMarks writes', () => {
    const text = 'A {~~b~>c~~} {++ d++} {==e==} {>>@Ed: f<<} {--[g]--}.';
    expect(spans(text).text).toBe(
      wordMarks(text, findMarks(text).marks, review, { next: 0 }),
    );
  });

  it('finds each change and comment in what it wrote', () => {
    expect(
      spans('A {~~b~>c~~} {++ d++} {==e==}{>>f<<} {--[g]--}{>>h<<}.').covered,
    ).toEqual([
      'deletion:b',
      'insertion:c',
      'insertion:&#32;d',
      'comment:e',
      'deletion:[g]',
      'comment:',
    ]);
  });

  it('skips sides and marks that write nothing', () => {
    expect(spans('A {~~~>c~~} {~~b~>~~} {++++} {==e==}.').covered).toEqual([
      'insertion:c',
      'deletion:b',
    ]);
  });
});

describe('escapeTyped', () => {
  it('escapes inline markup everywhere', () => {
    expect(escapeTyped('*very* `code` [x] <b> $x$ x^2^ H~2~O \\', false)).toBe(
      '\\*very\\* \\`code\\` \\[x\\] \\<b> \\$x\\$ x\\^2\\^ H\\~2\\~O \\\\',
    );
  });

  it('escapes _ at a word edge only, @ at a word start, & before an entity', () => {
    expect(escapeTyped('snake_case _x_ x_', false)).toBe(
      'snake_case \\_x\\_ x\\_',
    );
    expect(escapeTyped('@smith2020 a@b.com @{key}', false)).toBe(
      '\\@smith2020 a@b.com \\@{key}',
    );
    expect(escapeTyped('&amp; &#38; & AT&T', false)).toBe(
      '\\&amp; \\&#38; & AT&T',
    );
  });

  it('escapes what starts a block only at a line start', () => {
    for (const [typed, escaped] of [
      ['# Title', '\\# Title'],
      ['- item', '\\- item'],
      ['+ item', '\\+ item'],
      ['1984. A year', '1984\\. A year'],
      ['3) third', '3\\) third'],
      ['> quote', '\\> quote'],
      ['| a | b |', '\\| a | b |'],
      [': def', '\\: def'],
      ['::: note', '\\::: note'],
      ['---', '\\---'],
      ['===', '\\==='],
    ]) {
      expect(escapeTyped(typed as string, true), typed).toBe(escaped);
      expect(escapeTyped(typed as string, false), typed).toBe(typed);
    }
    // What only looks like a block start stays.
    expect(escapeTyped('-5 degrees', true)).toBe('-5 degrees');
    expect(escapeTyped('1984 was a year', true)).toBe('1984 was a year');
  });
});

describe('atLineStart', () => {
  it('is true at a line start or right after its block markers', () => {
    const text = 'One line.\n> Quoted\n- item\n  indented';
    expect(atLineStart(text, 0)).toBe(true);
    expect(atLineStart(text, 4)).toBe(false);
    expect(atLineStart(text, text.indexOf('Quoted'))).toBe(true);
    expect(atLineStart(text, text.indexOf('item'))).toBe(true);
    expect(atLineStart(text, text.indexOf('indented'))).toBe(true);
    expect(atLineStart(text, text.indexOf('uoted'))).toBe(false);
  });
});
