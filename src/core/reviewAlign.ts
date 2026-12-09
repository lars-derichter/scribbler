/**
 * Lining up a reviewed Word document with the record of the export it
 * came from (see docs/review.md): which of the editor's changes and
 * comments belong to which scribble, and where in the scribble's text as
 * it was exported.
 *
 * Two alignments, both word by word (`wordDiff.ts`):
 *
 * 1. The document as it was before the editor's tracked changes (deleted
 *    words kept, inserted ones left out) against the exported markdown.
 *    Where they differ, the editor changed the text without tracking.
 *    Tracked changes and comments ride along on the words they touch.
 * 2. Each scribble's part of the exported markdown against the scribble's
 *    text as the export read it (`RecordScribble.body`): the export moved
 *    headings, turned wikilinks into links, resolved CriticMarkup.
 *
 * What comes out is in words of that recorded text; `reviewPlace.ts`
 * maps it into the scribble as it is now.
 */
import type { DocWord, Revision, ReviewedDocument } from './docxReview';
import type { ExportRecord, RecordScribble } from './exportRecord';
import {
  type CriticReading,
  type MarkdownWords,
  markdownWords,
} from './markdownWords';
import { diffWords, normalizeWord } from './wordDiff';
import type { CriticExport } from './manifest/types';
import { UNKNOWN_AUTHOR } from './critic';

/** How many words of context a report shows on each side. */
const CONTEXT_WORDS = 8;

/** A change in a scribble's recorded text, in its words. */
export interface BodyEdit {
  /**
   * The recorded words it deletes, `[from, to)` in `ScribbleReview.body`;
   * equal for an insertion between words, before word `from`.
   */
  from: number;
  to: number;
  /** The text it inserts; '' for a deletion. */
  insert: string;
  /**
   * For an insertion: the word it belongs with in the document, the one
   * before it (`after`) or after it (`before`).
   */
  side: 'after' | 'before';
  /** New paragraphs, to go after the block of word `from - 1`. */
  paragraph: boolean;
  /** Who made it, for tracked changes; empty for untracked ones. */
  authors: string[];
  /** Some or all of it was made without tracking. */
  untracked: boolean;
  /** What the document shows around it. */
  context: Context;
  /** What it deletes, as the document has it. */
  deleted: string;
}

/** A comment on a scribble's recorded text. */
export interface BodyComment {
  /** The recorded words it covers, `[from, to)`; equal at a point. */
  from: number;
  to: number;
  note: string;
  author?: string;
  date?: string;
  context: Context;
}

export interface Context {
  before: string;
  /** The words it covers or changes, as the document has them. */
  text: string;
  after: string;
}

/** Why a change or comment can't go into a scribble. */
export type UnplacedReason =
  /** Outside every exported scribble (a title page, a section title). */
  | 'outside'
  /** Text the export made that no scribble holds (a title from a file name). */
  | 'generated'
  /** The editor split a paragraph in two. */
  | 'split'
  /** The editor joined two paragraphs. */
  | 'join'
  /** The text around it changed since the export. */
  | 'changed'
  /** It overlaps a mark the scribble has. */
  | 'mark'
  /** It cuts through code, a link, a citation or formatting. */
  | 'markup'
  /** It is in code, a heading's markers or another place a mark can't go. */
  | 'place'
  /** Its text holds the characters of a CriticMarkup mark. */
  | 'characters'
  /** The scribble is no longer in the project. */
  | 'missing'
  /** The scribble is in the Trash. */
  | 'trash'
  /** The scribble's text could not be read or rewritten. */
  | 'unreadable'
  /** The changes in the scribble together failed the final check. */
  | 'check';

export interface Unplaced {
  kind:
    'insertion' | 'deletion' | 'substitution' | 'comment' | 'split' | 'join';
  reason: UnplacedReason;
  /** The editor's text: inserted, deleted, `old → new`, or the comment. */
  text: string;
  author?: string;
  context: Context;
}

/** What the document holds for one exported scribble. */
export interface ScribbleReview {
  scribble: RecordScribble;
  /** Its recorded text, read as the export read it. */
  body: MarkdownWords;
  edits: BodyEdit[];
  comments: BodyComment[];
  unplaced: Unplaced[];
  /**
   * For a `critic: word` export: how many of the changes and comments it
   * exported the editor accepted, rejected or removed in Word.
   */
  gone: number;
}

