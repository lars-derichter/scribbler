import * as path from 'node:path';

/** What `findExecutable` needs from the machine, so tests can fake it. */
export interface ExecutableLookup {
  readonly platform: NodeJS.Platform;
  /** The `PATH` variable as the extension host has it. */
  readonly pathVariable: string | undefined;
  /** True when `file` is a regular file this user may run. */
  isExecutable(file: string): Promise<boolean>;
}

/** What `findProgram` found on `PATH`. */
export type ProgramLookup =
  | { kind: 'found'; file: string }
  /** Only a `.cmd` or `.bat` (Windows), which Scribbler doesn't run. */
  | { kind: 'script'; file: string }
  | { kind: 'missing' };

/**
 * The absolute path of program `name`, searched in the `PATH` folders only.
 *
 * Starting a bare name lets the operating system choose, and on Windows it
 * looks in the child's working folder before `PATH`: a `git.exe` committed
 * to a project would run as soon as Scribbler runs git there. A relative
 * `PATH` entry (`.`, or an empty one, which means the working folder on
 * POSIX) has the same effect anywhere, so those entries are skipped.
 * Windows tries `.com`, then `.exe`, in each folder, the order libuv uses;
 * `.cmd` and `.bat` need a shell and are never chosen.
 */
export async function findExecutable(
  name: string,
  lookup: ExecutableLookup,
): Promise<string | undefined> {
  const found = await findProgram(name, lookup);
  return found.kind === 'found' ? found.file : undefined;
}

/**
 * As `findExecutable`, and when that finds nothing on Windows, the first
 * `.cmd` or `.bat` of that name on `PATH` (a package manager's shim), so
 * the message can say why it isn't run. A `name` that ends in `.exe` or
 * `.com` is looked for as it is.
 */
export async function findProgram(
  name: string,
  lookup: ExecutableLookup,
): Promise<ProgramLookup> {
  const windows = lookup.platform === 'win32';
  const p = windows ? path.win32 : path.posix;
  const named = windows && /\.(?:com|exe)$/i.test(name);
  const programs = !windows || named ? [name] : [`${name}.com`, `${name}.exe`];
  const scripts = !windows || named ? [] : [`${name}.cmd`, `${name}.bat`];
  const dirs = (lookup.pathVariable ?? '')
    .split(p.delimiter)
    // Windows allows quotes around a PATH folder.
    .map((raw) => (windows ? raw.replace(/^"(.*)"$/, '$1') : raw))
    .filter((dir) => dir !== '' && p.isAbsolute(dir));
  const first = async (names: readonly string[]) => {
    for (const dir of dirs) {
      for (const candidate of names) {
        const file = p.join(dir, candidate);
        if (await lookup.isExecutable(file)) {
          return file;
        }
      }
    }
    return undefined;
  };
  const program = await first(programs);
  if (program !== undefined) {
    return { kind: 'found', file: program };
  }
  const script = await first(scripts);
  return script === undefined
    ? { kind: 'missing' }
    : { kind: 'script', file: script };
}
