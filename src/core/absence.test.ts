import { describe, expect, it } from 'vitest';
import { confirmAbsent } from './absence';

/** A presence check that answers from a script, recording the sleeps. */
function script(answers: boolean[]) {
  const sleeps: number[] = [];
  let calls = 0;
  return {
    sleeps,
    calls: () => calls,
    isPresent: () => Promise.resolve(answers[calls++] ?? true),
    sleep: (ms: number) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
  };
}

describe('confirmAbsent', () => {
  it('is true when every check finds nothing', async () => {
    const s = script([false, false, false]);
    expect(await confirmAbsent(s.isPresent, { sleep: s.sleep })).toBe(true);
    expect(s.calls()).toBe(3);
    expect(s.sleeps).toEqual([150, 150]);
  });

  it('is false as soon as the file is back (a rewrite, not a removal)', async () => {
    const s = script([false, true, false]);
    expect(
      await confirmAbsent(s.isPresent, { sleep: s.sleep, delayMs: 20 }),
    ).toBe(false);
    expect(s.calls()).toBe(2);
    expect(s.sleeps).toEqual([20]);
  });

  it('is false right away for a present file', async () => {
    const s = script([true]);
    expect(await confirmAbsent(s.isPresent, { sleep: s.sleep })).toBe(false);
    expect(s.sleeps).toEqual([]);
  });

  it('checks at least once', async () => {
    const s = script([false]);
    expect(
      await confirmAbsent(s.isPresent, { sleep: s.sleep, checks: 0 }),
    ).toBe(true);
    expect(s.calls()).toBe(1);
  });

  it('waits with real timers by default', async () => {
    expect(
      await confirmAbsent(() => Promise.resolve(false), {
        checks: 2,
        delayMs: 1,
      }),
    ).toBe(true);
  });
});
