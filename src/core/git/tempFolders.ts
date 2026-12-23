/**
 * Temp folders that Scribbler's git calls leave behind: a save point's
 * index (`scribbler-index-*`) when Windows keeps a file in it locked, or
 * when VS Code is stopped during a save point, and the empty hooks folder
 * made for a sign-in (`scribbler-no-hooks-*`). Each is a folder made by
 * `fs.mkdtemp`, which adds six letters or digits to the prefix.
 */
const TEMP_FOLDER = /^scribbler-(?:index|no-hooks)-[A-Za-z0-9]{6}$/;

/**
 * How old a temp folder must be before it is swept. A git command gives up
 * after a minute, so a day leaves the folders of every window still at work
 * alone, with a wide margin for a clock that jumps.
 */
export const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

/** One entry of the temp directory, as `lstat` sees it. */
export interface TempEntry {
  name: string;
  /** A real folder: not a file, and not a link to a folder. */
  directory: boolean;
  /** Last modified, in milliseconds since the epoch. */
  modified: number;
}

/** True when `name` could be one of Scribbler's temp folders. */
export function isTempFolderName(name: string): boolean {
  return TEMP_FOLDER.test(name);
}

/**
 * The names among `entries` that are Scribbler's temp folders and older
 * than `maxAge` at `now`: the ones to delete.
 */
export function staleTempFolders(
  entries: readonly TempEntry[],
  now: number,
  maxAge = STALE_AFTER_MS,
): string[] {
  return entries
    .filter(
      (entry) =>
        entry.directory &&
        isTempFolderName(entry.name) &&
        now - entry.modified > maxAge,
    )
    .map((entry) => entry.name);
}
