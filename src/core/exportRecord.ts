/**
 * The record an export to a Word document keeps of what it exported, so a
 * reviewed copy of that document can be read back into the scribbles (see
 * docs/review.md). Word keeps no ids or bookmarks of Scribbler's, so the
 * document's words are lined up with the record instead.
 *
 * Records live in `.scribbler/exports/` in the project folder, one JSON
 * file per export, named by export time and the document's name. They are
 * part of the project: save points keep them.
 */
import type { CompileResult } from './compile';
import type { WordSpan } from './critic';
import type { ReviewedDocument } from './docxReview';
import { CRITIC_EXPORTS, type CriticExport } from './manifest/types';
import { isPlainObject } from './util';

/**
 * 2: the record keeps the Word document's own words (`baseline`). Records
 * of version 1 are still read.
 */
export const RECORD_VERSION = 2;

/** The folder of the records, relative to the project folder. */
export const RECORDS_FOLDER = '.scribbler/exports';

/** How many records Scribbler keeps per Word document. */
export const RECORDS_KEPT = 10;

/** One exported scribble, as the export saw it. */
export interface RecordScribble {
  id: string;
  /** Its file, relative to the project folder, with `/`. */
  path: string;
  title: string;
  /**
   * Its text without front matter, `\n` line endings, as the export read
   * it: the source of what went into the document.
   */
  body: string;
  /** Where its text is in the record's `markdown`: `[start, end)`. */
  start: number;
  end: number;
}

/**
 * A word of the Word document as the export wrote it, read back as a
 * reviewed document is read: its text, its block, and `i` or `d` when it
 * is in a tracked insertion or deletion the export made.
 */
export type BaselineWord = [string, number] | [string, number, 'i' | 'd'];

/**
 * A code block of the Word document as the export wrote it: its text and
 * the index of the first word after it (see `DocCode`).
 */
export type BaselineCode = [string, number];

/**
 * What the Word document said right after the export: its words and code
 * blocks, or why it could not be read back. Records of Scribbler 1.0 have
 * no `code`; versions that don't know it read the record without it.
 */
export type Baseline =
  { words: BaselineWord[]; code?: BaselineCode[] } | { problem: string };

export interface ExportRecord {
  /** The version it was written with: 1 has no `baseline`. */
  version: number;
  /** UTC, such as `2026-12-09T14:03:22Z`. */
  time: string;
  /** The preset's name; null for an export without one. */
  preset: string | null;
  /** The Word document, relative to the project folder, with `/`. */
  docx: string;
  /** What the export made of CriticMarkup. */
  critic: CriticExport;
  /** The markdown exactly as it was handed to pandoc. */
  markdown: string;
  scribbles: RecordScribble[];
  /**
   * For `critic: word`: the tracked changes and comments the export wrote,
   * offsets in `markdown`.
   */
  marks: WordSpan[];
  /**
   * The Word document's own words, against which a reviewed copy is
   * compared: what pandoc renders (citations, numbers, captions) is in
   * them as the editor saw it. Unset in a record of version 1.
   */
  baseline?: Baseline;
  /**
   * The SHA-256 (hex) of each reviewed document read back against this
   * record and applied, so the same file coming back again is noticed.
   */
  readBack?: string[];
  /**
   * The SHA-256 (hex) of the Word document as the export wrote it, so an
   * export over a document someone worked in since can ask first. Unset
   * in a record of before this was kept.
   */
  written?: string;
}

/** What a record is made from. */
export interface RecordInput {
  time: Date;
  preset: string | undefined;
  docx: string;
  critic: CriticExport;
  result: Pick<CompileResult, 'markdown' | 'parts' | 'spans'>;
  /** The title of each scribble, by id. */
  titles: ReadonlyMap<string, string>;
  baseline?: Baseline;
  written?: string;
}

