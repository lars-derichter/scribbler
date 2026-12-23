/**
 * Markdown read as words, each with the place in the source it comes
 * from: what a reviewed Word document is lined up with (see
 * `reviewAlign.ts`). A word is what pandoc puts in the document: text
 * between whitespace, markup left out (emphasis marks, link
 * destinations, attribute blocks, HTML, front matter), a footnote's text
 * where its reference is.
 *
 * The inline structure comes from markdown-it, with a tokenizer that
 * notes where each token is in the source. The constructs a mark must not
 * cut through (emphasis, links, spans) and those it must not go into at
 * all (code, wikilinks, citations, HTML, footnote references, existing
 * CriticMarkup) are returned with the words.
 */
import MarkdownIt, {
  type MarkdownIt as Parser,
  type ParserInline,
  type StateInline,
  type Token,
} from 'markdown-it';
import {
  type CriticMark,
  type CriticMeta,
  criticPlugin,
  findMarks,
} from './critic';
import { footnotePlugin } from './footnotes';
import { splitFrontMatter } from './frontmatter';
import { inlineBlocks } from './inlineSource';
import { type WikilinkMeta, wikilinkRule, wikilinkText } from './wikilinks';

/**
 * How CriticMarkup is read: `literal` as text (a document pandoc made from
 * the marks as written shows them so), or as the export read the marks:
 * accepted, rejected, or `all` (inserted and deleted text both, as a Word
 * export writes them).
 */
export type CriticReading = 'literal' | 'accept' | 'reject' | 'all';

/** One word. */
export interface MdWord {
  /** As pandoc would show it (escapes and entities read). */
  text: string;
  /** Where it is in the text given: from its first to its last character. */
  start: number;
  end: number;
  /** Where each character of `text` comes from: `[start, end)`. */
  chars: [number, number][];
  /** The block it is in: an index into `blocks`. */
  block: number;
  /** In code, where nothing can be marked. */
  code?: boolean;
  /** In an existing CriticMarkup mark: its index in `marks`. */
  mark?: number;
  /** Which part of that mark it is in. */
  side?: 'insertion' | 'deletion' | 'highlight';
}

/** A paragraph, heading, list item's text or table cell. */
export interface MdBlock {
  /** Where the block's lines start and where its last line ends. */
  start: number;
  end: number;
  /** A heading. */
  heading: boolean;
  /**
   * Not in a list, block quote, table or footnote: a paragraph can go
   * after it as a paragraph of its own.
   */
  top: boolean;
  /** In a footnote. */
  note: boolean;
}

/**
 * A stretch of markup a mark must not cut through: `atomic` ones it must
 * not go into at all; the others it may go into, within `inner`.
 */
export interface MdConstruct {
  start: number;
  end: number;
  atomic: boolean;
  inner?: [number, number];
}

export interface MarkdownWords {
  words: MdWord[];
  blocks: MdBlock[];
  constructs: MdConstruct[];
  /** The CriticMarkup marks of the text (none when read `literal`). */
  marks: CriticMark[];
}

/** Where each token is in its inline source: `[start, end)`. */
const ranges = new WeakMap<Token, [number, number]>();

function makeParser(critic: boolean): Parser {
  const md = new MarkdownIt({ html: true });
  footnotePlugin(md, { wrap: true });
  md.inline.ruler.before('link', 'wikilink', wikilinkRule);
  md.inline.ruler.before('link', 'pandoc_span', spanRule);
  md.inline.ruler.before('link', 'inline_note', inlineNoteRule);
  md.inline.ruler.before('link', 'footnote_ref', footnoteRefRule);
  md.inline.ruler.before('emphasis', 'pandoc_attributes', attributesRule);
  if (critic) {
    criticPlugin(md);
  }
  // Tokens must stay as the rules made them, to keep their places.
  md.core.ruler.disable(['text_join']);
  md.inline.ruler2.disable(['fragments_join']);
  md.inline.tokenize = tokenizeWithRanges;
  return md;
}

const literalParser = makeParser(false);
const criticParser = makeParser(true);

