/**
 * The Scroll: several scribbles shown and edited as one text, the
 * "composite". See docs/scroll.md.
 *
 * ## Layout
 *
 * Each scribble is one segment: a marker line, then its body, then one line
 * break that belongs to the layout:
 *
 * ```text
 * <!-- scribble:k3f9 -->\n
 * <body>\n
 * <!-- scribble:p2q8 -->\n
 * <body>\n
 * ```
 *
 * The body is the file without its byte order mark and front matter, with
 * `\n` line endings, exactly as it is otherwise. Parsing takes everything
 * between the end of a marker line and the start of the next marker line
 * (or the end of the text) and drops one line break at its end, the
 * layout's. So an unedited composite gives back every body byte for byte:
 * a body that ends in a line break shows a blank line before the next
 * marker, a body without one shows none, an empty body is a marker line
 * followed by a blank line, and blank lines at the end of a body stay.
 *
 * A body with a line that looks like a marker cannot be shown: on saving,
 * that line would start a segment of its own. `serializeComposite` refuses
 * it; a code fence is no exception.
 */
import { selectionRoots } from './compile';
import { BOM } from './encoding';
import { replaceBody, splitFrontMatter } from './frontmatter';
import type { Manifest, ScribbleNode } from './manifest/types';
import { detectEol } from './util';
import { countWords } from './wordcount';

/** A scribble to show in a composite. */
export interface CompositeInput {
  id: string;
  /** For messages. */
  title: string;
  /** The body: the file without byte order mark and front matter. */
  text: string;
}

/** One segment of a composite: a scribble's id and its body text. */
export interface Segment {
  id: string;
  text: string;
}

/** A segment as parsed, with the 0-based line of its marker. */
export interface ParsedSegment extends Segment {
  line: number;
}

export type SerializeResult =
  | { ok: true; text: string }
  | {
      ok: false;
      /** The scribble that cannot be shown. */
      id: string;
      title: string;
      /** 0-based line of the marker-like line in its body; -1 for a bad id. */
      line: number;
      reason: 'markerInBody' | 'badId';
    };

/** What is wrong with the markers of an edited composite. */
export type CompositeErrorKind =
  /** A marker line is gone. */
  | 'removed'
  /** A marker appears twice. */
  | 'duplicated'
  /** A marker is out of order. */
  | 'reordered'
  /** A marker line was edited, or a line looks like a marker but is not one. */
  | 'malformed'
  /** A well-formed marker names a scribble that is not in the composite. */
  | 'unknown'
  /** There is text above the first marker. */
  | 'textBeforeFirst';

/**
 * A line edit that puts a marker back. It never takes out text of a
 * scribble: text joined onto a marker line goes onto a line of its own.
 */
export interface MarkerFix {
  /** 0-based line. */
  line: number;
  /** Replace that line with `text`, or insert `text` as a new line before it. */
  replace: boolean;
  /**
   * The marker line, without line break; for a replace, with the text that
   * shared its line on lines of their own around it.
   */
  text: string;
}

export interface CompositeError {
  kind: CompositeErrorKind;
  /**
   * 0-based line: of the marker for most kinds; for `removed`, of the line
   * the marker should be above (the next marker, or the end of the text).
   */
  line: number;
  /** The scribble the marker belongs to, where known. */
  id?: string;
  /** The marker line also holds text of a scribble. */
  joined?: boolean;
  /** For `removed`: the line holds what is left of the marker. */
  remains?: boolean;
  /** Puts the marker back, when it is clear where it goes. */
  fix?: MarkerFix;
}

export type ParseResult =
  | { ok: true; segments: ParsedSegment[] }
  | { ok: false; errors: CompositeError[] };

const MARKER_ID = /^[^\s<>]+$/;
const EXACT = /^<!-- scribble:(\S+) -->$/;
/** What is left of a marker: `<!-- scribble` anywhere on a line. */
const MARKER_LIKE = /<!--\s*scribble/i;
/** The id a broken marker line still names: `<!-- scribble:k3f9 --`. */
const NAMED = /<!--\s*scribble\s*:?\s*([^\s<>]+?)(?:\s|--|>|$)/i;
/** The same without the comment's start: `scribble:k3f9 -->`. */
const NAMED_BARE = /scribble\s*:\s*([^\s<>]+?)(?:\s|--|>|$)/i;

