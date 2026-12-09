import { describe, expect, it } from 'vitest';
import type { Unplaced } from './reviewAlign';
import {
  changesAndComments,
  doneMessage,
  reasonText,
  type ReviewSummary,
  reviewPlan,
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

describe('reviewPlan', () => {
  const plan = reviewPlan(summary);

  it('says what goes where, per scribble', () => {
    expect(plan).toContain('# Reading back book \\[final\\].docx');
    expect(plan).toContain(
      "Read against the export of 9 Dec 2026, 14:03 (the preset 'Editor'): 97% of the document's words match it.",
    );
    expect(plan).toContain('Apply adds 3 changes and 1 comment to 1 scribble');
    expect(plan).toContain(
      '### Opening (draft/opening.md)\n\n- 2 insertions, 1 deletion, 1 comment\n- By Ed, Anna\n- 1 change made without tracking, found by comparing with the export\n- 1 item not placed',
    );
    expect(plan).toContain(
      '### Harbour (draft/harbour.md)\n\n- 2 of your changes were accepted or rejected in Word; they are still open here.',
    );
    expect(plan).toContain(
      "2 items can't be placed: they are listed below, and in the report after applying.",
    );
    expect(reviewPlan({ ...summary, outside: [] })).toContain(
      "1 item can't be placed: it is listed below",
    );
    // A scribble with nothing to say is left out.
    expect(plan).not.toContain('### Calm');
  });

  it('lists what can not be placed, with why and where', () => {
    expect(plan).toContain(
      '- **Substitution** by Ed: "climbed → walked"\n  The text around it changed since the export.\n  In the document: "…The keeper climbed → walked the stairs.…"',
    );
    // Nor emphasis, in names and titles.
    const named = reviewPlan({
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
    expect(plan).toContain('"\\<b>New\\</b>"');
    expect(plan).toContain('### Outside the scribbles');
  });

  it('warns when it compared with the exported markdown', () => {
    expect(plan).not.toContain('Compared with the exported markdown');
    for (const fallback of ['old', 'problem'] as const) {
      expect(reviewPlan({ ...summary, fallback })).toContain(
        '**Compared with the exported markdown.**',
      );
    }
    expect(reviewPlan({ ...summary, fallback: 'old' })).toContain(
      'written by an older version of Scribbler',
    );
  });

  it('says what is in the scribbles already', () => {
    const again = reviewPlan({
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
    expect(plan).not.toContain('already');
  });

  it('says when there is nothing to add', () => {
    const empty = reviewPlan({
      ...summary,
      preset: null,
      scribbles: [],
      outside: [],
    });
    expect(empty).toContain('There is nothing to add');
    expect(empty).toContain('(an export without a preset)');
  });
});

describe('reviewReport', () => {
  it('lists every item not placed, and what Word decided', () => {
    const report = reviewReport(summary);
    expect(report).toContain(
      "2 items of the editor's changes and comments are not in the scribbles.",
    );
    expect(report).toContain('**Substitution** by Ed');
    expect(report).toContain(
      '## Decided in Word\n\n### Harbour (draft/harbour.md)\n\n2 of your changes',
    );
    const one = reviewReport({
      ...summary,
      scribbles: [{ ...summary.scribbles[1]!, gone: 1 }],
      outside: [changed],
    });
    expect(one).toContain('1 item of the editor');
    expect(one).toContain('1 of your changes was accepted or rejected');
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
