import { describe, expect, it } from 'vitest';
import {
  type ChoiceTarget,
  INHERIT,
  NEW_LABEL,
  fromPhrase,
  labelChoices,
  labelIdFor,
  parseTarget,
  statusChoices,
  toggleInclude,
} from './choices';
import { DEFAULT_STATUSES } from './manifest/types';

const name = (id: string) => `Node ${id}`;
const labels = [
  { id: 'anna', label: 'POV Anna', color: 'charts.red' },
  { id: 'ben', label: 'POV Ben', color: 'charts.blue' },
];
const fromCh1 = (value: string | undefined): ChoiceTarget['inherited'] => ({
  value,
  source: { kind: 'ancestor', nodeId: 'ch1' },
});

describe('fromPhrase', () => {
  it('reads after a value', () => {
    expect(fromPhrase({ kind: 'self' }, name)).toBe('');
    expect(fromPhrase({ kind: 'ancestor', nodeId: 'a' }, name)).toBe(
      'from Node a',
    );
    expect(fromPhrase({ kind: 'section' }, name)).toBe(
      'from the section defaults',
    );
    expect(fromPhrase({ kind: 'project' }, name)).toBe(
      'from the project defaults',
    );
    expect(fromPhrase({ kind: 'builtin' }, name)).toBe('by default');
  });
});

describe('statusChoices', () => {
  it('offers Inherit with the inherited value, then every status', () => {
    const choices = statusChoices(
      DEFAULT_STATUSES,
      [{ own: undefined, inherited: fromCh1('draft') }],
      name,
    );
    expect(choices.map((choice) => choice.label)).toEqual([
      'Inherit (currently: Draft from Node ch1)',
      'To do',
      'Draft',
      'Revised',
      'Final',
    ]);
    expect(choices[0]).toMatchObject({ current: true, description: 'current' });
    expect(choices[2]).toEqual({ id: 'draft', label: 'Draft', icon: 'edit' });
  });

  it('marks an own value as current', () => {
    const choices = statusChoices(
      DEFAULT_STATUSES,
      [
        {
          own: 'final',
          inherited: { value: 'todo', source: { kind: 'builtin' } },
        },
      ],
      name,
    );
    expect(choices[0]?.label).toBe('Inherit (currently: To do by default)');
    expect(choices[0]?.current).toBeUndefined();
    expect(choices[4]).toMatchObject({ id: 'final', current: true });
  });

  it('counts values shared by part of a selection', () => {
    const choices = statusChoices(
      DEFAULT_STATUSES,
      [
        { own: 'final', inherited: fromCh1('draft') },
        { own: 'final', inherited: fromCh1('draft') },
        {
          own: undefined,
          inherited: { value: 'todo', source: { kind: 'project' } },
        },
      ],
      name,
    );
    expect(choices[0]).toMatchObject({
      label: 'Inherit (differs per scribble)',
      description: 'current for 1 of 3',
    });
    expect(choices[4]).toMatchObject({ description: 'current for 2 of 3' });
    expect(choices[4]?.current).toBeUndefined();
  });

  it('shows an unknown inherited id as it is', () => {
    expect(
      statusChoices(
        DEFAULT_STATUSES,
        [
          {
            own: undefined,
            inherited: { value: undefined, source: { kind: 'builtin' } },
          },
        ],
        name,
      )[0]?.label,
    ).toBe('Inherit (currently: none by default)');
    expect(
      statusChoices(
        DEFAULT_STATUSES,
        [{ own: undefined, inherited: fromCh1('wip') }],
        name,
      )[0]?.label,
    ).toBe('Inherit (currently: wip from Node ch1)');
  });
});

