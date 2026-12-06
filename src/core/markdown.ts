/**
 * Heading utilities for markdown bodies (front matter already split off).
 * Block structure comes from markdown-it, so `#` inside code blocks and HTML
 * blocks is ignored and setext headings are recognized. By default only
 * top-level headings count: headings inside block quotes and lists are left
 * alone, unless a function takes `nested: true`. Lines are 0-based.
 */
import MarkdownIt from 'markdown-it';
import { readScribbleMeta } from './frontmatter';
import type { TitleMode } from './manifest/types';
import { detectEol } from './util';

export interface Heading {
  level: number;
  /** Heading text as written (inline markdown kept), lines joined by spaces. */
  text: string;
  startLine: number;
  /** Last line, inclusive; the underline for setext headings. */
  endLine: number;
  kind: 'atx' | 'setext';
  /** True for a heading inside a block quote or a list item. */
  nested?: boolean;
}

const md = new MarkdownIt({ html: true });

/**
 * The headings of `body`: the top-level ones, and with `nested` also those
 * inside block quotes and list items.
 */
export function getHeadings(
  body: string,
  opts: { nested?: boolean } = {},
): Heading[] {
  const tokens = md.parse(body, {});
  const headings: Heading[] = [];
  tokens.forEach((token, i) => {
    if (
      token.type !== 'heading_open' ||
      (token.level !== 0 && !opts.nested) ||
      !token.map
    ) {
      return;
    }
    const inline = tokens[i + 1];
    const heading: Heading = {
      level: Number(token.tag.slice(1)),
      text: (inline?.content ?? '')
        .split('\n')
        .map((line) => line.trim())
        .join(' ')
        .trim(),
      startLine: token.map[0],
      endLine: token.map[1] - 1,
      kind: token.markup.startsWith('#') ? 'atx' : 'setext',
    };
    if (token.level !== 0) {
      heading.nested = true;
    }
    headings.push(heading);
  });
  return headings;
}

/**
 * The heading that opens the body. Blank lines and HTML comments before it
 * are allowed (`<!-- todo -->`, Scrivenings markers).
 */
export function getTitleHeading(body: string): Heading | undefined {
  const first = md
    .parse(body, {})
    .find(
      (token) => !(token.type === 'html_block' && isComment(token.content)),
    );
  if (first?.type !== 'heading_open' || !first.map) {
    return undefined;
  }
  const startLine = first.map[0];
  return getHeadings(body).find((heading) => heading.startLine === startLine);
}

function isComment(html: string): boolean {
  return /^\s*(?:<!--[\s\S]*?-->\s*)+$/.test(html);
}

/**
 * Sets the text of the title heading, keeping its level and style. Without a
 * title heading, inserts `# Title` and a blank line at the top.
 */
export function setTitle(body: string, title: string): string {
  const text = escapeHeadingText(title.replace(/\s+/g, ' ').trim());
  const heading = getTitleHeading(body);
  const eol = detectEol(body);
  if (!heading) {
    return body === '' ? `# ${text}${eol}` : `# ${text}${eol}${eol}${body}`;
  }
  const lines = splitLines(body);
  if (heading.kind === 'atx') {
    const line = lines.text[heading.startLine] ?? '';
    const prefix = /^ {0,3}#{1,6}/.exec(line)?.[0] ?? '#';
    const closing = /[ \t]+#+[ \t]*$/.exec(line.slice(prefix.length))?.[0];
    lines.text[heading.startLine] =
      (text ? `${prefix} ${text}` : prefix) + (closing ?? '');
    return joinLines(lines);
  }
  if (text) {
    // Setext: the text lines become one line, the underline stays...
    const setext = { text: [...lines.text], eol: [...lines.eol] };
    replaceLines(setext, heading.startLine, heading.endLine - 1, text);
    const result = joinLines(setext);
    const check = getTitleHeading(result);
    if (check?.kind === 'setext' && check.text === text) {
      return result;
    }
    // ...unless the text would start a list, quote or other block
    // (`1. The Beginning`, `> x`): then it becomes an ATX heading.
  }
  const hashes = '#'.repeat(heading.level);
  replaceLines(
    lines,
    heading.startLine,
    heading.endLine,
    text ? `${hashes} ${text}` : hashes,
  );
  return joinLines(lines);
}