/**
 * markdown-it's inline tokenizer, noting where each token it makes is
 * (`ranges`). Pending text becomes a token when the next rule pushes one,
 * or at the end; a rule's tokens share what it consumed, a run of
 * delimiters one character each.
 */
function tokenizeWithRanges(this: ParserInline, state: StateInline): void {
  const rules = this.ruler.getRules('');
  const end = state.posMax;
  const maxNesting = state.md.options.maxNesting ?? 100;
  let pendingStart = state.pos;
  while (state.pos < end) {
    const prevPos = state.pos;
    const before = state.tokens.length;
    const hadPending = state.pending !== '';
    if (!hadPending) {
      pendingStart = prevPos;
    }
    let ok = false;
    if (state.level < maxNesting) {
      for (const rule of rules) {
        ok = rule(state, false);
        if (ok) {
          break;
        }
      }
    }
    if (ok) {
      let first = before;
      const pushed = state.tokens[before];
      if (
        hadPending &&
        pushed &&
        pushed.type === 'text' &&
        !ranges.has(pushed)
      ) {
        ranges.set(pushed, [
          pendingStart,
          pendingStart + pushed.content.length,
        ]);
        first++;
      }
      assignRanges(state.tokens.slice(first), prevPos, state.pos);
      if (state.pos >= end) {
        break;
      }
      continue;
    }
    state.pending += state.src[state.pos++] ?? '';
  }
  if (state.pending) {
    const token = state.pushPending();
    ranges.set(token, [pendingStart, pendingStart + token.content.length]);
  }
}

/** Gives the tokens one rule made, between `from` and `to`, their places. */
function assignRanges(tokens: Token[], from: number, to: number): void {
  const fresh = tokens.filter((token) => !ranges.has(token));
  if (fresh.length === 0) {
    return;
  }
  if (fresh.length === 1 && fresh[0]) {
    ranges.set(fresh[0], [from, to]);
    return;
  }
  const linkOpen = fresh.find((token) => token.type === 'link_open');
  const linkClose = fresh.find((token) => token.type === 'link_close');
  if (linkOpen && linkClose && linkOpen.markup !== 'autolink') {
    const inside = tokens.slice(
      tokens.indexOf(linkOpen) + 1,
      tokens.indexOf(linkClose),
    );
    const labelEnd = Math.max(
      from + 1,
      ...inside.map((token) => ranges.get(token)?.[1] ?? from + 1),
    );
    ranges.set(linkOpen, [from, from + 1]);
    ranges.set(linkClose, [labelEnd, to]);
    return;
  }
  const length = fresh.reduce((sum, token) => sum + token.content.length, 0);
  if (length === to - from && fresh.every((token) => token.type === 'text')) {
    let at = from;
    for (const token of fresh) {
      ranges.set(token, [at, at + token.content.length]);
      at += token.content.length;
    }
    return;
  }
  for (const token of fresh) {
    ranges.set(token, [from, to]);
  }
}

// ---------------------------------------------------------------------------
// Rules for what pandoc reads and markdown-it does not

/** One attribute of a pandoc attribute block. */
const ATTRIBUTE = String.raw`(?:#[^\s{}]+|\.[^\s{}]+|-|[A-Za-z_][\w.:-]*=(?:"(?:[^"\\]|\\.)*"|'[^']*'|[^\s"'{}]+))`;

/** A pandoc attribute block at the start of a text: `{.class key="v"}`. */
const ATTRIBUTES = new RegExp(
  String.raw`^\{[ \t]*(?:${ATTRIBUTE}(?:[ \t]+${ATTRIBUTE})*[ \t]*)?\}`,
);

/** What a pandoc span's attribute block says. */
interface SpanMeta extends Record<string, unknown> {
  classes: string[];
}

/**
 * A pandoc bracketed span, `[text]{.class}`: a `pandoc_span_open` token
 * (its `meta.classes`), the text's tokens, a `pandoc_span_close`.
 */
