/**
 * CriticMarkup (https://criticmarkup.com): suggested changes and comments
 * written into the text. See docs/review.md.
 *
 * Five marks: an insertion `{++text++}`, a deletion `{--text--}`, a
 * substitution `{~~old~>new~~}`, a highlight `{==text==}` (with a comment
 * right after it, `{==text==}{>>note<<}`, it is a comment on that text)
 * and a comment at a point `{>>note<<}`.
 *
 * A mark is found where markdown reads running text: not in code spans,
 * fenced or indented code, HTML (comments included) or front matter, and
 * an escaped brace (`\{++`) opens none. A mark may span lines, but stays
 * in the paragraph, heading, list item or table cell it starts in, so it
 * never crosses a blank line. Marks don't nest. An opening that is not
 * closed in its block, that holds another mark before its closing, or a
 * substitution without `~>`, is no mark: it stays text and is reported as
 * broken, for a warning. Marks are found through markdown-it, as
 * wikilinks are, with an inline rule of their own.
 */
import MarkdownIt, {
  type MarkdownIt as Parser,
  type StateInline,
} from 'markdown-it';
import { footnotePlugin } from './footnotes';
import { splitFrontMatter } from './frontmatter';
import { codeSpanEnd, inlineBlocks } from './inlineSource';
import { minimalChange, type TextChange } from './textEdit';

export type CriticKind =
  'insertion' | 'deletion' | 'substitution' | 'highlight' | 'comment';

/** `[start, end)` in a text. */
export interface Span {
  start: number;
  end: number;
}

/**
 * One mark as written. Offsets count in the text given to `findMarks`,
 * byte order mark and line endings as they are.
 */
export interface CriticMark {
  kind: CriticKind;
  /** The whole mark, a highlight's comment included. */
  start: number;
  end: number;
  /**
   * What the mark holds, as written: the inserted or deleted text, the
   * old side of a substitution, the highlighted text, or the comment.
   */
  text: string;
  textSpan: Span;
  /** A substitution's new side. */
  replacement?: string;
  replacementSpan?: Span;
  /** A highlight's comment, as written. */
  comment?: string;
  commentSpan?: Span;
  /** The mark's own characters: `{++`, `++}`, `~>`, `{>>` and so on. */
  delimiters: Span[];
}

/** Why an opening is not a mark. */
export type BrokenReason =
  /** No closing in the paragraph, heading, list item or cell. */
  | 'unclosed'
  /** Another mark opens before its closing. */
  | 'nested'
  /** A substitution without `~>`. */
  | 'separator';

/** An opening that is not a mark, for a warning. */
export interface BrokenMark {
  kind: CriticKind;
  /** The opening's three characters. */
  start: number;
  end: number;
  reason: BrokenReason;
}

export interface CriticScan {
  marks: CriticMark[];
  broken: BrokenMark[];
}

export const OPENINGS: Readonly<Record<CriticKind, string>> = {
  insertion: '{++',
  deletion: '{--',
  substitution: '{~~',
  highlight: '{==',
  comment: '{>>',
};

export const CLOSINGS: Readonly<Record<CriticKind, string>> = {
  insertion: '++}',
  deletion: '--}',
  substitution: '~~}',
  highlight: '==}',
  comment: '<<}',
};

const SEPARATOR = '~>';

const KIND_OF_OPENING = new Map(
  (Object.entries(OPENINGS) as [CriticKind, string][]).map(
    ([kind, opening]) => [opening, kind] as const,
  ),
);

