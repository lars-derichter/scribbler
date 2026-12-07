import { Document, isMap, isScalar, LineCounter } from 'yaml';
import { deepEqual, detectEol, isPlainObject } from './util';
import { convertYaml, parseYaml, stringifyYaml } from './yamlText';

/** A markdown file split into its YAML front matter and its body. */
export interface FrontMatter {
  /** Parsed front matter; `{}` when there is none or it is malformed. */
  data: Record<string, unknown>;
  /** Everything after the closing fence (the whole text without a block). */
  body: string;
  /** YAML source between the fences, or null when there is no block. */
  raw: string | null;
  /** Number of lines before the body: add it to a body line to get a file line. */
  bodyOffsetLines: number;
  /** Set when the block exists but is not a valid YAML map. */
  error?: string;
  /**
   * What is wrong, with `error`: no closing fence, YAML that does not
   * parse, or YAML that is not a map (prose between two `---` lines).
   */
  errorKind?: 'unclosed' | 'invalid' | 'notMap';
}

/** Per-scribble metadata read from front matter. */
export interface ScribbleMeta {
  title?: string;
  synopsis?: string;
  status?: string;
  label?: string;
  include?: boolean;
  /** Word count target. */
  target?: number;
}

interface Block {
  bom: string;
  /** Opening fence line including its line ending. */
  open: string;
  raw: string;
  /** Closing fence line including its line ending, if any. */
  close: string;
  body: string;
  lines: number;
}

/** Why front matter cannot be edited. */
export class FrontMatterError extends Error {
  /**
   * @param detail what is wrong and how to fix it, in the writer's terms,
   *   when the YAML parses but cannot be read (`title: *Storm*`).
   */
  constructor(
    readonly reason: 'unclosed' | 'invalid',
    message: string,
    readonly detail?: string,
  ) {
    super(message);
  }
}

const UNCLOSED =
  'The front matter has an opening --- line but no closing --- line';

const OPEN_FENCE = /^---[ \t]*$/;
const CLOSE_FENCE = /^(?:---|\.\.\.)[ \t]*$/;

/**
 * Finds a leading `---` block closed by `---` or `...`; 'unclosed' when the
 * text starts with `---` but no fence closes it.
 */
function findBlock(text: string): Block | 'unclosed' | undefined {
  const bom = text.startsWith('﻿') ? '﻿' : '';
  const rest = text.slice(bom.length);
  const lineRe = /([^\r\n]*)(\r?\n|$)/g;

  const first = lineRe.exec(rest);
  if (!first?.[2] || !OPEN_FENCE.test(first[1] ?? '')) {
    return undefined;
  }
  const rawStart = lineRe.lastIndex;
  let lines = 1;
  for (;;) {
    const start = lineRe.lastIndex;
    const match = lineRe.exec(rest);
    if (!match || start >= rest.length) {
      return 'unclosed';
    }
    lines++;
    if (CLOSE_FENCE.test(match[1] ?? '')) {
      return {
        bom,
        open: first[0],
        raw: rest.slice(rawStart, start),
        close: match[0],
        body: rest.slice(lineRe.lastIndex),
        lines,
      };
    }
  }
}

/** The pieces of a leading front matter block, byte for byte. */
export interface FrontMatterBlock {
  /** A byte order mark before the opening fence, or ''. */
  bom: string;
  /** The opening fence line, with its line ending. */
  open: string;
  /** The YAML between the fences. */
  raw: string;
  /** The closing fence line, with its line ending if it has one. */
  close: string;
  body: string;
}

/**
 * The leading front matter block of `text` in pieces that join back to
 * the text, for edits that must leave every other byte alone; 'unclosed'
 * for an opening fence without a closing one, undefined without a block.
 */
export function frontMatterBlock(
  text: string,
): FrontMatterBlock | 'unclosed' | undefined {
  const block = findBlock(text);
  if (block === undefined || block === 'unclosed') {
    return block;
  }
  const { bom, open, raw, close, body } = block;
  return { bom, open, raw, close, body };
}