/**
 * Removes the title heading and one blank line after it, for export in
 * frontmatter mode or when titles are not emitted. Anything before the
 * heading (blank lines, comments) stays. Returns `body` when there is no
 * title heading.
 */
export function removeTitleHeading(body: string): string {
  const heading = getTitleHeading(body);
  if (!heading) {
    return body;
  }
  const lines = splitLines(body);
  const next = lines.text[heading.endLine + 1];
  const blank = next !== undefined && next.trim() === '' ? 1 : 0;
  const count = heading.endLine - heading.startLine + 1 + blank;
  lines.text.splice(heading.startLine, count);
  lines.eol.splice(heading.startLine, count);
  return joinLines(lines);
}

/**
 * Changes every top-level heading's level by `delta`, clamped to 1..6; with
 * `nested`, the headings in block quotes and list items too. Headings
 * starting on one of `skipLines` are left alone. A setext heading whose
 * level changes becomes an ATX heading (one line instead of two), so line
 * numbers after it shift.
 */
export function shiftHeadings(
  body: string,
  delta: number,
  opts: { skipLines?: readonly number[]; nested?: boolean } = {},
): string {
  if (delta === 0) {
    return body;
  }
  const skip = new Set(opts.skipLines ?? []);
  const lines = splitLines(body);
  // Bottom-up, so collapsing a setext heading does not move earlier lines.
  const headings = getHeadings(body, { nested: opts.nested }).reverse();
  for (const heading of headings) {
    if (!skip.has(heading.startLine)) {
      relevel(lines, heading, clampLevel(heading.level + delta));
    }
  }
  return joinLines(lines);
}

/** Sets the level of the heading that starts on `startLine` (clamped 1..6). */
export function setHeadingLevel(
  body: string,
  startLine: number,
  level: number,
): string {
  const heading = getHeadings(body).find((h) => h.startLine === startLine);
  if (!heading) {
    return body;
  }
  const lines = splitLines(body);
  relevel(lines, heading, clampLevel(level));
  return joinLines(lines);
}

const MARKER = /<!--\s*scribble:[^\n]*?-->/g;

/**
 * Removes Scrivenings boundary markers (`<!-- scribble:k3f9 -->`) from
 * top-level HTML blocks; other comments, and markers inside code, stay. A
 * line that held only markers goes, together with a blank line after it
 * when one comes before it too, so no double blank line is left behind.
 */
export function removeScribbleMarkers(body: string): string {
  if (!body.includes('scribble:')) {
    return body;
  }
  const lines = splitLines(body);
  const drop = new Set<number>();
  for (const token of md.parse(body, {})) {
    if (token.type !== 'html_block' || token.level !== 0 || !token.map) {
      continue;
    }
    for (let i = token.map[0]; i < token.map[1]; i++) {
      const line = lines.text[i] ?? '';
      const cleaned = line.replace(MARKER, '');
      if (cleaned === line) {
        continue;
      }
      if (cleaned.trim() === '') {
        drop.add(i);
      } else {
        lines.text[i] = cleaned;
      }
    }
  }
  const isBlank = (i: number) =>
    !drop.has(i) && (lines.text[i] ?? '').trim() === '';
  for (const i of [...drop].sort((a, b) => a - b)) {
    let before = i - 1;
    while (drop.has(before)) {
      before--;
    }
    if (before >= 0 && isBlank(before) && isBlank(i + 1)) {
      drop.add(i + 1);
    }
  }
  const kept: Lines = { text: [], eol: [] };
  lines.text.forEach((text, i) => {
    if (!drop.has(i)) {
      kept.text.push(text);
      kept.eol.push(lines.eol[i] ?? '');
    }
  });
  return joinLines(kept);
}