/** Whether a text could hold a mark at all: the fast path. */
const MARK_HINT = /\{(?:\+\+|--|~~|==|>>)/;

/** Whether `text` holds anything that looks like the start of a mark. */
export function mayHoldMarks(text: string): boolean {
  return MARK_HINT.test(text);
}

/** What the inline rule records of a mark, in offsets of its inline text. */
export interface CriticMeta extends Record<string, unknown> {
  kind: CriticKind;
  offset: number;
  end: number;
  inner: [number, number];
  /** A substitution's `~>`. */
  separator?: number;
  /** A highlight's comment, inside `{>>` and `<<}`. */
  comment?: [number, number];
  /**
   * What the mark leaves once its changes are accepted (see
   * `acceptedText`), as inline markdown: what a word count counts.
   */
  accepted: string;
}

/** What the inline rule records of an opening that is not a mark. */
export interface BrokenMeta extends Record<string, unknown> {
  kind: CriticKind;
  offset: number;
  reason: BrokenReason;
}

type Close =
  | { ok: true; close: number; separator?: number }
  | { ok: false; reason: BrokenReason };

/**
 * Where the mark of `kind` whose text starts at `from` closes: at the
 * first closing that no code span holds, unless another mark opens first.
 */
function findClose(
  src: string,
  from: number,
  max: number,
  kind: CriticKind,
): Close {
  const closing = CLOSINGS[kind];
  let separator: number | undefined;
  let i = from;
  while (i < max) {
    const c = src.charCodeAt(i);
    if (c === closing.charCodeAt(0) && src.startsWith(closing, i)) {
      if (i + closing.length > max) {
        break;
      }
      if (kind === 'substitution' && separator === undefined) {
        return { ok: false, reason: 'separator' };
      }
      return separator === undefined
        ? { ok: true, close: i }
        : { ok: true, close: i, separator };
    }
    if (c === 0x7b && KIND_OF_OPENING.has(src.slice(i, i + 3))) {
      return { ok: false, reason: 'nested' };
    }
    if (
      kind === 'substitution' &&
      separator === undefined &&
      src.startsWith(SEPARATOR, i)
    ) {
      separator = i;
      i += SEPARATOR.length;
      continue;
    }
    if (c === 0x60) {
      const run = /^`+/.exec(src.slice(i, max))?.[0] ?? '`';
      const after = codeSpanEnd(src, i + run.length, max, run.length);
      i = after ?? i + run.length;
      continue;
    }
    i++;
  }
  return { ok: false, reason: 'unclosed' };
}

/**
 * The markdown-it rule: a `critic` token for each mark, a `critic_broken`
 * token for an opening that is not one (its three characters only, so
 * what follows is read as usual).
 */
export function criticRule(state: StateInline, silent: boolean): boolean {
  // As wikilinks: skipped as a whole while markdown-it looks for the end
  // of a link's text, a mark would end that link.
  if (silent) {
    return false;
  }
  const { src, pos, posMax } = state;
  if (src.charCodeAt(pos) !== 0x7b) {
    return false;
  }
  const kind = KIND_OF_OPENING.get(src.slice(pos, pos + 3));
  if (!kind || pos + 3 > posMax) {
    return false;
  }
  const found = findClose(src, pos + 3, posMax, kind);
  if (!found.ok) {
    const token = state.push('critic_broken', '', 0);
    token.content = src.slice(pos, pos + 3);
    const meta: BrokenMeta = { kind, offset: pos, reason: found.reason };
    token.meta = meta;
    state.pos = pos + 3;
    return true;
  }
  const meta: CriticMeta = {
    kind,
    offset: pos,
    end: found.close + 3,
    inner: [pos + 3, found.close],
    accepted: '',
  };
  if (found.separator !== undefined) {
    meta.separator = found.separator;
  }
  meta.accepted = acceptedText(meta, src);
  if (kind === 'highlight' && src.startsWith(OPENINGS.comment, meta.end)) {
    const comment = findClose(src, meta.end + 3, posMax, 'comment');
    if (comment.ok) {
      meta.comment = [meta.end + 3, comment.close];
      meta.end = comment.close + 3;
    }
  }
  const token = state.push('critic', '', 0);
  token.content = src.slice(pos, meta.end);
  token.meta = meta;
  state.pos = meta.end;
  return true;
}

/** Adds the CriticMarkup rule to a markdown-it instance. */
export function criticPlugin(md: Parser): void {
  md.inline.ruler.before('link', 'critic', criticRule);
}

/**
 * What a mark's token adds to the text a reader of the accepted version
 * sees: inserted and highlighted text and a substitution's new side; a
 * deletion and a comment add nothing.
 */
function acceptedText(
  meta: Pick<CriticMeta, 'kind' | 'inner' | 'separator'>,
  src: string,
): string {
  switch (meta.kind) {
    case 'insertion':
    case 'highlight':
      return src.slice(meta.inner[0], meta.inner[1]);
    case 'substitution':
      return src.slice((meta.separator ?? 0) + SEPARATOR.length, meta.inner[1]);
    default:
      return '';
  }
}

const md = new MarkdownIt({ html: true });
footnotePlugin(md);
criticPlugin(md);

/**
 * The marks and broken openings of a text. With `frontMatter` (the
 * default) the text is a whole file and front matter holds none; a Scroll
 * or a body without front matter passes false. Line endings may be `\n`,
 * `\r\n` or `\r`.
 */
export function findMarks(
  text: string,
  { frontMatter = true }: { frontMatter?: boolean } = {},
): CriticScan {
  const scan: CriticScan = { marks: [], broken: [] };
  if (!MARK_HINT.test(text)) {
    return scan;
  }
  const bom = text.startsWith('﻿') ? 1 : 0;
  const source = text.slice(bom);
  const normalized = source.replace(/\r\n?/g, '\n');
  const skip = frontMatter ? splitFrontMatter(normalized).bodyOffsetLines : 0;
  const starts = lineStarts(source);
  const lines = normalized.split('\n');
  const offsetOf = (line: number, column: number) =>
    bom + (starts[line + skip] ?? source.length) + column;
  for (const { token, point } of inlineBlocks(md, lines.slice(skip))) {
    const at = (offset: number): number | undefined => {
      const found = point(offset);
      return found && offsetOf(found.line, found.column);
    };
    for (const child of token.children ?? []) {
      if (child.type === 'critic_broken') {
        const meta = child.meta as BrokenMeta;
        const start = at(meta.offset);
        if (
          start !== undefined &&
          text.startsWith(OPENINGS[meta.kind], start)
        ) {
          scan.broken.push({
            kind: meta.kind,
            start,
            end: start + 3,
            reason: meta.reason,
          });
        }
        continue;
      }
      if (child.type !== 'critic') {
        continue;
      }
      const mark = toMark(child.meta as CriticMeta, at, text);
      if (mark) {
        scan.marks.push(mark);
      }
    }
  }
  return scan;
}

/**
 * A mark's offsets in the source, checked against its characters there;
 * undefined when it could not be told apart in the source.
 */
function toMark(
  meta: CriticMeta,
  at: (offset: number) => number | undefined,
  text: string,
): CriticMark | undefined {
  const { kind } = meta;
  const start = at(meta.offset);
  const innerStart = at(meta.inner[0]);
  const innerEnd = at(meta.inner[1]);
  const textEnd = meta.separator === undefined ? innerEnd : at(meta.separator);
  const end = at(meta.end);
  if (
    start === undefined ||
    innerStart === undefined ||
    innerEnd === undefined ||
    textEnd === undefined ||
    end === undefined ||
    !text.startsWith(OPENINGS[kind], start) ||
    !text.startsWith(CLOSINGS[kind], innerEnd)
  ) {
    return undefined;
  }
  const delimiters: Span[] = [
    { start, end: start + 3 },
    { start: innerEnd, end: innerEnd + 3 },
  ];
  const mark: CriticMark = {
    kind,
    start,
    end,
    text: text.slice(innerStart, textEnd),
    textSpan: { start: innerStart, end: textEnd },
    delimiters,
  };
  if (meta.separator !== undefined) {
    if (!text.startsWith(SEPARATOR, textEnd)) {
      return undefined;
    }
    const from = textEnd + SEPARATOR.length;
    mark.replacement = text.slice(from, innerEnd);
    mark.replacementSpan = { start: from, end: innerEnd };
    delimiters.splice(1, 0, { start: textEnd, end: from });
  }
  if (meta.comment) {
    const from = at(meta.comment[0]);
    const to = at(meta.comment[1]);
    if (
      from === undefined ||
      to === undefined ||
      !text.startsWith(OPENINGS.comment, from - 3) ||
      !text.startsWith(CLOSINGS.comment, to)
    ) {
      return undefined;
    }
    mark.comment = text.slice(from, to);
    mark.commentSpan = { start: from, end: to };
    delimiters.push({ start: from - 3, end: from }, { start: to, end: to + 3 });
  }
  return mark;
}

/** The offset where each line of `text` starts (any line ending). */
function lineStarts(text: string): number[] {
  const starts = [0];
  for (const match of text.matchAll(/\r\n|\r|\n/g)) {
    starts.push(match.index + match[0].length);
  }
  return starts;
}

// ---------------------------------------------------------------------------
// Comments and authors

/** The longest author name a comment can give. */
export const AUTHOR_MAX = 40;

const AUTHOR = new RegExp(`^@([^:\\r\\n]{1,${AUTHOR_MAX}}):[ \\t]*`);

/**
 * A comment's author and note: `@Name: note` names its author (up to 40
 * characters, no line break, no colon); otherwise it has none and all of
 * it is the note. The note is trimmed.
 */
export function parseNote(raw: string): { author?: string; note: string } {
  const match = AUTHOR.exec(raw);
  const author = match?.[1]?.trim();
  if (!match || !author) {
    return { note: raw.trim() };
  }
  return { author, note: raw.slice(match[0].length).trim() };
}

/**
 * A comment's text for a note by `author`, as `parseNote` reads it back:
 * `@Name: note`. An author's colons and line breaks become spaces, and a
 * name is cut at 40 characters.
 */
export function formatNote(note: string, author?: string): string {
  const name = author
    ?.replace(/[:\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, AUTHOR_MAX)
    .trim();
  return name ? `@${name}: ${note}` : note;
}

// ---------------------------------------------------------------------------
// Kinds, counts and excerpts

export function isChange(mark: Pick<CriticMark, 'kind'>): boolean {
  return (
    mark.kind === 'insertion' ||
    mark.kind === 'deletion' ||
    mark.kind === 'substitution'
  );
}

/** How many changes and comments (highlights included) there are. */
export function countMarks(marks: readonly Pick<CriticMark, 'kind'>[]): {
  changes: number;
  comments: number;
} {
  const changes = marks.filter(isChange).length;
  return { changes, comments: marks.length - changes };
}

/**
 * Text shortened for a list: runs of whitespace as one space, at most
 * `max` characters, with `…` where it was cut (at the end of a word
 * when one ends in the second half).
 */
export function excerpt(text: string, max = 40): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) {
    return flat;
  }
  const cut = flat.slice(0, max - 1);
  // At a word's end when one ends in the second half.
  const space = cut.lastIndexOf(' ');
  const end = flat[max - 1] !== ' ' && space > max / 2 ? space : cut.length;
  return `${cut.slice(0, end).trimEnd()}…`;
}

