import { describe, expect, it } from 'vitest';
import type { CriticExport } from './manifest/types';
import { applyMarks, findMarks } from './critic';
import { markdownWords } from './markdownWords';
import { alignReview } from './reviewAlign';
import { type PlacedReview, placeReview, unplaceAll } from './reviewPlace';
import { doc, exported } from './__fixtures__/review';

const A =
  '# A\n\nThe night was dark and cold.\n\nThe keeper climbed the stairs.\n';
const B = '# B\n\nThe end.\n';

/** The document of an export of `a` and `B`, unchanged: a line a block. */
function lines(a: string): string[] {
  const blocks = (text: string): string[] => {
    const out: string[][] = [];
    let last: number | undefined;
    for (const word of markdownWords(text, { critic: 'accept' }).words) {
      if (word.block !== last) {
        out.push([]);
        last = word.block;
      }
      out.at(-1)?.push(word.text);
    }
    return out.map((words) => words.join(' '));
  };
  return [...blocks(a), ...blocks(B)];
}

/**
 * Exports `a` (and `B`), reads `edited` as the reviewed document, and
 * places what it holds for `a` in `now` (the export's text by default).
 */
function place(
  a: string,
  edited: string,
  options: {
    now?: string;
    critic?: CriticExport;
    notes?: Record<string, { note: string; author?: string }>;
  } = {},
): PlacedReview {
  const critic = options.critic ?? 'accept';
  const record = exported(a, B, critic);
  const aligned = alignReview(doc(edited, options.notes), record);
  const review = aligned.scribbles.find((s) => s.scribble.id === 'a');
  if (!review) {
    throw new Error('no review for a');
  }
  return placeReview(review, options.now ?? a, critic);
}

/** The document of `a` with `from` replaced by `to` in its lines. */
function edit(a: string, from: string, to: string): string {
  const text = lines(a).join('\n');
  if (!text.includes(from)) {
    throw new Error(`not in the document: ${from}`);
  }
  return text.replace(from, to);
}

function reasons(placed: PlacedReview): string[] {
  return placed.unplaced.map((item) => `${item.kind} ${item.reason}`);
}