describe('labelChoices', () => {
  it('keeps a label called new apart from New Label', () => {
    const choices = labelChoices(
      [{ id: 'new', label: 'New', color: 'charts.red' }],
      [{ own: 'new', inherited: fromCh1(undefined) }],
      name,
    );
    expect(choices.map((choice) => `${choice.id}:${choice.label}`)).toEqual([
      '$inherit:Inherit (currently: no label from Node ch1)',
      'none:No label',
      'new:New',
      '$new:New Label…',
    ]);
    expect(choices[2]?.current).toBe(true);
  });

  it('offers Inherit, No label, the labels in colour and New Label', () => {
    const choices = labelChoices(
      labels,
      [{ own: 'none', inherited: fromCh1('anna') }],
      name,
    );
    expect(choices.map((choice) => choice.id)).toEqual([
      '$inherit',
      'none',
      'anna',
      'ben',
      '$new',
    ]);
    expect(choices[0]?.label).toBe(
      'Inherit (currently: POV Anna from Node ch1)',
    );
    expect(choices[1]).toMatchObject({ label: 'No label', current: true });
    expect(choices[2]).toMatchObject({
      icon: 'circle-filled',
      color: 'charts.red',
    });
    expect(choices[4]?.label).toBe('New Label…');
  });

  it('says when nothing is inherited', () => {
    expect(
      labelChoices(
        labels,
        [
          {
            own: undefined,
            inherited: { value: undefined, source: { kind: 'builtin' } },
          },
        ],
        name,
      )[0]?.label,
    ).toBe('Inherit (currently: no label by default)');
  });
});

describe('toggleInclude', () => {
  const included = { exported: true, own: undefined, inherited: true };
  const excludedSelf = { exported: false, own: false, inherited: true };

  it('excludes included scribbles', () => {
    expect(toggleInclude([included, included])).toEqual([false, false]);
  });

  it('excludes a mixed selection first', () => {
    expect(toggleInclude([included, excludedSelf])).toEqual([false, 'keep']);
  });

  it('includes by removing the key when the inherited value includes', () => {
    expect(toggleInclude([excludedSelf])).toEqual([undefined]);
  });

  it('includes explicitly when the inherited value excludes', () => {
    expect(
      toggleInclude([
        { exported: false, own: undefined, inherited: false },
        { exported: false, own: false, inherited: false },
      ]),
    ).toEqual([true, true]);
  });

  it('leaves scribbles excluded by an ancestor alone', () => {
    expect(
      toggleInclude([{ exported: false, own: true, inherited: false }]),
    ).toEqual(['keep']);
  });
});

describe('parseTarget', () => {
  it('reads whole numbers with separators', () => {
    expect(parseTarget('1500')).toEqual({ ok: true, value: 1500 });
    expect(parseTarget(' 80,000 ')).toEqual({ ok: true, value: 80000 });
    expect(parseTarget('1.000')).toEqual({ ok: true, value: 1000 });
    expect(parseTarget('2 500')).toEqual({ ok: true, value: 2500 });
  });

  it('reads empty as no target', () => {
    expect(parseTarget('  ')).toEqual({ ok: true, value: null });
  });

  it('rejects other input', () => {
    for (const text of ['0', '-5', 'lots', '12a', '1e3']) {
      expect(parseTarget(text).ok).toBe(false);
    }
    expect(parseTarget('9'.repeat(20))).toEqual({
      ok: false,
      error: 'That number is too large.',
    });
  });
});

describe('labelIdFor', () => {
  it('slugs the name and avoids taken ids and none', () => {
    expect(labelIdFor('POV Carl', labels)).toBe('pov-carl');
    expect(labelIdFor('Anna', labels)).toBe('anna-2');
    expect(labelIdFor('None', labels)).toBe('none-2');
  });

  it('never gives a picker id', () => {
    expect(labelIdFor('New', [])).toBe('new');
    expect(labelIdFor('Inherit', [])).toBe('inherit');
    expect(labelIdFor('$new', [])).toBe('new');
    expect([INHERIT, NEW_LABEL]).not.toContain(labelIdFor('Inherit', []));
  });
});
