/**
 * Splitting a scribble's text: at an offset (Split at Cursor, Split with
 * Selection as Title). Works on the whole file text (front matter and body)
 * without its byte order mark. Pure: the extension reads and writes the files.
 */
import {
  readScribbleMeta,
  setFrontMatter,
  splitFrontMatter,
  withoutFrontMatterFence,
} from './frontmatter';
import type { CascadingMeta, TitleMode } from './manifest/types';
import {
  getHeadings,
  getTitleHeading,
  titleText,
  removeTitleHeading,
  setTitle,
  shiftHeadings,
} from './markdown';
import { detectEol, type Eol } from './util';

/** Why a split was refused. */
export type SplitRefusal = 'frontmatter' | 'title' | 'empty';

export type SplitResult =
  | {
      ok: true;
      /** The original's remaining text, ending in one line break. */
      original: string;
      /** The moved body: no leading blank lines, one final line break. */
      moved: string;
    }
  | { ok: false; reason: SplitRefusal; message: string };

const MESSAGES: Record<SplitRefusal, string> = {
  frontmatter:
    'The cursor is in the front matter. Put it in the text, where the new scribble should start.',
  title:
    'The cursor is in the title. Put it below the title, where the new scribble should start.',
  empty:
    'There is no text after the cursor to move to a new scribble. Put the cursor where the new scribble should start.',
};

const UNCLOSED =
  'The front matter has no closing --- line, so Scribbler cannot tell where the text starts. Add the closing --- line first.';

function refuse(reason: SplitRefusal, message = MESSAGES[reason]): SplitResult {
  return { ok: false, reason, message };
}

/** Where the body starts in `text`, or undefined for unclosed front matter. */
export function bodyStart(text: string): number | undefined {
  const { body, error, raw } = splitFrontMatter(text);
  if (error && raw === null) {
    return undefined;
  }
  return text.length - body.length;
}

/**
 * Splits `text` at `offset`. Everything from the offset on moves to a new
 * scribble; the original keeps the rest. Refused when the offset lies in
 * the front matter, in (or before) the title heading in heading mode, or
 * when only whitespace follows it. Splitting in the middle of a line drops
 * the spaces at the cut; an offset in a line's indentation splits at the
 * start of the line, so the indentation moves along.
 */
export function splitAt(
  text: string,
  offset: number,
  options: { titleMode: TitleMode },
): SplitResult {
  const start = bodyStart(text);
  if (start === undefined) {
    return refuse('frontmatter', UNCLOSED);
  }
  let at = Math.min(Math.max(offset, 0), text.length);
  if (at < start) {
    return refuse('frontmatter');
  }
  const lineStart = lineStartOffset(text, at);
  if (/^[ \t]*$/.test(text.slice(lineStart, at))) {
    at = lineStart;
  }
  if (options.titleMode === 'heading') {
    const body = text.slice(start);
    const heading = getTitleHeading(body);
    if (heading && at < start + lineEnd(body, heading.endLine)) {
      return refuse('title');
    }
  }
  const rest = text.slice(at);
  if (rest.trim() === '') {
    return refuse('empty');
  }
  const eol = detectEol(text);
  return {
    ok: true,
    original: closeText(text.slice(0, at), eol),
    moved: openText(rest, at > lineStart, eol),
  };
}

/** The offset of the start of the line that holds `offset`. */
export function lineStartOffset(text: string, offset: number): number {
  const before = text.slice(0, Math.max(offset, 0));
  return Math.max(before.lastIndexOf('\n'), before.lastIndexOf('\r')) + 1;
}

/**
 * When `moved` opens with a heading: its text, and the body with that
 * heading at level 1 and every other heading shifted by the same amount.
 */
export function headingTitle(
  moved: string,
): { title: string; level: number; body: string } | undefined {
  const heading = getTitleHeading(moved);
  if (!heading) {
    return undefined;
  }
  return {
    title: titleText(heading.text),
    level: heading.level,
    body: shiftHeadings(moved, 1 - heading.level),
  };
}

/**
 * A title suggestion from the first words of a text: its first line with
 * prose, without markdown markup, at most `maxWords` words. Code blocks,
 * table rows, thematic breaks and HTML comments are skipped.
 */
