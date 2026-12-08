/**
 * Wikilinks: `[[Title]]` and `[[Title|shown text]]`, links to another
 * scribble of the project by its title. See docs/links.md.
 *
 * A link is `[[` … `]]` on one line with a target that is not empty. Code
 * spans, fenced and indented code, HTML and front matter hold none, and
 * neither does an image's alt text. `![[…]]` (an Obsidian embed) and an
 * escaped `\[[` are not links. Links are found through markdown-it, as
 * headings and link destinations are elsewhere, with an inline rule of
 * their own, so they bind before markdown links do, except where
 * CommonMark reads a markdown link: `[[A]](a.md)` is a link with the text
 * `[A]`, and `[see [[A]]](a.md)` holds a wikilink in its text.
 */
import MarkdownIt, { type StateInline, type Token } from 'markdown-it';
import { splitFrontMatter } from './frontmatter';

/** One wikilink as written. Lines and columns are 0-based. */
export interface Wikilink {
  /** The line, counted in the whole text given (front matter included). */
  line: number;
  /** The column of `[[`. */
  start: number;
  /** The column after `]]`. */
  end: number;
  /** The target as typed, between `[[` and `|` or `]]`. */
  target: string;
  /** Columns of the target in the line, for rewriting it. */
  targetStart: number;
  targetEnd: number;
  /** The text after `|`, as typed; undefined without one. */
  shown?: string;
  /** True inside the text of a markdown link: `[see [[A]]](a.md)`. */
  inLink?: boolean;
}

/** A replacement of `[start, end)` on one line. */
export interface LineEdit {
  line: number;
  start: number;
  end: number;
  text: string;
}

const md = new MarkdownIt({ html: true });
md.inline.ruler.before('link', 'wikilink', wikilinkRule);

interface WikilinkMeta extends Record<string, unknown> {
  /** Offset of `[[` in the inline content. */
  offset: number;
  /** Everything between `[[` and `]]`. */
  inner: string;
  embed: boolean;
}

/**
 * The markdown-it rule: `[[`, then anything but a line break or another
 * `[[` up to the first `]]`. A code span that starts inside wins over a
 * `]]` within it, as it does over the brackets of a markdown link.
 */
function wikilinkRule(state: StateInline, silent: boolean): boolean {
  const { src, pos, posMax } = state;
  // Silent is how markdown-it skips a token while it looks for the end of
  // a link's text. Skipped as a whole, a wikilink would end that link;
  // CommonMark reads `[see [[A]]](a.md)` as a link with a `[[A]]` in it.
  if (silent) {
    return false;
  }
  if (src.charCodeAt(pos) !== 0x5b || src.charCodeAt(pos + 1) !== 0x5b) {
    return false;
  }
  let i = pos + 2;
  let close = -1;
  while (i < posMax) {
    const c = src.charCodeAt(i);
    if (c === 0x0a) {
      return false;
    }
    if (c === 0x5b && src.charCodeAt(i + 1) === 0x5b) {
      return false;
    }
    if (c === 0x5d && src.charCodeAt(i + 1) === 0x5d) {
      close = i;
      break;
    }
    if (c === 0x60) {
      const run = /^`+/.exec(src.slice(i, posMax))?.[0] ?? '`';
      const after = codeSpanEnd(src, i + run.length, posMax, run.length);
      if (after !== undefined) {
        if (src.slice(i, after).includes('\n')) {
          return false;
        }
        i = after;
        continue;
      }
      i += run.length;
      continue;
    }
    i++;
  }
  if (close < 0) {
    return false;
  }
  // `[[A]](a.md)` is a markdown link with the text `[A]`, as CommonMark
  // reads it.
  if (src.charCodeAt(close + 2) === 0x28 && markdownLinkAt(state)) {
    return false;
  }
  const inner = src.slice(pos + 2, close);
  const token = state.push('wikilink', '', 0);
  token.content = inner;
  const embed =
    pos > 0 &&
    src.charCodeAt(pos - 1) === 0x21 &&
    src.charCodeAt(pos - 2) !== 0x5c;
  const meta: WikilinkMeta = {
    offset: pos,
    inner,
    embed,
  };
  token.meta = meta;
  state.pos = close + 2;
  return true;
}

/** Whether markdown-it's own link rule reads a link at `state.pos`. */
function markdownLinkAt(state: StateInline): boolean {
  const rule = state.md.inline.ruler.__rules__.find(
    ({ name }) => name === 'link',
  );
  const { pos } = state;
  const found = rule?.fn(state, true) ?? false;
  state.pos = pos;
  return found;
}

