import { describe, expect, it } from 'vitest';
import { topPadding, TYPEWRITER_PADDING } from './typewriter';
import { QUIET_PADDING } from './writingSetup';

describe('topPadding', () => {
  it('takes the top padding over when it turns on', () => {
    expect(topPadding(true, undefined, undefined)).toBe(TYPEWRITER_PADDING);
    expect(topPadding(true, QUIET_PADDING, QUIET_PADDING)).toBe(
      TYPEWRITER_PADDING,
    );
    expect(topPadding(true, 100, undefined)).toBe(TYPEWRITER_PADDING);
  });

  it('writes nothing when the padding is already on', () => {
    expect(topPadding(true, TYPEWRITER_PADDING, undefined)).toBe('keep');
  });

  it("gives the writing setup's padding back when it turns off", () => {
    expect(topPadding(false, TYPEWRITER_PADDING, QUIET_PADDING)).toBe(
      QUIET_PADDING,
    );
  });

  it('removes the padding without the setup', () => {
    expect(topPadding(false, TYPEWRITER_PADDING, undefined)).toBeUndefined();
    expect(topPadding(false, TYPEWRITER_PADDING, 20)).toBeUndefined();
  });

  it("leaves a padding that isn't Scribbler's alone when it turns off", () => {
    expect(topPadding(false, undefined, undefined)).toBe('keep');
    expect(topPadding(false, QUIET_PADDING, QUIET_PADDING)).toBe('keep');
    expect(topPadding(false, 100, QUIET_PADDING)).toBe('keep');
  });
});