export interface AlignedReview {
  /** Words of the document (before its tracked changes) that line up. */
  matched: number;
  /** Words of the document before its tracked changes. */
  total: number;
  scribbles: ScribbleReview[];
  /** What belongs to no exported scribble. */
  unplaced: Unplaced[];
}

/** How the record's scribbles are read, as the export read their marks. */
export function criticReading(critic: CriticExport): CriticReading {
  switch (critic) {
    case 'accept':
      return 'accept';
    case 'reject':
      return 'reject';
    case 'word':
      return 'all';
    case 'keep':
      return 'literal';
  }
}

/** The exported markdown read as words, the export's own marks tagged. */
function compiledWords(record: ExportRecord): MarkdownWords {
  return markdownWords(record.markdown, {
    critic: 'literal',
    changes: record.marks.flatMap((mark) =>
      mark.kind === 'comment'
        ? []
        : [{ kind: mark.kind, start: mark.start, end: mark.end }],
    ),
  });
}

/**
 * How well a document lines up with a record: the share of the words of
 * the document (before its tracked changes) that the record holds, 0 to 1.
 */
export function matchScore(
  doc: ReviewedDocument,
  record: ExportRecord,
): number {
  const original = doc.words.filter((word) => !word.inserted);
  const compiled = compiledWords(record).words.filter(
    (word) => word.side !== 'insertion',
  );
  if (original.length === 0) {
    return compiled.length === 0 ? 1 : 0;
  }
  const matches = diffWords(
    original.map((word) => normalizeWord(word.text)),
    compiled.map((word) => normalizeWord(word.text)),
  );
  return matches.length / original.length;
}

/** A primitive change in the exported markdown's words. */
type Op =
  /** Compiled word `c` deleted. */
  | { kind: 'delete'; c: number; d: number | undefined; revision?: Revision }
  /** Document words inserted after compiled word `after` (-1: at the start). */
  | { kind: 'insert'; after: number; next: number; words: number[] };

/** A doc comment placed in compiled words. */
interface CompiledComment {
  /** Compiled words `[from, to)`, or a point after word `after`. */
  from?: number;
  to?: number;
  after: number;
  index: number;
}