/** Where a code span opened by `length` backticks ends, if it does. */
function codeSpanEnd(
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

/** Target and shown text of a link's inner text; undefined when empty. */
function splitInner(
  inner: string,
): { target: string; targetLength: number; shown?: string } | undefined {
  const bar = inner.indexOf('|');
  let target = bar < 0 ? inner : inner.slice(0, bar);
  let targetLength = target.length;
  // In a table a `|` must be escaped (`[[A\|shown]]`): the backslash
  // belongs to the table, not to the title.
  if (bar > 0 && target.endsWith('\\')) {
    target = target.slice(0, -1);
    targetLength--;
  }
  if (target.trim() === '') {
    return undefined;
  }
  return bar < 0
    ? { target, targetLength }
    : { target, targetLength, shown: inner.slice(bar + 1) };
}

/**
 * The wikilinks of a whole file's text, in order: front matter (and a
 * byte order mark) are skipped, lines count from the top of the file.
 * Line endings may be `\n`, `\r\n` or `\r`.
 */
export function findWikilinks(text: string): Wikilink[] {
  if (!text.includes('[[')) {
    return [];
  }
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const offset = splitFrontMatter(normalized).bodyOffsetLines;
  const lines = normalized.split('\n');
  return scan(lines.slice(offset), offset);
}

/**
 * The wikilinks of a markdown body without front matter (a compiled
 * scribble, a Scroll), in order; lines count from its first line.
 */
export function bodyWikilinks(body: string): Wikilink[] {
  if (!body.includes('[[')) {
    return [];
  }
  return scan(body.replace(/\r\n?/g, '\n').split('\n'), 0);
}

/**
 * Whether a link typed on `line` (0-based, counted in the whole text)
 * could be one: not in front matter (with `frontMatter`), and not in a
 * code block, fence or HTML block. Code spans are not looked at.
 */
export function canHoldLink(
  text: string,
  line: number,
  { frontMatter = true }: { frontMatter?: boolean } = {},
): boolean {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const offset = frontMatter ? splitFrontMatter(normalized).bodyOffsetLines : 0;
  if (line < offset) {
    return false;
  }
  const body = normalized.split('\n').slice(offset).join('\n');
  const at = line - offset;
  return !md
    .parse(body, {})
    .some(
      (token) =>
        (token.type === 'fence' ||
          token.type === 'code_block' ||
          token.type === 'html_block') &&
        token.map !== null &&
        at >= token.map[0] &&
        at < token.map[1],
    );
}

function scan(lines: readonly string[], offset: number): Wikilink[] {
  const tokens = md.parse(lines.join('\n'), {});
  const links: Wikilink[] = [];
  /** Per line: where the next table cell's search starts. */
  const cursors = new Map<number, number>();
  let blockLine = 0;
  let opener: Token | undefined;
  for (const token of tokens) {
    if (token.map && token.type !== 'inline') {
      blockLine = token.map[0];
    }
    if (token.nesting === 1) {
      opener = token;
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
    let linkDepth = 0;
    for (const child of token.children) {
      if (child.type === 'link_open') {
        linkDepth++;
      } else if (child.type === 'link_close') {
        linkDepth--;
      }
      if (child.type !== 'wikilink') {
        continue;
      }
      const meta = child.meta as unknown as WikilinkMeta;
      if (meta.embed) {
        continue;
      }
      const parts = splitInner(meta.inner);
      if (!parts) {
        continue;
      }
      let k = lineStarts.length - 1;
      while (k > 0 && (lineStarts[k] as number) > meta.offset) {
        k--;
      }
      const lineStart = starts[k] ?? -1;
      if (lineStart < 0) {
        continue;
      }
      const line = base + k;
      const content = contentLines[k] ?? '';
      const column = meta.offset - (lineStarts[k] as number);
      /** A column of the content line in the source line. */
      const at = (col: number): number =>
        lineStart +
        col +
        (kind === 'cell' ? content.slice(0, col).split('|').length - 1 : 0);
      const raw = `[[${meta.inner}]]`;
      const written = kind === 'cell' ? escapePipes(raw) : raw;
      const start = at(column);
      const end = at(column + raw.length);
      if ((lines[line] ?? '').slice(start, end) !== written) {
        continue; // Could not be told apart in the source: left alone.
      }
      const link: Wikilink = {
        line: line + offset,
        start,
        end,
        target: parts.target,
        targetStart: start + 2,
        targetEnd: at(column + 2 + parts.targetLength),
      };
      if (parts.shown !== undefined) {
        link.shown = parts.shown;
      }
      if (linkDepth > 0) {
        link.inLink = true;
      }
      links.push(link);
    }
  }
  return links;
}

function escapePipes(text: string): string {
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

// ---------------------------------------------------------------------------
// Titles

/** Curly single quotes and the modifier letter apostrophe. */
const SINGLE_QUOTES = /[\u2018\u2019\u201A\u201B\u02BC]/g;
/** Curly double quotes. */
const DOUBLE_QUOTES = /[\u201C\u201D\u201E\u201F]/g;

/**
 * A title as links match it: NFKC, Unicode lower case, runs of whitespace
 * as one space and trimmed, curly quotes and apostrophes as straight ones.
 * All other punctuation counts.
 */
export function normalizeTitle(title: string): string {
  return title
    .normalize('NFKC')
    .replace(SINGLE_QUOTES, "'")
    .replace(DOUBLE_QUOTES, '"')
    .toLowerCase()
    .replace(/\s+/gu, ' ')
    .trim();
}

/**
 * Whether a link can name `title`: not empty, without `|`, `[[`, `]]` or
 * a line break, which would end the link or split it.
 */
export function isLinkableTitle(title: string): boolean {
  return (
    title.trim() !== '' &&
    !title.includes('|') &&
    !title.includes('[[') &&
    !title.includes(']]') &&
    !/[\r\n]/.test(title)
  );
}

/** A scribble a link can point at. */
export interface LinkCandidate {
  id: string;
  title: string;
  /** In the Trash section. */
  trash: boolean;
}

/**
 * What a link's target names. Scribbles in the Trash count only when no
 * other scribble has the title: one scribble outside the Trash wins over
 * any number in it.
 */
export type Resolution =
  /** Exactly one scribble outside the Trash. */
  | { kind: 'unique'; id: string }
  /** None outside the Trash, and one or more in it (the first). */
  | { kind: 'trash'; id: string }
  /** Two or more scribbles outside the Trash share the title. */
  | { kind: 'ambiguous'; ids: string[] }
  | { kind: 'missing' };

/** The scribbles of a project by normalised title, to resolve links. */
export class TitleIndex {
  private readonly byTitle = new Map<string, LinkCandidate[]>();
  private readonly byId = new Map<string, LinkCandidate>();

  constructor(candidates: Iterable<LinkCandidate>) {
    for (const candidate of candidates) {
      const key = normalizeTitle(candidate.title);
      const list = this.byTitle.get(key);
      if (list) {
        list.push(candidate);
      } else {
        this.byTitle.set(key, [candidate]);
      }
      this.byId.set(candidate.id, candidate);
    }
  }

  resolve(target: string): Resolution {
    const found = this.byTitle.get(normalizeTitle(target)) ?? [];
    const live = found.filter((candidate) => !candidate.trash);
    const [first] = live;
    if (live.length > 1) {
      return { kind: 'ambiguous', ids: live.map(({ id }) => id) };
    }
    if (first) {
      return { kind: 'unique', id: first.id };
    }
    const [trashed] = found;
    return trashed ? { kind: 'trash', id: trashed.id } : { kind: 'missing' };
  }

  /** The id a link resolves to, in or out of the Trash; else undefined. */
  target(target: string): string | undefined {
    const resolved = this.resolve(target);
    return resolved.kind === 'unique' || resolved.kind === 'trash'
      ? resolved.id
      : undefined;
  }

  candidate(id: string): LinkCandidate | undefined {
    return this.byId.get(id);
  }

  /** Every candidate, in the order given. */
  all(): LinkCandidate[] {
    return [...this.byId.values()];
  }

  /** How many scribbles have this title (normalised), the Trash included. */
  count(title: string): number {
    return this.byTitle.get(normalizeTitle(title))?.length ?? 0;
  }
}

/**
 * The normalised targets of a text's links, each once, sorted: what a
 * scribble links to, for backlinks.
 */
export function linkTargets(links: readonly Wikilink[]): string[] {
  return [...new Set(links.map((link) => normalizeTitle(link.target)))].sort();
}

/**
 * The edits that give links new targets: `retarget` gets each link and
 * returns its new target, or undefined to leave it. A new target that a
 * link cannot hold (see `isLinkableTitle`) leaves the link as well.
 * `[[old|shown]]` keeps its shown text.
 */
export function retargetEdits(
  links: readonly Wikilink[],
  retarget: (link: Wikilink) => string | undefined,
): LineEdit[] {
  const edits: LineEdit[] = [];
  for (const link of links) {
    const next = retarget(link);
    if (next === undefined || next === link.target || !isLinkableTitle(next)) {
      continue;
    }
    edits.push({
      line: link.line,
      start: link.targetStart,
      end: link.targetEnd,
      text: next,
    });
  }
  return edits;
}

/**
 * `text` with `edits` applied (lines as `findWikilinks` counts them, so a
 * byte order mark stays out of the columns); edits must not overlap.
 * Line endings stay as they are.
 */
export function applyLineEdits(
  text: string,
  edits: readonly LineEdit[],
): string {
  if (edits.length === 0) {
    return text;
  }
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
  const parts = text.slice(bom.length).split(/(\r\n|\r|\n)/);
  const sorted = [...edits].sort(
    (a, b) => b.line - a.line || b.start - a.start,
  );
  for (const edit of sorted) {
    const index = edit.line * 2;
    const line = parts[index];
    if (line === undefined) {
      continue;
    }
    parts[index] = line.slice(0, edit.start) + edit.text + line.slice(edit.end);
  }
  return bom + parts.join('');
}

/** A scribble that links should now reach under another title. */
export interface Retitle {
  /** The scribble links led to before, by id, and its title then. */
  fromId: string;
  fromTitle: string;
  /** The title links should use now, as written. */
  toTitle: string;
}

/**
 * The edits that point links at new titles: a link is rewritten only when,
 * with the titles as they were (`before`), it led to exactly that one
 * scribble. Links that were ambiguous stay as they are.
 */
export function retitleEdits(
  links: readonly Wikilink[],
  before: TitleIndex,
  changes: readonly Retitle[],
): LineEdit[] {
  return retargetEdits(links, (link) => {
    const id = before.target(link.target);
    return changes.find((change) => change.fromId === id)?.toTitle;
  });
}

/** An edit that undoes another, with the text that one wrote. */
export interface UndoEdit {
  edit: LineEdit;
  /** What the range holds right after the edit it undoes. */
  expected: string;
}

/**
 * The edits that undo `edits` once they are applied: each at its place in
 * the new text, with the text it replaced. `lineOf` gives a line of the
 * text before the edits. Edits must not overlap.
 */
export function inverseEdits(
  edits: readonly LineEdit[],
  lineOf: (line: number) => string,
): UndoEdit[] {
  const sorted = [...edits].sort(
    (a, b) => a.line - b.line || a.start - b.start,
  );
  const inverse: UndoEdit[] = [];
  let line = -1;
  let shift = 0;
  for (const edit of sorted) {
    if (edit.line !== line) {
      line = edit.line;
      shift = 0;
    }
    const start = edit.start + shift;
    inverse.push({
      edit: {
        line: edit.line,
        start,
        end: start + edit.text.length,
        text: lineOf(edit.line).slice(edit.start, edit.end),
      },
      expected: edit.text,
    });
    shift += edit.text.length - (edit.end - edit.start);
  }
  return inverse;
}

/**
 * Splits `edits` into those whose range in `text` still holds `expected`
 * (what an earlier edit wrote there) and those that changed since. Text
 * typed earlier on the line moves what was written: then the nearest
 * place on the same line that holds it, and no other edit's, is used.
 */
export function editsStillApplying(
  text: string,
  edits: readonly UndoEdit[],
): { apply: LineEdit[]; changed: number } {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  const apply: LineEdit[] = [];
  let changed = 0;
  const taken = (line: number, start: number, end: number) =>
    apply.some(
      (other) => other.line === line && start < other.end && other.start < end,
    );
  const exact = edits.filter(
    ({ edit, expected }) =>
      (lines[edit.line] ?? '').slice(edit.start, edit.end) === expected,
  );
  apply.push(...exact.map(({ edit }) => edit));
  for (const { edit, expected } of edits) {
    if (exact.some((found) => found.edit === edit)) {
      continue;
    }
    const line = lines[edit.line] ?? '';
    let best: number | undefined;
    for (
      let at = expected === '' ? -1 : line.indexOf(expected);
      at >= 0;
      at = line.indexOf(expected, at + 1)
    ) {
      const fits = !taken(edit.line, at, at + expected.length);
      if (
        fits &&
        (best === undefined ||
          Math.abs(at - edit.start) < Math.abs(best - edit.start))
      ) {
        best = at;
      }
    }
    if (best === undefined) {
      changed++;
    } else {
      apply.push({ ...edit, start: best, end: best + expected.length });
    }
  }
  apply.sort((a, b) => a.line - b.line || a.start - b.start);
  return { apply, changed };
}
