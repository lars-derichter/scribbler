/**
 * Confirms that a file is really gone. Saves and atomic writes can remove a
 * file for a moment before its new version appears (some editors save by
 * delete and create, and VS Code's file service deletes the target before an
 * overwriting rename), so one failed check proves nothing.
 */
export async function confirmAbsent(
  isPresent: () => Promise<boolean>,
  options: {
    /** How many checks in all; the file must be absent in every one. */
    checks?: number;
    delayMs?: number;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<boolean> {
  const checks = Math.max(options.checks ?? 3, 1);
  const delayMs = options.delayMs ?? 150;
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  for (let check = 0; check < checks; check++) {
    if (check > 0) {
      await sleep(delayMs);
    }
    if (await isPresent()) {
      return false;
    }
  }
  return true;
}