function namedIn(line: string): string | undefined {
  return (NAMED.exec(line) ?? NAMED_BARE.exec(line))?.[1];
}

/** The marker line for a scribble, without line break. */
export function markerLine(id: string): string {
  return `<!-- scribble:${id} -->`;
}

/** Whether an id can be written in a marker: one word, no `--`, `<`, `>`. */
export function isMarkerId(id: string): boolean {
  return MARKER_ID.test(id) && !id.includes('--');
}

/**
 * Whether a line holds a Scroll marker or what is left of one: a
 * well-formed marker, `<!-- scribble` anywhere on it, or `scribble:<id>`
 * for one of `ids`. A line that mentions "scribble" in prose does not.
 */
export function isMarkerLike(
  line: string,
  ids: ReadonlySet<string> = new Set(),
): boolean {
  if (MARKER_LIKE.test(line)) {
    return true;
  }
  for (const match of line.matchAll(/scribble\s*:\s*([^\s<>]+)/gi)) {
    const named = match[1] ?? '';
    // `scribble:k3f9 -->` names k3f9, as does `scribble:k3f9-->`.
    if (ids.has(named) || ids.has(named.replace(/-+>?$/, ''))) {
      return true;
    }
  }
  return false;
}

/** The id of a well-formed marker line, else undefined. */
export function markerId(line: string): string | undefined {
  return EXACT.exec(line)?.[1];
}

