import { describe, expect, it } from 'vitest';
import { countWords, countWordsParsed } from './wordcount';

describe('countWords', () => {
  describe('plain text', () => {
    it.each([
      ['', 0],
      ['   \n\t\n  ', 0],
      ['one', 1],
      ['The quick brown fox', 4],
      ['  leading and trailing  ', 3],
      ['tabs\tand\nnewlines\r\nmixed', 4],
      ['non\u00a0breaking space', 3],
    ])('counts %j as %i', (input, expected) => {
      expect(countWords(input)).toBe(expected);
    });

    it('counts across paragraphs', () => {
      expect(countWords('First paragraph here.\n\nSecond one.')).toBe(5);
    });

    it('ignores punctuation that stands alone', () => {
      expect(countWords('Wait - what ? ... yes !')).toBe(3);
      expect(countWords('A — dash and a – dash')).toBe(5);
    });

    it('counts numbers as words', () => {
      expect(countWords('In 2026 we wrote 1,000 words and 3.5 pages')).toBe(9);
    });
  });

  describe('word boundaries', () => {
    it('counts hyphenated words once', () => {
      expect(countWords('a well-known state-of-the-art fact')).toBe(4);
    });

    it('counts contractions once', () => {
      expect(countWords("don't won't it's l'amour")).toBe(4);
    });

    it('counts words in any script', () => {
      expect(countWords('café naïve façade')).toBe(3);
      expect(countWords('Ελληνικά κείμενα')).toBe(2);
      expect(countWords('Привет мир')).toBe(2);
      expect(countWords('מילה אחת')).toBe(2);
    });

    it('splits text in scripts without spaces into words', () => {
      expect(countWords('日本語の文章')).toBe(3);
      expect(countWords('สวัสดีครับ')).toBe(2);
      expect(countWords('Read 日本語の文章 today')).toBe(5);
    });

    it('leaves Korean, which has spaces, as it was', () => {
      expect(countWords('한국어 문장입니다')).toBe(2);
    });

    it('does not count emoji or symbols on their own', () => {
      expect(countWords('hello 👋 world → done')).toBe(3);
    });
  });

  describe('YAML front matter', () => {
    it('ignores front matter at the start', () => {
      const md = '---\ntitle: The Storm\nstatus: draft\n---\nIt was dark.';
      expect(countWords(md)).toBe(3);
    });

    it('accepts ... as the closing fence', () => {
      expect(countWords('---\ntitle: X\n...\nBody text')).toBe(2);
    });

    it('handles empty front matter', () => {
      expect(countWords('---\n---\nBody')).toBe(1);
    });

    it('handles front matter with CRLF line endings and a BOM', () => {
      expect(countWords('\uFEFF---\r\ntitle: X\r\n---\r\nBody text')).toBe(2);
    });

    it('handles front matter without a body', () => {
      expect(countWords('---\ntitle: Only metadata\n---')).toBe(0);
    });

    it('only treats a block at the very start as front matter', () => {
      const md = 'Intro line\n\n---\ntitle: not front matter\n---\n';
      expect(countWords(md)).toBe(6);
    });

    it('counts an unclosed opening fence as text', () => {
      expect(countWords('---\nno closing fence here')).toBe(4);
    });
  });

  describe('HTML', () => {
    it('ignores HTML comments', () => {
      expect(countWords('before <!-- hidden note --> after')).toBe(2);
    });

    it('ignores multi-line comments', () => {
      expect(countWords('one\n<!--\nhidden\nlines\n-->\ntwo')).toBe(2);
    });

    it('ignores Scroll boundary markers', () => {
      const md =
        '<!-- scribble:k3f9 -->\n# Opening\n\nText.\n<!-- scribble:p2q8 -->\nMore.';
      expect(countWords(md)).toBe(3);
    });

    it('counts what follows a comment that is not closed, as pandoc shows it', () => {
      expect(countWords('visible <!-- never closed\nstill shown')).toBe(5);
      expect(countWords('<!-- never closed\nstill shown')).toBe(4);
    });

    it('reads escaped and entity-written markup as text', () => {
      expect(
        countWords(
          'Write &lt;!-- to open a comment. Then many more words follow here.',
        ),
      ).toBe(11);
      expect(countWords('Write \\<!-- to open a comment, then more.')).toBe(7);
      expect(countWords('Word &lt;b&gt;bold&lt;/b&gt; here.')).toBe(3);
    });

    it('ignores tags but counts their content', () => {
      expect(countWords('<span class="x">styled words</span> here')).toBe(3);
      expect(countWords('line<br>break')).toBe(2);
      expect(countWords('<div>\nblock\n</div>')).toBe(1);
    });

    it('ignores entities', () => {
      expect(countWords('Tom &amp; Jerry &#8212; &#x2014; &nbsp;')).toBe(2);
    });
  });

  describe('markdown syntax', () => {
    it('ignores heading markers', () => {
      expect(countWords('# Chapter One\n\n### Scene')).toBe(3);
      expect(countWords('##')).toBe(0);
    });

    it('ignores setext underlines and thematic breaks', () => {
      expect(countWords('Title\n=====\n\nSub\n---\n\n***\n___\n- - -')).toBe(2);
    });

    it('ignores emphasis markers', () => {
      expect(countWords('*one* **two** ***three*** _four_ __five__')).toBe(5);
      expect(countWords('~~struck~~ text')).toBe(2);
      expect(countWords('spaced * stars * and _ underscores _')).toBe(4);
    });

    it('ignores blockquote markers', () => {
      expect(countWords('> quoted text\n> > nested quote\n>')).toBe(4);
    });

    it('ignores unordered list markers', () => {
      expect(countWords('- one\n* two\n+ three\n  - nested four')).toBe(5);
    });

    it('ignores ordered list markers', () => {
      expect(countWords('1. first\n2. second\n10) tenth')).toBe(3);
    });

    it('ignores task list checkboxes', () => {
      expect(countWords('- [ ] todo item\n- [x] done item\n1. [X] ok')).toBe(5);
    });

    it('keeps text that only looks like a list marker mid-line', () => {
      expect(countWords('Chapter 1. Begins')).toBe(3);
    });

    it('counts table cells separately and ignores separator rows', () => {
      const md = '| Name | Role |\n|---|:---:|\n|Anna|Lead|';
      expect(countWords(md)).toBe(4);
    });

    it('counts inline code content', () => {
      expect(countWords('run `npm test` now')).toBe(4);
    });

    it('counts a comment in a code span as written', () => {
      expect(countWords('`a <!-- b` c d')).toBe(4);
    });

    it('counts comments and tags in fenced code as written', () => {
      expect(
        countWords('```html\n<!-- note -->\n<p>code</p>\n```\nAfter.'),
      ).toBe(3);
    });

    it('counts code after a comment that is not closed', () => {
      expect(countWords('Note: <!-- open\n`code` shown too')).toBe(5);
    });

    it('ignores code fence lines but counts the code', () => {
      expect(countWords('```js\nconst x = 1;\n```\n~~~\nplain\n~~~')).toBe(4);
    });

    it('ignores escaped syntax characters', () => {
      expect(countWords('\\* not a list \\# not a heading')).toBe(6);
    });
  });

  describe('links and images', () => {
    it('counts link text and ignores the URL', () => {
      expect(countWords('see [the docs](https://example.com/a/b) here')).toBe(
        4,
      );
    });

    it('ignores link titles', () => {
      expect(countWords('[text](https://example.com "A long title")')).toBe(1);
    });

    it('handles URLs with parentheses', () => {
      expect(
        countWords('[Foo](https://en.wikipedia.org/wiki/Foo_(bar)) end'),
      ).toBe(2);
    });

    it('counts image alt text and ignores the path', () => {
      expect(countWords('![A stormy sea](img/storm.png)')).toBe(3);
      expect(countWords('![](img/storm.png)')).toBe(0);
    });

    it('counts reference link text', () => {
      expect(countWords('a [full ref][docs] and [collapsed][] link')).toBe(6);
    });

    it('ignores reference link definitions', () => {
      expect(countWords('Text.\n\n[docs]: https://example.com "Docs"')).toBe(1);
    });

    it('counts an autolink as one word', () => {
      expect(countWords('visit <https://example.com/path> today')).toBe(3);
    });

    it('ignores footnote references but counts footnote text', () => {
      expect(countWords('A claim.[^1]\n\n[^1]: The source.')).toBe(4);
    });

    it('counts a one-word footnote, not its reference', () => {
      expect(countWords('A claim.[^1]\n\n[^1]: Source.')).toBe(3);
    });

    it('counts the further paragraphs of a footnote as text', () => {
      expect(
        countWords('A claim.[^1]\n\n[^1]: Source.\n\n    More {--old--} text.'),
      ).toBe(5);
    });

    it('leaves a footnote marker in code as written', () => {
      expect(countWords('```\n[^1]: in code\n```')).toBe(3);
    });
  });

  it('counts a realistic scribble', () => {
    const md = [
      '---',
      'title: The Storm',
      'status: draft',
      'synopsis: Anna reaches the harbour.',
      '---',
      '<!-- scribble:p2q8 -->',
      '# The Storm',
      '',
      'Anna ran down to the *harbour*, where the [ferry](https://ferry.example)',
      'had already left. She thought:',
      '',
      '> Not again.',
      '',
      '- rope',
      '- lantern',
      '',
    ].join('\n');
    // The Storm (2) + Anna ran down to the harbour, where the ferry (9)
    // + had already left. She thought: (5) + Not again. (2) + rope lantern (2)
    expect(countWords(md)).toBe(20);
  });
});

