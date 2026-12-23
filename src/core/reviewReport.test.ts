import { describe, expect, it } from 'vitest';
import type { Unplaced } from './reviewAlign';
import {
  changesAndComments,
  codeMarksText,
  doneMessage,
  reasonText,
  type ReviewSummary,
  reviewReport,
  reviewTotals,
  type ScribbleOutcome,
} from './reviewReport';

const changed: Unplaced = {
  kind: 'substitution',
  reason: 'changed',
  text: 'climbed → walked',
  author: 'Ed',
  context: { before: 'The keeper', text: 'walked', after: 'the stairs.' },
};

const summary: ReviewSummary = {
  docx: 'book [final].docx',
  exported: '9 Dec 2026, 14:03',
  preset: 'Editor',
  score: 0.966,
  scribbles: [
    {
      title: 'Opening',
      path: 'draft/opening.md',
      placed: {
        insertions: 2,
        deletions: 1,
        substitutions: 0,
        comments: 1,
        untracked: 1,
        authors: ['Ed', 'Anna'],
        already: 0,
      },
      unplaced: [changed],
      gone: 0,
    },
    {
      title: 'Harbour',
      path: 'draft/harbour.md',
      unplaced: [],
      gone: 2,
    },
    { title: 'Calm', path: 'draft/calm.md', unplaced: [], gone: 0 },
  ],
  outside: [
    {
      kind: 'insertion',
      reason: 'outside',
      text: '<b>New</b>',
      context: { before: '', text: '<b>New</b>', after: 'Draft' },
    },
  ],
};

describe('reviewTotals', () => {
  it('counts what lands and what does not', () => {
    const totals = reviewTotals(summary);
    expect(totals).toEqual({
      changes: 3,
      comments: 1,
      scribbles: 1,
      unplaced: 2,
      gone: 2,
      already: 0,
    });
    expect(doneMessage(totals)).toBe(
      'Added 3 changes and 1 comment to 1 scribble.',
    );
    expect(changesAndComments({ ...totals, changes: 0, comments: 0 })).toBe(
      'nothing',
    );
    expect(changesAndComments({ ...totals, comments: 0 })).toBe('3 changes');
  });
});

describe('reviewReport', () => {
  const report = reviewReport(summary);

  it('says what goes where, per scribble', () => {
    expect(report).toContain('# The review of book \\[final\\].docx');
    expect(report).toContain(
      "Read against the export of 9 Dec 2026, 14:03 (the preset 'Editor'): 97% of the document's words match it.",
    );
    expect(report).toContain(
      'Added 3 changes and 1 comment to 1 scribble. Accept, reject or resolve them there',
    );
    expect(report).toContain(
      '### Opening (draft/opening.md)\n\n- 2 insertions, 1 deletion, 1 comment\n- By Ed, Anna\n- 1 change made without tracking, found by comparing with the export\n- 1 item not placed',
    );
    expect(report).toContain(
      '### Harbour (draft/harbour.md)\n\n- 2 of your changes were accepted or rejected in Word; they are still open here.',
    );
    expect(report).toContain(
      "2 items of the editor's changes and comments are not in the scribbles. Make them by hand",
    );
    expect(reviewReport({ ...summary, outside: [] })).toContain(
      "1 item of the editor's changes and comments is not in the scribbles. Make it by hand",
    );
    // A scribble with nothing to say is left out.
    expect(report).not.toContain('### Calm');
  });

  it('lists what can not be placed, with why and where', () => {
    expect(report).toContain(
      '- **Substitution** by Ed: "climbed → walked"\n  The text around it changed since the export.\n  In the document: "…The keeper climbed → walked the stairs.…"',
    );
    // Nor emphasis, in names and titles.
    const named = reviewReport({
      ...summary,
      scribbles: [
        {
          ...(summary.scribbles[0] as ScribbleOutcome),
          title: '*Draft* one',
          unplaced: [{ ...changed, author: 'ed_smith' }],
        },
      ],
    });
    expect(named).toContain('### \\*Draft\\* one');
    expect(named).toContain('by ed\\_smith');
    // Text from the document can't make HTML or links.
    expect(report).toContain('"\\<b>New\\</b>"');
    expect(report).toContain('### Outside the scribbles');
  });

  it('warns when it compared with the exported markdown', () => {
    expect(report).not.toContain('Compared with the exported markdown');
    for (const fallback of ['old', 'problem'] as const) {
      expect(reviewReport({ ...summary, fallback })).toContain(
        '**Compared with the exported markdown.**',
      );
    }
    expect(reviewReport({ ...summary, fallback: 'old' })).toContain(
      'written by an older version of Scribbler',
    );
  });

  it('says what is in the scribbles already', () => {
    const again = reviewReport({
      ...summary,
      scribbles: [
        {
          title: 'Opening',
          path: 'draft/opening.md',
          placed: {
            insertions: 0,
            deletions: 0,
            substitutions: 0,
            comments: 1,
            untracked: 0,
            authors: ['Ed'],
            already: 3,
          },
          unplaced: [],
          gone: 0,
        },
      ],
    });
    expect(again).toContain(
      '3 insertions or comments are in the scribbles already, from reading this document before, and are left out.',
    );
    expect(again).toContain('- 3 insertions or comments already there');
    expect(report).not.toContain('already');
  });

  it('says how many marks in code blocks pandoc left out', () => {
    expect(reviewReport({ ...summary, codeMarks: 2 })).toContain(
      '\n\n2 tracked changes or comments inside code blocks could not be read: pandoc leaves them out. Look for them in the Word file.\n',
    );
    expect(codeMarksText(1)).toBe(
      '1 tracked change or comment inside a code block could not be read: pandoc leaves it out. Look for it in the Word file.',
    );
    expect(report).not.toContain('code block');
  });

  it('says when there is nothing to add', () => {
    const empty = reviewReport({
      ...summary,
      preset: null,
      scribbles: [],
      outside: [],
    });
    expect(empty).toContain('so it changed nothing.');
    expect(empty).toContain('(an export without a preset)');
    expect(empty).not.toContain('## ');
  });

  it('has a reason for every case', () => {
    for (const reason of [
      'outside',
      'generated',
      'split',
      'join',
      'changed',
      'mark',
      'markup',
      'place',
      'code',
      'characters',
      'missing',
      'trash',
      'unreadable',
      'check',
    ] as const) {
      expect(reasonText(reason)).toMatch(/^[A-Z].*\.$/);
      expect(reasonText(reason)).not.toContain('—');
    }
  });
});
