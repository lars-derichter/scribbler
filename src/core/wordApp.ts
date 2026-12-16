/** Finding Microsoft Word on this computer, and the command that opens a file in it. */
import * as path from 'node:path';

/** What `findWord` needs from the machine, so tests can fake it. */
export interface WordLookup {
  readonly platform: NodeJS.Platform;
  readonly env: Readonly<Record<string, string | undefined>>;
  /** The user's home folder. */
  readonly home: string;
  exists(file: string): Promise<boolean>;
  /** A program's standard output, or undefined when it failed. */
  run(file: string, args: readonly string[]): Promise<string | undefined>;
}

const BUNDLE_ID = 'com.microsoft.Word';
const MAC_APP = 'Microsoft Word.app';
const APP_PATHS =
  'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\Winword.exe';

/**
 * Where Word is: the app on macOS, `WINWORD.EXE` on Windows; undefined when
 * it is not installed, and on Linux, which has no Word. On Windows the
 * registry says it (App Paths, where Office's installer puts every program
 * a name can start), for this computer, then for this user. On macOS it is
 * one of the Applications folders, else Spotlight knows.
 */
export async function findWord(
  lookup: WordLookup,
): Promise<string | undefined> {
  switch (lookup.platform) {
    case 'darwin':
      return findMacWord(lookup);
    case 'win32':
      return findWindowsWord(lookup);
    default:
      return undefined;
  }
}

async function findMacWord(lookup: WordLookup): Promise<string | undefined> {
  for (const folder of ['', lookup.home]) {
    const app = path.posix.join(folder, '/Applications', MAC_APP);
    if (await lookup.exists(app)) {
      return app;
    }
  }
  const found = await lookup.run('/usr/bin/mdfind', [
    `kMDItemCFBundleIdentifier == '${BUNDLE_ID}'`,
  ]);
  for (const line of (found ?? '').split('\n')) {
    if (line.endsWith('.app') && (await lookup.exists(line))) {
      return line;
    }
  }
  return undefined;
}

async function findWindowsWord(
  lookup: WordLookup,
): Promise<string | undefined> {
  // Named in full: Windows looks for a bare name in the working folder too.
  const reg = path.win32.join(
    lookup.env.SystemRoot ?? 'C:\\Windows',
    'System32',
    'reg.exe',
  );
  for (const root of ['HKLM', 'HKCU']) {
    const answer = await lookup.run(reg, [
      'query',
      `${root}\\${APP_PATHS}`,
      '/ve',
    ]);
    const program = answer && defaultValue(answer, lookup.env);
    if (
      program &&
      path.win32.isAbsolute(program) &&
      /\\winword\.exe$/i.test(program) &&
      (await lookup.exists(program))
    ) {
      return program;
    }
  }
  return undefined;
}

/**
 * The value `reg query … /ve` printed: what follows its type, since the
 * name before it is in the language of Windows (`(Default)`,
 * `(Standaard)`). Variables in it are filled in, and quotes left out.
 */
function defaultValue(
  answer: string,
  env: WordLookup['env'],
): string | undefined {
  const value = /\sREG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m.exec(answer)?.[1];
  const names = new Map(
    Object.entries(env).map(([name, text]) => [name.toLowerCase(), text]),
  );
  return value
    ?.replace(/^"(.*)"$/, '$1')
    .replace(
      /%([^%]+)%/g,
      (all, name: string) => names.get(name.toLowerCase()) ?? all,
    );
}

/** The command that opens `file` in the Word that `findWord` found. */
export function wordCommand(
  platform: NodeJS.Platform,
  word: string,
  file: string,
): { file: string; args: string[] } {
  return platform === 'darwin'
    ? { file: '/usr/bin/open', args: ['-a', word, file] }
    : { file: word, args: [file] };
}