describe('placeReview', () => {
  it('writes tracked changes and comments as CriticMarkup', () => {
    const placed = place(
      A,
      edit(
        A,
        'The night was dark and cold.',
        'The <1 night was 1> +very dark -and -cold. +warm. <2 2>',
      ),
      {
        notes: {
          1: { note: 'Which?', author: 'Ed' },
          2: { note: 'More here.' },
        },
      },
    );
    expect(placed.text).toBe(
      '# A\n\nThe {==night was==}{>>@Ed: Which?<<} {++very ++}dark {~~and cold~>warm~~}.{>>More here.<<}\n\nThe keeper climbed the stairs.\n',
    );
    expect(placed.unplaced).toEqual([]);
    expect(placed).toMatchObject({
      insertions: 1,
      deletions: 0,
      substitutions: 1,
      comments: 2,
      untracked: 0,
      authors: ['Ed'],
    });
    // The changes, applied to the text as it was, give the same.
    let text = A;
    for (const change of [...placed.changes].reverse()) {
      text =
        text.slice(0, change.start) + change.insert + text.slice(change.end);
    }
    expect(text).toBe(placed.text);
  });

  it('writes untracked edits the same way, and counts them', () => {
    const placed = place(
      A,
      edit(A, 'climbed the stairs.', 'climbed up stairs.'),
    );
    expect(placed.text).toContain('The keeper climbed {~~the~>up~~} stairs.');
    expect(placed.untracked).toBe(1);
    expect(placed.authors).toEqual([]);
    const deleted = place(A, edit(A, 'climbed the', 'climbed'));
    expect(deleted.text).toContain('The keeper climbed {--the--} stairs.');
    expect(deleted.deletions).toBe(1);
  });

  it('gives a comment on the same words its own mark right after', () => {
    const placed = place(A, edit(A, 'The keeper', '<1 <2 The keeper 1> 2>'), {
      notes: {
        1: { note: 'Who?', author: 'Ed' },
        2: { note: 'The old one.', author: 'Anna' },
      },
    });
    expect(placed.text).toContain(
      '{==The keeper==}{>>@Ed: Who?<<}{>>@Anna: The old one.<<} climbed',
    );
    expect(placed.authors).toEqual(['Ed', 'Anna']);
  });

  it('puts a new paragraph after the block before it', () => {
    const placed = place(
      A,
      edit(A, 'The keeper', '+A +new +paragraph.\nThe keeper'),
    );
    expect(placed.text).toBe(
      '# A\n\nThe night was dark and cold.\n\n{++A new paragraph.++}\n\nThe keeper climbed the stairs.\n',
    );
  });

  it('writes the blank lines of a new paragraph as the scribble does', () => {
    const crlf = A.replace(/\n/g, '\r\n');
    const placed = place(
      crlf,
      edit(A, 'The keeper', '+A +new +paragraph.\nThe keeper'),
    );
    expect(placed.text).toBe(
      '# A\r\n\r\nThe night was dark and cold.\r\n\r\n{++A new paragraph.++}\r\n\r\nThe keeper climbed the stairs.\r\n',
    );
  });

  it('keeps a comment at the end of a paragraph before a new one after it', () => {
    const placed = place(
      A,
      edit(A, 'cold.\nThe keeper', 'cold. <1 1>\n+New +para.\nThe keeper'),
      { notes: { 1: { note: 'Point', author: 'Ed' } } },
    );
    expect(placed.text).toBe(
      '# A\n\nThe night was dark and cold.{>>@Ed: Point<<}\n\n{++New para.++}\n\nThe keeper climbed the stairs.\n',
    );
  });

  it('puts an insertion at the end of a paragraph after its last word', () => {
    const placed = place(A, edit(A, 'and cold.', 'and cold. +Very +cold.'));
    expect(placed.text).toContain('and cold.{++ Very cold.++}\n');
  });

  it('marks a whole paragraph deleted, blank lines left', () => {
    const placed = place(
      A,
      edit(
        A,
        'The keeper climbed the stairs.',
        '-The -keeper -climbed -the -stairs.',
      ),
    );
    expect(placed.text).toBe(
      '# A\n\nThe night was dark and cold.\n\n{--The keeper climbed the stairs.--}\n',
    );
  });

  it('places in a scribble changed since the export what is still there', () => {
    const now =
      '---\r\nstatus: draft\r\n---\r\n# A\r\n\r\nThe night was dark and cold.\r\n\r\nThe old keeper went up the stairs.\r\n';
    const placed = place(
      A,
      edit(
        A,
        'The night was dark and cold.\nThe keeper climbed',
        'The night was +very dark and cold.\nThe keeper -climbed +walked',
      ),
      { now },
    );
    expect(placed.text).toBe(now.replace('was dark', 'was {++very ++}dark'));
    expect(reasons(placed)).toEqual(['substitution changed']);
    expect(placed.unplaced[0]?.text).toBe('climbed → walked');
  });

  it('lists what overlaps a mark the scribble has', () => {
    const marked =
      '# A\n\nThe night was {==dark==}{>>Hm.<<} and cold.\n\nThe keeper climbed the stairs.\n';
    const placed = place(
      marked,
      edit(marked, 'was dark and', 'was -dark +black and'),
    );
    expect(placed.text).toBe(marked);
    expect(reasons(placed)).toEqual(['substitution mark']);
  });

  it('lists the second of two changes from one review on the same words', () => {
    const record = exported(A, B);
    const aligned = alignReview(
      doc(edit(A, 'was dark and', 'was -dark +black and')),
      record,
    );
    const review = aligned.scribbles.find((s) => s.scribble.id === 'a');
    const first = review?.edits[0];
    if (!review || !first) {
      throw new Error('no edit for a');
    }
    // A second change over "dark and", as two editors might make.
    review.edits.push({
      ...first,
      to: first.to + 1,
      insert: 'grim and',
      deleted: 'dark and',
    });
    const placed = placeReview(review, A, 'accept');
    expect(placed.text).toContain('The night was {~~dark~>black~~} and cold.');
    expect(reasons(placed)).toEqual(['substitution mark']);
  });

  it('keeps marks out of formatting it would cut, or takes all of it', () => {
    const text =
      '# A\n\nThe *night was* dark, see [[B|the end]] and `code` here.\n';
    const inside = place(text, edit(text, 'night was', 'night -was'));
    expect(inside.text).toContain('The *night {--was--}* dark');
    const across = place(text, edit(text, 'was dark,', '-was -dark, +.'));
    expect(reasons(across)).toEqual(['substitution markup']);
    const link = place(text, edit(text, 'the end', 'the -end'));
    expect(reasons(link)).toEqual(['deletion markup']);
    const whole = place(text, edit(text, 'the end', '-the -end'));
    expect(whole.text).toContain('see {--[[B|the end]]--} and');
    const code = place(text, edit(text, 'code here.', '-code here.'));
    expect(code.text).toContain('and {--`code`--} here.');
    // A comment takes in all of the formatting it starts in.
    const comment = place(text, edit(text, 'was dark,', '<1 was dark, 1>'));
    expect(comment.text).toContain('The {==*night was* dark,==}{>>1<<} see');
  });

  it('puts an insertion after a link, not in it', () => {
    const text =
      '# A\n\nSee [the map](map.md) now.\n\nGo to [the map](map.md)\n';
    const between = place(text, edit(text, 'map now', 'map +here now'));
    expect(between.text).toContain('See [the map](map.md) {++here ++}now.');
    const last = place(
      text,
      edit(text, 'Go to the map', 'Go to the map +here'),
    );
    expect(last.text).toContain('Go to [the map](map.md){++ here++}\n');
  });

  it('lists text that holds the characters of a mark', () => {
    const placed = place(A, edit(A, 'was dark', 'was +{++odd dark'));
    expect(reasons(placed)).toEqual(['insertion characters']);
    expect(placed.text).toBe(A);
  });

  it('escapes typed text where markdown would act on it once accepted', () => {
    const inserted = place(A, edit(A, 'was dark', 'was +*very* dark'));
    expect(inserted.text).toContain('was {++\\*very\\* ++}dark');
    expect(
      place(A, edit(A, 'was dark', 'was +[see](http://x) dark')).text,
    ).toContain('was {++\\[see\\](http://x) ++}dark');
    expect(
      place(A, edit(A, 'was dark', 'was +@smith2020 dark')).text,
    ).toContain('was {++\\@smith2020 ++}dark');
    // Accepted, the characters stay characters: no emphasis.
    const accepted = applyMarks(
      inserted.text,
      findMarks(inserted.text).marks,
      (mark) => (mark.kind === 'insertion' ? mark.text : undefined),
    );
    expect(accepted).toContain('was \\*very\\* dark');
    expect(
      markdownWords(accepted, { critic: 'accept' }).words.map(
        (word) => word.text,
      ),
    ).toContain('*very*');
  });

  it('escapes what would start a block in a new paragraph or at a line start', () => {
    const heading = place(A, edit(A, 'The keeper', '+# +Title\nThe keeper'));
    expect(heading.text).toContain('cold.\n\n{++\\# Title++}\n\nThe keeper');
    const year = place(
      A,
      edit(A, 'The keeper', '+1984. +was +a +year.\nThe keeper'),
    );
    expect(year.text).toContain('{++1984\\. was a year.++}');
    const quote = place(A, edit(A, 'The keeper', '+> +Quoted.\nThe keeper'));
    expect(quote.text).toContain('{++\\> Quoted.++}');
    // At the start of a paragraph a substitution's new text starts the line.
    const swapped = place(A, edit(A, 'The keeper', '-The +# keeper'));
    expect(swapped.text).toContain('{~~The~>\\#~~} keeper');
    // In the middle of a line, `#` and `-` are only characters.
    const middle = place(A, edit(A, 'was dark', 'was +#1 +- dark'));
    expect(middle.text).toContain('was {++#1 - ++}dark');
  });

  it('finds an escaped insertion it wrote before', () => {
    const now =
      '# A\n\nThe night was {++\\*very\\* ++}dark and cold.\n\nThe keeper climbed the stairs.\n';
    const again = place(A, edit(A, 'was dark', 'was +*very* dark'), { now });
    expect(again.text).toBe(now);
    expect(again.already).toBe(1);
  });

  it('leaves soft hyphens out of the text it writes', () => {
    const placed = place(A, edit(A, 'was dark', 'was +ve­ry dark'));
    expect(placed.text).toContain('was {++very ++}dark');
  });

  it('places beside the marks of a Word export', () => {
    const marked =
      '# A\n\nThe night was {++very ++}dark and cold.\n\nThe keeper climbed the stairs.\n';
    const placed = place(
      marked,
      [
        'A',
        'The night was +Anna:very dark and -cold. +damp.',
        'The keeper climbed the stairs.',
        'B',
        'The end.',
      ].join('\n'),
      { critic: 'word' },
    );
    expect(placed.text).toContain(
      'The night was {++very ++}dark and {~~cold~>damp~~}.',
    );
  });

  it('lists an insertion whose neighbours are no longer side by side', () => {
    const placed = place(A, edit(A, 'was dark', 'was +very dark'), {
      now: A.replace('was dark', 'was so dark'),
    });
    expect(reasons(placed)).toEqual(['insertion changed']);
  });

  it('keeps new paragraphs in order, and out of lists', () => {
    const placed = place(A, edit(A, 'The keeper', '+One.\n+Two.\nThe keeper'));
    expect(placed.text).toContain(
      'cold.\n\n{++One.++}\n\n{++Two.++}\n\nThe keeper',
    );
    const list = '# A\n\n- An item.\n- Another.\n';
    const inList = place(list, edit(list, 'An item.', 'An item.\n+New.'));
    expect(reasons(inList)).toEqual(['insertion place']);
  });

  it('leaves shared punctuation at the start out of a substitution', () => {
    const text = '# A\n\nIt was (dark) then.\n';
    const placed = place(text, edit(text, '(dark)', '-(dark) +(black)'));
    expect(placed.text).toContain('It was ({~~dark~>black~~}) then.');
  });

  it('marks only what differs next to punctuation', () => {
    const text =
      '# A\n\nHe climbed the stairs slowly. The *night was dark*, then.\n\nApples, pears and plums.\n';
    const at = (from: string, to: string) => place(text, edit(text, from, to));
    // A deletion before punctuation takes the space before it.
    const deleted = at('stairs slowly.', 'stairs -slowly. +.');
    expect(deleted.text).toContain('the stairs{-- slowly--}. The');
    expect(deleted.deletions).toBe(1);
    // Also the last word of emphasis.
    expect(at('was dark,', 'was -dark, +,').text).toContain(
      '*night was{-- dark--}*, then.',
    );
    // Punctuation alone is an insertion.
    const comma = at('pears and', '-pears +pears, and');
    expect(comma.text).toContain('Apples, pears{++,++} and');
    expect(comma.insertions).toBe(1);
    // Within a word, the whole word.
    expect(at('pears and', '-pears +peers and').text).toContain(
      '{~~pears~>peers~~} and',
    );
    // The same on both sides: nothing.
    expect(at('pears and', '-pears +pears and').text).toBe(text);
  });

  it('places next to an emoji, in a wikilink or as an entity', () => {
    const text =
      '# A\n\nSee [[B|the shore \u{1F389}]]! Then more.\n\nAt &#x1F389; party time.\n';
    const after = place(
      text,
      edit(text, '\u{1F389}!', '-\u{1F389}! +\u{1F389}?'),
    );
    expect(after.text).toContain('[[B|the shore \u{1F389}]]{~~!~>?~~} Then');
    const entity = place(
      text,
      edit(text, '\u{1F389} party', '-\u{1F389} -party +a +feast'),
    );
    expect(entity.text).toContain('At {~~&#x1F389; party~>a feast~~} time.');
  });

  it('writes quotes as the scribble does', () => {
    const text = '# A\n\nShe said "cold" and left.\n';
    const straight = place(
      text,
      edit(text, '"cold" and', '-"cold" +\u201cchilly\u201d and +it\u2019s'),
    );
    expect(straight.text).toContain(
      'She said "{~~cold~>chilly~~}" and {++it\'s ++}left.',
    );
    const curly = '# A\n\nShe said \u201ccold\u201d and left.\n';
    const kept = place(
      curly,
      edit(curly, '\u201ccold\u201d', '-\u201ccold\u201d +\u201cchilly\u201d'),
    );
    expect(kept.text).toContain('She said \u201c{~~cold~>chilly~~}\u201d and');
  });

  it('leaves one space where an accepted deletion was', () => {
    const placed = place(A, edit(A, 'climbed the', 'climbed -the'));
    expect(placed.text).toContain('climbed {--the--} stairs.');
    const marks = findMarks(placed.text).marks;
    expect(applyMarks(placed.text, marks, () => '')).toContain(
      'The keeper climbed stairs.',
    );
  });

  it('leaves out insertions and comments already there', () => {
    const edited = edit(
      A,
      'was dark and cold.\nThe keeper climbed',
      'was +very <1 dark 1> and cold. <2 2>\n+New +para.\nThe keeper <3 3> +slowly climbed',
    );
    const notes = {
      1: { note: 'Which?', author: 'Ed' },
      2: { note: 'Point', author: 'Ed' },
      3: { note: 'Who?', author: 'Ed' },
    };
    const first = place(A, edited, { notes });
    expect(first.text).toBe(
      '# A\n\nThe night was {++very ++}{==dark==}{>>@Ed: Which?<<} and cold.{>>@Ed: Point<<}\n\n{++New para.++}\n\nThe keeper{>>@Ed: Who?<<} {++slowly ++}climbed the stairs.\n',
    );
    expect(first.already).toBe(0);
    const again = place(A, edited, { notes, now: first.text });
    expect(again.text).toBe(first.text);
    expect(again.already).toBe(6);
    expect(again.unplaced).toEqual([]);
  });

  it('places an insertion like a mark at the end of the paragraph before', () => {
    const marked =
      '# A\n\nThe night was dark and cold.{++ Still++}\n\nThe keeper climbed the stairs.\n';
    const placed = place(A, edit(A, 'The keeper', '+Still The keeper'), {
      now: marked,
    });
    expect(placed.already).toBe(0);
    expect(placed.text).toContain('{++Still ++}The keeper climbed');
  });

  it('puts a comment after a mark it would hold, and lists a changed one', () => {
    const marked =
      '# A\n\nThe night was {==dark==}{>>Hm.<<} and cold.\n\nThe keeper climbed the stairs.\n';
    const placed = place(
      marked,
      edit(marked, 'was dark and', '<1 was dark and 1>'),
      {
        notes: { 1: { note: 'Why?', author: 'Ed' } },
      },
    );
    expect(placed.text).toContain('{>>Hm.<<} and{>>@Ed: Why?<<} cold.');
    const changed = place(
      A,
      edit(A, 'The keeper climbed', '<1 The keeper climbed 1>'),
      {
        now: A.replace('The keeper climbed', 'A keeper went'),
      },
    );
    expect(reasons(changed)).toEqual(['comment changed']);
    const characters = place(A, edit(A, 'The keeper', '<1 The 1> keeper'), {
      notes: { 1: { note: 'See <<} here' } },
    });
    expect(reasons(characters)).toEqual(['comment characters']);
  });

  it('places nothing in a scribble when the final check fails', () => {
    const table = '# A\n\n| x | y |\n|---|---|\n| one | two |\n\nText here.\n';
    const placed = place(
      table,
      edit(table, 'one', '+a|b one').replace('Text here.', '-Text here.'),
    );
    expect(placed.text).toBe(table);
    expect(reasons(placed)).toEqual(['insertion check', 'deletion check']);
  });

  it('lists everything of a scribble that can’t be had', () => {
    const record = exported(A, B);
    const aligned = alignReview(
      doc(edit(A, 'The keeper', '<1 The 1> -keeper +guard'), {
        1: { note: 'Hm.', author: 'Ed' },
      }),
      record,
    );
    const review = aligned.scribbles[0];
    expect(
      review &&
        unplaceAll(review, 'trash').map((item) => [
          item.kind,
          item.reason,
          item.text,
          item.author,
        ]),
    ).toEqual([
      ['substitution', 'trash', 'keeper → guard', 'Ed'],
      ['comment', 'trash', 'Hm.', 'Ed'],
    ]);
  });
});