/** A place in a text: 0-based line and column. */
export interface TextPoint {
  line: number;
  character: number;
}

/** What a list of open changes and comments shows of a mark. */
export interface MarkSummary {
  kind: CriticKind;
  /**
   * Where the mark starts and ends, counted in the text without its byte
   * order mark, as an editor counts.
   */
  start: TextPoint;
  end: TextPoint;
  /**
   * A short excerpt of what the mark holds: the inserted or deleted text,
   * `old → new`, the highlighted text; empty for a comment at a point.
   */
  excerpt: string;
  /** The comment's note (author taken off), for comments and highlights. */
  note?: string;
  author?: string;
}

/** The marks of a whole file's text (front matter skipped), summed up. */
export function markSummaries(text: string): MarkSummary[] {
  const { marks } = findMarks(text);
  if (marks.length === 0) {
    return [];
  }
  const bom = text.startsWith('\uFEFF') ? 1 : 0;
  const starts = lineStarts(text.slice(bom));
  const point = (offset: number): TextPoint => {
    const at = offset - bom;
    let line = 0;
    while (line + 1 < starts.length && (starts[line + 1] as number) <= at) {
      line++;
    }
    return { line, character: at - (starts[line] as number) };
  };
  return marks.map((mark) => {
    const summary: MarkSummary = {
      kind: mark.kind,
      start: point(mark.start),
      end: point(mark.end),
      excerpt:
        mark.kind === 'comment'
          ? ''
          : mark.kind === 'substitution'
            ? `${excerpt(mark.text, 20)} → ${excerpt(mark.replacement ?? '', 20)}`
            : excerpt(mark.text),
    };
    const raw = mark.kind === 'comment' ? mark.text : mark.comment;
    if (raw !== undefined) {
      const { author, note } = parseNote(raw);
      summary.note = note;
      if (author !== undefined) {
        summary.author = author;
      }
    }
    return summary;
  });
}