function spanRule(state: StateInline, silent: boolean): boolean {
  if (silent) {
    return false;
  }
  const { src, pos } = state;
  if (src.charCodeAt(pos) !== 0x5b || src.charCodeAt(pos + 1) === 0x5e) {
    return false;
  }
  const labelEnd = state.md.helpers.parseLinkLabel(state, pos, false);
  if (labelEnd < 0 || src.charCodeAt(labelEnd + 1) !== 0x7b) {
    return false;
  }
  const attributes = ATTRIBUTES.exec(src.slice(labelEnd + 1, state.posMax));
  if (!attributes) {
    return false;
  }
  const open = state.push('pandoc_span_open', 'span', 1);
  const meta: SpanMeta = {
    classes: [...attributes[0].matchAll(/(?:^|[\s{])\.([^\s{}]+)/g)].map(
      (match) => match[1] ?? '',
    ),
  };
  open.meta = meta;
  ranges.set(open, [pos, pos + 1]);
  const max = state.posMax;
  state.pos = pos + 1;
  state.posMax = labelEnd;
  state.md.inline.tokenize(state);
  state.posMax = max;
  const close = state.push('pandoc_span_close', 'span', -1);
  const end = labelEnd + 1 + attributes[0].length;
  ranges.set(close, [labelEnd, end]);
  state.pos = end;
  return true;
}

/**
 * A pandoc inline note, `^[text]`: an `inline_note_open` token for `^[`,
 * the note's tokens, an `inline_note_close` for `]`. Pandoc makes it a
 * footnote, so its words are a block of their own, as a document's are.
 */
function inlineNoteRule(state: StateInline, silent: boolean): boolean {
  if (silent) {
    return false;
  }
  const { src, pos } = state;
  if (src.charCodeAt(pos) !== 0x5e || src.charCodeAt(pos + 1) !== 0x5b) {
    return false;
  }
  const labelEnd = state.md.helpers.parseLinkLabel(state, pos + 1, false);
  if (labelEnd < 0) {
    return false;
  }
  const open = state.push('inline_note_open', '', 1);
  ranges.set(open, [pos, pos + 2]);
  const max = state.posMax;
  state.pos = pos + 2;
  state.posMax = labelEnd;
  state.md.inline.tokenize(state);
  state.posMax = max;
  const close = state.push('inline_note_close', '', -1);
  ranges.set(close, [labelEnd, labelEnd + 1]);
  state.pos = labelEnd + 1;
  return true;
}

/**
 * An attribute block after a link, an image, code or a span, or at the
 * end of a heading's text (`{#id}`): pandoc's, no text.
 */
function attributesRule(state: StateInline, silent: boolean): boolean {
  const { src, pos } = state;
  if (src.charCodeAt(pos) !== 0x7b) {
    return false;
  }
  const attributes = ATTRIBUTES.exec(src.slice(pos, state.posMax));
  if (!attributes || attributes[0] === '{}') {
    return false;
  }
  const end = pos + attributes[0].length;
  const before = src[pos - 1] ?? '';
  const last = src.slice(end, state.posMax).trim() === '';
  if (!/[\])`]/.test(before) && !(last && /\s/.test(before))) {
    return false;
  }
  if (!silent) {
    state.push('pandoc_attributes', '', 0);
  }
  state.pos = end;
  return true;
}

interface FootnoteRefMeta extends Record<string, unknown> {
  label: string;
}

/** A footnote reference, `[^label]`. */
function footnoteRefRule(state: StateInline, silent: boolean): boolean {
  const { src, pos } = state;
  if (src.charCodeAt(pos) !== 0x5b || src.charCodeAt(pos + 1) !== 0x5e) {
    return false;
  }
  const match = /^\[\^([^\]\s]+)\]/.exec(src.slice(pos, state.posMax));
  if (!match || src.charCodeAt(pos + match[0].length) === 0x3a) {
    return false;
  }
  if (!silent) {
    const token = state.push('footnote_ref', '', 0);
    const meta: FootnoteRefMeta = { label: match[1] ?? '' };
    token.meta = meta;
  }
  state.pos = pos + match[0].length;
  return true;
}

/** A citation pandoc reads: `[@key]`, `[see @key, p. 3]`, `@key`. */
const CITATION =
  /\[[^[\]]*?@[\p{L}\p{N}_][^[\]]*\]|(?<![\p{L}\p{N}_.@])@[\p{L}\p{N}_][\p{L}\p{N}_:.#$%&+?<>~/-]*(?<![.:])/gu;

// ---------------------------------------------------------------------------
// Reading

/** One character of a block's text, with where it comes from. */
interface Char {
  char: string;
  start: number;
  end: number;
  code?: boolean;
  mark?: number;
  side?: MdWord['side'];
}

/**
 * The words of `text`. With `frontMatter` (the default) it is a whole
 * file and its front matter is skipped. A byte order mark and `\r\n` line
 * endings are allowed: offsets count in `text` as given.
 */
export function markdownWords(
  text: string,
  options: {
    critic: CriticReading;
    frontMatter?: boolean;
    /**
     * Tracked changes a Word export wrote into the text (offsets in it):
     * their words are read as inserted or deleted, as in the document.
     */
    changes?: readonly {
      kind: 'insertion' | 'deletion';
      start: number;
      end: number;
    }[];
  },
): MarkdownWords {
  const { critic, frontMatter = true, changes = [] } = options;
  /** Words partly inserted or deleted become two, as the document has them. */
  const split = critic === 'all' || changes.length > 0;
  const sideAt = (offset: number): 'insertion' | 'deletion' | undefined =>
    changes.find((change) => offset >= change.start && offset < change.end)
      ?.kind;
  const toSource = sourceMap(text);
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const skip = frontMatter ? splitFrontMatter(normalized).bodyOffsetLines : 0;
  const lineStarts: number[] = [];
  let at = 0;
  for (const line of lines) {
    lineStarts.push(at);
    at += line.length + 1;
  }
  const offsetOf = (line: number, column: number): number =>
    toSource((lineStarts[line + skip] ?? normalized.length) + column);
  const marks =
    critic === 'literal'
      ? []
      : findMarks(text, { frontMatter }).marks.sort(
          (a, b) => a.start - b.start,
        );
  const parser = critic === 'literal' ? literalParser : criticParser;

  const result: MarkdownWords = {
    words: [],
    blocks: [],
    constructs: [],
    marks,
  };
  for (const mark of marks) {
    result.constructs.push({ start: mark.start, end: mark.end, atomic: true });
  }
  /** Words of each footnote, by label, to go where it is referenced. */
  const notes = new Map<string, MdWord[]>();
  /** The stream of words, with footnote references to fill in. */
  const stream: (MdWord | { ref: string })[] = [];
  const bodyLines = lines.slice(skip);
  for (const block of inlineBlocks(parser, bodyLines)) {
    const point = (offset: number): number | undefined => {
      const found = block.point(offset);
      return found && offsetOf(found.line, found.column);
    };
    const note = block.parents.find(
      (parent) => parent.type === 'footnote_open',
    );
    const label = (note?.meta as { label?: string } | undefined)?.label;
    const map = block.opener?.map ??
      block.token.map ??
      [...block.parents].reverse().find((parent) => parent.map)?.map ?? [0, 1];
    const index = result.blocks.length;
    result.blocks.push({
      start: offsetOf(map[0], 0),
      end: offsetOf(map[1] - 1, bodyLines[map[1] - 1]?.length ?? 0),
      heading: block.opener?.type === 'heading_open',
      top: block.parents.length === 0,
      note: label !== undefined,
    });
    const target: (MdWord | { ref: string })[] = [];
    readInline(
      block.token.children ?? [],
      point,
      index,
      marks,
      critic,
      target,
      result.constructs,
      {
        split,
        sideAt,
        // An inline note's words: a block in a footnote, inside this one.
        noteBlock: (start, end) => {
          result.blocks.push({
            start,
            end,
            heading: false,
            top: false,
            note: true,
          });
          return result.blocks.length - 1;
        },
      },
    );
    if (label !== undefined) {
      const words = notes.get(label) ?? [];
      words.push(...target.filter((item): item is MdWord => 'text' in item));
      notes.set(label, words);
    } else {
      stream.push(...target);
    }
  }
  const used = new Set<string>();
  for (const item of stream) {
    if ('ref' in item) {
      if (!used.has(item.ref)) {
        used.add(item.ref);
        result.words.push(...(notes.get(item.ref) ?? []));
      }
    } else {
      result.words.push(item);
    }
  }
  result.constructs.sort((a, b) => a.start - b.start || b.end - a.end);
  return result;
}

/** The `inline_note_close` that ends the note `open` starts. */
function closingNote(
  children: readonly Token[],
  open: Token,
): Token | undefined {
  let depth = 0;
  for (let i = children.indexOf(open); i < children.length; i++) {
    const token = children[i];
    if (token?.type === 'inline_note_open') {
      depth++;
    } else if (token?.type === 'inline_note_close' && --depth === 0) {
      return token;
    }
  }
  return undefined;
}

/**
 * Reads one block's inline tokens into words (and footnote references,
 * where a note's words go), noting the constructs in it.
 */
function readInline(
  children: readonly Token[],
  point: (offset: number) => number | undefined,
  block: number,
  marks: readonly CriticMark[],
  critic: CriticReading,
  out: (MdWord | { ref: string })[],
  constructs: MdConstruct[],
  words: {
    split: boolean;
    sideAt: (offset: number) => 'insertion' | 'deletion' | undefined;
    noteBlock: (start: number, end: number) => number;
  },
): void {
  /** The block words go to: `block`, or an inline note's. */
  const blocks = [block];
  let chars: Char[] = [];
  const flush = (): void => {
    if (words.split) {
      for (const char of chars) {
        char.side ??= words.sideAt(char.start);
      }
    }
    out.push(...charsToWords(chars, blocks.at(-1) ?? block, words.split));
    chars = [];
  };
  const range = (token: Token): [number, number] | undefined => {
    const found = ranges.get(token);
    if (!found) {
      return undefined;
    }
    const start = point(found[0]);
    const end = found[1] > found[0] ? point(found[1] - 1) : start;
    return start === undefined || end === undefined
      ? undefined
      : [start, found[1] > found[0] ? end + 1 : start];
  };
  /** Each character of `content`, verbatim in the source from `from`. */
  const verbatim = (
    content: string,
    from: number,
    extra: Partial<Char> = {},
  ): void => {
    for (let i = 0; i < content.length; i++) {
      const start = point(from + i);
      if (start === undefined) {
        continue;
      }
      chars.push({ char: content[i] ?? '', start, end: start + 1, ...extra });
    }
  };
  /**
   * `content` as a whole, from `[start, end)` of the source: one Char per
   * UTF-16 unit, as a word's text counts them (an emoji is two).
   */
  const whole = (
    content: string,
    where: [number, number],
    extra: Partial<Char> = {},
  ): void => {
    for (let i = 0; i < content.length; i++) {
      chars.push({
        char: content[i] ?? '',
        start: where[0],
        end: where[1],
        ...extra,
      });
    }
  };
  const opens: { token: Token; at: [number, number] }[] = [];
  /** Inside a comment's span (a Word export's): no words. */
  let quiet = 0;
  for (const token of children) {
    const where = range(token);
    switch (token.type) {
      case 'text': {
        const found = ranges.get(token);
        if (!quiet && found) {
          verbatim(token.content, found[0]);
        }
        break;
      }
      case 'text_special':
      case 'critic_broken':
        if (!quiet && where) {
          whole(token.content, where);
        }
        break;
      case 'softbreak':
      case 'hardbreak':
        if (!quiet && where) {
          whole(' ', where);
        }
        break;
      case 'code_inline':
        if (where) {
          constructs.push({ start: where[0], end: where[1], atomic: true });
          if (!quiet) {
            whole(token.content, where, { code: true });
          }
        }
        break;
      case 'html_inline':
      case 'image':
      case 'pandoc_attributes':
        if (where) {
          constructs.push({ start: where[0], end: where[1], atomic: true });
        }
        break;
      case 'wikilink': {
        const meta = token.meta as WikilinkMeta;
        if (where) {
          constructs.push({ start: where[0], end: where[1], atomic: true });
          const shown = wikilinkText(meta.inner);
          if (!quiet && shown !== undefined) {
            whole(shown, where);
          }
        }
        break;
      }
      case 'inline_note_open': {
        flush();
        const close = closingNote(children, token);
        const end = close && range(close);
        if (where && end) {
          constructs.push({ start: where[0], end: where[1], atomic: true });
          constructs.push({ start: end[0], end: end[1], atomic: true });
          blocks.push(words.noteBlock(where[1], end[0]));
        } else {
          blocks.push(block);
        }
        break;
      }
      case 'inline_note_close':
        flush();
        blocks.pop();
        break;
      case 'footnote_ref':
        if (where) {
          constructs.push({ start: where[0], end: where[1], atomic: true });
        }
        flush();
        out.push({ ref: (token.meta as FootnoteRefMeta).label });
        break;
      case 'critic': {
        const meta = token.meta as CriticMeta;
        const start = point(meta.offset);
        const index = marks.findIndex((mark) => mark.start === start);
        const mark = marks[index];
        if (!mark || quiet) {
          break;
        }
        for (const [side, span] of markSides(mark, critic)) {
          for (let offset = span.start; offset < span.end; offset++) {
            chars.push({
              char: sourceChar(mark, offset),
              start: offset,
              end: offset + 1,
              mark: index,
              side,
            });
          }
        }
        break;
      }
      case 'pandoc_span_open':
        if (where) {
          opens.push({ token, at: where });
        }
        if ((token.meta as SpanMeta).classes.includes('comment-start')) {
          quiet++;
        }
        break;
      case 'pandoc_span_close':
      case 'link_close':
      case 'em_close':
      case 'strong_close':
      case 's_close': {
        const open = opens.pop();
        if (open && where) {
          constructs.push({
            start: open.at[0],
            end: where[1],
            atomic: false,
            inner: [open.at[1], where[0]],
          });
          if (
            open.token.type === 'pandoc_span_open' &&
            (open.token.meta as SpanMeta).classes.includes('comment-start')
          ) {
            quiet--;
          }
        }
        break;
      }
      case 'link_open':
      case 'em_open':
      case 'strong_open':
      case 's_open':
        if (where) {
          opens.push({ token, at: where });
          if (token.markup === 'autolink') {
            constructs.push({ start: where[0], end: where[1], atomic: true });
          }
        }
        break;
      default:
        break;
    }
  }
  flush();
  // Citations are text to markdown-it; pandoc reads them as one thing.
  if (out.some((item) => 'text' in item && item.text.includes('@'))) {
    citations(children, point, constructs);
  }
}

/** The text of a mark at a source offset: its characters as written. */
function sourceChar(mark: CriticMark, offset: number): string {
  const spans: [number, string][] = [[mark.textSpan.start, mark.text]];
  if (mark.replacementSpan && mark.replacement !== undefined) {
    spans.push([mark.replacementSpan.start, mark.replacement]);
  }
  for (const [start, text] of spans) {
    if (offset >= start && offset < start + text.length) {
      return text[offset - start] ?? '';
    }
  }
  return '';
}

/** The parts of a mark that hold words for a reading. */
function markSides(
  mark: CriticMark,
  critic: CriticReading,
): ['insertion' | 'deletion' | 'highlight', { start: number; end: number }][] {
  const accepted = critic === 'accept' || critic === 'all';
  const rejected = critic === 'reject' || critic === 'all';
  switch (mark.kind) {
    case 'insertion':
      return accepted ? [['insertion', mark.textSpan]] : [];
    case 'deletion':
      return rejected ? [['deletion', mark.textSpan]] : [];
    case 'substitution':
      return [
        ...(rejected ? [['deletion', mark.textSpan] as const] : []),
        ...(accepted && mark.replacementSpan
          ? [['insertion', mark.replacementSpan] as const]
          : []),
      ].map(([side, span]) => [side, span]);
    case 'highlight':
      return [['highlight', mark.textSpan]];
    case 'comment':
      return [];
  }
}

/** Notes the citations in a block's text as atomic constructs. */
function citations(
  children: readonly Token[],
  point: (offset: number) => number | undefined,
  constructs: MdConstruct[],
): void {
  for (const token of children) {
    const found = ranges.get(token);
    if (token.type !== 'text' || !found || !token.content.includes('@')) {
      continue;
    }
    for (const match of token.content.matchAll(CITATION)) {
      const start = point(found[0] + match.index);
      const last = point(found[0] + match.index + match[0].length - 1);
      if (start !== undefined && last !== undefined) {
        constructs.push({ start, end: last + 1, atomic: true });
      }
    }
  }
}

/**
 * The words in a run of characters: split at whitespace. With `split`, a
 * word partly inserted or deleted becomes two, as `docxReview.ts` reads
 * the document: the word as it was (deleted), then as it is (inserted).
 */
function charsToWords(
  chars: readonly Char[],
  block: number,
  split: boolean,
): MdWord[] {
  const words: MdWord[] = [];
  const make = (part: readonly Char[], side?: MdWord['side']): void => {
    if (part.length === 0) {
      return;
    }
    const word: MdWord = {
      text: part.map((c) => c.char).join(''),
      start: Math.min(...part.map((c) => c.start)),
      end: Math.max(...part.map((c) => c.end)),
      chars: part.map((c) => [c.start, c.end]),
      block,
    };
    if (part.every((c) => c.code)) {
      word.code = true;
    }
    const marked = part.find((c) => c.mark !== undefined);
    if (marked?.mark !== undefined) {
      word.mark = marked.mark;
    }
    const own = side ?? part.find((c) => c.side)?.side;
    if (own) {
      word.side = own;
    }
    words.push(word);
  };
  let i = 0;
  while (i < chars.length) {
    if (/\s/.test(chars[i]?.char ?? ' ')) {
      i++;
      continue;
    }
    let j = i;
    while (j < chars.length && !/\s/.test(chars[j]?.char ?? ' ')) {
      j++;
    }
    const part = chars.slice(i, j);
    const changed = (c: Char) =>
      c.side === 'insertion' || c.side === 'deletion';
    if (!split || !part.some(changed)) {
      make(part);
    } else if (part.every((c) => c.side === 'insertion')) {
      make(part, 'insertion');
    } else if (part.every((c) => c.side === 'deletion')) {
      make(part, 'deletion');
    } else {
      make(
        part.filter((c) => c.side !== 'insertion'),
        'deletion',
      );
      make(
        part.filter((c) => c.side !== 'deletion'),
        'insertion',
      );
    }
    i = j;
  }
  return words;
}

/**
 * Maps an offset in `text` without its byte order mark and with `\n` line
 * endings to the offset in `text` as given.
 */
function sourceMap(text: string): (offset: number) => number {
  const bom = text.startsWith('\uFEFF') ? 1 : 0;
  if (!text.includes('\r')) {
    return (offset) => offset + bom;
  }
  // Where each normalised line starts in the text as given.
  const starts: number[] = [];
  const pattern = /\r\n|\r|\n/g;
  let normalizedAt = 0;
  let sourceAt = bom;
  starts.push(sourceAt);
  const normalizedStarts = [0];
  for (const match of text.slice(bom).matchAll(pattern)) {
    const lineLength = match.index - (sourceAt - bom);
    normalizedAt += lineLength + 1;
    sourceAt = bom + match.index + match[0].length;
    starts.push(sourceAt);
    normalizedStarts.push(normalizedAt);
  }
  return (offset) => {
    let low = 0;
    let high = normalizedStarts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if ((normalizedStarts[middle] as number) <= offset) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    return (starts[low] as number) + offset - (normalizedStarts[low] as number);
  };
}
