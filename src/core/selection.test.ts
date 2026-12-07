import { describe, expect, it } from 'vitest';
import { selectionFlags } from './selection';

describe('selectionFlags', () => {
  it('is in the trash when every item is a trashed scribble', () => {
    expect(
      selectionFlags([
        { kind: 'scribble', trash: true },
        { kind: 'scribble', trash: true, missing: true },
      ]).inTrash,
    ).toBe(true);
  });

  it('says whether anything is selected', () => {
    expect(selectionFlags([]).any).toBe(false);
    expect(selectionFlags([{ kind: 'section' }]).any).toBe(true);
  });

  it('is not in the trash for empty or mixed selections', () => {
    expect(selectionFlags([]).inTrash).toBe(false);
    expect(
      selectionFlags([{ kind: 'scribble', trash: true }, { kind: 'scribble' }])
        .inTrash,
    ).toBe(false);
    expect(selectionFlags([{ kind: 'section', trash: true }]).inTrash).toBe(
      false,
    );
  });

  it('describes what kinds of items are selected', () => {
    expect(
      selectionFlags([
        { kind: 'scribble', trash: true, missing: true },
        { kind: 'section' },
        { kind: 'unlistedFile' },
      ]),
    ).toEqual({
      any: true,
      inTrash: false,
      scribble: true,
      multipleScribbles: false,
      liveScribble: false,
      trashed: true,
      missing: true,
      unlisted: true,
      section: true,
    });
    expect(
      selectionFlags([{ kind: 'scribble' }, { kind: 'section', trash: true }]),
    ).toEqual({
      any: true,
      inTrash: false,
      scribble: true,
      multipleScribbles: false,
      liveScribble: true,
      trashed: false,
      missing: false,
      unlisted: false,
      section: false,
    });
  });

  it('says when several scribbles are selected', () => {
    expect(
      selectionFlags([{ kind: 'scribble' }, { kind: 'scribble', trash: true }])
        .multipleScribbles,
    ).toBe(true);
    expect(
      selectionFlags([{ kind: 'scribble' }, { kind: 'section' }])
        .multipleScribbles,
    ).toBe(false);
  });
});
