/**
 * Placing a reviewed document's changes and comments in a scribble as it
 * is now (see docs/review.md), as CriticMarkup.
 *
 * `reviewAlign.ts` gives them in words of the scribble's text as the
 * export read it. The third alignment lines those words up with the
 * scribble's text now (unsaved edits included), so a change whose words
 * are all still there lands, and one whose words changed is listed.
 *
 * A mark never crosses a block, never holds or cuts another mark, and
 * never goes into code, a link's destination, HTML, an attribute block,
 * front matter or a wikilink's brackets. A change that cuts through
 * formatting is widened to the whole of it when that takes in no other
 * words, otherwise listed. Before anything is given back, rejecting every
 * new mark must give the text as it is now, byte for byte, with no mark
 * broken that wasn't: if not, nothing in the scribble is placed.
 */
import {
  type CriticKind,
  type CriticMark,
  findMarks,
  formatNote,
  markTextProblem,
} from './critic';
import type { CriticExport } from './manifest/types';
import { type MdWord, markdownWords } from './markdownWords';
import {
  type BodyComment,
  type BodyEdit,
  type ScribbleReview,
  type Unplaced,
  type UnplacedReason,
  criticReading,
} from './reviewAlign';
import type { TextChange } from './textEdit';
import { detectEol } from './util';
import { diffWords, normalizeWord } from './wordDiff';

/** What placing a scribble's review gives. */
export interface PlacedReview {
  /** The scribble's text with the new marks; as given when none. */
  text: string;
  /** The same, as changes to the text given, in order. */
  changes: TextChange[];
  insertions: number;
  deletions: number;
  substitutions: number;
  comments: number;
  /** Of the changes placed, how many were made without tracking. */
  untracked: number;
  /** Who made the changes and comments placed, in order of appearance. */
  authors: string[];
  unplaced: Unplaced[];
}

/** A piece of new text: at a point (`start === end`) or over a range. */
interface Piece {
  start: number;
  end: number;
  /** What the range becomes: `before` + mark + `after`. */
  before: string;
  mark: string;
  after: string;
  kind: CriticKind;
  /** Order among pieces at one point. */
  order: number;
}

/** Where a piece goes among others at its point: 1 in its paragraph. */
function side(piece: Piece): number {
  return /^[\r\n]/.test(piece.after) ? 0 : /^[\r\n]/.test(piece.before) ? 2 : 1;
}

