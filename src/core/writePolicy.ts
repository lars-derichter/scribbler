/**
 * Where Scribbler may write inside a project, judged on the path a write
 * really lands on once links are resolved. Paths are relative to the project
 * folder, with `/` between segments.
 */

/**
 * How a write treats a link at its final path segment. `replace` writes a
 * new directory entry over it (an atomic rename, an exclusive create, a
 * move, a delete): the link itself is replaced or removed, and only the
 * folders on the way are followed. `follow` writes through it (saving an
 * editor, creating a folder, a program writing its output file), so the
 * link's destination is what gets written.
 */
export type WriteMode = 'replace' | 'follow';

/** The manifest's file name. */
const MANIFEST = 'scribbler.yaml';

/**
 * Why a write to `declared` may not land on `real`, or undefined when it
 * may. `real` is where the write lands with links resolved (for `replace`,
 * only the folders on the way resolved). The same rules as for declared
 * paths: no folder whose name starts with a dot (`.git`, `.vscode` hold
 * settings, some of which run code; with `follow`, no such file either), and
 * nothing reaches the manifest except a write to the manifest itself. The
 * returned text completes "Scribbler won't write <declared>: …".
 */
export function writeProblem(
  declared: string,
  real: string,
  mode: WriteMode,
): string | undefined {
  const linked = declared !== real ? ' through a link' : '';
  const segments = real.split('/');
  const checked = mode === 'replace' ? segments.slice(0, -1) : segments;
  const hidden = checked.findIndex((segment) => segment.startsWith('.'));
  if (hidden >= 0) {
    return hidden === segments.length - 1
      ? `it leads to ${real}${linked}, and Scribbler doesn't write a file or folder whose name starts with a dot`
      : `it leads into ${segments.slice(0, hidden + 1).join('/')}/${linked}, and Scribbler doesn't write in a folder whose name starts with a dot`;
  }
  if (real.toLowerCase() === MANIFEST && declared.toLowerCase() !== MANIFEST) {
    return `it leads to ${MANIFEST}${linked}`;
  }
  return undefined;
}

/** The one settings file Scribbler writes itself (see `settingsWriteProblem`). */
export const SETTINGS_FILES = ['.vscode/extensions.json'] as const;

/**
 * Why `declared`, landing on `real`, may not be written as a project
 * settings file; undefined when it may. VS Code writes the project's
 * `settings.json` through its configuration API, but extension
 * recommendations have no API, so Scribbler writes
 * `.vscode/extensions.json` itself: that file only, reached without any
 * link on the way, so a committed link can't carry the write elsewhere.
 */
export function settingsWriteProblem(
  declared: string,
  real: string,
): string | undefined {
  if (declared !== real) {
    return `it leads to ${real} through a link`;
  }
  return (SETTINGS_FILES as readonly string[]).includes(real)
    ? undefined
    : `it is not ${SETTINGS_FILES.join(' or ')}`;
}

/**
 * Why a record of an export (see `exportRecord.ts`) may not be written to,
 * or deleted from, `declared`, landing on `real`; undefined when it may.
 * Records are the one thing Scribbler writes in a folder whose name starts
 * with a dot: only a JSON file right in `.scribbler/exports`, reached
 * without any link on the way, so a committed link can't carry the write
 * elsewhere.
 */
export function recordWriteProblem(
  declared: string,
  real: string,
): string | undefined {
  if (declared !== real) {
    return `it leads to ${real} through a link`;
  }
  return /^\.scribbler\/exports\/[^./][^/]*\.json$/.test(real)
    ? undefined
    : `it is not a record in .scribbler/exports`;
}
