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
import type {
  DocCode,
  DocWord,
  Revision,
  ReviewedDocument,
} from './docxReview';
import type {
  BaselineCode,
  ExportRecord,
  RecordScribble,
} from './exportRecord';
import {
  type CriticReading,
  type MarkdownWords,
  type MdWord,
  markdownWords,
} from './markdownWords';
import { type Match, diffWords, normalizeWord } from './wordDiff';
import type { CriticExport } from './manifest/types';
import { UNKNOWN_AUTHOR } from './critic';

/** How many words of context a report shows on each side. */
const CONTEXT_WORDS = 8;

/** How much of a code block a report shows, in characters. */
const CODE_SHOWN = 300;

/** A line of markdown that starts a code block: a fence, or indented. */
const CODE_LINE = /^(?: {0,3}(?:`{3}|~{3})| {4,}\S|\t)/m;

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
  /**
   * Text the export or pandoc made that no scribble holds: a title from a
   * file name, a rendered citation, a bibliography, a section number.
   */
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
  /** It changes a code block, where pandoc reads no mark. */
  | 'code'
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
  /**
   * Why the document was compared with the exported markdown rather than
   * with the Word document's own words: `old`, a record without them;
   * `problem`, they could not be read at export time. Unset when it was.
   */
  fallback?: 'old' | 'problem';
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

/** A word of what a reviewed document is compared with. */
interface BaseWord {
  text: string;
  block: number;
  /** In a tracked change the export made. */
  side?: 'insertion' | 'deletion';
}

/**
 * What a reviewed document is compared with: the Word document's own
 * words as the record keeps them, or (`fallback`) the exported markdown's.
 */
function baseWords(
  record: ExportRecord,
  compiled: () => MarkdownWords,
): { words: BaseWord[]; fallback?: 'old' | 'problem' } {
  const { baseline } = record;
  if (baseline && 'words' in baseline) {
    return {
      words: baseline.words.map(([text, block, change]) => ({
        text,
        block,
        ...(change === 'i'
          ? { side: 'insertion' as const }
          : change === 'd'
            ? { side: 'deletion' as const }
            : {}),
      })),
    };
  }
  return {
    words: compiled().words.map(({ text, block, side }) => ({
      text,
      block,
      ...(side === 'insertion' || side === 'deletion' ? { side } : {}),
    })),
    fallback: baseline ? 'problem' : 'old',
  };
}

/** A word as a comparison sees it: letters and digits, lower case. */
function bare(text: string): string {
  return normalizeWord(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/**
 * Which word of the exported markdown each word of the Word document
 * comes from (-1: none, such as a rendered citation, a caption or a
 * section number). Equal words are lined up; between two of them, words
 * that pandoc only renders differently (`$x^2$` and `x^{2}`, `H~2~O` and
 * `H2O`) are paired when both sides have as many (`loose`); never a word
 * in markup kept whole, such as a citation pandoc renders as other words.
 */
function lineUpBaseline(
  words: readonly BaseWord[],
  compiled: MarkdownWords,
): { toC: Int32Array; loose: Uint8Array } {
  const atomic = compiled.constructs.filter((construct) => construct.atomic);
  const kept = (word: MdWord | undefined): boolean =>
    word !== undefined &&
    atomic.some(
      (construct) => construct.start < word.end && word.start < construct.end,
    );
  const toC = new Int32Array(words.length).fill(-1);
  const loose = new Uint8Array(words.length);
  const texts = words.map((word) => normalizeWord(word.text));
  const matches = awayFromConstructs(
    diffWords(
      texts,
      compiled.words.map((word) => normalizeWord(word.text)),
    ),
    texts,
    (c) => kept(compiled.words[c]),
  );
  const pairs: (readonly [number, number])[] = [
    [-1, -1],
    ...matches,
    [words.length, compiled.words.length],
  ];
  for (let k = 0; k + 1 < pairs.length; k++) {
    const [w0, c0] = pairs[k] as readonly [number, number];
    const [w1, c1] = pairs[k + 1] as readonly [number, number];
    if (k > 0) {
      toC[w0] = c0;
    }
    if (w1 - w0 === c1 - c0 && w1 - w0 > 1) {
      for (let i = 1; i < w1 - w0; i++) {
        const a = bare(words[w0 + i]?.text ?? '');
        const other = compiled.words[c0 + i];
        if (a !== '' && !kept(other) && a === bare(other?.text ?? '')) {
          toC[w0 + i] = c0 + i;
          loose[w0 + i] = 1;
        }
      }
    }
  }
  return { toC, loose };
}

/**
 * `matches` of baseline words (`texts`) with exported words, each run of
 * them next to an exported construct left unmatched (a citation, a link,
 * math: `atomic`) moved as far from it as equal words allow. What pandoc
 * rendered of the construct ("Doe and Roe (2019)") then stays together
 * at it, rather than lending a word to the prose beside it ("and").
 */
function awayFromConstructs(
  matches: readonly Match[],
  texts: readonly string[],
  atomic: (c: number) => boolean,
): Match[] {
  const result = matches.map(([w, c]): Match => [w, c]);
  const matched = new Set(result.map(([, c]) => c));
  const loose = (c: number) => c >= 0 && !matched.has(c) && atomic(c);
  let i = 0;
  while (i < result.length) {
    // A run: baseline and exported words both in a row.
    let j = i;
    while (
      j + 1 < result.length &&
      (result[j + 1] as Match)[0] === (result[j] as Match)[0] + 1 &&
      (result[j + 1] as Match)[1] === (result[j] as Match)[1] + 1
    ) {
      j++;
    }
    const run = result.slice(i, j + 1);
    const [w0, c0] = run[0] as Match;
    const [w1, c1] = run.at(-1) as Match;
    const fits = (shift: number) =>
      run.every(([w]) => texts[w + shift] === texts[w]);
    let shift = 0;
    if (loose(c0 - 1)) {
      // After the construct: as late as the next match allows.
      const limit = (result[j + 1]?.[0] ?? texts.length) - 1 - w1;
      for (let d = limit; d > 0 && shift === 0; d--) {
        shift = fits(d) ? d : 0;
      }
    } else if (loose(c1 + 1)) {
      // Before it: as early as the match before allows.
      const limit = w0 - 1 - (result[i - 1]?.[0] ?? -1);
      for (let d = limit; d > 0 && shift === 0; d--) {
        shift = fits(-d) ? -d : 0;
      }
    }
    for (const pair of run) {
      pair[0] += shift;
    }
    i = j + 1;
  }
  return result;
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
  const compiled = baseWords(record, () => compiledWords(record)).words.filter(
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

/**
 * A quick estimate of `matchScore`, to rank many records: the share of
 * the document's runs of three words (its first and last word on their
 * own) that the record has too, in time linear in their words. Only the
 * best records need the full diff.
 */
export function quickScore(
  doc: ReviewedDocument,
  record: ExportRecord,
): number {
  const original = doc.words
    .filter((word) => !word.inserted)
    .map((word) => normalizeWord(word.text));
  const compiled = baseWords(record, () => compiledWords(record))
    .words.filter((word) => word.side !== 'insertion')
    .map((word) => normalizeWord(word.text));
  if (original.length === 0) {
    return compiled.length === 0 ? 1 : 0;
  }
  const shingles = (words: readonly string[]): string[] =>
    words.map((_, i) => words.slice(Math.max(0, i - 1), i + 2).join('\u0000'));
  const known = new Set(shingles(compiled));
  const found = shingles(original).filter((shingle) => known.has(shingle));
  return found.length / original.length;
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
  const steps = alignSteps(doc, record);
  for (;;) {
    const step = steps.next();
    if (step.done) {
      return step.value;
    }
  }
}

/**
 * `alignReview` in steps: it stops between them, saying what comes next,
 * so a caller can let other work run, show progress, or stop.
 */
export function* alignSteps(
  doc: ReviewedDocument,
  record: ExportRecord,
): Generator<string, AlignedReview, void> {
  // `C`: the words the document is compared with (see `baseWords`); `K`:
  // the exported markdown's, which `toC` maps them to.
  let compiledRead: MarkdownWords | undefined;
  const compiled = (): MarkdownWords =>
    (compiledRead ??= compiledWords(record));
  const base = baseWords(record, compiled);
  const C = base.words;
  const K = compiled().words;
  yield 'Lining up the words with the export';
  const { toC, loose } = base.fallback
    ? { toC: Int32Array.from(C, (_, i) => i), loose: new Uint8Array(C.length) }
    : lineUpBaseline(C, compiled());
  const kOf = (c: number): number => toC[c] ?? -1;
  yield 'Comparing the document with the export';
  const D = doc.words;
  const dOriginal = D.flatMap((word, i) => (word.inserted ? [] : [i]));
  const cOriginal = C.flatMap((word, i) =>
    word.side === 'insertion' ? [] : [i],
  );
  const norm = (text: string) => normalizeWord(text);
  const matches = diffBlocks(
    dOriginal.map((i) => norm(D[i]?.text ?? '')),
    cOriginal.map((i) => norm(C[i]?.text ?? '')),
    dOriginal.map((i) => D[i]?.block ?? -1),
    cOriginal.map((i) => C[i]?.block ?? -1),
  ).map(([d, c]) => [dOriginal[d] as number, cOriginal[c] as number] as const);
  const cOfD = new Map<number, number>(matches.map(([d, c]) => [d, c]));
  const dOfC = new Map<number, number>(matches.map(([d, c]) => [c, d]));

  /** The exported mark a word is in. */
  const markOf = (c: number): number | undefined => {
    const word = K[kOf(c)];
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
  const kAt = (offset: number): number => {
    // The exported markdown's word a point offset comes after.
    let found = -1;
    K.forEach((word, i) => {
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
    // By text and place; the author only decides between two, as Word
    // can replace every author's name ("remove personal information").
    const candidates = exportedComments.filter(({ mark, index: markIndex }) => {
      if (gone.has(markIndex) || norm(mark.note ?? '') !== norm(comment.note)) {
        return false;
      }
      if (mark.start === mark.end) {
        return (
          placed.from === undefined &&
          placed.after >= 0 &&
          kAt(mark.start) === kOf(placed.after)
        );
      }
      if (placed.from === undefined || placed.to === undefined) {
        return false;
      }
      const first = K.findIndex((word) => word.start >= mark.start);
      const last = K.findLastIndex((word) => word.end <= mark.end);
      const covered: number[] = [];
      for (let c = placed.from; c < placed.to; c++) {
        if (kOf(c) >= 0) {
          covered.push(kOf(c));
        }
      }
      return covered.some((k) => k >= first && k <= last);
    });
    const back =
      candidates.find(
        ({ mark }) =>
          (mark.author === UNKNOWN_AUTHOR ? undefined : mark.author) ===
          comment.author,
      ) ?? candidates[0];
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

  // Which scribble each word of the exported markdown is in (-1: none).
  const kScribble = new Int32Array(K.length).fill(-1);
  {
    let s = 0;
    const scribbles = record.scribbles;
    K.forEach((word, k) => {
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
        kScribble[k] = s;
      }
    });
  }
  // Which scribble each compared word is in: its exported word's, or for
  // a word no exported word made (rendered by pandoc), the scribble of the
  // nearest word before it in its block that has one (-1: none).
  const cScribble = new Int32Array(C.length).fill(-1);
  {
    let block = -1;
    let last = -1;
    C.forEach((word, c) => {
      if (word.block !== block) {
        block = word.block;
        last = -1;
      }
      const k = kOf(c);
      if (k >= 0) {
        last = kScribble[k] ?? -1;
        cScribble[c] = last;
      } else if (last >= 0) {
        cScribble[c] = last;
      }
    });
    // Words at the start of a block before any with a scribble: the next.
    let next = -1;
    block = -1;
    for (let c = C.length - 1; c >= 0; c--) {
      const word = C[c] as BaseWord;
      if (word.block !== block) {
        block = word.block;
        next = -1;
      }
      if (kOf(c) >= 0) {
        next = cScribble[c] ?? -1;
      } else if ((cScribble[c] ?? -1) < 0) {
        cScribble[c] = next;
      }
    }
  }
  const scribbleOf = (c: number): number => cScribble[c] ?? -1;
  /**
   * Why a change at compared word `c` is outside every scribble: a word
   * no exported word made is pandoc's (a bibliography, a caption).
   */
  const missReason = (c: number): UnplacedReason =>
    c >= 0 && c < C.length && kOf(c) < 0 ? 'generated' : 'outside';
  // The exported words of each scribble, lined up with its recorded text.
  const reviews: ScribbleReview[] = [];
  const bOfK = new Map<number, number>();
  const perScribble = record.scribbles.map((): number[] => []);
  K.forEach((_, k) => perScribble[kScribble[k] ?? -1]?.push(k));
  for (const [s, scribble] of record.scribbles.entries()) {
    yield `Lining up scribble ${s + 1} of ${record.scribbles.length}`;
    const review: ScribbleReview = {
      scribble,
      body: markdownWords(scribble.body, {
        critic: criticReading(record.critic),
        frontMatter: false,
      }),
      edits: [],
      comments: [],
      unplaced: [],
      gone: 0,
    };
    reviews.push(review);
    const ks = perScribble[s] ?? [];
    const found = diffWords(
      ks.map((k) => norm(K[k]?.text ?? '')),
      review.body.words.map((word) => norm(word.text)),
    );
    for (const [i, b] of found) {
      bOfK.set(ks[i] as number, b);
    }
  }
  yield 'Sorting the changes and comments into the scribbles';
  /** A compared word's word in its scribble's recorded text. */
  const bOf = {
    get: (c: number): number | undefined => bOfK.get(kOf(c)),
  };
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
  const matchedBlocks = new Set(matches.map(([d]) => D[d]?.block));
  /**
   * The document block whose inserted words replace a run: where its
   * deleted words are, or the words matched next to it in its paragraph.
   * A run that is a whole paragraph takes a whole new one.
   */
  const blockOf = (
    first: (typeof deletes)[number],
    last: (typeof deletes)[number],
  ): ((block: number) => boolean) => {
    const d =
      last.d ??
      first.d ??
      (C[first.c - 1]?.block === C[first.c]?.block
        ? dOfC.get(first.c - 1)
        : undefined) ??
      (C[last.c + 1]?.block === C[last.c]?.block
        ? dOfC.get(last.c + 1)
        : undefined);
    if (d === undefined) {
      return (block) => !matchedBlocks.has(block);
    }
    const block = D[d]?.block;
    return (other) => other === block;
  };
  for (const run of runs) {
    const first = run.ops[0] as (typeof deletes)[number];
    const last = run.ops.at(-1) as (typeof deletes)[number];
    const s = scribbleOf(first.c);
    // An insertion right after the run, or in the same gap between
    // matched words, in one block: a substitution. Inserted words of
    // other blocks stay insertions, paragraphs of their own.
    const fits = blockOf(first, last);
    const insert = inserts.find(
      (op) =>
        !usedInserts.has(op) &&
        (op.after === last.c || (op.after < first.c && op.next > last.c)) &&
        op.words.some((d) => fits(D[d]?.block ?? -1)),
    );
    let insertWords: number[] = [];
    if (insert) {
      const block =
        D[insert.words.find((d) => fits(D[d]?.block ?? -1)) as number]?.block;
      insertWords = insert.words.filter((d) => D[d]?.block === block);
      // The words before and after that block keep their place around
      // the substitution.
      usedInserts.add(insert);
      const from = insertWords[0] as number;
      const to = insertWords.at(-1) as number;
      const before = insert.words.filter((d) => d < from);
      const after = insert.words.filter((d) => d > to);
      if (before.length > 0) {
        inserts.push({
          ...insert,
          next: insert.after < first.c ? first.c : insert.next,
          words: before,
        });
      }
      if (after.length > 0) {
        inserts.push({ ...insert, after: last.c, words: after });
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
        reason: missReason(first.c),
        text: kind === 'deletion' ? deleted : `${deleted} → ${insertText}`,
        ...authorOf(authors),
        context: around,
      });
      continue;
    }
    // A word pandoc renders differently (`H~2~O`, `$x^2$`): its markup
    // would go with it.
    if (run.ops.some((op) => loose[op.c] === 1)) {
      unplace(s, {
        kind,
        reason: 'markup',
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
      // Next to text pandoc made (a section number, a citation): listed.
      const other = side === 'before' ? op.after : op.next;
      const touches =
        side !== 'paragraph' &&
        other >= 0 &&
        other < C.length &&
        kOf(other) < 0 &&
        C[other]?.block === C[anchorC]?.block;
      if (!review || b === undefined || touches) {
        unplace(s, {
          kind: 'insertion',
          reason: review ? 'generated' : missReason(anchorC),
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
        unplace(-1, item(missReason(placed.from)));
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
      unplace(-1, item(missReason(placed.after)));
    } else if (b === undefined) {
      unplace(s, item('generated'));
    } else {
      review.comments.push(body(b + 1, b + 1));
    }
  }

  // Code blocks, compared whole with the baseline's: pandoc reads them as
  // text only. A record without them has none to compare with.
  const baseCode =
    !base.fallback && record.baseline && 'words' in record.baseline
      ? record.baseline.code
      : undefined;
  /** The compared word a document word `d` comes after, plus one. */
  const cAfter = (d: number): number => {
    for (let i = d - 1; i >= 0; i--) {
      const c = cOfD.get(i);
      if (c !== undefined) {
        return c + 1;
      }
    }
    return 0;
  };
  /** The document word a compared word `c` comes after, plus one. */
  const dAfter = (c: number): number => {
    for (let i = c - 1; i >= 0; i--) {
      const d = dOfC.get(i);
      if (d !== undefined) {
        return d + 1;
      }
    }
    return 0;
  };
  /**
   * The scribble of a code block before compared word `c`: the one of the
   * words around it. Between two scribbles, the first when its text has a
   * code block after its last word.
   */
  const scribbleAt = (c: number): number => {
    const before = c > 0 ? scribbleOf(c - 1) : -1;
    const after = c < C.length ? scribbleOf(c) : -1;
    if (before < 0 || after < 0 || before === after) {
      return before >= 0 ? before : after;
    }
    const scribble = record.scribbles[before] as RecordScribble;
    const last = K[perScribble[before]?.at(-1) ?? -1];
    const tail = record.markdown.slice(
      last ? last.end : scribble.start,
      scribble.end,
    );
    return CODE_LINE.test(tail) ? before : after;
  };
  if (baseCode && doc.code) {
    for (const change of codeChanges(doc.code, baseCode)) {
      const c = change.base ? change.base[1] : cAfter(change.doc?.at ?? 0);
      const d = change.doc ? change.doc.at : dAfter(c);
      const old = change.base?.[0];
      const now = change.doc?.text;
      unplace(scribbleAt(c), {
        kind:
          old === undefined
            ? 'insertion'
            : now === undefined
              ? 'deletion'
              : 'substitution',
        reason: 'code',
        text:
          old !== undefined && now !== undefined
            ? changedLines(old, now)
            : shortCode(old ?? now ?? ''),
        context: context(d, d),
      });
    }
  }

  for (const review of reviews) {
    review.edits.sort((x, y) => x.from - y.from || x.to - y.to);
    review.comments.sort((x, y) => x.from - y.from || x.to - y.to);
  }
  return {
    ...(base.fallback ? { fallback: base.fallback } : {}),
    matched: matches.length,
    total: dOriginal.length,
    scribbles: reviews,
    unplaced: outside,
  };
}

/**
 * `diffWords` of `a` and `b`, without the stray matches that tie a paragraph
 * to the wrong one: a common word ("The") of a paragraph the editor deleted
 * or rewrote, matched into the next. A pair of blocks is stray when its
 * matches are fewer than half the words of both blocks and one of the two
 * has more matches with another block. A paragraph split or joined keeps
 * its matches (they are most of the smaller block), and so does a paragraph
 * rewritten in place (it has no better partner). Where matches were dropped,
 * the words between the matches kept are lined up again, each block of `a`
 * only with the block of `b` it shares the most words with.
 *
 * Done after the diff rather than diffing paragraph to paragraph first:
 * that needs blocks paired one to one, which a split or a join breaks, and
 * this keeps the diff's alignment everywhere else.
 */
export function diffBlocks(
  a: readonly string[],
  b: readonly string[],
  aBlocks: readonly number[],
  bBlocks: readonly number[],
): Match[] {
  const matches = diffWords(a, b);
  const blocksOf = ([i, j]: Match) =>
    [aBlocks[i] ?? -1, bBlocks[j] ?? -1] as const;
  const shared = count(matches.map((m) => blocksOf(m).join(' ')));
  const sharedOf = (m: Match) => shared.get(blocksOf(m).join(' ')) ?? 0;
  const aSize = count(aBlocks);
  const bSize = count(bBlocks);
  const aBest = new Map<number, { block: number; n: number }>();
  const bBest = new Map<number, number>();
  for (const m of matches) {
    const n = sharedOf(m);
    const [x, y] = blocksOf(m);
    if (n > (aBest.get(x)?.n ?? 0)) {
      aBest.set(x, { block: y, n });
    }
    bBest.set(y, Math.max(bBest.get(y) ?? 0, n));
  }
  const kept: Match[] = [];
  const redo = new Set<number>();
  for (const m of matches) {
    const n = sharedOf(m);
    const [x, y] = blocksOf(m);
    const stray =
      2 * n < (aSize.get(x) ?? 0) &&
      2 * n < (bSize.get(y) ?? 0) &&
      (n < (aBest.get(x)?.n ?? 0) || n < (bBest.get(y) ?? 0));
    if (stray) {
      redo.add(kept.length);
    } else {
      kept.push(m);
    }
  }
  if (redo.size === 0) {
    return kept;
  }
  // Each gap between kept matches that lost one, lined up again.
  const result: Match[] = [];
  for (let k = 0; k <= kept.length; k++) {
    const [ap, bp] = kept[k - 1] ?? [-1, -1];
    if (redo.has(k)) {
      const [an, bn] = kept[k] ?? [a.length, b.length];
      const aGap = range(ap + 1, an);
      const bGap = range(bp + 1, bn);
      const partner = (i: number) => aBest.get(aBlocks[i] ?? -1)?.block;
      const found = diffWords(
        aGap.map((i) => `${a[i]}\u0000${partner(i) ?? 'none'}`),
        bGap.map((j) => `${b[j]}\u0000${bBlocks[j]}`),
      );
      for (const [i, j] of found) {
        result.push([aGap[i] as number, bGap[j] as number]);
      }
    }
    const m = kept[k];
    if (m) {
      result.push(m);
    }
  }
  return result;
}

/**
 * The code blocks of the document that differ from the baseline's: each
 * pair that differs, or one the editor added (`doc` only) or removed
 * (`base` only).
 */
export function codeChanges(
  doc: readonly DocCode[],
  base: readonly BaselineCode[],
): { doc?: DocCode; base?: BaselineCode }[] {
  const changes: { doc?: DocCode; base?: BaselineCode }[] = [];
  const pairs: (readonly [number, number])[] = [
    [-1, -1],
    ...diffWords(
      doc.map((code) => code.text),
      base.map(([text]) => text),
    ),
    [doc.length, base.length],
  ];
  for (let k = 0; k + 1 < pairs.length; k++) {
    const [d0, b0] = pairs[k] as readonly [number, number];
    const [d1, b1] = pairs[k + 1] as readonly [number, number];
    for (let i = 1; i < Math.max(d1 - d0, b1 - b0); i++) {
      const now = d0 + i < d1 ? doc[d0 + i] : undefined;
      const old = b0 + i < b1 ? base[b0 + i] : undefined;
      changes.push({
        ...(now ? { doc: now } : {}),
        ...(old ? { base: old } : {}),
      });
    }
  }
  return changes;
}

/** The lines of two code blocks that differ, as `old → new`. */
function changedLines(old: string, now: string): string {
  const a = old.split('\n');
  const b = now.split('\n');
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) {
    start++;
  }
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  ) {
    end++;
  }
  const lines = (all: string[]) =>
    shortCode(all.slice(start, all.length - end).join('\n'));
  return `${lines(a)} → ${lines(b)}`;
}

/** A code block's text as a report shows it: its start, if it is long. */
function shortCode(text: string): string {
  return text.length > CODE_SHOWN
    ? `${text.slice(0, CODE_SHOWN).trimEnd()}…`
    : text;
}

function count<T>(items: readonly T[]): Map<T, number> {
  const counts = new Map<T, number>();
  for (const item of items) {
    counts.set(item, (counts.get(item) ?? 0) + 1);
  }
  return counts;
}

function range(from: number, to: number): number[] {
  return Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);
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