/**
 * The scribble's title per title mode, falling back to the file name: no
 * extension, dashes and underscores as spaces, first letter capitalized.
 */
export function deriveTitle(input: {
  titleMode: TitleMode;
  body: string;
  data: Record<string, unknown>;
  fileName: string;
}): string {
  const title =
    input.titleMode === 'heading'
      ? getTitleHeading(input.body)?.text
      : readScribbleMeta(input.data).title;
  return title?.trim() || titleFromFileName(input.fileName);
}

export function titleFromFileName(fileName: string): string {
  const base = fileName.split(/[/\\]/).pop() ?? '';
  const words = base
    .replace(/\.[^.]*$/, '')
    .replace(/[-_\s]+/g, ' ')
    .trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Untitled';
}

// ---------------------------------------------------------------------------
// Internals

interface Lines {
  text: string[];
  /** Line ending after each line; '' for the last one. */
  eol: string[];
}

/** Splits on the same line endings markdown-it recognizes. */
function splitLines(body: string): Lines {
  const parts = body.split(/(\r\n|\r|\n)/);
  const lines: Lines = { text: [], eol: [] };
  for (let i = 0; i < parts.length; i += 2) {
    lines.text.push(parts[i] ?? '');
    lines.eol.push(parts[i + 1] ?? '');
  }
  return lines;
}

function joinLines(lines: Lines): string {
  return lines.text.map((text, i) => text + (lines.eol[i] ?? '')).join('');
}

function clampLevel(level: number): number {
  return Math.min(6, Math.max(1, Math.round(level)));
}

/** Rewrites a heading at a new level, in place. */
function relevel(lines: Lines, heading: Heading, level: number): void {
  if (level === heading.level) {
    return;
  }
  if (heading.nested) {
    relevelNested(lines, heading, level);
    return;
  }
  if (heading.kind === 'atx') {
    const line = lines.text[heading.startLine] ?? '';
    lines.text[heading.startLine] = line.replace(
      /^( {0,3})#{1,6}/,
      `$1${'#'.repeat(level)}`,
    );
    return;
  }
  const text = escapeHeadingText(heading.text);
  const hashes = '#'.repeat(level);
  replaceLines(
    lines,
    heading.startLine,
    heading.endLine,
    text ? `${hashes} ${text}` : hashes,
  );
}

/**
 * `relevel` for a heading inside a block quote or list item: the container
 * prefix (`> `, `- `, indentation) stays. A heading whose prefix cannot be
 * told apart from its text is left as it is.
 */
function relevelNested(lines: Lines, heading: Heading, level: number): void {
  const line = lines.text[heading.startLine] ?? '';
  const hashes = '#'.repeat(level);
  if (heading.kind === 'atx') {
    const atx = new RegExp(
      `^([ \\t>*+\\-\\d.)]*?)#{${heading.level}}(?=[ \\t]|$)`,
    );
    lines.text[heading.startLine] = line.replace(atx, `$1${hashes}`);
    return;
  }
  const first = heading.text.split(' ')[0] ?? '';
  const at = first === '' ? -1 : line.indexOf(first);
  if (at < 0 || !/^[ \t>*+\-\d.)]*$/.test(line.slice(0, at))) {
    return;
  }
  const text = escapeHeadingText(heading.text);
  replaceLines(
    lines,
    heading.startLine,
    heading.endLine,
    `${line.slice(0, at)}${hashes} ${text}`,
  );
}

/** Replaces lines `first..last` (inclusive) with one line, in place. */
function replaceLines(
  lines: Lines,
  first: number,
  last: number,
  line: string,
): void {
  const lastEol = lines.eol[last] ?? '';
  lines.text.splice(first, last - first + 1, line);
  lines.eol.splice(first, last - first + 1, lastEol);
}

/**
 * Escapes heading text for an ATX heading: a trailing run of `#` would read
 * as a closing sequence (`Take #` → `Take \#`). Everything else is safe on
 * an ATX line.
 */
export function escapeHeadingText(text: string): string {
  return text.replace(/(^|[ \t])(#+)$/, '$1\\$2');
}