describe('CriticMarkup', () => {
  it.each([
    ['one {++two three++} four', 4],
    ['one {--two three--} four', 2],
    ['one {~~two three~>new~~} four', 3],
    ['one {==two three==}{>>a long note here<<} four', 4],
    ['one {==two==} four', 3],
    ['one {>>a note of five words<<} four', 2],
    ['wor{++d++}s and {--old --}text', 3],
    ['{++See [the storm](storm.md).++}', 3],
    ['{++See [[The Storm]].++} {--[[Calm]]--}', 3],
    ['# Title {--old--}{++new++}', 2],
    ['| a {--b--} | c {++d++} |\n|---|---|\n', 3],
    ['- one {--two\n  three--} four', 2],
  ])('counts %j as %i', (input, expected) => {
    expect(countWords(input)).toBe(expected);
  });

  it('counts broken marks and marks in code as text', () => {
    expect(countWords('{++one\n\ntwo++}')).toBe(2);
    expect(countWords('`{--one--}` {--two--}')).toBe(1);
    expect(countWords('\\{--one--}')).toBe(1);
  });

  it('counts the same with CRLF, a BOM and front matter', () => {
    expect(
      countWords('\uFEFF---\ntitle: x\n---\r\nA {--b--} c\r\n{>>d<<}\r\n'),
    ).toBe(2);
  });
});

