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

describe('a member of an object setting', () => {
  const border = 'editorGroup.border';
  const clear = '#00000000';

  it("sets the member and keeps the writer's other colours", () => {
    expect(enterZen({ 'editor.background': '#fff' }, clear, border)).toEqual({
      next: { 'editor.background': '#fff', [border]: clear },
      remember: {},
    });
  });

  it('remembers the member it replaces', () => {
    expect(enterZen({ [border]: '#ccc' }, clear, border)?.remember).toEqual({
      prev: '#ccc',
    });
  });

  it('puts the member back and keeps colours added in Zen', () => {
    expect(
      leaveZen(
        { [border]: clear, 'editor.background': '#fff' },
        clear,
        { prev: '#ccc' },
        border,
      ),
    ).toEqual({ next: { [border]: '#ccc', 'editor.background': '#fff' } });
  });

  it('removes the setting when nothing else is left in it', () => {
    expect(leaveZen({ [border]: clear }, clear, {}, border)).toEqual({
      next: undefined,
    });
  });

  it('starts from no setting at all', () => {
    expect(enterZen(undefined, clear, border)).toEqual({
      next: { [border]: clear },
      remember: {},
    });
  });

  it('leaves a member the writer changed while in Zen', () => {
    expect(leaveZen({ [border]: '#f00' }, clear, {}, border)).toBeNull();
  });
});
