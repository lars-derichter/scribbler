import { promises as fs } from 'node:fs';

/**
 * The errors Windows gives for a file another program has open without
 * sharing it for delete (a virus scanner, the search indexer, a file
 * watcher, git): a rename over it or a delete of it fails until that
 * program closes it, usually within milliseconds.
 */
const BUSY_CODES = new Set(['EACCES', 'EBUSY', 'EPERM']);

/** The waits between tries, in ms: about 2 s in all. */
export const BUSY_DELAYS: readonly number[] = [
  10, 20, 40, 80, 160, 250, 250, 250, 250, 250, 250, 250,
];

export interface RetryOptions {
  /** `process.platform` by default: only Windows retries. */
  platform?: string;
  delays?: readonly number[];
  sleep?: (ms: number) => Promise<void>;
  /**
   * The file the operation writes or replaces. When it is read-only, an
   * EPERM or EACCES is a refusal, not a busy file: thrown at once.
   */
  target?: string;
  /** `fs.promises.lstat` by default. */
  lstat?: (path: string) => Promise<{ mode: number }>;
}

/** The codes Windows also gives for a write to a read-only file. */
const READ_ONLY_CODES = new Set(['EACCES', 'EPERM']);

/**
 * Runs `operation`, and on Windows runs it again while it fails with an
 * error of a file that is busy, waiting `delays` between tries. When the
 * file stays busy the first error is thrown, about 2 s later: a real
 * permission problem is reported, never retried for ever. Other errors,
 * and every error on other platforms (where these codes always mean a
 * permission problem), are thrown at once, and so is the error of a
 * `target` that is read-only (no owner write bit, which is how Node shows
 * the Windows read-only attribute): no wait can change that.
 */
export async function retryWhileBusy<T>(
  operation: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const platform = options.platform ?? process.platform;
  const delays = options.delays ?? BUSY_DELAYS;
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let first: unknown;
  for (let attempt = 0; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      if (
        platform !== 'win32' ||
        typeof code !== 'string' ||
        !BUSY_CODES.has(code)
      ) {
        throw error;
      }
      if (
        first === undefined &&
        options.target !== undefined &&
        READ_ONLY_CODES.has(code) &&
        (await isReadOnly(options.target, options.lstat ?? fs.lstat))
      ) {
        throw error;
      }
      first ??= error;
      if (attempt >= delays.length) {
        throw first;
      }
      await sleep(delays[attempt] as number);
    }
  }
}

/** Whether `path` exists without the owner's write bit. */
async function isReadOnly(
  path: string,
  lstat: (path: string) => Promise<{ mode: number }>,
): Promise<boolean> {
  try {
    return ((await lstat(path)).mode & 0o200) === 0;
  } catch {
    return false;
  }
}
