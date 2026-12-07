/**
 * Word counting for markdown prose.
 *
 * A word is a whitespace-separated token that contains at least one letter or
 * digit (any script). Hyphenated words and contractions therefore count once,
 * and stray markdown syntax (`#`, `*`, `_`, `>`, `-`, `|`) never counts. Text
 * in scripts written without spaces (Chinese, Japanese, Thai) is split into
 * words by `Intl.Segmenter`.
 *
 * Ignored entirely: YAML front matter, HTML comments (including the Scroll
 * markers), HTML tags and entities, link and image URLs, reference link
 * definitions, footnote references, code fence lines, list markers and task
 * checkboxes. Visible text is counted: link text, image alt text, and inline
 * and fenced code as written, comment and tag syntax included.
 *
 * Block and inline structure come from markdown-it, so comments, tags and
 * link syntax are stripped only outside code.
 */
import MarkdownIt from 'markdown-it';
import type Token from 'markdown-it/lib/token.mjs';

const md = new MarkdownIt({ html: true });

export function countWords(markdown: string): number {
  let text = markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  text = withoutFootnoteMarkers(stripFrontMatter(text));
  return countTokens(visibleText(md.parse(text, {})));
}

const WORD_CHAR = /[\p{L}\p{N}]/u;

/** Characters of the scripts written without spaces between words. */
const UNSPACED = /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Thai}]+/gu;

let segmenter: Intl.Segmenter | undefined;

/** Counts the words of text with markdown already taken out. */
function countTokens(text: string): number {
  let count = 0;
  for (const token of text.split(/\s+/)) {
    if (!WORD_CHAR.test(token)) {
      continue;
    }
    UNSPACED.lastIndex = 0;
    if (!UNSPACED.test(token)) {
      count++;
      continue;
    }
    // Runs of unspaced scripts by the segmenter; what is between them
    // (Latin letters, digits) as a word when it holds one.
    for (const part of token.split(
      /([\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Thai}]+)/u,
    )) {
      UNSPACED.lastIndex = 0;
      if (UNSPACED.test(part)) {
        segmenter ??= new Intl.Segmenter(undefined, { granularity: 'word' });
        for (const segment of segmenter.segment(part)) {
          if (segment.isWordLike) {
            count++;
          }
        }
      } else if (WORD_CHAR.test(part)) {
        count++;
      }
    }
  }
  return count;
}

/** Removes a leading `---` block closed by `---` or `...`. */
function stripFrontMatter(text: string): string {
  const match = /^---[ \t]*\n(?:[\s\S]*?\n)?(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(
    text,
  );
  return match ? text.slice(match[0].length) : text;
}

const FOOTNOTE_DEFINITION = /^ {0,3}\[\^[^\]\n]+\]:[ \t]*/;

/**
 * Takes the `[^1]:` off footnote definitions outside code, so markdown-it
 * reads the note as text, not as a reference definition.
 */
function withoutFootnoteMarkers(text: string): string {
  if (!new RegExp(FOOTNOTE_DEFINITION.source, 'm').test(text)) {
    return text;
  }
  const code = new Set<number>();
  for (const token of md.parse(text, {})) {
    if (
      token.map &&
      (token.type === 'fence' ||
        token.type === 'code_block' ||
        token.type === 'html_block')
    ) {
      for (let line = token.map[0]; line < token.map[1]; line++) {
        code.add(line);
      }
    }
  }
  return text
    .split('\n')
    .map((line, index) =>
      code.has(index) ? line : line.replace(FOOTNOTE_DEFINITION, ''),
    )
    .join('\n');
}

interface Piece {
  text: string;
  /** Code counts as written: no comments, tags or links taken out. */
  code: boolean;
}

/** The text a reader sees, in document order, markdown syntax taken out. */
function visibleText(tokens: Token[]): string {
  const pieces: Piece[] = [];
  const prose = (text: string) => pieces.push({ text, code: false });
  tokens.forEach((token, index) => {
    switch (token.type) {
      case 'fence':
      case 'code_block':
        pieces.push({ text: `\n${token.content}\n`, code: true });
        return;
      case 'html_block':
        prose(`\n${token.content}\n`);
        return;
      case 'inline': {
        // A task checkbox opens the first paragraph of a list item.
        const task =
          tokens[index - 1]?.type === 'paragraph_open' &&
          tokens[index - 2]?.type === 'list_item_open';
        inlinePieces(token.children ?? [], pieces, task);
        prose('\n');
        return;
      }
    }
  });
  return stripComments(pieces);
}

function inlinePieces(children: Token[], pieces: Piece[], task: boolean): void {
  children.forEach((child, index) => {
    switch (child.type) {
      case 'text': {
        let text = child.content.replace(/\[\^[^\]]+\]/g, '');
        if (task && index === 0) {
          text = text.replace(/^\[[ xX]\](?=\s|$)/, '');
        }
        pieces.push({ text, code: false });
        return;
      }
      case 'code_inline':
        pieces.push({ text: child.content, code: true });
        return;
      case 'html_inline':
        pieces.push({ text: child.content, code: false });
        return;
      case 'image':
        inlinePieces(child.children ?? [], pieces, false);
        return;
      case 'softbreak':
      case 'hardbreak':
        pieces.push({ text: '\n', code: false });
        return;
    }
  });
}

/**
 * Joins the pieces, taking HTML comments, tags and entities out of the
 * text outside code. An unclosed comment runs to the end of the document.
 */
function stripComments(pieces: readonly Piece[]): string {
  let open = false;
  let out = '';
  for (const piece of pieces) {
    if (piece.code) {
      out += open ? '' : piece.text;
      continue;
    }
    let rest = piece.text;
    let kept = '';
    while (rest !== '') {
      if (open) {
        const end = rest.indexOf('-->');
        if (end < 0) {
          break;
        }
        rest = rest.slice(end + 3);
        open = false;
        kept += ' ';
      } else {
        const start = rest.indexOf('<!--');
        if (start < 0) {
          kept += rest;
          break;
        }
        kept += `${rest.slice(0, start)} `;
        rest = rest.slice(start + 4);
        open = true;
      }
    }
    out += stripTags(kept);
  }
  return out;
}

function stripTags(text: string): string {
  return (
    text
      .replace(/<\/?[a-zA-Z][^>]*>/g, ' ')
      // Entities in HTML blocks (&amp;, &#8212;) are punctuation, not words;
      // markdown-it decodes those in the text already.
      .replace(/&(?:[a-zA-Z][a-zA-Z0-9]*|#\d+|#x[0-9a-fA-F]+);/g, '')
  );
}