/** Lines up `doc` with `record`. */
export function alignReview(
  doc: ReviewedDocument,
  record: ExportRecord,
): AlignedReview {
  const compiled = compiledWords(record);
  const C = compiled.words;
  const D = doc.words;
  const dOriginal = D.flatMap((word, i) => (word.inserted ? [] : [i]));
  const cOriginal = C.flatMap((word, i) =>
    word.side === 'insertion' ? [] : [i],
  );
  const norm = (text: string) => normalizeWord(text);
  const matches = diffWords(
    dOriginal.map((i) => norm(D[i]?.text ?? '')),
    cOriginal.map((i) => norm(C[i]?.text ?? '')),
  ).map(([d, c]) => [dOriginal[d] as number, cOriginal[c] as number] as const);
  const cOfD = new Map<number, number>(matches.map(([d, c]) => [d, c]));
  const dOfC = new Map<number, number>(matches.map(([d, c]) => [c, d]));

  /** The exported mark each compiled word is in. */
  const markOf = (c: number): number | undefined => {
    const word = C[c];
    if (!word) {
      return undefined;
    }
    const index = record.marks.findIndex(
      (mark) =>
        mark.kind !== 'comment' &&
        word.start >= mark.start &&
        word.end <= mark.end,
    );
    return index < 0 ? undefined : index;
  };
  const gone = new Set<number>();
  const ops: Op[] = [];
  const pairs: (readonly [number, number])[] = [
    [-1, -1],
    ...matches,
    [D.length, C.length],
  ];
  /** Paragraph splits and joins, between two pairs. */
  const structure: { kind: 'split' | 'join'; d: number; c: number }[] = [];
  for (let k = 0; k + 1 < pairs.length; k++) {
    const [dp, cp] = pairs[k] as readonly [number, number];
    const [dn, cn] = pairs[k + 1] as readonly [number, number];
    if (k > 0) {
      // The matched pair itself.
      const dw = D[dp] as DocWord;
      const cw = C[cp];
      if (cw?.side === 'deletion') {
        if (!dw.deleted) {
          markGone(cp);
        }
      } else if (dw.deleted) {
        ops.push({ kind: 'delete', c: cp, d: dp, revision: dw.deleted });
      }
    }
    if (k > 0 && k + 1 < pairs.length - 1) {
      const sameC = C[cp]?.block === C[cn]?.block;
      const sameD = D[dp]?.block === D[dn]?.block;
      if (sameC && !sameD) {
        structure.push({ kind: 'split', d: dn, c: cn });
      } else if (!sameC && sameD) {
        structure.push({ kind: 'join', d: dn, c: cn });
      }
    }
    // Between the pairs.
    const exported: number[] = [];
    for (let c = cp + 1; c < cn; c++) {
      const word = C[c];
      if (word?.side === 'insertion') {
        exported.push(c);
      } else if (word?.side === 'deletion') {
        // An exported deletion the editor accepted.
        markGone(c);
      } else {
        ops.push({ kind: 'delete', c, d: undefined });
      }
    }
    let tracked: number[] = [];
    let untracked: number[] = [];
    for (let d = dp + 1; d < dn; d++) {
      const word = D[d] as DocWord;
      if (word.inserted) {
        tracked.push(d);
      } else if (!word.deleted) {
        untracked.push(d);
      }
    }
    if (exported.length > 0) {
      const text = exported.map((c) => norm(C[c]?.text ?? '')).join(' ');
      const same = (words: number[]) =>
        words.map((d) => norm(D[d]?.text ?? '')).join(' ') === text;
      if (same(tracked)) {
        // The exported insertion, back as it went.
        tracked = [];
      } else {
        exported.forEach(markGone);
        if (same(untracked)) {
          // Accepted in Word: its words are plain text now.
          untracked = [];
        }
      }
    }
    const inserted = [...tracked, ...untracked].sort((x, y) => x - y);
    if (inserted.length > 0) {
      ops.push({ kind: 'insert', after: cp, next: cn, words: inserted });
    }
  }

  function markGone(c: number): void {
    const mark = markOf(c);
    if (mark !== undefined) {
      gone.add(mark);
    }
  }

  // Comments: the export's own ones coming back are skipped.
  const exportedComments = record.marks
    .map((mark, index) => ({ mark, index }))
    .filter(({ mark }) => mark.kind === 'comment');
  const cAt = (offset: number): number => {
    // The compiled word a point offset comes after.
    let found = -1;
    C.forEach((word, i) => {
      if (word.end <= offset) {
        found = i;
      }
    });
    return found;
  };
  const comments: CompiledComment[] = [];
  doc.comments.forEach((comment, index) => {
    const startBlock = D[comment.start]?.block;
    const covered: number[] = [];
    for (let d = comment.start; d < comment.end; d++) {
      if (D[d]?.block !== startBlock) {
        break;
      }
      const c = cOfD.get(d);
      if (c !== undefined) {
        covered.push(c);
      }
    }
    let before = -1;
    for (let d = comment.start - 1; d >= 0; d--) {
      const c = cOfD.get(d);
      if (c !== undefined) {
        before = c;
        break;
      }
    }
    const placed: CompiledComment =
      covered.length > 0
        ? {
            from: covered[0],
            to: (covered.at(-1) as number) + 1,
            after: before,
            index,
          }
        : { after: before, index };
    const back = exportedComments.find(({ mark, index: markIndex }) => {
      if (gone.has(markIndex) || norm(mark.note ?? '') !== norm(comment.note)) {
        return false;
      }
      const author = mark.author === UNKNOWN_AUTHOR ? undefined : mark.author;
      if (author !== comment.author) {
        return false;
      }
      if (mark.start === mark.end) {
        return placed.from === undefined && cAt(mark.start) === placed.after;
      }
      const first = C.findIndex((word) => word.start >= mark.start);
      const last = C.findLastIndex((word) => word.end <= mark.end);
      return (
        placed.from !== undefined &&
        placed.to !== undefined &&
        placed.from <= last &&
        first < placed.to
      );
    });
    if (back) {
      // Matched once only.
      gone.add(-1 - back.index);
      exportedComments.splice(exportedComments.indexOf(back), 1);
      return;
    }
    comments.push(placed);
  });
  for (const { index } of exportedComments) {
    gone.add(index);
  }

  // Which scribble each compiled word is in (-1: none).
  const cScribble = new Int32Array(C.length).fill(-1);
  {
    let s = 0;
    const scribbles = record.scribbles;
    C.forEach((word, c) => {
      while (
        s < scribbles.length &&
        (scribbles[s] as RecordScribble).end < word.end
      ) {
        s++;
      }
      const scribble = scribbles[s];
      if (
        scribble &&
        word.start >= scribble.start &&
        word.end <= scribble.end
      ) {
        cScribble[c] = s;
      }
    });
  }
  const scribbleOf = (c: number): number => cScribble[c] ?? -1;
  const reviews: ScribbleReview[] = record.scribbles.map((scribble) => ({
    scribble,
    body: markdownWords(scribble.body, {
      critic: criticReading(record.critic),
      frontMatter: false,
    }),
    edits: [],
    comments: [],
    unplaced: [],
    gone: 0,
  }));
  // The compiled words of each scribble, lined up with its recorded text.
  const bOf = new Map<number, number>();
  const perScribble = reviews.map((): number[] => []);
  C.forEach((_, c) => perScribble[scribbleOf(c)]?.push(c));
  reviews.forEach((review, s) => {
    const cs = perScribble[s] ?? [];
    const found = diffWords(
      cs.map((c) => norm(C[c]?.text ?? '')),
      review.body.words.map((word) => norm(word.text)),
    );
    for (const [i, b] of found) {
      bOf.set(cs[i] as number, b);
    }
  });
  for (const mark of gone) {
    if (mark < 0) {
      continue;
    }
    const at = record.marks[mark];
    const s = record.scribbles.findIndex(
      (scribble) =>
        at !== undefined &&
        at.start >= scribble.start &&
        at.start <= scribble.end,
    );
    const review = reviews[s];
    if (review) {
      review.gone++;
    }
  }

  const outside: Unplaced[] = [];
  const context = (dFrom: number, dTo: number): Context =>
    contextOf(D, dFrom, dTo);
  const unplace = (s: number, item: Unplaced): void => {
    (reviews[s]?.unplaced ?? outside).push(item);
  };

  for (const item of structure) {
    const s = scribbleOf(item.c);
    unplace(s, {
      kind: item.kind,
      reason: item.kind,
      text: '',
      context: context(item.d, item.d),
    });
  }
  // Tracked paragraph breaks added or removed.
  doc.blocks.forEach((block, index) => {
    if (!block.breakDeleted && !block.breakInserted) {
      return;
    }
    const here = D.flatMap((word, d) => (word.block === index ? [d] : []));
    const nextBlock = D.find((word) => word.block > index)?.block;
    const next = D.flatMap((word, d) => (word.block === nextBlock ? [d] : []));
    const all = (words: number[], test: (word: DocWord) => boolean) =>
      words.length > 0 && words.every((d) => test(D[d] as DocWord));
    const kind = block.breakDeleted ? 'join' : 'split';
    const whole =
      kind === 'join'
        ? all(here, (word) => !!word.deleted) ||
          all(next, (word) => !!word.deleted)
        : all(here, (word) => !!word.inserted) ||
          all(next, (word) => !!word.inserted);
    const last = here.at(-1);
    if (whole || last === undefined || next.length === 0) {
      return;
    }
    const c = cOfD.get(last) ?? cOfD.get(next[0] as number);
    unplace(c === undefined ? -1 : scribbleOf(c), {
      kind,
      reason: kind,
      text: '',
      author: (block.breakDeleted ?? block.breakInserted)?.author,
      context: context(last + 1, last + 1),
    });
  });

  // Deletions, grouped into runs, then insertions joined to them.
  const deletes = ops.filter(
    (op): op is Extract<Op, { kind: 'delete' }> => op.kind === 'delete',
  );
  const inserts = ops.filter(
    (op): op is Extract<Op, { kind: 'insert' }> => op.kind === 'insert',
  );
  deletes.sort((x, y) => x.c - y.c);
  /** Runs of deleted compiled words: one scribble, one block, in a row. */
  const runs: { ops: (typeof deletes)[number][] }[] = [];
  for (const op of deletes) {
    const run = runs.at(-1);
    const last = run?.ops.at(-1);
    if (
      run &&
      last &&
      op.c === last.c + 1 &&
      C[op.c]?.block === C[last.c]?.block &&
      scribbleOf(op.c) === scribbleOf(last.c)
    ) {
      run.ops.push(op);
    } else {
      runs.push({ ops: [op] });
    }
  }
  const usedInserts = new Set<(typeof inserts)[number]>();
  for (const run of runs) {
    const first = run.ops[0] as (typeof deletes)[number];
    const last = run.ops.at(-1) as (typeof deletes)[number];
    const s = scribbleOf(first.c);
    // An insertion right after the run, or in the same gap between
    // matched words, in the same block: a substitution.
    const insert = inserts.find(
      (op) =>
        !usedInserts.has(op) &&
        (op.after === last.c || (op.after < first.c && op.next > last.c)) &&
        op.words.some((d) => sameDocBlock(D, d, last.d)),
    );
    let insertWords: number[] = [];
    if (insert) {
      insertWords = insert.words.filter((d) => sameDocBlock(D, d, last.d));
      const rest = insert.words.filter((d) => !insertWords.includes(d));
      if (rest.length === 0) {
        usedInserts.add(insert);
      } else {
        insert.words = rest;
      }
    }
    const dWords = run.ops.flatMap((op) => (op.d === undefined ? [] : [op.d]));
    const deleted = run.ops.map((op) => C[op.c]?.text ?? '').join(' ');
    const insertText = insertWords.map((d) => D[d]?.text ?? '').join(' ');
    const authors = authorsOf([
      ...run.ops.map((op) => op.revision),
      ...insertWords.map((d) => D[d]?.inserted),
    ]);
    const untracked =
      run.ops.some((op) => !op.revision) ||
      insertWords.some((d) => !D[d]?.inserted);
    const around = docSpan(D, cOfD, first.c, last.c, dWords, insertWords);
    const kind = insertText === '' ? 'deletion' : 'substitution';
    const bs = run.ops.map((op) => bOf.get(op.c));
    const review = reviews[s];
    if (!review) {
      unplace(-1, {
        kind,
        reason: 'outside',
        text: kind === 'deletion' ? deleted : `${deleted} → ${insertText}`,
        ...authorOf(authors),
        context: around,
      });
      continue;
    }
    if (
      bs.some((b) => b === undefined) ||
      bs.some((b, i) => i > 0 && b !== (bs[i - 1] as number) + 1)
    ) {
      unplace(s, {
        kind,
        reason: 'generated',
        text: kind === 'deletion' ? deleted : `${deleted} → ${insertText}`,
        ...authorOf(authors),
        context: around,
      });
      continue;
    }
    review.edits.push({
      from: bs[0] as number,
      to: (bs.at(-1) as number) + 1,
      insert: insertText,
      side: 'after',
      paragraph: false,
      authors,
      untracked,
      context: around,
      deleted,
    });
  }

  for (const op of inserts) {
    if (usedInserts.has(op)) {
      continue;
    }
    const dp = op.after < 0 ? undefined : dOfC.get(op.after);
    const dn = op.next >= C.length ? undefined : dOfC.get(op.next);
    const groups = groupByBlock(D, op.words);
    for (const words of groups) {
      const block = D[words[0] as number]?.block;
      const side: 'after' | 'before' | 'paragraph' =
        dp !== undefined && D[dp]?.block === block
          ? 'after'
          : dn !== undefined && D[dn]?.block === block
            ? 'before'
            : 'paragraph';
      const anchorC = side === 'before' ? op.next : op.after;
      const s = anchorC < 0 || anchorC >= C.length ? -1 : scribbleOf(anchorC);
      const text = words.map((d) => D[d]?.text ?? '').join(' ');
      const authors = authorsOf(words.map((d) => D[d]?.inserted));
      const around = context(words[0] as number, (words.at(-1) as number) + 1);
      const review = reviews[s];
      const b = bOf.get(anchorC);
      if (!review || b === undefined) {
        unplace(s, {
          kind: 'insertion',
          reason: review ? 'generated' : 'outside',
          text,
          ...authorOf(authors),
          context: around,
        });
        continue;
      }
      const at = side === 'before' ? b : b + 1;
      review.edits.push({
        from: at,
        to: at,
        insert: text,
        side: side === 'before' ? 'before' : 'after',
        paragraph: side === 'paragraph',
        authors,
        untracked: words.some((d) => !D[d]?.inserted),
        context: around,
        deleted: '',
      });
    }
  }

  for (const placed of comments) {
    const comment = doc.comments[placed.index];
    if (!comment) {
      continue;
    }
    const around = context(comment.start, comment.end);
    const item = (reason: UnplacedReason): Unplaced => ({
      kind: 'comment',
      reason,
      text: comment.note,
      ...(comment.author ? { author: comment.author } : {}),
      context: around,
    });
    const body = (from: number, to: number): BodyComment => ({
      from,
      to,
      note: comment.note,
      ...(comment.author ? { author: comment.author } : {}),
      ...(comment.date ? { date: comment.date } : {}),
      context: around,
    });
    if (placed.from !== undefined && placed.to !== undefined) {
      const s = scribbleOf(placed.from);
      const review = reviews[s];
      const mapped: number[] = [];
      for (let c = placed.from; c < placed.to; c++) {
        if (scribbleOf(c) !== s) {
          break;
        }
        const b = bOf.get(c);
        if (b !== undefined) {
          mapped.push(b);
        }
      }
      if (!review) {
        unplace(-1, item('outside'));
      } else if (mapped.length === 0) {
        unplace(s, item('generated'));
      } else {
        review.comments.push(
          body(mapped[0] as number, (mapped.at(-1) as number) + 1),
        );
      }
      continue;
    }
    // At a point: after the compiled word before it.
    const s = placed.after < 0 ? -1 : scribbleOf(placed.after);
    const review = reviews[s];
    const b = bOf.get(placed.after);
    if (!review) {
      unplace(-1, item('outside'));
    } else if (b === undefined) {
      unplace(s, item('generated'));
    } else {
      review.comments.push(body(b + 1, b + 1));
    }
  }

  for (const review of reviews) {
    review.edits.sort((x, y) => x.from - y.from || x.to - y.to);
    review.comments.sort((x, y) => x.from - y.from || x.to - y.to);
  }
  return {
    matched: matches.length,
    total: dOriginal.length,
    scribbles: reviews,
    unplaced: outside,
  };
}

