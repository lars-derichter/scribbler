/**
 * What Import Reviewed Word File shows after it wrote: the message, and
 * the report with what it could not place. Text from the document goes
 * through `markdownSafe`.
 */
import type { Unplaced, UnplacedReason } from './reviewAlign';
import type { PlacedReview } from './reviewPlace';
import { markdownSafe } from './util';

/** What reading the document back gives for one scribble. */
export interface ScribbleOutcome {
  title: string;
  /** Its file, relative to the project. */
  path: string;
  /** What lands in it; unset when nothing does. */
  placed?: Pick<
    PlacedReview,
    | 'insertions'
    | 'deletions'
    | 'substitutions'
    | 'comments'
    | 'untracked'
    | 'authors'
    | 'already'
  >;
  unplaced: Unplaced[];
  /** Changes and comments of a `critic: word` export gone in Word. */
  gone: number;
}

export interface ReviewSummary {
  /** The reviewed document's file name. */
  docx: string;
  /** When the export it is read against ran, as the writer reads a time. */
  exported: string;
  preset: string | null;
  /** The share of its words that line up with the export, 0 to 1. */
  score: number;
  scribbles: ScribbleOutcome[];
  /** What belongs to no exported scribble. */
  outside: Unplaced[];
  /** Compared with the exported markdown, and why (see `alignReview`). */
  fallback?: 'old' | 'problem';
  /** Tracked changes and comments in code blocks, which pandoc drops. */
  codeMarks?: number;
}

export interface ReviewTotals {
  changes: number;
  comments: number;
  /** Scribbles that get something. */
  scribbles: number;
  unplaced: number;
  gone: number;
  /** Insertions and comments already in the scribbles, left out. */
  already: number;
}

const REASONS: Record<UnplacedReason, string> = {
  outside:
    'It is outside every exported scribble, such as on a title page or in a section title.',
  generated:
    'It changes text the export or pandoc made, which no scribble holds: a title taken from a file name, a rendered citation, a bibliography, a caption or a section number.',
  split:
    'The editor split a paragraph in two. Split it in the scribble yourself.',
  join: 'The editor joined two paragraphs. Join them in the scribble yourself.',
  changed: 'The text around it changed since the export.',
  mark: 'It overlaps a suggested change or comment the scribble has, or another change from this review.',
  markup: 'It cuts through a link, citation, code or formatting.',
  place:
    "A mark can't go there: in code, across paragraphs, or as a new paragraph inside a list, quote or footnote.",
  code: "It changes a code block, and Scribbler can't put a mark in code. Make the change in the scribble yourself.",
  characters: 'Its text holds characters CriticMarkup uses for its marks.',
  missing: 'The scribble is no longer in the project.',
  trash: 'The scribble is in the Trash.',
  unreadable: "The scribble's file could not be read as UTF-8.",
  check:
    "The changes for this scribble did not pass Scribbler's final check, so none of them were added.",
};

const KINDS: Record<Unplaced['kind'], string> = {
  insertion: 'Insertion',
  deletion: 'Deletion',
  substitution: 'Substitution',
  comment: 'Comment',
  split: 'Paragraph split',
  join: 'Paragraphs joined',
};

/** Why an item could not be placed, as a sentence. */
export function reasonText(reason: UnplacedReason): string {
  return REASONS[reason];
}

export function reviewTotals(summary: ReviewSummary): ReviewTotals {
  const totals: ReviewTotals = {
    changes: 0,
    comments: 0,
    scribbles: 0,
    unplaced: summary.outside.length,
    gone: 0,
    already: 0,
  };
  for (const scribble of summary.scribbles) {
    const placed = scribble.placed;
    if (placed) {
      const changes =
        placed.insertions + placed.deletions + placed.substitutions;
      totals.changes += changes;
      totals.comments += placed.comments;
      totals.already += placed.already;
      if (changes + placed.comments > 0) {
        totals.scribbles++;
      }
    }
    totals.unplaced += scribble.unplaced.length;
    totals.gone += scribble.gone;
  }
  return totals;
}

function count(n: number, word: string, plural = `${word}s`): string {
  return `${n} ${n === 1 ? word : plural}`;
}

/** "4 changes and 2 comments", leaving out what is none. */
export function changesAndComments(totals: ReviewTotals): string {
  const parts = [
    ...(totals.changes > 0 ? [count(totals.changes, 'change')] : []),
    ...(totals.comments > 0 ? [count(totals.comments, 'comment')] : []),
  ];
  return parts.length > 0 ? parts.join(' and ') : 'nothing';
}

/** The message after applying: `Added 4 changes and 2 comments to 2 scribbles.` */
export function doneMessage(totals: ReviewTotals): string {
  return `Added ${changesAndComments(totals)} to ${count(totals.scribbles, 'scribble')}.`;
}

/** "3 insertions or comments are in the scribbles already …". */
export function alreadyText(already: number): string {
  return `${count(already, 'insertion or comment', 'insertions or comments')} ${already === 1 ? 'is' : 'are'} in the scribbles already, from reading this document before, and ${already === 1 ? 'is' : 'are'} left out.`;
}

/** "2 comments resolved in Word were left out." */
export function resolvedText(resolved: number): string {
  return resolved === 1
    ? '1 comment resolved in Word was left out.'
    : `${resolved} comments resolved in Word were left out.`;
}

/** "2 tracked changes or comments inside code blocks could not be read …". */
export function codeMarksText(n: number): string {
  return n === 1
    ? '1 tracked change or comment inside a code block could not be read: pandoc leaves it out. Look for it in the Word file.'
    : `${n} tracked changes or comments inside code blocks could not be read: pandoc leaves them out. Look for them in the Word file.`;
}