/**
 * Makes sure a text meant to have no front matter does not open with one:
 * when its first line is a `---` fence (a scene break, say), a blank line
 * goes in front of it, after any byte order mark.
 */
export function withoutFrontMatterFence(text: string, eol: string): string {
  if (findBlock(text) === undefined) {
    return text;
  }
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
  return bom + eol + text.slice(bom.length);
}

/**
 * `text` with `body` in place of its body: everything after its front
 * matter, or after its byte order mark when it has none. The byte order
 * mark and the front matter (either closing fence) stay byte for byte;
 * `body` is written as given, so it must have the line endings wanted.
 * When the closing fence ends the text without a line break, a body starts
 * on the line below it, with the text's line ending. Without front matter,
 * a body that would open with a `---` fence gets a blank line in front of
 * it, so it stays text. One function for every writer of bodies: rename,
 * import and the Scroll.
 */
export function replaceBody(text: string, body: string): string {
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
  const rest = text.slice(bom.length);
  const current = splitFrontMatter(rest).body;
  const prefix = rest.slice(0, rest.length - current.length);
  const eol = detectEol(rest);
  if (prefix === '') {
    return bom + withoutFrontMatterFence(body, eol === '\r' ? '\n' : eol);
  }
  if (body !== '' && !/[\r\n]$/.test(prefix)) {
    return bom + prefix + eol + body;
  }
  return bom + prefix + body;
}

/** The body of `text`: what follows its byte order mark and front matter. */
export function bodyOf(text: string): string {
  return splitFrontMatter(text.startsWith('\uFEFF') ? text.slice(1) : text)
    .body;
}

/**
 * Splits a markdown text into front matter and body. Only a block at the very
 * start counts. Never throws: malformed YAML gives `data: {}` and `error`, an
 * opening fence without a closing one gives the whole text as body and
 * `error`.
 */
export function splitFrontMatter(text: string): FrontMatter {
  const block = findBlock(text);
  if (block === 'unclosed') {
    return {
      data: {},
      body: text,
      raw: null,
      bodyOffsetLines: 0,
      error: UNCLOSED,
      errorKind: 'unclosed',
    };
  }
  if (!block) {
    return { data: {}, body: text, raw: null, bodyOffsetLines: 0 };
  }
  const result: FrontMatter = {
    data: {},
    body: block.body,
    raw: block.raw,
    bodyOffsetLines: block.lines,
  };
  const document = parseYaml(block.raw);
  const error = document.errors[0];
  if (error) {
    result.error = `Invalid front matter: ${error.message.split('\n')[0] ?? ''}`;
    result.errorKind = 'invalid';
    return result;
  }
  const converted = convertYaml(document);
  if (!converted.ok) {
    result.error = `Invalid front matter: ${converted.message}`;
    result.errorKind = 'invalid';
    return result;
  }
  const data = converted.value;
  if (data === null || data === undefined) {
    return result;
  }
  if (!isPlainObject(data)) {
    result.error = 'Front matter must be a map of keys and values';
    result.errorKind = 'notMap';
    return result;
  }
  result.data = data;
  return result;
}

/**
 * Sets (or, with `undefined`, removes) front matter keys. Other keys and
 * comments survive, the body is kept byte for byte and the file's line
 * endings are kept. Removing the last key removes the block; a block is only
 * created when there is something to write. Returns `text` itself when
 * nothing changes.
 *
 * @throws FrontMatterError when the existing front matter is not a valid
 *   YAML map, or has no closing fence; it cannot be edited without risking
 *   the user's data.
 */