describe('the fast path for plain text', () => {
  /** A small deterministic generator, so a failure can be replayed. */
  function random(seed: number): () => number {
    let state = seed;
    return () => {
      state = (state * 1103515245 + 12345) % 2 ** 31;
      return state / 2 ** 31;
    };
  }
  const pick = <T>(next: () => number, items: readonly T[]): T =>
    items[Math.floor(next() * items.length)] as T;
  const starts = [
    '',
    '',
    '',
    '# ',
    '## ',
    '###### ',
    '- ',
    '* ',
    '+ ',
    '> ',
    '> > ',
    '>',
    ' ',
    '  ',
    '   ',
    '  - ',
    '> - ',
    '#',
    '1. ',
    '2) ',
    '-',
    '*',
  ];
  const words = [
    'alpha',
    'Bravo',
    "don't",
    'snake_case',
    'x-y',
    '2026',
    '中文テキスト',
    'ภาษาไทย',
    'café',
    '—',
    '.',
    '!',
    '(note)',
    '"quoted"',
  ];
  const marks = ['', '', '*', '**', '_', '__', '~~', '***', '#', '-', '+', '>'];
  const lines = [
    '',
    '',
    '---',
    '***',
    '===',
    '- - -',
    '* * *',
    '#',
    '##',
    '#tag',
    '~~',
    '    indented',
    '\tTabbed',
    'a  ',
    'b\t c',
  ];

  function document(next: () => number): string {
    const out: string[] = [];
    const count = 1 + Math.floor(next() * 12);
    for (let i = 0; i < count; i++) {
      if (next() < 0.25) {
        out.push(pick(next, lines));
        continue;
      }
      const parts = Array.from({ length: Math.floor(next() * 8) }, () => {
        const mark = pick(next, marks);
        return `${mark}${pick(next, words)}${next() < 0.5 ? mark : ''}`;
      });
      out.push(`${pick(next, starts)}${parts.join(next() < 0.9 ? ' ' : '')}`);
    }
    return out.join('\n');
  }

  it('counts generated plain markdown as markdown-it does', () => {
    const next = random(13);
    let plain = 0;
    for (let i = 0; i < 3000; i++) {
      const text = document(next);
      expect(countWords(text), JSON.stringify(text)).toBe(
        countWordsParsed(text),
      );
      if (!/[<&`[\\|{]|~~~|^(?: {4}|\t)|^[ \t>]*\d{1,9}[.)]/m.test(text)) {
        plain++;
      }
    }
    // Most documents take the fast path, so the comparison means something.
    expect(plain).toBeGreaterThan(1500);
  });
});