/** "2 of your changes were accepted or rejected in Word; …". */
export function goneText(gone: number): string {
  return gone === 1
    ? '1 of your changes was accepted or rejected in Word; it is still open here.'
    : `${gone} of your changes were accepted or rejected in Word; they are still open here.`;
}

function where(summary: ReviewSummary): string {
  const preset =
    summary.preset === null
      ? 'an export without a preset'
      : `the preset '${markdownSafe(summary.preset)}'`;
  return `Read against the export of ${markdownSafe(summary.exported)} (${preset}): ${Math.round(summary.score * 100)}% of the document's words match it.`;
}

/** Why the review may hold changes the editor did not make. */
function fallbackText(fallback: 'old' | 'problem'): string {
  return `**Compared with the exported markdown.** ${
    fallback === 'old'
      ? "The record of this export was written by an older version of Scribbler and has no copy of the Word document's own words."
      : 'Scribbler could not read the Word document back when it exported it, so the record has no copy of its own words.'
  } Text pandoc renders differently from the markdown, such as citations, section numbers or captions, may show up as changes the editor did not make: check them before you accept them.`;
}

function scribbleHeading(scribble: ScribbleOutcome): string {
  return `### ${markdownSafe(scribble.title)} (${markdownSafe(scribble.path)})`;
}

/**
 * What reading the document back did: what was not placed, for the writer
 * to make by hand, then what went into each scribble.
 */
export function reviewReport(summary: ReviewSummary): string {
  const totals = reviewTotals(summary);
  const { unplaced } = totals;
  const lines = [
    `# The review of ${markdownSafe(summary.docx)}`,
    '',
    where(summary),
    ...(summary.fallback ? ['', fallbackText(summary.fallback)] : []),
    '',
    totals.changes + totals.comments > 0
      ? `${doneMessage(totals)} Accept, reject or resolve them there, or from the Review view.`
      : 'Scribbler found no change or comment it can place, so it changed nothing.',
    ...(totals.already > 0 ? ['', alreadyText(totals.already)] : []),
    ...(summary.codeMarks ? ['', codeMarksText(summary.codeMarks)] : []),
  ];
  if (unplaced > 0) {
    lines.push(
      '',
      '## Not placed',
      '',
      `${count(unplaced, 'item')} of the editor's changes and comments ${unplaced === 1 ? 'is' : 'are'} not in the scribbles. Make ${unplaced === 1 ? 'it' : 'them'} by hand where ${unplaced === 1 ? 'it applies' : 'they apply'}.`,
      '',
      ...unplacedLines(summary),
    );
  }
  const perScribble: string[] = [];
  for (const scribble of summary.scribbles) {
    const placed = scribble.placed;
    const items: string[] = [];
    if (placed) {
      const changes = [
        ...(placed.insertions > 0
          ? [count(placed.insertions, 'insertion')]
          : []),
        ...(placed.deletions > 0 ? [count(placed.deletions, 'deletion')] : []),
        ...(placed.substitutions > 0
          ? [count(placed.substitutions, 'substitution')]
          : []),
        ...(placed.comments > 0 ? [count(placed.comments, 'comment')] : []),
      ];
      if (changes.length > 0) {
        items.push(changes.join(', '));
      }
      if (placed.authors.length > 0) {
        items.push(`By ${placed.authors.map(markdownSafe).join(', ')}`);
      }
      if (placed.already > 0) {
        items.push(
          `${count(placed.already, 'insertion or comment', 'insertions or comments')} already there`,
        );
      }
      if (placed.untracked > 0) {
        items.push(
          `${count(placed.untracked, 'change')} made without tracking, found by comparing with the export`,
        );
      }
    }
    if (scribble.unplaced.length > 0) {
      items.push(`${count(scribble.unplaced.length, 'item')} not placed`);
    }
    if (scribble.gone > 0) {
      items.push(goneText(scribble.gone));
    }
    if (items.length > 0) {
      perScribble.push(
        '',
        scribbleHeading(scribble),
        '',
        ...items.map((item) => `- ${item}`),
      );
    }
  }
  if (perScribble.length > 0) {
    lines.push('', '## Per scribble', ...perScribble);
  }
  return `${lines.join('\n')}\n`;
}

function unplacedLines(summary: ReviewSummary): string[] {
  const lines: string[] = [];
  const group = (heading: string, items: readonly Unplaced[]) => {
    if (items.length === 0) {
      return;
    }
    lines.push(heading, '');
    for (const item of items) {
      lines.push(...itemLines(item), '');
    }
  };
  for (const scribble of summary.scribbles) {
    group(scribbleHeading(scribble), scribble.unplaced);
  }
  group('### Outside the scribbles', summary.outside);
  while (lines.at(-1) === '') {
    lines.pop();
  }
  return lines;
}

function itemLines(item: Unplaced): string[] {
  const by = item.author ? ` by ${markdownSafe(item.author)}` : '';
  const text = item.text === '' ? '' : `: ${quoted(item.text)}`;
  const lines = [
    `- **${KINDS[item.kind]}**${by}${text}`,
    `  ${reasonText(item.reason)}`,
  ];
  const { before, after } = item.context;
  // A substitution's two sides apart, rather than run together.
  const shown = item.kind === 'substitution' ? item.text : item.context.text;
  if (before !== '' || shown !== '' || after !== '') {
    lines.push(
      `  In the document: ${quoted(
        [
          before === '' ? '' : `…${before} `,
          shown,
          after === '' ? '' : ` ${after}…`,
        ].join(''),
      )}`,
    );
  }
  return lines;
}

/** Text from the document, in quotes, safe and on one line. */
function quoted(text: string): string {
  return `"${markdownSafe(text.replace(/\s+/g, ' ').trim())}"`;
}
