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
});
