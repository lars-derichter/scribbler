import { describe, expect, it } from 'vitest';
import { enterZen, leaveZen } from './zenExtras';

describe('enterZen', () => {
  it('writes the value and remembers the one it replaces', () => {
    expect(enterZen(10, 0)).toEqual({ next: 0, remember: { prev: 10 } });
  });

  it('remembers that the project had no value', () => {
    expect(enterZen(undefined, 0)).toEqual({ next: 0, remember: {} });
  });

  it('does nothing when the project already holds the value', () => {
    expect(enterZen(0, 0)).toBeUndefined();
  });
});

describe('leaveZen', () => {
  it('puts the remembered value back', () => {
    expect(leaveZen(0, 0, { prev: 10 })).toEqual({ next: 10 });
  });

  it('removes the setting when the project had none', () => {
    expect(leaveZen(0, 0, {})).toEqual({ next: undefined });
  });

  it('leaves a value Zen did not write', () => {
    expect(leaveZen(0, 0, undefined)).toBeNull();
  });

  it('leaves a value the writer changed while in Zen', () => {
    expect(leaveZen(12, 0, { prev: 10 })).toBeNull();
  });
});
