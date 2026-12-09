/**
 * Where the inline text markdown-it parses sits in the source: shared by
 * the scanners that find things in running text (wikilinks, CriticMarkup)
 * and must give them back as lines and columns of the file.
 *
 * markdown-it hands each block's inline text to the inline rules with the
 * block's prefix taken off every line (`> `, a list marker, indentation),
 * the text trimmed at its ends, a heading without its `#`s and a table
 * cell with its escaped pipes (`\|`) unescaped. An offset in that text is
 * mapped back here, line by line.
 */
import type { Token } from 'markdown-it';

/** What is needed of a markdown-it instance. */
export interface BlockParser {
  parse(src: string, env: object): Token[];
}

/** A place in the scanned lines; both 0-based. */
export interface SourcePoint {
  line: number;
  column: number;
}

/** One block's inline text, and how its offsets map onto the source. */
export interface InlineBlock {
  /** The inline token: its `children` hold what the rules made. */
  token: Token;
  /** The opening token of the block (a paragraph, heading or cell). */
  opener: Token | undefined;
  /** What kind of text it is, which decides how columns are found. */
  kind: 'atx' | 'cell' | 'lines';
  /**
   * The open containers it is in, outermost first: list items, block
   * quotes, table cells and the like (their opening tokens).
   */
  parents: Token[];
  /**
   * Where an offset of the inline text sits in the source, or undefined
   * when its line could not be told apart in the source.
   */
  point: (offset: number) => SourcePoint | undefined;
}

/**
 * The inline blocks of `lines` (front matter already left out), in
 * order, each with a mapping from offsets of its inline text to lines
 * and columns of `lines`.
 */
export function inlineBlocks(
  md: BlockParser,
  lines: readonly string[],
): InlineBlock[] {
  const tokens = md.parse(lines.join('\n'), {});
  const blocks: InlineBlock[] = [];
  /** Per line: where the next table cell's search starts. */
  const cursors = new Map<number, number>();
  let blockLine = 0;
  let opener: Token | undefined;
  const open: Token[] = [];
  for (const token of tokens) {
    if (token.map && token.type !== 'inline') {
      blockLine = token.map[0];
    }
    if (token.nesting === 1) {
      opener = token;
      open.push(token);
    } else if (token.nesting === -1) {
      open.pop();
    }
    if (token.type !== 'inline' || !token.children) {
      continue;
    }
    const kind =
      opener?.type === 'heading_open' && opener.markup.startsWith('#')
        ? 'atx'
        : opener?.type === 'td_open' || opener?.type === 'th_open'
          ? 'cell'
          : 'lines';
    const base = token.map ? token.map[0] : blockLine;
    const contentLines = token.content.split('\n');
    const starts = contentLines.map((content, k) => {
      const line = base + k;
      const source = lines[line] ?? '';
      if (kind === 'lines') {
        return suffixStart(source, content);
      }
      const from =
        kind === 'atx'
          ? (/^ {0,3}#{1,6}/.exec(source)?.[0].length ?? 0)
          : (cursors.get(line) ?? 0);
      // A table cell's text has its escaped pipes (`\\|`) unescaped.
      const written = kind === 'cell' ? escapePipes(content) : content;
      const at = source.indexOf(written, from);
      if (kind === 'cell' && at >= 0) {
        cursors.set(line, at + written.length);
      }
      return at;
    });
    const lineStarts = [0];
    for (let k = 0; k < token.content.length; k++) {
      if (token.content.charCodeAt(k) === 0x0a) {
        lineStarts.push(k + 1);
      }
    }
    const point = (offset: number): SourcePoint | undefined => {
      let k = lineStarts.length - 1;
      while (k > 0 && (lineStarts[k] as number) > offset) {
        k--;
      }
      const lineStart = starts[k] ?? -1;
      if (lineStart < 0) {
        return undefined;
      }
      const content = contentLines[k] ?? '';
      const col = offset - (lineStarts[k] as number);
      return {
        line: base + k,
        column:
          lineStart +
          col +
          (kind === 'cell' ? content.slice(0, col).split('|').length - 1 : 0),
      };
    };
    blocks.push({ token, opener, kind, point, parents: open.slice(0, -1) });
  }
  return blocks;
}

export function escapePipes(text: string): string {
  return text.replace(/\|/g, '\\|');
}

/**
 * Where `content` (a line of a paragraph's inline text) starts in its
 * source line: the inline text is the source line with the block's prefix
 * (`> `, a list marker, indentation) taken off, and trimmed at the end.
 */
function suffixStart(source: string, content: string): number {
  if (source.endsWith(content)) {
    return source.length - content.length;
  }
  const trimmed = source.replace(/[ \t]+$/, '');
  if (trimmed.endsWith(content)) {
    return trimmed.length - content.length;
  }
  return source.indexOf(content);
}

/** Where a code span opened by `length` backticks ends, if it does. */
export function codeSpanEnd(
  src: string,
  from: number,
  max: number,
  length: number,
): number | undefined {
  let i = from;
  while (i < max) {
    const at = src.indexOf('`', i);
    if (at < 0 || at >= max) {
      return undefined;
    }
    let end = at;
    while (end < max && src.charCodeAt(end) === 0x60) {
      end++;
    }
    if (end - at === length) {
      return end;
    }
    i = end;
  }
  return undefined;
}