/**
 * Whether inserted document word `d` is in the block of document word
 * `before` (the last deleted one), or failing that, not in the block of
 * the next matched word: an insertion that replaces deleted words.
 */
function sameDocBlock(
  D: readonly DocWord[],
  d: number,
  before: number | undefined,
): boolean {
  if (before === undefined) {
    return true;
  }
  return D[d]?.block === D[before]?.block;
}

/** Document words, grouped into runs of one block. */
function groupByBlock(
  D: readonly DocWord[],
  words: readonly number[],
): number[][] {
  const groups: number[][] = [];
  for (const d of words) {
    const group = groups.at(-1);
    if (group && D[group.at(-1) as number]?.block === D[d]?.block) {
      group.push(d);
    } else {
      groups.push([d]);
    }
  }
  return groups;
}

function authorsOf(revisions: readonly (Revision | undefined)[]): string[] {
  return [
    ...new Set(
      revisions.flatMap((revision) =>
        revision?.author ? [revision.author] : [],
      ),
    ),
  ];
}

function authorOf(authors: readonly string[]): { author?: string } {
  return authors.length > 0 ? { author: authors.join(', ') } : {};
}

/**
 * The document words around a change of compiled words `[first, last]`:
 * the deleted words it matched and the words inserted.
 */
function docSpan(
  D: readonly DocWord[],
  cOfD: ReadonlyMap<number, number>,
  first: number,
  last: number,
  dWords: readonly number[],
  insertWords: readonly number[],
): Context {
  const all = [...dWords, ...insertWords];
  if (all.length > 0) {
    return contextOf(D, Math.min(...all), Math.max(...all) + 1);
  }
  // Untracked deletion: between the document words around it.
  let before = -1;
  let after = D.length;
  for (const [d, c] of cOfD) {
    if (c < first && d > before) {
      before = d;
    }
    if (c > last && d < after) {
      after = d;
    }
  }
  return contextOf(D, before + 1, before + 1);
}

/**
 * What the document shows around words `[from, to)` (as the editor left
 * it: deleted words left out of the context).
 */
function contextOf(D: readonly DocWord[], from: number, to: number): Context {
  const shown = (word: DocWord | undefined) =>
    word !== undefined && !word.deleted;
  const before: string[] = [];
  for (let d = from - 1; d >= 0 && before.length < CONTEXT_WORDS; d--) {
    if (shown(D[d])) {
      before.unshift(D[d]?.text ?? '');
    }
  }
  const after: string[] = [];
  for (let d = to; d < D.length && after.length < CONTEXT_WORDS; d++) {
    if (shown(D[d])) {
      after.push(D[d]?.text ?? '');
    }
  }
  return {
    before: before.join(' '),
    text: D.slice(from, to)
      .map((word) => word.text)
      .join(' '),
    after: after.join(' '),
  };
}
