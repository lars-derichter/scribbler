import { describe, expect, it } from 'vitest';
import {
  type ExecutableLookup,
  findExecutable,
  findProgram,
} from './executable';

function lookup(
  platform: NodeJS.Platform,
  pathVariable: string | undefined,
  files: readonly string[],
): ExecutableLookup & { asked: string[] } {
  const asked: string[] = [];
  return {
    platform,
    pathVariable,
    asked,
    isExecutable: (file) => {
      asked.push(file);
      return Promise.resolve(files.includes(file));
    },
  };
}

describe('finding a program on PATH', () => {
  it('returns the first PATH folder that has it', async () => {
    const found = await findExecutable(
      'git',
      lookup('darwin', '/opt/local/bin:/usr/bin', [
        '/usr/bin/git',
        '/opt/local/bin/git',
      ]),
    );
    expect(found).toBe('/opt/local/bin/git');
  });

  it('never looks in the working folder on POSIX', async () => {
    const machine = lookup('linux', ':.:bin:/usr/bin', ['/usr/bin/git']);
    expect(await findExecutable('git', machine)).toBe('/usr/bin/git');
    expect(machine.asked).toEqual(['/usr/bin/git']);
  });

  it('never looks in the working folder on Windows', async () => {
    const machine = lookup('win32', '.;Git\\cmd;;C:\\Program Files\\Git\\cmd', [
      'C:\\Program Files\\Git\\cmd\\git.exe',
    ]);
    expect(await findExecutable('git', machine)).toBe(
      'C:\\Program Files\\Git\\cmd\\git.exe',
    );
    expect(machine.asked).toEqual([
      'C:\\Program Files\\Git\\cmd\\git.com',
      'C:\\Program Files\\Git\\cmd\\git.exe',
    ]);
  });

  it('tries .com before .exe and never a script on Windows', async () => {
    const machine = lookup('win32', 'C:\\tools', [
      'C:\\tools\\git.cmd',
      'C:\\tools\\git.exe',
      'C:\\tools\\git.com',
    ]);
    expect(await findExecutable('git', machine)).toBe('C:\\tools\\git.com');
  });

  it('accepts a quoted Windows PATH folder', async () => {
    const quoted = lookup('win32', '"C:\\Git\\cmd";C:\\Windows', [
      'C:\\Git\\cmd\\git.exe',
    ]);
    expect(await findExecutable('git', quoted)).toBe('C:\\Git\\cmd\\git.exe');
  });

  it('returns nothing without PATH or without the program', async () => {
    expect(
      await findExecutable('git', lookup('linux', undefined, [])),
    ).toBeUndefined();
    expect(
      await findExecutable('git', lookup('linux', '/usr/bin', [])),
    ).toBeUndefined();
  });
});

describe('finding a program that may be a script', () => {
  it('prefers the program in any PATH folder to a script before it', async () => {
    const machine = lookup('win32', 'C:\\shims;C:\\Pandoc', [
      'C:\\shims\\pandoc.cmd',
      'C:\\Pandoc\\pandoc.exe',
    ]);
    expect(await findProgram('pandoc', machine)).toEqual({
      kind: 'found',
      file: 'C:\\Pandoc\\pandoc.exe',
    });
  });

  it('names a .cmd or .bat when there is nothing else', async () => {
    const machine = lookup('win32', '.;C:\\shims', [
      '.\\pandoc.exe',
      'C:\\shims\\pandoc.bat',
    ]);
    expect(await findProgram('pandoc', machine)).toEqual({
      kind: 'script',
      file: 'C:\\shims\\pandoc.bat',
    });
  });

  it('looks for a name with .exe as it is', async () => {
    const machine = lookup('win32', 'C:\\Pandoc', ['C:\\Pandoc\\pandoc.exe']);
    expect(await findProgram('pandoc.exe', machine)).toEqual({
      kind: 'found',
      file: 'C:\\Pandoc\\pandoc.exe',
    });
    expect(machine.asked).toEqual(['C:\\Pandoc\\pandoc.exe']);
  });

  it('knows no scripts on POSIX', async () => {
    const machine = lookup('linux', '/usr/bin', ['/usr/bin/pandoc.cmd']);
    expect(await findProgram('pandoc', machine)).toEqual({ kind: 'missing' });
    expect(machine.asked).toEqual(['/usr/bin/pandoc']);
  });
});