/** Characters a substitution's two sides may share at their end. */
const CLOSING = /[.,;:!?\u2026"'\u2019\u201d)\]]/;
/** And at their start. */
const OPENING = /["'\u2018\u201c([]/;

/**
 * Places `review` in `current`, the scribble's text now. `critic` is how
 * the export read the scribble's marks.
 */
export function placeReview(
  review: ScribbleReview,
  current: string,
  critic: CriticExport,
): PlacedReview {
  const result: PlacedReview = {
    text: current,
    changes: [],
    insertions: 0,
    deletions: 0,
    substitutions: 0,
    comments: 0,
    untracked: 0,
    authors: [],
    unplaced: [...review.unplaced],
  };
  const now = markdownWords(current, { critic: criticReading(critic) });
  /** A blank line as the scribble writes it. */
  const paragraphBreak = detectEol(current).repeat(2);
  const F = now.words;
  const B = review.body.words;
  const fOf = new Map<number, number>(
    diffWords(
      B.map((word) => normalizeWord(word.text)),
      F.map((word) => normalizeWord(word.text)),
    ),
  );
  const scan = findMarks(current);
  const existing: { start: number; end: number }[] = [
    ...scan.marks,
    ...scan.broken,
  ];
  const constructs = now.constructs.filter(
    (construct) =>
      !scan.marks.some(
        (mark) => mark.start === construct.start && mark.end === construct.end,
      ),
  );
  const pieces: Piece[] = [];
  /** What each piece came from, to count it or list it. */
  const sources: (
    { kind: 'edit'; edit: BodyEdit } | { kind: 'comment'; comment: BodyComment }
  )[] = [];
  const add = (piece: Piece, source: (typeof sources)[number]): void => {
    pieces.push(piece);
    sources.push(source);
  };
  const touchesMark = (start: number, end: number): boolean =>
    existing.some((mark) =>
      start === end
        ? mark.start < start && start < mark.end
        : mark.start < end && start < mark.end,
    );
  const touchesPiece = (start: number, end: number): boolean =>
    pieces.some((piece) =>
      piece.start === piece.end
        ? start < piece.start && piece.start < end
        : start === end
          ? piece.start < start && start < piece.end
          : piece.start < end && start < piece.end,
    );

  /** Moves a point out of markup, forward (after a word) or back. */
  const snap = (at: number, forward: boolean): number => {
    let point = at;
    for (let moved = true; moved;) {
      moved = false;
      for (const construct of constructs) {
        if (construct.start < point && point < construct.end) {
          const inner = construct.atomic ? undefined : construct.inner;
          if (forward && (!inner || point >= inner[1])) {
            point = construct.end;
            moved = true;
          } else if (!forward && (!inner || point <= inner[0])) {
            point = construct.start;
            moved = true;
          }
        }
      }
    }
    return point;
  };

  /**
   * Widens `[start, end)` to the whole of any markup it cuts through.
   * `free`: as far as it takes; otherwise undefined when that takes in a
   * word not in `words`.
   */
  const widen = (
    start: number,
    end: number,
    words: ReadonlySet<number>,
    free: boolean,
  ): { start: number; end: number } | undefined => {
    let from = start;
    let to = end;
    for (let moved = true; moved;) {
      moved = false;
      for (const construct of constructs) {
        const cuts =
          construct.start < to &&
          from < construct.end &&
          !(from <= construct.start && construct.end <= to);
        if (!cuts) {
          continue;
        }
        const inner = construct.atomic ? undefined : construct.inner;
        if (inner && inner[0] <= from && to <= inner[1]) {
          continue;
        }
        from = Math.min(from, construct.start);
        to = Math.max(to, construct.end);
        moved = true;
      }
    }
    if (!free) {
      const extra = F.some(
        (word, f) => !words.has(f) && word.start < to && from < word.end,
      );
      if (extra) {
        return undefined;
      }
    }
    return { start: from, end: to };
  };

  const unplace = (
    reason: UnplacedReason,
    item: { edit: BodyEdit } | { comment: BodyComment },
  ): void => {
    result.unplaced.push(unplacedOf(item, reason));
  };

  // Changes.
  for (const edit of review.edits) {
    if (edit.from === edit.to) {
      const placed = placeInsertion(edit);
      if (typeof placed === 'string') {
        unplace(placed, { edit });
      } else {
        add(placed, { kind: 'edit', edit });
      }
      continue;
    }
    const placed = placeRange(edit);
    if (typeof placed === 'string') {
      unplace(placed, { edit });
    } else {
      add(placed, { kind: 'edit', edit });
    }
  }

  function placeInsertion(edit: BodyEdit): Piece | UnplacedReason {
    const text = cleanText(edit.insert);
    if (markTextProblem(text, 'insertion')) {
      return 'characters';
    }
    if (edit.paragraph) {
      return placeParagraph(edit, text);
    }
    const anchorB = edit.side === 'after' ? edit.from - 1 : edit.from;
    const otherB = edit.side === 'after' ? edit.from : edit.from - 1;
    const fa = fOf.get(anchorB);
    if (fa === undefined) {
      return 'changed';
    }
    const anchor = F[fa] as MdWord;
    // The other neighbour, in the anchor's block, must still be next to it.
    const otherInBlock = B[otherB]?.block === B[anchorB]?.block;
    const fNeighbour = edit.side === 'after' ? fa + 1 : fa - 1;
    const neighbour = F[fNeighbour];
    if (otherInBlock && B[otherB]) {
      if (fOf.get(otherB) !== fNeighbour || neighbour?.block !== anchor.block) {
        return 'changed';
      }
    } else if (neighbour?.block === anchor.block) {
      return 'changed';
    }
    if (anchor.code) {
      return 'place';
    }
    const previous = edit.side === 'after' ? anchor : neighbour;
    const next = edit.side === 'after' ? neighbour : anchor;
    const sameBlock = (word: MdWord | undefined): word is MdWord =>
      word !== undefined && word.block === anchor.block;
    let piece: Piece | undefined;
    if (sameBlock(next)) {
      const at = snap(next.start, false);
      const gap = sameBlock(previous)
        ? current.slice(snap(previous.end, true), at)
        : ' ';
      if (/^[ \t]+$/.test(gap) || !sameBlock(previous)) {
        piece = point(at, `{++${text} ++}`, 'insertion', 0);
      }
    }
    if (!piece && sameBlock(previous)) {
      piece = point(snap(previous.end, true), `{++ ${text}++}`, 'insertion', 0);
    }
    if (!piece) {
      return 'changed';
    }
    if (touchesMark(piece.start, piece.end)) {
      return 'mark';
    }
    return piece;
  }

  function placeParagraph(
    edit: BodyEdit,
    text: string,
  ): Piece | UnplacedReason {
    const fa = edit.from > 0 ? fOf.get(edit.from - 1) : fOf.get(0);
    if (fa === undefined) {
      return 'changed';
    }
    const block = now.blocks[(F[fa] as MdWord).block];
    if (!block?.top) {
      return 'place';
    }
    // Several new paragraphs in a row keep their order.
    const order = sources.filter(
      (source) => source.kind === 'edit' && source.edit.paragraph,
    ).length;
    return edit.from > 0
      ? {
          start: block.end,
          end: block.end,
          before: paragraphBreak,
          mark: `{++${text}++}`,
          after: '',
          kind: 'insertion',
          order,
        }
      : {
          start: block.start,
          end: block.start,
          before: '',
          mark: `{++${text}++}`,
          after: paragraphBreak,
          kind: 'insertion',
          order,
        };
  }

  function placeRange(edit: BodyEdit): Piece | UnplacedReason {
    const fs: number[] = [];
    for (let b = edit.from; b < edit.to; b++) {
      const f = fOf.get(b);
      if (
        f === undefined ||
        (fs.length > 0 && f !== (fs.at(-1) as number) + 1) ||
        F[f]?.block !== F[fs[0] ?? f]?.block
      ) {
        return 'changed';
      }
      fs.push(f);
    }
    const first = F[fs[0] as number] as MdWord;
    const last = F[fs.at(-1) as number] as MdWord;
    let start = first.start;
    let end = last.end;
    let insert = cleanText(edit.insert);
    // `{~~cold~>warm~~}.` rather than `{~~cold.~>warm.~~}`.
    if (insert !== '') {
      ({ start, end, insert } = trimShared(first, last, start, end, insert));
    }
    const kind: CriticKind = insert === '' ? 'deletion' : 'substitution';
    if (markTextProblem(insert, kind)) {
      return 'characters';
    }
    if (touchesMark(start, end)) {
      return 'mark';
    }
    const wide = widen(start, end, new Set(fs), false);
    if (!wide) {
      return 'markup';
    }
    if (touchesMark(wide.start, wide.end)) {
      return 'mark';
    }
    const old = current.slice(wide.start, wide.end);
    if (markTextProblem(old, kind) || /\n[ \t]*\n/.test(old)) {
      return markTextProblem(old, kind) ? 'characters' : 'place';
    }
    return {
      start: wide.start,
      end: wide.end,
      before: '',
      mark: kind === 'deletion' ? `{--${old}--}` : `{~~${old}~>${insert}~~}`,
      after: '',
      kind,
      order: 0,
    };
  }

  /**
   * Leaves punctuation both sides of a substitution share at either end
   * out of it, when each is a character of its own in the text.
   */
  function trimShared(
    first: MdWord,
    last: MdWord,
    start: number,
    end: number,
    insert: string,
  ): { start: number; end: number; insert: string } {
    let from = start;
    let to = end;
    let text = insert;
    let tail = last.chars.length - 1;
    while (text.length > 1 && tail > 0) {
      const char = text.at(-1) as string;
      const span = last.chars[tail] as [number, number];
      if (
        !CLOSING.test(char) ||
        span[1] !== to ||
        current.slice(span[0], span[1]) !== char ||
        (first === last && tail === 0)
      ) {
        break;
      }
      to = span[0];
      text = text.slice(0, -1);
      tail--;
    }
    let head = 0;
    while (text.length > 1 && head < first.chars.length - 1) {
      const char = text[0] as string;
      const span = first.chars[head] as [number, number];
      if (
        !OPENING.test(char) ||
        span[0] !== from ||
        current.slice(span[0], span[1]) !== char ||
        (first === last && head >= tail)
      ) {
        break;
      }
      from = span[1];
      text = text.slice(1);
      head++;
    }
    return from < to
      ? { start: from, end: to, insert: text }
      : { start, end, insert };
  }

  // Comments: one range, one highlight; the others on it go right after.
  const highlighted = new Map<string, number>();
  for (const comment of review.comments) {
    const placed = placeComment(comment);
    if (typeof placed === 'string') {
      unplace(placed, { comment });
    } else {
      add(placed, { kind: 'comment', comment });
    }
  }

  function placeComment(comment: BodyComment): Piece | UnplacedReason {
    const note = formatNote(cleanText(comment.note), comment.author);
    if (markTextProblem(note, 'comment')) {
      return 'characters';
    }
    const fs: number[] = [];
    for (let b = comment.from; b < comment.to; b++) {
      const f = fOf.get(b);
      if (f !== undefined) {
        fs.push(f);
      }
    }
    const firstB = comment.from;
    const lastB = comment.to - 1;
    const range =
      comment.to > comment.from &&
      fOf.has(firstB) &&
      fOf.has(lastB) &&
      F[fOf.get(firstB) as number]?.block === F[fOf.get(lastB) as number]?.block
        ? widen(
            (F[fOf.get(firstB) as number] as MdWord).start,
            (F[fOf.get(lastB) as number] as MdWord).end,
            new Set(),
            true,
          )
        : undefined;
    if (comment.to > comment.from && !range) {
      return 'changed';
    }
    let at: number;
    if (range) {
      const key = `${range.start}:${range.end}`;
      const text = current.slice(range.start, range.end);
      const free =
        !touchesMark(range.start, range.end) &&
        !touchesPiece(range.start, range.end) &&
        !markTextProblem(text, 'highlight') &&
        !/\n[ \t]*\n/.test(text);
      if (free && !highlighted.has(key)) {
        highlighted.set(key, pieces.length);
        return {
          start: range.start,
          end: range.end,
          before: '',
          mark: `{==${text}==}{>>${note}<<}`,
          after: '',
          kind: 'highlight',
          order: 0,
        };
      }
      // A reply, or a range a mark is in: a comment right after it.
      at = range.end;
    } else {
      // At a point: after the word before it, or before the first.
      const before = comment.from > 0 ? fOf.get(comment.from - 1) : undefined;
      const after = comment.from === 0 ? fOf.get(0) : undefined;
      if (before !== undefined) {
        at = snap((F[before] as MdWord).end, true);
      } else if (after !== undefined) {
        at = snap((F[after] as MdWord).start, false);
      } else {
        return 'changed';
      }
    }
    for (const mark of existing) {
      if (mark.start < at && at < mark.end) {
        at = mark.end;
      }
    }
    for (const piece of pieces) {
      if (piece.start < at && at < piece.end) {
        at = piece.end;
      }
    }
    if (touchesMark(at, at) || touchesPiece(at, at)) {
      return 'mark';
    }
    return point(at, `{>>${note}<<}`, 'comment', 1 + pieces.length);
  }

  // Overlapping pieces (two changes on one word): the later one is listed.
  const kept: number[] = [];
  pieces.forEach((piece, i) => {
    const clash = kept.some((k) => {
      const other = pieces[k] as Piece;
      return piece.start === piece.end || other.start === other.end
        ? (piece.start === piece.end &&
            other.start < piece.start &&
            piece.start < other.end) ||
            (other.start === other.end &&
              piece.start < other.start &&
              other.start < piece.end)
        : other.start < piece.end && piece.start < other.end;
    });
    if (clash) {
      const source = sources[i];
      if (source) {
        unplace(
          'mark',
          source.kind === 'edit'
            ? { edit: source.edit }
            : { comment: source.comment },
        );
      }
    } else {
      kept.push(i);
    }
  });
  if (kept.length === 0) {
    return result;
  }
  const order = [...kept].sort((x, y) => {
    const a = pieces[x] as Piece;
    const b = pieces[y] as Piece;
    return (
      a.start - b.start ||
      // At one point, a new paragraph before the block comes first and one
      // after the block last, so marks inside it stay in it.
      side(a) - side(b) ||
      // At one point, what goes in comes before a range starting there.
      Number(a.start !== a.end) - Number(b.start !== b.end) ||
      a.order - b.order ||
      x - y
    );
  });
  const changes: TextChange[] = order.map((i) => {
    const piece = pieces[i] as Piece;
    return {
      start: piece.start,
      end: piece.end,
      insert: piece.before + piece.mark + piece.after,
    };
  });
  const text = applyChanges(current, changes);
  const expected = expectedMarks(order.map((i) => pieces[i] as Piece));
  if (
    !passesCheck(current, text, expected, scan.marks.length, scan.broken.length)
  ) {
    for (const i of kept) {
      const source = sources[i];
      if (source) {
        unplace(
          'check',
          source.kind === 'edit'
            ? { edit: source.edit }
            : { comment: source.comment },
        );
      }
    }
    return result;
  }
  result.text = text;
  result.changes = mergeChanges(changes);
  const authors = new Set<string>();
  for (const i of kept) {
    const source = sources[i];
    if (source?.kind === 'edit') {
      const kind = (pieces[i] as Piece).kind;
      if (kind === 'insertion') {
        result.insertions++;
      } else if (kind === 'deletion') {
        result.deletions++;
      } else {
        result.substitutions++;
      }
      if (source.edit.untracked) {
        result.untracked++;
      }
      source.edit.authors.forEach((author) => authors.add(author));
    } else if (source) {
      result.comments++;
      if (source.comment.author) {
        authors.add(source.comment.author);
      }
    }
  }
  result.authors = [...authors];
  return result;
}

/** A piece of text going in at `at`. */
function point(
  at: number,
  mark: string,
  kind: CriticKind,
  order: number,
): Piece {
  return { start: at, end: at, before: '', mark, after: '', kind, order };
}

/**
 * The editor's text as a mark can hold it: soft hyphens and zero-width
 * characters left out, every run of whitespace one space.
 */
function cleanText(text: string): string {
  return text
    .replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function applyChanges(text: string, changes: readonly TextChange[]): string {
  let out = '';
  let at = 0;
  for (const change of changes) {
    out += text.slice(at, change.start) + change.insert;
    at = change.end;
  }
  return out + text.slice(at);
}

/** Changes at one point or touching, joined: still in order. */
function mergeChanges(changes: readonly TextChange[]): TextChange[] {
  const merged: TextChange[] = [];
  for (const change of changes) {
    const last = merged.at(-1);
    if (last && last.end === change.start) {
      last.end = change.end;
      last.insert += change.insert;
    } else {
      merged.push({ ...change });
    }
  }
  return merged;
}

/** Where each new mark must be in the new text, and its framing. */
interface Expected {
  start: number;
  end: number;
  kind: CriticKind;
  /** The text around the mark that goes with it (a paragraph's breaks). */
  before: number;
  after: number;
  /** Where its piece starts and ends in the text as it was. */
  oldStart: number;
  oldEnd: number;
}

function expectedMarks(pieces: readonly Piece[]): Expected[] {
  let shift = 0;
  return pieces.map((piece) => {
    const start = piece.start + shift + piece.before.length;
    const expected: Expected = {
      start,
      end: start + piece.mark.length,
      kind: piece.kind,
      before: piece.before.length,
      after: piece.after.length,
      oldStart: piece.start,
      oldEnd: piece.end,
    };
    shift +=
      piece.before.length +
      piece.mark.length +
      piece.after.length -
      (piece.end - piece.start);
    return expected;
  });
}

/**
 * The final check: each new mark read back where it was put, as the kind
 * it was meant to be; the marks there were still there; no mark broken
 * that wasn't; and rejecting the new marks, as read back, gives the text
 * as it was.
 */
function passesCheck(
  current: string,
  text: string,
  expected: readonly Expected[],
  marks: number,
  broken: number,
): boolean {
  const scan = findMarks(text);
  if (
    scan.marks.length !== marks + expected.length ||
    scan.broken.length > broken
  ) {
    return false;
  }
  const found: CriticMark[] = [];
  for (const want of expected) {
    const mark = scan.marks.find(
      (other) => other.start === want.start && other.end === want.end,
    );
    if (!mark || mark.kind !== want.kind) {
      return false;
    }
    found.push(mark);
  }
  let rejected = '';
  let at = 0;
  found.forEach((mark, i) => {
    const want = expected[i] as Expected;
    rejected += text.slice(at, mark.start - want.before) + rejectedText(mark);
    at = mark.end + want.after;
  });
  rejected += text.slice(at);
  return rejected === current;
}

/** What a mark leaves when rejected (its comment dropped). */
function rejectedText(mark: CriticMark): string {
  switch (mark.kind) {
    case 'insertion':
    case 'comment':
      return '';
    case 'deletion':
    case 'substitution':
    case 'highlight':
      return mark.text;
  }
}

/** An edit or comment as the report lists it. */
export function unplacedOf(
  item: { edit: BodyEdit } | { comment: BodyComment },
  reason: UnplacedReason,
): Unplaced {
  if ('comment' in item) {
    const { comment } = item;
    return {
      kind: 'comment',
      reason,
      text: comment.note,
      ...(comment.author ? { author: comment.author } : {}),
      context: comment.context,
    };
  }
  const { edit } = item;
  const kind =
    edit.from === edit.to
      ? 'insertion'
      : edit.insert === ''
        ? 'deletion'
        : 'substitution';
  return {
    kind,
    reason,
    text:
      kind === 'insertion'
        ? edit.insert
        : kind === 'deletion'
          ? edit.deleted
          : `${edit.deleted} → ${edit.insert}`,
    ...(edit.authors.length > 0 ? { author: edit.authors.join(', ') } : {}),
    context: edit.context,
  };
}

/**
 * Everything a scribble's review holds, listed for `reason`: the
 * scribble is missing, in the Trash or can't be read.
 */
export function unplaceAll(
  review: ScribbleReview,
  reason: UnplacedReason,
): Unplaced[] {
  return [
    ...review.edits.map((edit) => unplacedOf({ edit }, reason)),
    ...review.comments.map((comment) => unplacedOf({ comment }, reason)),
    ...review.unplaced,
  ];
}