/** The mark that holds `offset`, its first and last character included. */
export function markAt(
  marks: readonly CriticMark[],
  offset: number,
): CriticMark | undefined {
  return marks.find((mark) => offset >= mark.start && offset <= mark.end);
}

/**
 * The marks a range touches; an empty range touches the mark it is in.
 */
export function marksIn(
  marks: readonly CriticMark[],
  start: number,
  end: number,
): CriticMark[] {
  if (start === end) {
    const mark = markAt(marks, start);
    return mark ? [mark] : [];
  }
  return marks.filter((mark) => mark.start < end && start < mark.end);
}

// ---------------------------------------------------------------------------
// Accepting, rejecting and resolving

/** What can be done with a mark. */
export type ReviewAction = 'accept' | 'reject' | 'resolve';

/**
 * The text that takes a mark's place for `action`, or undefined when the
 * action does not apply: accept and reject apply to changes, resolve to
 * comments and highlights (which keep their highlighted text).
 */
export function actionResult(
  mark: CriticMark,
  action: ReviewAction,
): string | undefined {
  switch (mark.kind) {
    case 'insertion':
      return action === 'resolve'
        ? undefined
        : action === 'accept'
          ? mark.text
          : '';
    case 'deletion':
      return action === 'resolve'
        ? undefined
        : action === 'accept'
          ? ''
          : mark.text;
    case 'substitution':
      return action === 'resolve'
        ? undefined
        : action === 'accept'
          ? (mark.replacement ?? '')
          : mark.text;
    case 'highlight':
      return action === 'resolve' ? mark.text : undefined;
    case 'comment':
      return action === 'resolve' ? '' : undefined;
  }
}

/**
 * What an export that accepts or rejects all changes writes for a mark:
 * changes as `mode` says, comments resolved (their highlighted text
 * kept).
 */
export function exportResult(
  mark: CriticMark,
  mode: 'accept' | 'reject',
): string {
  return actionResult(mark, isChange(mark) ? mode : 'resolve') ?? '';
}

/**
 * The author a Word export writes when it finds none: Word needs one on
 * every tracked change and comment, and pandoc drops a comment without
 * one when it reads the document back. Read back, it means no author.
 */
export const UNKNOWN_AUTHOR = 'Unknown';

/** Who made the changes of a Word export, and when. */
export interface WordReview {
  /** For changes, and for comments that name no author of their own. */
  author?: string;
  /** UTC ISO time, such as `2026-12-08T21:30:00Z`; empty leaves it out. */
  date: string;
}

/**
 * What a Word export writes for a mark: the pandoc spans its docx writer
 * makes tracked changes and comments of. An insertion is
 * `[text]{.insertion author="…" date="…"}`, a deletion the same with
 * `.deletion`, a substitution a deletion then an insertion. A comment is
 * `[note]{.comment-start id="n" …}` before the highlighted text and
 * `[]{.comment-end id="n"}` after it (the highlighted text itself in a
 * `[…]{}` span, escaped), both at one place for a comment
 * without a highlight; `ids.next` numbers them, unique in the export. A
 * comment's own `@Name` is its author; without any, `UNKNOWN_AUTHOR`
 * is. A highlight without a comment
 * keeps only its text. Text in a span has its unpaired brackets escaped,
 * so the span ends where it should.
 */
export function wordResult(
  mark: CriticMark,
  review: WordReview,
  ids: { next: number },
): string {
  const change = (kind: 'insertion' | 'deletion', text: string): string =>
    changeSpan(kind, text, review);
  switch (mark.kind) {
    case 'insertion':
    case 'deletion':
      return change(mark.kind, mark.text);
    case 'substitution':
      return (
        change('deletion', mark.text) +
        change('insertion', mark.replacement ?? '')
      );
    case 'highlight':
    case 'comment': {
      const raw = mark.kind === 'comment' ? mark.text : mark.comment;
      const text = mark.kind === 'highlight' ? mark.text : '';
      if (raw === undefined) {
        return text;
      }
      const { author, note } = parseNote(raw);
      const id = String(ids.next++);
      const start = spanAttributes(
        `.comment-start id=${quoted(id)}`,
        author ?? (review.author || UNKNOWN_AUTHOR),
        review.date,
      );
      // The highlighted text in a span of its own, so its brackets and a
      // final backslash can't run into the comment's end.
      const range = text === '' ? '' : `[${spanText(text)}]{}`;
      return `[${spanText(note)}]{${start}}${range}[]{.comment-end id=${quoted(id)}}`;
    }
  }
}

/** A tracked change as a Word export writes it; '' for no text. */
function changeSpan(
  kind: 'insertion' | 'deletion',
  text: string,
  review: WordReview,
): string {
  return text === ''
    ? ''
    : `[${spanText(text)}]{${spanAttributes(`.${kind}`, review.author || UNKNOWN_AUTHOR, review.date)}}`;
}

/**
 * `text` with every mark as `wordResult` writes it, comments numbered in
 * the order they come in the text, from `ids.next` on.
 */
export function wordMarks(
  text: string,
  marks: readonly CriticMark[],
  review: WordReview,
  ids: { next: number },
): string {
  const results = new Map(
    marks.map((mark) => [mark, wordResult(mark, review, ids)]),
  );
  return applyMarks(text, marks, (mark) => results.get(mark));
}