export function buildRecord(input: RecordInput): ExportRecord {
  const { result } = input;
  return {
    version: RECORD_VERSION,
    time: recordTime(input.time),
    preset: input.preset ?? null,
    docx: input.docx,
    critic: input.critic,
    markdown: result.markdown,
    scribbles: result.parts.map((part) => ({
      id: part.id,
      path: part.path,
      title: input.titles.get(part.id) ?? part.path,
      body: part.body,
      start: part.start,
      end: part.end,
    })),
    marks: input.critic === 'word' ? result.spans : [],
    ...(input.baseline ? { baseline: input.baseline } : {}),
    ...(input.written ? { written: input.written } : {}),
  };
}

/** The baseline of a Word document as read back. */
export function baselineOf(document: ReviewedDocument): Baseline {
  return {
    words: document.words.map((word): BaselineWord =>
      word.inserted
        ? [word.text, word.block, 'i']
        : word.deleted
          ? [word.text, word.block, 'd']
          : [word.text, word.block],
    ),
    ...(document.code
      ? { code: document.code.map(({ text, at }): BaselineCode => [text, at]) }
      : {}),
  };
}

/** A time as a record keeps it: UTC to the second. */
export function recordTime(time: Date): string {
  return time.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/**
 * The file name of a record: its time (colons as `-`), then the Word
 * document's name without its extension, characters that are not safe in
 * a file name on every system as `-`: `2026-12-09T14-03-22Z-book.json`.
 * `n` above 1 is added for a second record in the same second.
 */
export function recordFileName(time: string, docx: string, n = 1): string {
  const stamp = time.replace(/:/g, '-');
  return `${stamp}-${recordStem(docx)}${n > 1 ? `-${n}` : ''}.json`;
}

/** The part of a record's file name that comes from the document. */
export function recordStem(docx: string): string {
  const name = docx.split('/').pop() ?? docx;
  const stem = name.replace(/\.docx$/i, '');
  const safe = stem.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return safe === '' ? 'document' : safe.slice(0, 80);
}

/** Whether a file name in the records folder is a record's. */
export function isRecordName(name: string): boolean {
  return /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\dZ-.+\.json$/.test(name);
}

/**
 * Reads a record's JSON; a reason when it is not a record this version of
 * Scribbler can read.
 */
export function parseRecord(text: string):
  | { ok: true; record: ExportRecord }
  /** `newer`: a newer version of Scribbler wrote it. */
  | { ok: false; reason: string; newer?: true } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'it is not valid JSON' };
  }
  if (!isPlainObject(data)) {
    return { ok: false, reason: 'it is not a record of an export' };
  }
  const { version } = data;
  if (!Number.isInteger(version) || (version as number) < 1) {
    return { ok: false, reason: 'it is not a record of an export' };
  }
  if ((version as number) > RECORD_VERSION) {
    return {
      ok: false,
      reason: 'a newer version of Scribbler wrote it',
      newer: true,
    };
  }
  const {
    time,
    preset,
    docx,
    critic,
    markdown,
    scribbles,
    marks,
    baseline,
    readBack,
    written,
  } = data;
  if (
    typeof time !== 'string' ||
    (preset !== null && typeof preset !== 'string') ||
    typeof docx !== 'string' ||
    !CRITIC_EXPORTS.includes(critic as CriticExport) ||
    typeof markdown !== 'string' ||
    !Array.isArray(scribbles) ||
    !scribbles.every((scribble) => isScribble(scribble, markdown.length)) ||
    (marks !== undefined && !Array.isArray(marks)) ||
    (baseline !== undefined && !isBaseline(baseline))
  ) {
    return { ok: false, reason: 'it is not a record of an export' };
  }
  return {
    ok: true,
    record: {
      version: version as number,
      time,
      preset,
      docx,
      critic: critic as CriticExport,
      markdown,
      scribbles: scribbles as RecordScribble[],
      marks: ((marks ?? []) as unknown[]).filter((mark) =>
        isMark(mark, markdown.length),
      ) as WordSpan[],
      ...(baseline !== undefined ? { baseline: baseline as Baseline } : {}),
      ...(Array.isArray(readBack)
        ? {
            readBack: readBack.filter(isHash),
          }
        : {}),
      ...(isHash(written) ? { written } : {}),
    },
  };
}

