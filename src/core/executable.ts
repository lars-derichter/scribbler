import * as path from 'node:path';

/** What `findExecutable` needs from the machine, so tests can fake it. */
export interface ExecutableLookup {
  readonly platform: NodeJS.Platform;
  /** The `PATH` variable as the extension host has it. */
  readonly pathVariable: string | undefined;
  /** True when `file` is a regular file this user may run. */
  isExecutable(file: string): Promise<boolean>;
}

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
  const windows = lookup.platform === 'win32';
  const p = windows ? path.win32 : path.posix;
  const names = windows ? [`${name}.com`, `${name}.exe`] : [name];
  for (const raw of (lookup.pathVariable ?? '').split(p.delimiter)) {
    // Windows allows quotes around a PATH folder.
    const dir = windows ? raw.replace(/^"(.*)"$/, '$1') : raw;
    if (dir === '' || !p.isAbsolute(dir)) {
      continue;
    }
    for (const candidate of names) {
      const file = p.join(dir, candidate);
      if (await lookup.isExecutable(file)) {
        return file;
      }
    }
  }
  return undefined;
}