/**
 * A mark a Word export wrote as a tracked change or a comment, found
 * again in what `wordMarks` wrote: offsets in that text.
 */
export interface WordSpan {
  kind: 'insertion' | 'deletion' | 'comment';
  /**
   * The text the change or comment covers: inside a change's brackets,
   * the highlighted text of a comment (empty for one at a point).
   */
  start: number;
  end: number;
  /** The mark's text as written in the scribble. */
  text: string;
  /** A comment's note, its author taken off. */
  note?: string;
  /** A comment's author, as the export wrote it. */
  author?: string;
}

/**
 * `wordMarks`, and where each tracked change and comment went in the
 * text it returns. A substitution gives a deletion and an insertion.
 */
export function wordMarkSpans(
  text: string,
  marks: readonly CriticMark[],
  review: WordReview,
  ids: { next: number },
): { text: string; spans: WordSpan[] } {
  const ordered = [...marks].sort((a, b) => a.start - b.start);
  const results = new Map(
    ordered.map((mark) => [mark, wordResult(mark, review, ids)]),
  );
  const written = applyMarks(text, ordered, (mark) => results.get(mark));
  const spans: WordSpan[] = [];
  let cursor = 0;
  /** Finds `piece` from the cursor on; its offset, or -1. */
  const find = (piece: string): number => {
    const at = written.indexOf(piece, cursor);
    if (at >= 0) {
      cursor = at + piece.length;
    }
    return at;
  };
  for (const mark of ordered) {
    const result = results.get(mark) ?? '';
    if (result === '') {
      continue;
    }
    const at = find(result);
    if (at < 0) {
      continue;
    }
    /** Records the change written from `from`; returns where it ends. */
    const change = (
      kind: 'insertion' | 'deletion',
      raw: string,
      from: number,
    ): number => {
      if (raw === '') {
        return from;
      }
      const inner = spanText(raw);
      spans.push({
        kind,
        start: from + 1,
        end: from + 1 + inner.length,
        text: raw,
      });
      return from + changeSpan(kind, raw, review).length;
    };
    switch (mark.kind) {
      case 'insertion':
      case 'deletion':
        change(mark.kind, mark.text, at);
        break;
      case 'substitution':
        change(
          'insertion',
          mark.replacement ?? '',
          change('deletion', mark.text, at),
        );
        break;
      case 'highlight':
      case 'comment': {
        const raw = mark.kind === 'comment' ? mark.text : mark.comment;
        if (raw === undefined) {
          break;
        }
        const { author, note } = parseNote(raw);
        const highlighted = mark.kind === 'highlight' ? mark.text : '';
        const range = highlighted === '' ? '' : `[${spanText(highlighted)}]{}`;
        const close = result.length - result.lastIndexOf('[]{.comment-end');
        const from = at + result.length - close - range.length;
        spans.push({
          kind: 'comment',
          start: highlighted === '' ? from : from + 1,
          end:
            highlighted === '' ? from : from + 1 + spanText(highlighted).length,
          text: highlighted,
          note,
          author: author ?? (review.author || UNKNOWN_AUTHOR),
        });
        break;
      }
    }
  }
  return { text: written, spans };
}

function spanAttributes(head: string, author: string, date: string): string {
  return [head, `author=${quoted(author)}`, date ? `date=${quoted(date)}` : '']
    .filter((part) => part !== '')
    .join(' ');
}

/** A pandoc attribute value: in double quotes, `"` and `\` escaped. */
function quoted(value: string): string {
  return `"${value.replace(/[\\"]/g, (char) => `\\${char}`)}"`;
}

/**
 * Markdown to put between a span's brackets. Whitespace at either end
 * becomes `&#32;`: some pandoc versions (3.7) trim spaces at the edges of
 * bracketed text, which would join `[very ]{.insertion}dark` into
 * "verydark" in Word, but a character reference is text they keep. An
 * escaped space (`\ `, a non-breaking space) stays as it is. Brackets
 * without a partner are escaped (brackets in code spans and escaped ones
 * left alone), and a backslash at the end doubled, so the closing bracket
 * stays one.
 */
export function spanText(text: string): string {
  const lead = /^[ \t\r\n]+/.exec(text)?.[0] ?? '';
  let core = text.slice(lead.length);
  let trail = /[ \t\r\n]+$/.exec(core)?.[0] ?? '';
  core = core.slice(0, core.length - trail.length);
  if (trail !== '' && (/\\+$/.exec(core)?.[0].length ?? 0) % 2 === 1) {
    core += trail.slice(0, 1);
    trail = trail.slice(1);
  }
  const edge = (space: string): string => (space === '' ? '' : '&#32;');
  return edge(lead) + bracketSafe(core) + edge(trail);
}

