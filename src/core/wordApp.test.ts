import { describe, expect, it } from 'vitest';
import { findWord, wordCommand, type WordLookup } from './wordApp';

/** A machine with these files, where these commands answer. */
function machine(
  platform: NodeJS.Platform,
  files: string[],
  answers: Record<string, string> = {},
): WordLookup & { ran: string[] } {
  const ran: string[] = [];
  return {
    platform,
    home: '/Users/anna',
    env: { SystemRoot: 'C:\\Windows', ProgramFiles: 'C:\\Program Files' },
    ran,
    exists: (file) => Promise.resolve(files.includes(file)),
    run: (file, args) => {
      const command = [file, ...args].join(' ');
      ran.push(command);
      return Promise.resolve(
        Object.entries(answers).find(([part]) => command.includes(part))?.[1],
      );
    },
  };
}

const WINWORD =
  'C:\\Program Files\\Microsoft Office\\root\\Office16\\WINWORD.EXE';

/** What `reg query … /ve` prints. */
const answer = (value: string, name = '(Default)', type = 'REG_SZ') =>
  `\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Winword.exe\r\n    ${name}    ${type}    ${value}\r\n\r\n`;

describe('findWord', () => {
  it('finds the app in an Applications folder on macOS', async () => {
    const app = '/Applications/Microsoft Word.app';
    const mac = machine('darwin', [app]);
    expect(await findWord(mac)).toBe(app);
    expect(mac.ran).toEqual([]);
    expect(await findWord(machine('darwin', [`/Users/anna${app}`]))).toBe(
      `/Users/anna${app}`,
    );
  });

  it('asks Spotlight for an app somewhere else on macOS', async () => {
    const app = '/Volumes/Apps/Microsoft Word.app';
    const answers = { mdfind: `/gone/Microsoft Word.app\n${app}\n` };
    expect(await findWord(machine('darwin', [app], answers))).toBe(app);
    expect(await findWord(machine('darwin', []))).toBeUndefined();
    expect(
      await findWord(machine('darwin', [], { mdfind: '\n' })),
    ).toBeUndefined();
  });

  it('reads the registry on Windows, in any language', async () => {
    const windows = machine('win32', [WINWORD], {
      HKLM: answer(WINWORD, '(Standaard)'),
    });
    expect(await findWord(windows)).toBe(WINWORD);
    expect(windows.ran).toEqual([
      'C:\\Windows\\System32\\reg.exe query HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\Winword.exe /ve',
    ]);
  });

  it('reads a value for this user, with quotes and variables', async () => {
    const value =
      '"%PROGRAMFILES%\\Microsoft Office\\root\\Office16\\WINWORD.EXE"';
    expect(
      await findWord(
        machine('win32', [WINWORD], {
          HKCU: answer(value, '(Default)', 'REG_EXPAND_SZ'),
        }),
      ),
    ).toBe(WINWORD);
  });

  it('takes nothing but a WINWORD.EXE that is there', async () => {
    const find = (value: string, files: string[]) =>
      findWord(machine('win32', files, { HKLM: answer(value) }));
    expect(await find(WINWORD, [])).toBeUndefined();
    expect(await find('C:\\evil.exe', ['C:\\evil.exe'])).toBeUndefined();
    expect(await find('winword.exe', ['winword.exe'])).toBeUndefined();
    expect(await find('(value not set)', [])).toBeUndefined();
    expect(await findWord(machine('win32', [WINWORD]))).toBeUndefined();
  });

  it('finds none on Linux', async () => {
    const linux = machine('linux', ['/Applications/Microsoft Word.app']);
    expect(await findWord(linux)).toBeUndefined();
    expect(linux.ran).toEqual([]);
  });
});

describe('wordCommand', () => {
  it('opens the file in that Word', () => {
    expect(
      wordCommand('darwin', '/Applications/Microsoft Word.app', '/p/a b.docx'),
    ).toEqual({
      file: '/usr/bin/open',
      args: ['-a', '/Applications/Microsoft Word.app', '/p/a b.docx'],
    });
    expect(wordCommand('win32', WINWORD, 'C:\\p\\a b.docx')).toEqual({
      file: WINWORD,
      args: ['C:\\p\\a b.docx'],
    });
  });
});