export function suggestTitle(text: string, maxWords = 6): string {
  const lines = text.replace(/<!--[\s\S]*?(?:-->|$)/g, ' ').split(/\r\n|\r|\n/);
  let fence: string | undefined;
  let table = false;
  let line = '';
  for (const [i, candidate] of lines.entries()) {
    const opener = /^ {0,3}(`{3,}|~{3,})/.exec(candidate)?.[1];
    if (fence !== undefined) {
      const closer = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(candidate)?.[1];
      if (closer && closer[0] === fence[0] && closer.length >= fence.length) {
        fence = undefined;
      }
      continue;
    }
    if (opener) {
      fence = opener;
      continue;
    }
    // A table runs from its header to the first line without a pipe.
    table =
      (table && candidate.includes('|')) || isTableRow(candidate, lines[i + 1]);
    if (table || THEMATIC_BREAK.test(candidate)) {
      continue;
    }
    line = plainText(candidate);
    if (line !== '') {
      break;
    }
  }
  return line
    .split(/\s+/)
    .slice(0, maxWords)
    .join(' ')
    .replace(/[\s.,;:!?…-]+$/, '');
}

const THEMATIC_BREAK = /^ {0,3}([-*_])[ \t]*(?:\1[ \t]*){2,}$/;
const TABLE_DELIMITER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

/** A row of a pipe table: it starts with a pipe, or is its header. */
function isTableRow(line: string, next: string | undefined): boolean {
  return (
    /^\s*\|/.test(line) ||
    (line.includes('|') && TABLE_DELIMITER.test(line)) ||
    (line.includes('|') &&
      next !== undefined &&
      next.includes('|') &&
      TABLE_DELIMITER.test(next))
  );
}

function plainText(line: string): string {
  return line
    .replace(/<!--.*?-->/g, ' ')
    .replace(/^\s*(?:#{1,6}\s|>\s?|[-*+]\s|\d+[.)]\s)+/, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_~`#<>[\]]/g, '')
    .replace(/^[=-]+$/, '')
    .trim();
}

/**
 * The text of a scribble made by a split: the front matter (title in
 * frontmatter mode, plus `meta`), a title heading in heading mode when
 * `title` is given (pass undefined when `body` opens with its own title
 * heading), then `body`.
 */
export function splitScribbleText(input: {
  titleMode: TitleMode;
  title: string | undefined;
  body: string;
  meta: CascadingMeta;
  eol: Eol;
}): string {
  const { titleMode, body, eol } = input;
  const meta = {
    status: input.meta.status,
    label: input.meta.label,
    include: input.meta.include,
  };
  if (titleMode === 'frontmatter') {
    const title = cleanTitle(input.title ?? '') || 'Untitled';
    return frontMatterBlock({ title, ...meta }, eol) + eol + body;
  }
  let text = body;
  if (input.title !== undefined) {
    const heading = setTitle('', cleanTitle(input.title) || 'Untitled').replace(
      /\n$/,
      '',
    );
    text = body === '' ? heading + eol : heading + eol + eol + body;
  }
  const block = frontMatterBlock(meta, eol);
  return block === '' ? withoutFrontMatterFence(text, eol) : block + eol + text;
}

/**
 * Removes the heading that opens `body` (it became the title in the front
 * matter); for frontmatter mode.
 */
export function withoutOpeningHeading(body: string): string {
  return openText(removeTitleHeading(body), false, detectEol(body));
}

/** The original's own status, label and include: what a split copies. */
export function copiedMeta(text: string): CascadingMeta {
  const meta = readScribbleMeta(splitFrontMatter(text).data);
  const copied: CascadingMeta = {};
  if (meta.status !== undefined) {
    copied.status = meta.status;
  }
  if (meta.label !== undefined) {
    copied.label = meta.label;
  }
  if (meta.include !== undefined) {
    copied.include = meta.include;
  }
  return copied;
}

/**
 * The 0-based line where a scribble's body text starts: below the front
 * matter, the title heading (heading mode) and the blank lines after them.
 */
export function bodyLine(text: string, titleMode: TitleMode): number {
  const { body, bodyOffsetLines } = splitFrontMatter(text);
  const lines = body.split(/\r\n|\r|\n/);
  let line = 0;
  if (titleMode === 'heading') {
    const heading = getTitleHeading(body);
    if (heading) {
      line = heading.endLine + 1;
    }
  }
  while (line < lines.length - 1 && (lines[line] ?? '').trim() === '') {
    line++;
  }
  return bodyOffsetLines + line;
}

// ---------------------------------------------------------------------------
// Split by headings

/** A part of a scribble split by headings: a new scribble. */
export interface HeadingPart {
  /** The title the heading gives (see `titleText`). */
  title: string;
  /** The heading's text, inline markdown and an attribute block kept. */
  heading: string;
  /**
   * The text below the heading, without the heading itself; deeper
   * headings shifted so that the split level becomes level 1.
   */
  body: string;
}

/**
 * Splits a body at every top-level heading of `level` (headings in code
 * blocks do not count). `intro` is the text before the first one, as
 * written; without headings of that level it is the whole body and there
 * are no parts. `eol` is the line ending of the whole file, detected on the
 * body when not given.
 */
export function splitByHeadings(
  body: string,
  level: number,
  eol: Eol = detectEol(body),
): { intro: string; parts: HeadingPart[] } {
  const headings = getHeadings(body).filter(
    (heading) => heading.level === level,
  );
  const [first] = headings;
  if (!first) {
    return { intro: body, parts: [] };
  }
  const lines = rawLines(body);
  const slice = (from: number, to: number) => lines.slice(from, to).join('');
  return {
    intro: slice(0, first.startLine),
    parts: headings.map((heading, i) => ({
      title: titleText(heading.text) || 'Untitled',
      heading: heading.text || 'Untitled',
      body: shiftHeadings(
        openText(
          slice(
            heading.endLine + 1,
            headings[i + 1]?.startLine ?? lines.length,
          ),
          false,
          eol,
        ),
        1 - level,
      ),
    })),
  };
}

/** The levels of the top-level headings in a body, with their counts. */
export function headingLevels(
  body: string,
): { level: number; count: number }[] {
  const counts = new Map<number, number>();
  for (const heading of getHeadings(body)) {
    counts.set(heading.level, (counts.get(heading.level) ?? 0) + 1);
  }
  return [...counts]
    .sort(([a], [b]) => a - b)
    .map(([level, count]) => ({ level, count }));
}

/**
 * The heading levels a scribble can be split at: those below its title
 * heading (heading mode) and its front matter. Empty for unclosed front
 * matter.
 */
export function splitLevels(
  text: string,
  titleMode: TitleMode,
): { level: number; count: number }[] {
  const parts = splittable(text, titleMode);
  return parts ? headingLevels(parts.rest) : [];
}

/**
 * Splits a scribble's text at the headings of `level` below its title. The
 * original keeps its front matter, its title heading and the intro.
 */
export function splitTextByHeadings(
  text: string,
  level: number,
  titleMode: TitleMode,
):
  | { ok: true; original: string; parts: HeadingPart[] }
  | { ok: false; message: string } {
  const split = splittable(text, titleMode);
  if (!split) {
    return { ok: false, message: UNCLOSED };
  }
  const eol = detectEol(text);
  const { intro, parts } = splitByHeadings(split.rest, level, eol);
  if (parts.length === 0) {
    return {
      ok: false,
      message: `There are no level ${level} headings below the title to split at.`,
    };
  }
  return {
    ok: true,
    original: closeText(split.head + intro, eol),
    parts,
  };
}

/** The front matter and title heading, and the text below them. */
function splittable(
  text: string,
  titleMode: TitleMode,
): { head: string; rest: string } | undefined {
  const start = bodyStart(text);
  if (start === undefined) {
    return undefined;
  }
  let end = start;
  if (titleMode === 'heading') {
    const body = text.slice(start);
    const heading = getTitleHeading(body);
    if (heading) {
      end += rawLines(body)
        .slice(0, heading.endLine + 1)
        .join('').length;
    }
  }
  return { head: text.slice(0, end), rest: text.slice(end) };
}

/** The lines of a text, each with its line break. */
function rawLines(text: string): string[] {
  return text.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g) ?? [];
}

// ---------------------------------------------------------------------------
// Internals

export function cleanTitle(title: string): string {
  return title.replace(/\s+/g, ' ').trim();
}

/** The offset just past the text of `line` (before its line break). */
function lineEnd(text: string, line: number): number {
  const re = /\r\n|\r|\n/g;
  for (let i = 0, match = re.exec(text); match; i++, match = re.exec(text)) {
    if (i === line) {
      return match.index;
    }
  }
  return text.length;
}

/**
 * A front matter block with `data` (undefined values left out), or '' when
 * there is nothing to write. Built on its own, never by editing a body: a
 * body can open with a `---` thematic break that would read as a fence.
 */
function frontMatterBlock(data: Record<string, unknown>, eol: string): string {
  const block = setFrontMatter(eol, data);
  return block === eol ? '' : block.slice(0, -eol.length);
}

/** Trailing whitespace dropped, one line break added (nothing stays empty). */
export function closeText(text: string, eol: string): string {
  const trimmed = text.replace(/[ \t\r\n]+$/, '');
  return trimmed === '' ? '' : trimmed + eol;
}

/**
 * Leading blank lines dropped (and the spaces at a mid-line cut), trailing
 * whitespace dropped, one line break added.
 */
export function openText(text: string, midLine: boolean, eol: string): string {
  const start = midLine ? text.replace(/^[ \t]+/, '') : text;
  return closeText(start.replace(/^(?:[ \t]*(?:\r\n|\r|\n))+/, ''), eol);
}