/** `text` with unpaired brackets escaped and a final backslash doubled. */
function bracketSafe(text: string): string {
  const unpaired = new Set<number>();
  const open: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '\\') {
      i++;
      continue;
    }
    if (char === '`') {
      // A code span ends at the next run of exactly as many backticks; a
      // run without one is plain backticks.
      const run = /^`+/.exec(text.slice(i))?.[0].length ?? 1;
      const end = codeSpanEnd(text, i + run, text.length, run);
      i = (end ?? i + run) - 1;
      continue;
    }
    if (char === '[') {
      open.push(i);
    } else if (char === ']') {
      if (open.length > 0) {
        open.pop();
      } else {
        unpaired.add(i);
      }
    }
  }
  for (const i of open) {
    unpaired.add(i);
  }
  let result = '';
  for (let i = 0; i < text.length; i++) {
    result += (unpaired.has(i) ? '\\' : '') + text[i];
  }
  const trailing = /\\+$/.exec(result)?.[0].length ?? 0;
  return trailing % 2 === 1 ? `${result}\\` : result;
}

/** What takes a mark's place; undefined leaves the mark as it is. */
export type MarkChoice = (mark: CriticMark) => string | undefined;

/** A space, a tab, or a non-breaking space (narrow too). */
const SPACE = /[ \t\u00a0\u202f]/;
const LINE_BREAK = /[\r\n]/;
const CLOSING_PUNCTUATION = /[.,;:!?)\]}»”’…]/;
const OPENING_PUNCTUATION = /[([{«“‘]/;
/**
 * Block markers alone: quote markers, list markers (a task box too) and a
 * heading's `#`s, the start of a line whose text a mark took away.
 */
const BARE_MARKERS =
  /^[ \t]*(?:>[ \t]*|(?:[-*+]|\d{1,9}[.)]|\[[ xX]\])(?:[ \t]+|$))*(#{1,6}(?:[ \t]+|$))?$/;

/**
 * `text` with each mark replaced by what `choose` gives for it. Where a
 * mark goes without a trace, the space around it is tidied: never two
 * spaces between words, a space before punctuation or at the end of a
 * line, or one at the start of a line, that the text around the mark did
 * not have; and a line left empty by it, or with nothing but its block
 * markers (`- `, `> `, `# `) before where the mark was, is removed, line
 * break and all (a line that was empty stays: paragraphs never join).
 * Marks must not overlap, as `findMarks` gives them.
 */
export function applyMarks(
  text: string,
  marks: readonly CriticMark[],
  choose: MarkChoice,
): string {
  let result = text;
  for (const mark of [...marks].sort((a, b) => b.start - a.start)) {
    const replacement = choose(mark);
    if (replacement === undefined) {
      continue;
    }
    result = result.slice(0, mark.start) + replacement + result.slice(mark.end);
    if (replacement === '') {
      result = tidy(result, mark.start);
    }
  }
  return result;
}

/** Tidies the space around `at`, where a mark was removed. */
function tidy(text: string, at: number): string {
  let lineStart = at;
  while (lineStart > 0 && !LINE_BREAK.test(text[lineStart - 1] ?? '')) {
    lineStart--;
  }
  let lineEnd = at;
  while (lineEnd < text.length && !LINE_BREAK.test(text[lineEnd] ?? '')) {
    lineEnd++;
  }
  if (
    text.slice(lineStart, lineEnd).trim() === '' ||
    emptiedBlock(text.slice(lineStart, at), text.slice(at, lineEnd))
  ) {
    // The line held nothing but the mark, after its block markers: it
    // goes, with one line break.
    if (lineEnd < text.length) {
      const breakLength = text.startsWith('\r\n', lineEnd) ? 2 : 1;
      return text.slice(0, lineStart) + text.slice(lineEnd + breakLength);
    }
    if (lineStart > 0) {
      const breakLength =
        lineStart >= 2 && text.startsWith('\r\n', lineStart - 2) ? 2 : 1;
      return text.slice(0, lineStart - breakLength) + text.slice(lineEnd);
    }
    return text.slice(0, lineStart) + text.slice(lineEnd);
  }
  const before = text[at - 1] ?? '';
  const after = text[at] ?? '';
  const atLineStart = at === lineStart;
  const atLineEnd = at === lineEnd;
  // A straight quote opens after a space or the line start, and closes
  // before one or the line end.
  const opensQuote =
    before === '"' &&
    (at - 1 === lineStart ||
      SPACE.test(text[at - 2] ?? '') ||
      OPENING_PUNCTUATION.test(text[at - 2] ?? ''));
  const closesQuote =
    after === '"' &&
    (at + 1 === lineEnd ||
      SPACE.test(text[at + 1] ?? '') ||
      CLOSING_PUNCTUATION.test(text[at + 1] ?? ''));
  if (SPACE.test(before) && SPACE.test(after)) {
    // Of two spaces the non-breaking one stays: it was put there on purpose.
    return /[ \t]/.test(before) && !/[ \t]/.test(after)
      ? text.slice(0, at - 1) + text.slice(at)
      : text.slice(0, at) + text.slice(at + 1);
  }
  if (
    SPACE.test(before) &&
    (atLineEnd || closesQuote || CLOSING_PUNCTUATION.test(after))
  ) {
    return text.slice(0, at - 1) + text.slice(at);
  }
  if (
    SPACE.test(after) &&
    (atLineStart || opensQuote || OPENING_PUNCTUATION.test(before))
  ) {
    return text.slice(0, at) + text.slice(at + 1);
  }
  return text;
}

/**
 * Whether a line is no more than block markers now that a mark went from
 * between `before` and `after`: `- {--salt--}` must not leave a bare `-`,
 * which under a line of text makes it a heading. A heading may keep its
 * closing `#`s.
 */
function emptiedBlock(before: string, after: string): boolean {
  const markers = BARE_MARKERS.exec(before);
  if (!markers || before.trim() === '') {
    return false;
  }
  return markers[1] === undefined
    ? after.trim() === ''
    : /^[ \t]*(?:#+[ \t]*)?$/.test(after);
}

/**
 * The changes `applyMarks` makes, as replacements of the text given:
 * one for each group of marks on neighbouring lines, as small as it can
 * be, so an editor keeps its cursors and undo history elsewhere. They do
 * not overlap, in order.
 */
export function markChanges(
  text: string,
  marks: readonly CriticMark[],
  choose: MarkChoice,
): TextChange[] {
  const chosen = [...marks]
    .filter((mark) => choose(mark) !== undefined)
    .sort((a, b) => a.start - b.start);
  if (chosen.length === 0) {
    return [];
  }
  const starts = lineStarts(text);
  const lineOf = (offset: number): number => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if ((starts[middle] as number) <= offset) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    return low;
  };
  // Groups that leave a whole line untouched between them: what tidying
  // one group does never reaches into another.
  const groups: { marks: CriticMark[]; first: number; last: number }[] = [];
  for (const mark of chosen) {
    const first = lineOf(mark.start);
    const last = lineOf(mark.end);
    const group = groups.at(-1);
    if (group && first <= group.last + 2) {
      group.marks.push(mark);
      group.last = Math.max(group.last, last);
    } else {
      groups.push({ marks: [mark], first, last });
    }
  }
  const changes: TextChange[] = [];
  for (const group of groups) {
    const from = starts[Math.max(0, group.first - 1)] ?? 0;
    const to = starts[group.last + 2] ?? text.length;
    const region = text.slice(from, to);
    const local = group.marks.map((mark) => shift(mark, -from));
    const change = minimalChange(region, applyMarks(region, local, choose));
    if (change) {
      changes.push({
        start: change.start + from,
        end: change.end + from,
        insert: change.insert,
      });
    }
  }
  return changes;
}

/** A mark with every offset moved by `by`. */
function shift(mark: CriticMark, by: number): CriticMark {
  const span = (s: Span): Span => ({ start: s.start + by, end: s.end + by });
  const moved: CriticMark = {
    ...mark,
    start: mark.start + by,
    end: mark.end + by,
    textSpan: span(mark.textSpan),
    delimiters: mark.delimiters.map(span),
  };
  if (mark.replacementSpan) {
    moved.replacementSpan = span(mark.replacementSpan);
  }
  if (mark.commentSpan) {
    moved.commentSpan = span(mark.commentSpan);
  }
  return moved;
}

// ---------------------------------------------------------------------------
// Writing marks

/** A mark to write, by a command. */
export type NewMark =
  /** A comment at a point (an empty range) or on the range's text. */
  | { kind: 'comment'; note: string }
  /** An insertion at a point. */
  | { kind: 'insertion'; text: string }
  /** The range's text, marked for deletion. */
  | { kind: 'deletion' }
  /** The range's text, to be replaced by `text`. */
  | { kind: 'substitution'; text: string };

/** Tokens whose text a mark must not change: code and HTML. */
const KEPT_AS_WRITTEN = new Set([
  'code_inline',
  'html_inline',
  'code_block',
  'fence',
  'html_block',
]);

/**
 * The block structure of a text and its code and HTML as written, to
 * tell that a new mark changed nothing but itself: put in the marker of a
 * Scroll, an HTML attribute or before a heading's `#`, a mark would be
 * one, but the text around it would read differently.
 */
function structure(text: string, { frontMatter = true } = {}): string {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const skip = frontMatter ? splitFrontMatter(normalized).bodyOffsetLines : 0;
  const body = normalized.split('\n').slice(skip).join('\n');
  const parts: string[] = [];
  for (const token of md.parse(body, {})) {
    if (token.type !== 'inline') {
      parts.push(
        KEPT_AS_WRITTEN.has(token.type)
          ? `${token.type}:${token.content}`
          : token.type,
      );
    }
    for (const child of token.children ?? []) {
      if (KEPT_AS_WRITTEN.has(child.type)) {
        parts.push(`${child.type}:${child.content}`);
      }
    }
  }
  return parts.join('\n');
}

/**
 * Why `text` cannot go inside a mark of `kind` as typed: it holds a mark's
 * characters, which would end the mark early or nest one; undefined when
 * it can.
 */
export function markTextProblem(
  text: string,
  kind: CriticKind,
): string | undefined {
  const found = [
    ...Object.values(OPENINGS),
    CLOSINGS[kind],
    ...(kind === 'substitution' ? [SEPARATOR] : []),
  ].find((characters) => text.includes(characters));
  return found === undefined
    ? undefined
    : `The text can't hold ${found}: CriticMarkup would read it as part of a mark.`;
}

/**
 * The block markers at the start of a line: indentation, quote markers,
 * a list marker (with a task box) and a heading's `#`s.
 */
const BLOCK_PREFIX =
  /^[ \t]*(?:>[ \t]?|(?:[-*+]|\d{1,9}[.)])(?:[ \t]+\[[ xX]\])?(?:[ \t]+|$))*(?:#{1,6}(?:[ \t]+|$))?/;

/** How long the block markers are at the start of the line from `lineStart`. */
function blockPrefixLength(text: string, lineStart: number): number {
  let lineEnd = text.indexOf('\n', lineStart);
  if (lineEnd < 0) {
    lineEnd = text.length;
  }
  return BLOCK_PREFIX.exec(text.slice(lineStart, lineEnd))?.[0].length ?? 0;
}

/**
 * True when `at` in `text` is where a line's text starts: at the start of
 * the line or right after its block markers (`> `, `- `, `1. `), so that
 * text put there starts a line once a mark around it is accepted.
 */
export function atLineStart(text: string, at: number): boolean {
  const lineStart = at === 0 ? 0 : text.lastIndexOf('\n', at - 1) + 1;
  return at - lineStart <= blockPrefixLength(text, lineStart);
}

/** Characters that act as markdown wherever they are. */
const INLINE_MARKUP = new Set(['\\', '`', '*', '[', ']', '<', '$', '^', '~']);

const isWordChar = (char: string | undefined): boolean =>
  char !== undefined && /[\p{L}\p{N}]/u.test(char);

/**
 * Text an editor typed in Word, escaped where markdown would act on it once
 * the mark that holds it is accepted: `*very*` stays two asterisks, not
 * italics. Escaped everywhere: backslash, backtick, `* [ ] < $ ^ ~`; `_` at the edge of a
 * word (inside one it is a letter); `@` at the start of a word (a
 * citation); `&` that starts an entity. At the start of a line
 * (`lineStart`), also what would make the line a heading, a list item, a
 * quote, a table row, a definition, a fence or a rule: `#`, `-` and `+`
 * before a space, `1.` and `1)` before a space, `>`, `|`, `:`, and a line
 * of only `-` or `=`. Pandoc and markdown-it differ at the edges, so this
 * covers what a writer's prose is likely to hold, not every extension.
 */
export function escapeTyped(text: string, lineStart: boolean): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const char = text[i] as string;
    const before = text[i - 1];
    const after = text[i + 1];
    let escape = INLINE_MARKUP.has(char);
    if (char === '_') {
      escape = !(isWordChar(before) && isWordChar(after));
    } else if (char === '@') {
      escape =
        !isWordChar(before) &&
        (isWordChar(after) || after === '{' || after === '[');
    } else if (char === '&') {
      escape = /^&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);/i.test(text.slice(i));
    }
    out += escape ? `\\${char}` : char;
  }
  if (!lineStart) {
    return out;
  }
  const number = /^(\d{1,9})([.)])(?=[ \t]|$)/.exec(out);
  if (number) {
    return `${number[1]}\\${number[2]}${out.slice(number[0].length)}`;
  }
  return /^(?:[#>|:]|[-+](?=[ \t]|$)|-{3,}[ \t]*$|=+[ \t]*$)/.test(out)
    ? `\\${out}`
    : out;
}

/**
 * The part of a selection that a suggested deletion can hold: without the
 * block markers (`- `, `> `, `# `) it starts in, which must stay for the
 * line to stay a list item, quote or heading, and without a line break and
 * the next line's markers it ends on (a whole line selected). Undefined
 * when nothing is left.
 */
export function deletionRange(text: string, range: Span): Span | undefined {
  let { start, end } = range;
  const startLine = text.lastIndexOf('\n', start - 1) + 1;
  start = Math.max(start, startLine + blockPrefixLength(text, startLine));
  const lastBreak = text.lastIndexOf('\n', end - 1);
  if (lastBreak >= start) {
    const endLine = lastBreak + 1;
    if (end <= endLine + blockPrefixLength(text, endLine)) {
      end = text[lastBreak - 1] === '\r' ? lastBreak - 1 : lastBreak;
    }
  }
  return start < end ? { start, end } : undefined;
}

/**
 * The change that writes `mark` over `range` of `text`, checked by
 * reading the text again: the new mark must be one, where it was put,
 * and every other mark must stay as it was. Otherwise a reason why not.
 */
export function newMarkChange(
  text: string,
  range: Span,
  mark: NewMark,
  options: { frontMatter?: boolean } = {},
): { ok: true; change: TextChange } | { ok: false; reason: string } {
  const selected = text.slice(range.start, range.end);
  let insert: string;
  let kind: CriticKind;
  switch (mark.kind) {
    case 'comment':
      kind = range.start === range.end ? 'comment' : 'highlight';
      insert =
        kind === 'comment'
          ? `{>>${mark.note}<<}`
          : `{==${selected}==}{>>${mark.note}<<}`;
      break;
    case 'insertion':
      kind = 'insertion';
      insert = `${selected}{++${mark.text}++}`;
      break;
    case 'deletion':
      kind = 'deletion';
      insert = `{--${selected}--}`;
      break;
    case 'substitution':
      kind = 'substitution';
      insert = `{~~${selected}~>${mark.text}~~}`;
      break;
  }
  const before = findMarks(text, options);
  if (
    before.marks.some(
      (other) => other.start < range.end && range.start < other.end,
    ) ||
    before.broken.some(
      (other) => other.start < range.end && range.start < other.end,
    )
  ) {
    return {
      ok: false,
      reason:
        'The selection is in or across a CriticMarkup mark, and marks cannot hold one another.',
    };
  }
  const start = mark.kind === 'insertion' ? range.end : range.start;
  const written =
    mark.kind === 'insertion' ? insert.slice(selected.length) : insert;
  const after = text.slice(0, range.start) + insert + text.slice(range.end);
  const found = findMarks(after, options);
  const made = found.marks.find((other) => other.start === start);
  if (
    !made ||
    made.kind !== kind ||
    made.end !== start + written.length ||
    found.marks.length !== before.marks.length + 1 ||
    found.broken.length !== before.broken.length ||
    structure(after, options) !==
      structure(
        // Code or HTML in the selection goes into the mark: compared with
        // the text without it.
        range.start === range.end
          ? text
          : `${text.slice(0, range.start)}x${text.slice(range.end)}`,
        options,
      )
  ) {
    return {
      ok: false,
      reason:
        'A mark cannot go there: marks go in running text, not in code, HTML or front matter, and stay within one paragraph, heading, list item or table cell.',
    };
  }
  return {
    ok: true,
    change: { start: range.start, end: range.end, insert },
  };
}
