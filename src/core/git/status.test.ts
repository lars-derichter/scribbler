import { describe, expect, it } from 'vitest';
import { DEFAULT_GIT_SETTINGS } from '../manifest';
import { autosavePause, intervalText } from './status';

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
