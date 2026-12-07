import { describe, expect, it } from 'vitest';
import { DEFAULT_GIT_SETTINGS } from '../manifest';
import {
  autosaveIntervalMs,
  autosavePause,
  intervalText,
  keepCopyPause,
} from './status';

describe('keepCopyPause', () => {
  it('keeps a copy when ready, after the first save point and not blocked', () => {
    expect(keepCopyPause({ ready: true, hasSavePoint: true })).toBeUndefined();
  });

  it('says why it keeps none, whatever the autosave setting', () => {
    expect(keepCopyPause({ ready: false, hasSavePoint: false })).toBe(
      'Save points are off for this project',
    );
    // An outer repository before the first save point gets no commit.
    expect(keepCopyPause({ ready: true, hasSavePoint: false })).toBe(
      'This project has no save point yet',
    );
    expect(
      keepCopyPause({ ready: true, hasSavePoint: true, blocked: 'detached' }),
    ).toBe('Scribbler cannot write to the history right now');
  });
});

describe('autosavePause', () => {
  const base = {
    settings: { ...DEFAULT_GIT_SETTINGS },
    ready: true,
    hasSavePoint: true,
  };

  it('runs when on, ready, after the first save point and not blocked', () => {
    expect(autosavePause(base)).toBeUndefined();
  });

  it('says why it does not run', () => {
    expect(
      autosavePause({
        ...base,
        settings: { ...base.settings, autosave: false },
      }),
    ).toMatch(/off for this project/);
    expect(autosavePause({ ...base, ready: false })).toMatch(/waiting/);
    expect(autosavePause({ ...base, hasSavePoint: false })).toBe(
      'Autosave starts after your first save point.',
    );
    expect(autosavePause({ ...base, blocked: 'noIdentity' })).toMatch(
      /name and email/,
    );
    expect(autosavePause({ ...base, blocked: 'detached' })).toMatch(
      /earlier version/,
    );
    expect(autosavePause({ ...base, blocked: 'inProgress' })).toMatch(
      /combining changes/,
    );
    expect(autosavePause({ ...base, blocked: 'error' })).toMatch(
      /cannot write/,
    );
  });
});

describe('intervalText', () => {
  it('says how often autosave runs', () => {
    expect(intervalText(10)).toBe('every 10 min');
    expect(intervalText(1)).toBe('every minute');
    expect(intervalText(0.5)).toBe('every 30 s');
    expect(intervalText(0.001)).toBe('every 1 s');
  });
});

describe('autosaveIntervalMs', () => {
  it('keeps the timer between a minute and a day', () => {
    expect(autosaveIntervalMs(10)).toBe(600_000);
    expect(autosaveIntervalMs(0)).toBe(60_000);
    expect(autosaveIntervalMs(-5)).toBe(60_000);
    expect(autosaveIntervalMs(1e9)).toBe(1440 * 60_000);
    expect(autosaveIntervalMs(Number.NaN)).toBe(600_000);
    expect(autosaveIntervalMs(Infinity)).toBe(600_000);
    expect(autosaveIntervalMs(1e9)).toBeLessThanOrEqual(2 ** 31 - 1);
  });
});