/** `\n` line endings. */
export function normalizeEol(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/**
 * The body a composite shows for a file's text: without byte order mark
 * (before or after the front matter) and front matter, with `\n` line endings. A front matter block that cannot be
 * read is hidden all the same, and kept when the file is written back
 * (see `restoreFile`); one without a closing fence is no front matter, so
 * the whole text is the body.
 */
export function compositeBody(fileText: string): string {
  const text = fileText.startsWith(BOM) ? fileText.slice(1) : fileText;
  const body = splitFrontMatter(text).body;
  // A byte order mark after front matter is no text either. Taken out
  // here, so the view and the base of a save are the same text.
  return normalizeEol(body.startsWith(BOM) ? body.slice(1) : body);
}

/**
 * The composite text of the scribbles, in order (see the layout above).
 * Refuses a body with a marker-like line, and an id that cannot be written
 * in a marker.
 */
export function serializeComposite(
  segments: readonly CompositeInput[],
): SerializeResult {
  let text = '';
  const ids = new Set(segments.map((segment) => segment.id));
  for (const segment of segments) {
    if (!isMarkerId(segment.id)) {
      return {
        ok: false,
        id: segment.id,
        title: segment.title,
        line: -1,
        reason: 'badId',
      };
    }
    const body = normalizeEol(
      segment.text.startsWith(BOM) ? segment.text.slice(1) : segment.text,
    );
    const line = body
      .split('\n')
      .findIndex((candidate) => isMarkerLike(candidate, ids));
    if (line >= 0) {
      return {
        ok: false,
        id: segment.id,
        title: segment.title,
        line,
        reason: 'markerInBody',
      };
    }
    text += `${markerLine(segment.id)}\n${body}\n`;
  }
  return { ok: true, text };
}

interface MarkerAt {
  line: number;
  /** The id of a well-formed marker of a scribble in the composite. */
  id?: string;
  /** The id a broken or unknown marker names, if any. */
  named?: string;
}

/**
 * Parses an edited composite back into segments. `expectedIds` are the
 * scribbles it showed, in order: every one must have exactly one
 * well-formed marker, in that order, with no text above the first.
 * `base` (the bodies as shown, by id) lets a `removed` error carry a fix
 * when the scribble's text is unchanged right above the next marker.
 * Errors are sorted by line.
 */
export function parseComposite(
  text: string,
  expectedIds: readonly string[],
  base?: ReadonlyMap<string, string>,
): ParseResult {
  const lines = normalizeEol(text).split('\n');
  const position = new Map(expectedIds.map((id, index) => [id, index]));
  const expected = new Set(expectedIds);
  const markers: MarkerAt[] = [];
  lines.forEach((line, index) => {
    if (!isMarkerLike(line, expected)) {
      return;
    }
    const id = markerId(line);
    if (id !== undefined && position.has(id)) {
      markers.push({ line: index, id });
    } else {
      const named = id ?? namedIn(line);
      markers.push(
        named === undefined ? { line: index } : { line: index, named },
      );
    }
  });

  const errors: CompositeError[] = [];
  const found = new Set(
    markers.flatMap((marker) => (marker.id === undefined ? [] : [marker.id])),
  );
  const seen = new Set<string>();
  /** Expected ids passed over; reported when they turn up later. */
  const skipped = new Set<string>();
  /** Expected ids that a broken marker names. */
  const broken = new Set<string>();
  const starts: { id: string; line: number }[] = [];
  // Worked out once, so the walk below stays linear in the markers.
  /** The index of the last well-formed marker of each id. */
  const lastGood = new Map<string, number>();
  /** The index of the last broken marker that names each id. */
  const lastBroken = new Map<string, number>();
  /** The index of the first well-formed marker after each index. */
  const nextGood: (number | undefined)[] = [];
  let ahead: number | undefined;
  for (let index = markers.length - 1; index >= 0; index--) {
    nextGood[index] = ahead;
    const marker = markers[index] as MarkerAt;
    if (marker.id !== undefined) {
      ahead = index;
    }
  }
  markers.forEach((marker, index) => {
    if (marker.id !== undefined) {
      lastGood.set(marker.id, index);
    } else if (marker.named !== undefined) {
      lastBroken.set(marker.named, index);
    }
  });
  /** Whether a broken marker after `index` names `id`. */
  const laterBroken = (index: number, id: string) =>
    (lastBroken.get(id) ?? -1) > index;
  /** Whether a well-formed marker after `index` is `id`'s. */
  const laterGood = (index: number, id: string) =>
    (lastGood.get(id) ?? -1) > index;
  let next = 0;
  /** The line and id of the last marker taken as a segment start. */
  let previousLine = -1;
  let previousId: string | undefined;

  markers.forEach((marker, index) => {
    if (marker.id === undefined) {
      // A broken marker takes the next scribble's place when nothing else
      // can: that scribble has no marker anywhere, and the next good
      // marker is the one after it (or there is none, at the end).
      const slot = expectedIds[next];
      const after = nextGood[index];
      const following = after === undefined ? undefined : markers[after];
      const fits =
        slot !== undefined &&
        !found.has(slot) &&
        // A name of no scribble here is a typo in this marker's id.
        (marker.named === undefined ||
          marker.named === slot ||
          !position.has(marker.named)) &&
        (following
          ? following.id === expectedIds[next + 1]
          : next === expectedIds.length - 1);
      if (fits) {
        const line = lines[marker.line] ?? '';
        const error: CompositeError = {
          kind: 'malformed',
          line: marker.line,
          id: slot,
        };
        if (hasText(line, marker.named)) {
          error.joined = true;
        }
        const fix = restoreMarker(line, marker.line, slot, marker.named);
        if (fix) {
          error.fix = fix;
        }
        errors.push(error);
        starts.push({ id: slot, line: marker.line });
        seen.add(slot);
        previousLine = marker.line;
        previousId = slot;
        next++;
        return;
      }
      const isWellFormed = markerId(lines[marker.line] ?? '') !== undefined;
      if (marker.named !== undefined && position.has(marker.named)) {
        // Said once: not also as removed.
        broken.add(marker.named);
        const error: CompositeError = {
          kind: 'malformed',
          line: marker.line,
          id: marker.named,
        };
        if (hasText(lines[marker.line] ?? '', marker.named)) {
          error.joined = true;
        }
        errors.push(error);
      } else {
        errors.push({
          kind: isWellFormed ? 'unknown' : 'malformed',
          line: marker.line,
        });
      }
      return;
    }
    const id = marker.id;
    if (seen.has(id)) {
      errors.push({ kind: 'duplicated', line: marker.line, id });
      return;
    }
    const at = position.get(id) as number;
    if (at < next) {
      // Passed over earlier: it moved down.
      errors.push({ kind: 'reordered', line: marker.line, id });
      skipped.delete(id);
      seen.add(id);
      return;
    }
    const missing = expectedIds.slice(next, at);
    for (const gone of missing) {
      if (laterGood(index, gone)) {
        skipped.add(gone);
        continue;
      }
      if (broken.has(gone) || laterBroken(index, gone)) {
        continue;
      }
      const error: CompositeError = {
        kind: 'removed',
        line: marker.line,
        id: gone,
      };
      if (missing.length === 1) {
        placeRemoved(error, lines, previousLine, marker.line, base, previousId);
      }
      errors.push(error);
    }
    starts.push({ id, line: marker.line });
    seen.add(id);
    previousLine = marker.line;
    previousId = id;
    next = at + 1;
  });

  // Markers missing at the end.
  const end = lines.length - 1;
  const missing = expectedIds
    .slice(next)
    .filter((id) => !seen.has(id) && !skipped.has(id) && !broken.has(id));
  for (const gone of missing) {
    const error: CompositeError = { kind: 'removed', line: end, id: gone };
    if (missing.length === 1 && expectedIds.length - next === 1) {
      placeRemoved(error, lines, previousLine, lines.length, base, previousId);
    }
    errors.push(error);
  }

  const first = markers[0];
  const prefix = first
    ? lines
        .slice(0, first.line)
        .map((line) => `${line}\n`)
        .join('')
    : text;
  // Text above a removed first marker is that scribble's, not stray text.
  const firstIsKept =
    expectedIds[0] !== undefined && starts[0]?.id === expectedIds[0];
  if (prefix !== '' && (firstIsKept || expectedIds.length === 0)) {
    errors.push({ kind: 'textBeforeFirst', line: 0 });
  }
  if (errors.length > 0) {
    errors.sort((a, b) => a.line - b.line);
    return { ok: false, errors };
  }

  const segments = starts.map((start, index): ParsedSegment => {
    const stop = starts[index + 1]?.line ?? lines.length;
    // Lines between the marker and the next marker, each with its line
    // break; then the layout's line break goes.
    const region = lines.slice(start.line + 1, stop).join('\n');
    const withBreaks = stop === lines.length ? region : `${region}\n`;
    const body = withBreaks.endsWith('\n')
      ? withBreaks.slice(0, -1)
      : withBreaks;
    return { id: start.id, text: body, line: start.line };
  });
  return { ok: true, segments };
}

/**
 * Whether a damaged marker line holds more than the marker's remains: text
 * besides `<!--`, `scribble`, the id it names, `:`, `-->` and whitespace.
 */
function hasText(line: string, named: string | undefined): boolean {
  const exact = named === undefined ? -1 : line.indexOf(markerLine(named));
  if (exact >= 0 && named !== undefined) {
    return (
      `${line.slice(0, exact)}${line.slice(exact + markerLine(named).length)}`.trim() !==
      ''
    );
  }
  let rest = line.replace(/scribble/i, '');
  if (named !== undefined) {
    rest = rest.replace(named, '');
  }
  return !/^[\s<!:>-]*$/.test(rest);
}

/**
 * Restores the damaged marker line of `id`, without taking out any text:
 * a line with nothing but the marker's remains becomes the marker; a line
 * that holds the intact marker and text (a line joined onto it, text
 * typed after it) is split, the text on lines of its own above or below.
 * Undefined when the text cannot be told apart from the marker.
 */
function restoreMarker(
  line: string,
  index: number,
  id: string,
  named: string | undefined,
): MarkerFix | undefined {
  const marker = markerLine(id);
  const at = line.indexOf(marker);
  if (at >= 0) {
    const before = line.slice(0, at);
    const after = line.slice(at + marker.length);
    const parts = [
      ...(before.trim() === '' ? [] : [before]),
      marker,
      ...(after.trim() === '' ? [] : [after]),
    ];
    return { line: index, replace: true, text: parts.join('\n') };
  }
  return hasText(line, named)
    ? undefined
    : { line: index, replace: true, text: marker };
}

/**
 * Gives a removed marker a fix (see `removedFix`), or, when what is left of
 * the marker is right above the scribble's text (`<!-- scrib -->`, an
 * emptied comment), points the error at that line instead: restoring the
 * marker below it would save those remains into the scribble above.
 */
function placeRemoved(
  error: CompositeError,
  lines: readonly string[],
  previousLine: number,
  nextLine: number,
  base: ReadonlyMap<string, string> | undefined,
  previousId: string | undefined,
): void {
  const fix =
    error.id === undefined
      ? undefined
      : removedFix(lines, previousLine, nextLine, error.id, base);
  if (!fix) {
    return;
  }
  const above = fix.line - 1;
  const line = lines[above] ?? '';
  // The last line of the scribble above, as shown, is its own text.
  const ownLast =
    previousId === undefined
      ? undefined
      : base?.get(previousId)?.split('\n').pop();
  if (above > previousLine && /<!--|-->/.test(line) && line !== ownLast) {
    error.line = above;
    error.remains = true;
    return;
  }
  error.fix = fix;
}

/**
 * Where a removed marker goes back: right above the scribble's unchanged
 * text, when that text ends the region between the previous marker and
 * the next one and starts a line. Undefined when it is not that clear: an
 * empty body, edited text, or text that does not end the region.
 */
function removedFix(
  lines: readonly string[],
  previousLine: number,
  nextLine: number,
  id: string,
  base: ReadonlyMap<string, string> | undefined,
): MarkerFix | undefined {
  const text = base?.get(id);
  if (text === undefined || text === '') {
    return undefined;
  }
  const own = text.split('\n');
  // The segment's lines: its body, then the layout's line break, which
  // leaves an empty last line of the body split above the next marker (or
  // the document's empty last line, at the end).
  const atEnd = nextLine >= lines.length;
  const regionEnd = atEnd ? lines.length - 1 : nextLine;
  const start = regionEnd - own.length;
  if (start <= previousLine) {
    return undefined;
  }
  for (let i = 0; i < own.length; i++) {
    if (lines[start + i] !== own[i]) {
      return undefined;
    }
  }
  if (atEnd && lines[lines.length - 1] !== '') {
    return undefined;
  }
  return { line: start, replace: false, text: markerLine(id) };
}

/** A conflict: the segment changed in the composite and on disk. */
export interface Conflict {
  id: string;
  /** `changed`: the file's body differs from the one shown; `missing`: no file. */
  reason: 'changed' | 'missing';
}

/** A segment as the composite last read or wrote it. */
export interface BaseSegment extends Segment {
  /**
   * The body on disk at that moment, when it differs from `text`: after a
   * save that had to adjust the text (see `restoreFile`).
   */
  disk?: string;
}

export type SavePlan =
  { ok: true; writes: Segment[] } | { ok: false; conflicts: Conflict[] };

/**
 * Three-way plan of a composite save. `base` holds the segments as the
 * composite read them, `edited` the parsed segments being saved (same ids,
 * same order), `current` the bodies on disk now (undefined: no file), for
 * at least every changed segment. A segment the composite did not change
 * is never written, whatever happened on disk. A changed one whose file
 * already holds the edited text is not written either. A changed one whose
 * file changed otherwise is a conflict, and with any conflict nothing is written.
 */
export function planCompositeSave(
  base: readonly BaseSegment[],
  edited: readonly Segment[],
  current: ReadonlyMap<string, string | undefined>,
): SavePlan {
  const byId = new Map(base.map((segment) => [segment.id, segment]));
  const writes: Segment[] = [];
  const conflicts: Conflict[] = [];
  for (const segment of edited) {
    const before = byId.get(segment.id);
    if (!before) {
      throw new Error(`Segment ${segment.id} is not in the composite`);
    }
    if (segment.text === before.text) {
      continue;
    }
    const now = current.get(segment.id);
    if (now === segment.text) {
      // On disk already (the same change made elsewhere): nothing to do.
      continue;
    }
    if (now === undefined) {
      conflicts.push({ id: segment.id, reason: 'missing' });
    } else if (now !== (before.disk ?? before.text)) {
      conflicts.push({ id: segment.id, reason: 'changed' });
    } else {
      writes.push({ id: segment.id, text: segment.text });
    }
  }
  return conflicts.length > 0 ? { ok: false, conflicts } : { ok: true, writes };
}

/**
 * A file's new text with `body` (from a composite, `\n` line endings) in
 * place of its body. The byte order mark and front matter stay byte for
 * byte, the body gets the file's line endings and ends as `body` does (the view
 * shows a body's last line breaks as they are). Text that would open with a `---` fence in a
 * file without front matter gets a blank line in front, so it stays text,
 * and a body after front matter that ended the file without a line break
 * starts on a line of its own.
 */
export function restoreFile(fileText: string, body: string): string {
  // A file without any line break gets `\n`, as `detectEol` says.
  const eol = detectEol(
    fileText.startsWith(BOM) ? fileText.slice(1) : fileText,
  );
  // The end as in the view: the view shows a body's last line breaks as
  // they are, so a line break typed there is the writer's.
  let next = normalizeEol(body);
  if (eol !== '\n') {
    next = next.replace(/\n/g, eol);
  }
  return replaceBody(fileText, next);
}

/** Text that moved from one scribble into the next or the one before. */
export interface TextMove {
  from: string;
  to: string;
}

/**
 * The places where an edit only moved the boundary between two adjacent
 * scribbles: both changed, and together they read exactly as before (a
 * marker moved up or down, text cut at the end of one and pasted at the
 * start of the next). Such a save is fine, but may be an accident.
 * `base` and `edited` are in the same order.
 */
export function boundaryMoves(
  base: readonly Segment[],
  edited: readonly Segment[],
): TextMove[] {
  const moves: TextMove[] = [];
  for (let i = 0; i + 1 < edited.length; i++) {
    const [a, b] = [edited[i], edited[i + 1]];
    const [a0, b0] = [base[i], base[i + 1]];
    if (!a || !b || !a0 || !b0 || a.id !== a0.id || b.id !== b0.id) {
      continue;
    }
    if (
      a.text !== a0.text &&
      b.text !== b0.text &&
      `${a.text}\n${b.text}` === `${a0.text}\n${b0.text}`
    ) {
      moves.push(
        a.text.length < a0.text.length
          ? { from: a.id, to: b.id }
          : { from: b.id, to: a.id },
      );
    }
  }
  return moves;
}

/**
 * Whether two lists of segments differ at most in the line breaks that
 * end their bodies: such a difference is no reason to read a view again.
 */
export function sameIgnoringTrailingBreaks(
  a: readonly Segment[],
  b: readonly Segment[],
): boolean {
  const trim = (text: string) => text.replace(/\n+$/, '');
  return (
    a.length === b.length &&
    a.every((segment, index) => {
      const other = b[index];
      return (
        other !== undefined &&
        other.id === segment.id &&
        trim(other.text) === trim(segment.text)
      );
    })
  );
}

/** Where a line of a composite falls: in which segment, at which body line. */
export interface SegmentPosition {
  id: string;
  /** 0-based line of the segment's marker. */
  markerLine: number;
  /** 0-based line in the body; -1 on the marker line itself. */
  bodyLine: number;
}

/**
 * The segment a 0-based `line` of a composite belongs to: the nearest
 * marker at or above it of a scribble in `ids` (the view's, in order; all
 * markers count when undefined). A damaged marker that still names one
 * counts as that scribble's. Undefined above the first marker, and where
 * the markers do not say for sure: below a marker-like line that names no
 * scribble of the view, in a segment whose marker is doubled or out of
 * order, or where a marker was removed between this marker and the next,
 * so the line may be another scribble's text. `base` is as for
 * `parseComposite`.
 */
export function segmentAt(
  text: string,
  line: number,
  ids?: readonly string[],
  base?: ReadonlyMap<string, string>,
): SegmentPosition | undefined {
  const lines = normalizeEol(text).split('\n');
  const known = ids && new Set(ids);
  const has = (id: string | undefined): id is string =>
    id !== undefined && (!known || known.has(id));
  let found: SegmentPosition | undefined;
  for (let i = Math.min(line, lines.length - 1); i >= 0 && !found; i--) {
    const candidate = lines[i] ?? '';
    const exact = markerId(candidate);
    if (exact === undefined && !isMarkerLike(candidate, known)) {
      continue;
    }
    const id = exact ?? namedIn(candidate);
    if (!has(id)) {
      return undefined;
    }
    found = { id, markerLine: i, bodyLine: line === i ? -1 : line - i - 1 };
  }
  if (!found || !ids) {
    return found;
  }
  const parsed = parseComposite(text, ids, base);
  if (parsed.ok) {
    return found;
  }
  const start = found.markerLine;
  const next = lines.findIndex(
    (candidate, index) => index > start && isMarkerLike(candidate, known),
  );
  const end = next < 0 ? lines.length - 1 : next;
  const id = found.id;
  const unsure = parsed.errors.some((error) =>
    error.kind === 'removed'
      ? error.line > start && error.line <= end
      : error.line === start &&
        !(error.kind === 'malformed' && error.id === id),
  );
  return unsure ? undefined : found;
}

/** The segments' marker lines and the lines they span, for folding. */
export function segmentRanges(
  text: string,
  ids?: ReadonlySet<string>,
): { id: string; start: number; end: number }[] {
  const lines = normalizeEol(text).split('\n');
  const ranges: { id: string; start: number; end: number }[] = [];
  lines.forEach((line, index) => {
    const id = markerId(line);
    if (id === undefined || (ids && !ids.has(id))) {
      return;
    }
    const last = ranges[ranges.length - 1];
    if (last) {
      last.end = index - 1;
    }
    ranges.push({ id, start: index, end: lines.length - 1 });
  });
  const last = ranges[ranges.length - 1];
  if (last && lines[lines.length - 1] === '' && last.end > last.start) {
    // The text's empty last line, after its final line break.
    last.end--;
  }
  return ranges;
}

/**
 * The message for a marker problem, for diagnostics and refused saves.
 * `title` names a scribble by id.
 */
export function describeCompositeError(
  error: CompositeError,
  title: (id: string) => string,
): string {
  const name = error.id === undefined ? undefined : `'${title(error.id)}'`;
  switch (error.kind) {
    case 'removed':
      return error.remains
        ? `The marker for ${name ?? 'a scribble'} was removed, and this line looks like what is left of it. Remove this line and restore the marker, or revert, to save this view.`
        : `The marker for ${name ?? 'a scribble'} was removed. Restore it to save this view.`;
    case 'malformed':
      if (name && error.joined) {
        return `Text was joined onto the marker line for ${name}. Put the text on a line of its own to save this view.`;
      }
      return name
        ? `The marker for ${name} was changed. Restore it to save this view.`
        : 'This line looks like a Scroll marker but is not one. Remove it or restore the marker to save this view.';
    case 'duplicated':
      return `The marker for ${name ?? 'a scribble'} appears twice. Remove the extra one to save this view.`;
    case 'reordered':
      return `The marker for ${name ?? 'a scribble'} was moved. Put it back to save this view; reorder scribbles in the outline.`;
    case 'unknown':
      return 'This marker names a scribble that is not in this view. Remove it to save this view.';
    case 'textBeforeFirst':
      return 'The text above the first marker belongs to no scribble. Move it below a marker to save this view.';
  }
}

/**
 * The scribbles a composite over `selection` (section and node ids) shows,
 * in outline order: a section brings all its scribbles, a scribble itself
 * and its subtree; each scribble once. The Trash brings nothing; scribbles
 * excluded from export are shown (the Scroll is for editing). `unknown`
 * lists the selected ids that are not in the outline.
 */
export function compositeMembers(
  sections: Manifest['sections'],
  selection: readonly string[],
): { ids: string[]; unknown: string[] } {
  const ids: string[] = [];
  const unknown: string[] = [];
  const seen = new Set<string>();
  const add = (node: ScribbleNode): void => {
    if (!seen.has(node.id)) {
      seen.add(node.id);
      ids.push(node.id);
    }
    for (const child of node.children ?? []) {
      add(child);
    }
  };
  for (const root of selectionRoots(sections, selection)) {
    if (root.kind === 'unknown') {
      unknown.push(root.id);
    } else if (root.section.kind === 'trash') {
      continue;
    } else if (root.kind === 'section') {
      root.section.children.forEach(add);
    } else {
      add(root.node);
    }
  }
  return { ids, unknown };
}

/**
 * The words of a Scroll as you type: the sum of its scribbles' words, each
 * counted on its own (as the outline counts them), and a scribble whose
 * text is the same as at the last count is not counted again. Keep one per
 * Scroll.
 */
export class ScrollWordCount {
  /** Words per scribble text, from the last count. */
  private known = new Map<string, number>();

  constructor(private readonly count: (text: string) => number = countWords) {}

  words(text: string): number {
    const segments: string[] = [];
    let current: string[] = [];
    for (const line of normalizeEol(text).split('\n')) {
      if (markerId(line) === undefined) {
        current.push(line);
      } else {
        segments.push(current.join('\n'));
        current = [];
      }
    }
    segments.push(current.join('\n'));
    const next = new Map<string, number>();
    let total = 0;
    for (const segment of segments) {
      const words =
        next.get(segment) ?? this.known.get(segment) ?? this.count(segment);
      next.set(segment, words);
      total += words;
    }
    this.known = next;
    return total;
  }
}