/** `record` without the document of SHA-256 `hash` (its import undone). */
export function withoutReadBack(
  record: ExportRecord,
  hash: string,
): ExportRecord {
  return record.readBack?.includes(hash)
    ? { ...record, readBack: record.readBack.filter((h) => h !== hash) }
    : record;
}

/** `record` with the document of SHA-256 `hash` read back against it. */
export function withReadBack(record: ExportRecord, hash: string): ExportRecord {
  const readBack = record.readBack ?? [];
  return readBack.includes(hash)
    ? record
    : { ...record, readBack: [...readBack, hash] };
}

function isHash(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}

/**
 * What the records of a Word document say about the file there now, of
 * SHA-256 `hash`: `asWritten` by one of the exports, `unknown` when no
 * record says what an export wrote, else changed since: `readBack` when a
 * review was imported from it as it is, `changed` when not.
 */
export function documentState(
  records: readonly ExportRecord[],
  hash: string,
): 'unknown' | 'asWritten' | 'readBack' | 'changed' {
  if (records.every(({ written }) => written === undefined)) {
    return 'unknown';
  }
  if (records.some(({ written }) => written === hash)) {
    return 'asWritten';
  }
  return records.some(({ readBack }) => readBack?.includes(hash))
    ? 'readBack'
    : 'changed';
}

function isBaseline(value: unknown): boolean {
  if (!isPlainObject(value)) {
    return false;
  }
  if (typeof value.problem === 'string') {
    return true;
  }
  return (
    Array.isArray(value.words) &&
    value.words.every(
      (word) =>
        Array.isArray(word) &&
        (word.length === 2 || word.length === 3) &&
        typeof word[0] === 'string' &&
        Number.isInteger(word[1]) &&
        (word.length === 2 || word[2] === 'i' || word[2] === 'd'),
    ) &&
    (value.code === undefined ||
      (Array.isArray(value.code) &&
        value.code.every(
          (code) =>
            Array.isArray(code) &&
            code.length === 2 &&
            typeof code[0] === 'string' &&
            Number.isInteger(code[1]),
        )))
  );
}

function isScribble(value: unknown, length: number): boolean {
  return (
    isPlainObject(value) &&
    typeof value.id === 'string' &&
    typeof value.path === 'string' &&
    typeof value.title === 'string' &&
    typeof value.body === 'string' &&
    isRange(value.start, value.end, length)
  );
}

function isMark(value: unknown, length: number): boolean {
  return (
    isPlainObject(value) &&
    (value.kind === 'insertion' ||
      value.kind === 'deletion' ||
      value.kind === 'comment') &&
    typeof value.text === 'string' &&
    (value.note === undefined || typeof value.note === 'string') &&
    (value.author === undefined || typeof value.author === 'string') &&
    isRange(value.start, value.end, length)
  );
}

function isRange(start: unknown, end: unknown, length: number): boolean {
  return (
    Number.isInteger(start) &&
    Number.isInteger(end) &&
    (start as number) >= 0 &&
    (start as number) <= (end as number) &&
    (end as number) <= length
  );
}

/**
 * Of two records of the same second, which was written later: the one
 * with the longer name (`-2`, `-10` added), else the greater one. Positive
 * when `b` is newer, as a sort for newest first wants.
 */
export function newerName(a: string, b: string): number {
  return b.length - a.length || (b < a ? -1 : b > a ? 1 : 0);
}

/** What pruning needs to know of a record on disk. */
export interface RecordEntry {
  name: string;
  docx: string;
  time: string;
}

/**
 * The records to delete so that at most `kept` are left for `docx`: the
 * oldest of those written for that document (by time, then name).
 */
export function recordsToRemove(
  entries: readonly RecordEntry[],
  docx: string,
  kept = RECORDS_KEPT,
): string[] {
  return entries
    .filter((entry) => entry.docx === docx)
    .sort((a, b) => b.time.localeCompare(a.time) || newerName(a.name, b.name))
    .slice(kept)
    .map((entry) => entry.name);
}