export function setFrontMatter(
  text: string,
  changes: Record<string, unknown>,
): string {
  // Fences end in LF or CRLF (see findBlock): a CR-only text gets LF here,
  // or its new front matter would not be front matter.
  const detected = detectEol(text);
  const eol = detected === '\r' ? '\n' : detected;
  const block = findBlock(text);

  if (block === 'unclosed') {
    throw new FrontMatterError(
      'unclosed',
      `Cannot update front matter: ${UNCLOSED}`,
    );
  }
  if (!block) {
    const additions = Object.entries(changes).filter(
      ([, value]) => value !== undefined,
    );
    if (additions.length === 0) {
      return text;
    }
    const bom = text.startsWith('﻿') ? '﻿' : '';
    const yaml = stringifyYaml(new Document(Object.fromEntries(additions)));
    return `${bom}---${eol}${withEol(yaml, eol)}---${eol}${text.slice(bom.length)}`;
  }

  const document: Document = parseYaml(block.raw);
  if (document.errors.length > 0) {
    throw new FrontMatterError(
      'invalid',
      `Cannot update front matter: ${document.errors[0]?.message.split('\n')[0] ?? ''}`,
    );
  }
  if (document.contents === null) {
    document.contents = document.createNode({});
  }
  const map: unknown = document.contents;
  if (!isMap<unknown, unknown>(map)) {
    throw new FrontMatterError(
      'invalid',
      'Cannot update front matter: it is not a map of keys and values',
    );
  }

  const converted = convertYaml(document);
  if (!converted.ok) {
    throw new FrontMatterError(
      'invalid',
      `Cannot update front matter: ${converted.message}`,
      converted.message,
    );
  }
  const current = converted.value as Record<string, unknown>;
  let changed = false;
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) {
      changed = map.delete(key) || changed;
    } else if (!(key in current) || !deepEqual(current[key], value)) {
      map.set(key, value);
      changed = true;
    }
  }
  if (!changed) {
    return text;
  }
  if (map.items.length === 0) {
    return block.bom + block.body;
  }
  const yaml = withEol(stringifyYaml(document), eol);
  return block.bom + block.open + yaml + block.close + block.body;
}

function withEol(text: string, eol: string): string {
  return eol === '\n' ? text : text.replace(/\r?\n/g, eol);
}

/**
 * The 0-based lines in `text` of the top-level keys of its front matter, for
 * diagnostics. Empty when there is no block or it is not a valid map.
 */
export function frontMatterKeyLines(text: string): Record<string, number> {
  const block = findBlock(text);
  if (!block || block === 'unclosed') {
    return {};
  }
  const lineCounter = new LineCounter();
  const document = parseYaml(block.raw, { lineCounter });
  const map: unknown = document.contents;
  if (document.errors.length > 0 || !isMap(map)) {
    return {};
  }
  const lines: Record<string, number> = {};
  for (const pair of map.items) {
    const key: unknown = pair.key;
    if (isScalar(key) && key.range) {
      // linePos is 1-based within the block; the opening fence is line 0.
      lines[String(key.value)] = lineCounter.linePos(key.range[0]).line;
    }
  }
  return lines;
}

/** Reads the known scribble keys from front matter data, ignoring wrong types. */
export function readScribbleMeta(data: Record<string, unknown>): ScribbleMeta {
  const meta: ScribbleMeta = {};
  const title = text(data.title);
  if (title !== undefined) {
    meta.title = title;
  }
  const synopsis = text(data.synopsis);
  if (synopsis !== undefined) {
    meta.synopsis = synopsis;
  }
  if (typeof data.status === 'string' && data.status.trim() !== '') {
    meta.status = data.status.trim();
  }
  if (typeof data.label === 'string' && data.label.trim() !== '') {
    meta.label = data.label.trim();
  }
  if (typeof data.include === 'boolean') {
    meta.include = data.include;
  }
  if (
    typeof data.target === 'number' &&
    Number.isInteger(data.target) &&
    data.target > 0
  ) {
    meta.target = data.target;
  }
  return meta;
}

/** Text values; numbers (a title like 1984) count as text. */
function text(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return undefined;
}
