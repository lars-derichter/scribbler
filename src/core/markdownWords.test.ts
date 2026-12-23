import { describe, expect, it } from 'vitest';
import { type MarkdownWords, markdownWords } from './markdownWords';

/**
 * Words as `block:text`, `` ` `` in code, `@mark` in a mark, `/side` for
 * the part of a mark it is in.
 */
function words(read: MarkdownWords): string[] {
  return read.words.map(
    (word) =>
      `${word.block}:${word.text}${word.code ? '`' : ''}${word.mark === undefined ? '' : `@${word.mark}`}${word.side ? `/${word.side}` : ''}`,
  );
}

/** What each word covers in `text`. */
function sources(text: string, read: MarkdownWords): string[] {
  return read.words.map((word) => text.slice(word.start, word.end));
}

describe('markdownWords', () => {
  it('reads words as pandoc shows them, markup left out', () => {
    const text =
      '# Head {#id}\n\nThe *dark* night `a code` and [link](http://x.y) &amp; a\\*b.\n';
    const read = markdownWords(text, { critic: 'literal' });
    expect(words(read)).toEqual([
      '0:Head',
      '1:The',
      '1:dark',
      '1:night',
      '1:a`',
      '1:code`',
      '1:and',
      '1:link',
      '1:&',
      '1:a*b.',
    ]);
    expect(sources(text, read)).toEqual([
      'Head',
      'The',
      'dark',
      'night',
      // Code is one piece: its words cover all of it.
      '`a code`',
      '`a code`',
      'and',
      'link',
      '&amp;',
      'a\\*b.',
    ]);
    // Each character to where it came from.
    const escaped = read.words.at(-1);
    expect(escaped?.chars.map(([from, to]) => text.slice(from, to))).toEqual([
      'a',
      '\\*',
      'b',
      '.',
    ]);
    expect(read.blocks).toEqual([
      { start: 0, end: 12, heading: true, top: true, note: false },
      {
        start: 14,
        end: text.length - 1,
        heading: false,
        top: true,
        note: false,
      },
    ]);
  });

  it('notes the markup a mark must not cut through', () => {
    const text =
      '# Head {#id}\n\nThe *dark* night `code` and [link](http://x.y) [@doe2020, p. 3] see[^1] [[Calm|the quiet shore]] [s]{.smallcaps}.\n\n[^1]: The lamp.\n';
    const read = markdownWords(text, { critic: 'literal' });
    const constructs = read.constructs.map((construct) => [
      text.slice(construct.start, construct.end),
      construct.atomic,
      construct.inner ? text.slice(...construct.inner) : undefined,
    ]);
    expect(constructs).toEqual([
      ['{#id}', true, undefined],
      ['*dark*', false, 'dark'],
      ['`code`', true, undefined],
      ['[link](http://x.y)', false, 'link'],
      ['[@doe2020, p. 3]', true, undefined],
      ['[^1]', true, undefined],
      ['[[Calm|the quiet shore]]', true, undefined],
      ['[s]{.smallcaps}', false, 's'],
    ]);
  });

  it('puts a footnote where it is referenced, as blocks of its own', () => {
    const text =
      'One[^n] two.\n\n[^n]: The note.\n\n    More of it.\n\n[^x]: Never used.\n\nLast.\n';
    const read = markdownWords(text, { critic: 'literal' });
    expect(words(read)).toEqual([
      '0:One',
      '1:The',
      '1:note.',
      '2:More',
      '2:of',
      '2:it.',
      '0:two.',
      '4:Last.',
    ]);
    expect(read.blocks.map((block) => block.note)).toEqual([
      false,
      true,
      true,
      true,
      false,
    ]);
  });

  it('reads an inline note as a block of its own, where it stands', () => {
    const text = 'It ends.^[See *the* book.] Then more.\n';
    const read = markdownWords(text, { critic: 'literal' });
    expect(words(read)).toEqual([
      '0:It',
      '0:ends.',
      '1:See',
      '1:the',
      '1:book.',
      '0:Then',
      '0:more.',
    ]);
    expect(read.blocks[1]).toEqual({
      start: text.indexOf('See'),
      end: text.indexOf('] Then'),
      heading: false,
      top: false,
      note: true,
    });
    // The delimiters are atomic: nothing goes between ^ and [.
    expect(read.constructs).toContainEqual({
      start: text.indexOf('^['),
      end: text.indexOf('^[') + 2,
      atomic: true,
    });
  });

  it('reads wikilinks as the text the export shows', () => {
    const text = 'To [[Calm|the quiet shore]] and [[Harbour]].\n';
    const read = markdownWords(text, { critic: 'literal' });
    expect(words(read)).toEqual([
      '0:To',
      '0:the',
      '0:quiet',
      '0:shore',
      '0:and',
      '0:Harbour.',
    ]);
  });

  it('maps every UTF-16 unit of a word, an emoji or an entity too', () => {
    const text =
      'See [[Harbour|the shore \u{1F389}]]! Party \u{1F389}. At &#x1F389; once.\n';
    const read = markdownWords(text, { critic: 'literal' });
    for (const word of read.words) {
      expect(word.chars.length).toBe(word.text.length);
    }
    expect(read.words.map((word) => word.text)).toContain('\u{1F389}');
  });

  it('leaves quotes, lists and code blocks out of the top level', () => {
    const text = 'Top.\n\n> Quoted.\n\n- Item.\n\n```\ncode here\n```\n';
    const read = markdownWords(text, { critic: 'literal' });
    expect(words(read)).toEqual(['0:Top.', '1:Quoted.', '2:Item.']);
    // Code blocks hold nothing to line up: the document's are left out too.
    expect(read.blocks.map((block) => block.top)).toEqual([true, false, false]);
  });

  it('skips front matter, a byte order mark and carriage returns', () => {
    const text = '﻿---\ntitle: x\n---\r\nLine one\r\nline two\r\n\r\nNext.';
    const read = markdownWords(text, { critic: 'literal' });
    expect(words(read)).toEqual([
      '0:Line',
      '0:one',
      '0:line',
      '0:two',
      '1:Next.',
    ]);
    expect(sources(text, read)).toEqual([
      'Line',
      'one',
      'line',
      'two',
      'Next.',
    ]);
    const kept = markdownWords('---\ntitle: x\n---\n\nText.', {
      critic: 'literal',
      frontMatter: false,
    });
    expect(words(kept)[0]).toBe('0:title:');
  });

  describe('CriticMarkup', () => {
    const text =
      'A {++new ++}word {--old--} and {~~a~>b~~} {==hi==}{>>@Ed: n<<} end.';

    it('reads marks as text when literal', () => {
      const read = markdownWords(text, { critic: 'literal' });
      expect(read.marks).toEqual([]);
      expect(words(read)).toContain('0:{++new');
    });

    it('reads inserted and deleted text both, tagged with their mark', () => {
      const read = markdownWords(text, { critic: 'all' });
      expect(words(read)).toEqual([
        '0:A',
        '0:new@0/insertion',
        '0:word',
        '0:old@1/deletion',
        '0:and',
        '0:a@2/deletion',
        '0:b@2/insertion',
        '0:hi@3/highlight',
        '0:end.',
      ]);
      expect(read.marks).toHaveLength(4);
      // Each mark whole is a construct of its own.
      expect(
        read.constructs.map((construct) =>
          text.slice(construct.start, construct.end),
        ),
      ).toEqual([
        '{++new ++}',
        '{--old--}',
        '{~~a~>b~~}',
        '{==hi==}{>>@Ed: n<<}',
      ]);
    });

    it('reads accepted or rejected text', () => {
      expect(words(markdownWords(text, { critic: 'accept' }))).toEqual([
        '0:A',
        '0:new@0/insertion',
        '0:word',
        '0:and',
        '0:b@2/insertion',
        '0:hi@3/highlight',
        '0:end.',
      ]);
      expect(words(markdownWords(text, { critic: 'reject' }))).toEqual([
        '0:A',
        '0:word',
        '0:old@1/deletion',
        '0:and',
        '0:a@2/deletion',
        '0:hi@3/highlight',
        '0:end.',
      ]);
    });

    it('splits a word changed inside into its old and new words', () => {
      const read = markdownWords('The colo{--u--}r of it.', { critic: 'all' });
      expect(words(read)).toEqual([
        '0:The',
        '0:colour@0/deletion',
        '0:color/insertion',
        '0:of',
        '0:it.',
      ]);
    });
  });

  it('tags the changes a Word export made', () => {
    const text =
      'A [new]{.insertion author="Anna"} word [old]{.deletion author="Anna"}.';
    const start = text.indexOf('new');
    const old = text.indexOf('old');
    const read = markdownWords(text, {
      critic: 'literal',
      changes: [
        { kind: 'insertion', start, end: start + 3 },
        { kind: 'deletion', start: old, end: old + 3 },
      ],
    });
    // `old.` partly deleted: as it was, then as it is.
    expect(words(read)).toEqual([
      '0:A',
      '0:new/insertion',
      '0:word',
      '0:old./deletion',
      '0:./insertion',
    ]);
  });
});
