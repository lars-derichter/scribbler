import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type * as vscode from 'vscode';
import type { GitHost } from '../../core/git/project';
import { type GitRunner, GitSpawnError } from '../../core/git/runner';
import { gitEnvironment, gitSubcommand, signInEnv } from '../../core/git/env';
import { parseVersion } from '../../core/git/parse';
import {
  isTempFolderName,
  staleTempFolders,
  type TempEntry,
} from '../../core/git/tempFolders';
import { commandLine } from '../../core/pandoc';
import { findExecutable } from '../../core/executable';
import { isExecutable } from '../fsUtil';

/** Local commands; a lock or a huge repository can make them slow. */
const LOCAL_TIMEOUT_MS = 60_000;
/** Fetch and push wait for the network. */
const NETWORK_TIMEOUT_MS = 120_000;
const MAX_OUTPUT = 256 * 1024 * 1024;

/** Commands that only read: logged at debug level, to keep the log short. */
const READS = new Set([
  '--version',
  'rev-parse',
  'symbolic-ref',
  'var',
  'status',
  'log',
  'rev-list',
  'cat-file',
  'diff',
  'ls-files',
  'for-each-ref',
  'merge-base',
  'hash-object',
]);

const subcommand = gitSubcommand;

/**
 * Where the GitHub sign-in comes from: VS Code's GitHub account, asked
 * without showing anything, and an empty folder for `core.hooksPath`.
 */
export interface SignInSource {
  /** The token of a GitHub session that exists already; never prompts. */
  token(): Promise<string | undefined>;
  /** An empty folder that stays empty: hooks are looked up there. */
  hooksPath(): Promise<string>;
}

/**
 * Test hook (e2e only): git subcommands that fail as if the process could
 * not run, e.g. `push` → `timeout`, without starting git.
 */
export const gitFaults = new Map<string, GitSpawnError['reason']>();

/**
 * Runs git with `execFile`: no shell, so arguments are never parsed or
 * expanded. Prompts are off (`GIT_TERMINAL_PROMPT=0`): git fails instead of
 * waiting for a password nobody can type. No `GIT_*` variable of the
 * extension host's environment reaches git (see `gitEnvironment`), so
 * nothing redirects it to another repository. git is started by its
 * absolute path, found on `PATH` once (see `findExecutable`): a bare name
 * would let Windows run a `git.exe` from the project folder. Every command
 * goes to `log`, with its standard error; commands that change something at
 * info level.
 */
export function gitRunner(
  log: vscode.LogOutputChannel,
  /** `GIT_*` variables to inherit after all (the e2e tests' isolation). */
  keep: readonly string[] = [],
  signIn?: SignInSource,
): GitRunner {
  let version: Promise<readonly number[] | undefined> | undefined;
  let program: Promise<string | undefined> | undefined;
  /** Kept once found; looked up again while missing, so installing git helps. */
  const gitProgram = async (): Promise<string | undefined> => {
    program ??= findExecutable('git', {
      platform: process.platform,
      pathVariable: process.env.PATH,
      isExecutable,
    }).then((found) => {
      if (found) {
        log.debug(`git is ${found}`);
      } else {
        program = undefined;
      }
      return found;
    });
    return program;
  };
  const run: GitRunner = async (args, options = {}) => {
    if (!signIn || options.signIn === undefined || !options.network) {
      return spawn(args, options);
    }
    version ??= spawn(['--version']).then(
      (result) => (result.code === 0 ? parseVersion(result.stdout) : undefined),
      () => undefined,
    );
    const env = signInEnv(args, options, {
      version: await version,
      token: await signIn.token(),
      hooksPath: await signIn.hooksPath(),
    });
    if (env) {
      // Says that, never what: the environment is not logged.
      log.debug(
        `git ${subcommand(args)}: signed in with VS Code's GitHub account`,
      );
    }
    return spawn(
      args,
      env ? { ...options, env: { ...options.env, ...env } } : options,
    );
  };
  const spawn: GitRunner = async (args, options = {}) => {
    const file = await gitProgram();
    return new Promise((resolve, reject) => {
      const line = commandLine('git', args);
      const write = READS.has(subcommand(args))
        ? (text: string) => log.debug(text)
        : (text: string) => log.info(text);
      write(`${line}${options.cwd ? `  (in ${options.cwd})` : ''}`);
      const fault = gitFaults.get(subcommand(args));
      if (fault) {
        log.error(`${line}: test fault ${fault}`);
        reject(new GitSpawnError(fault, `${line} did not finish in time`));
        return;
      }
      if (!file) {
        const message = `git was not found on PATH (${process.env.PATH ?? ''})`;
        log.error(message);
        reject(new GitSpawnError('notFound', message));
        return;
      }
      const child = execFile(
        file,
        [...args],
        {
          cwd: options.cwd,
          env: gitEnvironment(process.env, options.env, keep),
          encoding: 'buffer',
          maxBuffer: MAX_OUTPUT,
          timeout: options.network ? NETWORK_TIMEOUT_MS : LOCAL_TIMEOUT_MS,
          windowsHide: true,
        },
        (error, stdout, stderr) => {
          const err = stderr.toString('utf8').trim();
          const failure = error as
            | (NodeJS.ErrnoException & { killed?: boolean; signal?: string })
            | null;
          if (failure?.code === 'ENOENT') {
            log.error(`git was not found: ${failure.message}`);
            reject(new GitSpawnError('notFound', failure.message));
            return;
          }
          if (failure?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
            log.error(`${line}: output too large`);
            reject(new GitSpawnError('tooLarge', `${line}: output too large`));
            return;
          }
          if (failure?.killed || (failure && failure.signal)) {
            log.error(`${line}: did not finish in time`);
            reject(
              new GitSpawnError('timeout', `${line} did not finish in time`),
            );
            return;
          }
          const code = failure
            ? typeof failure.code === 'number'
              ? failure.code
              : 1
            : 0;
          if (err !== '') {
            (code === 0 ? write : (text: string) => log.warn(text))(
              `git ${args[0] ?? ''}: ${err}`,
            );
          }
          if (code !== 0) {
            log.warn(`${line} exited with code ${code}`);
          }
          resolve({
            stdout: stdout.toString(options.binary ? 'latin1' : 'utf8'),
            stderr: err,
            code,
          });
        },
      );
      child.stdin?.on('error', () => undefined);
      child.stdin?.end(options.input ?? '');
    });
  };
  return run;
}

/** The git host on the real file system, with a temp folder per index. */
export function gitHost(
  log: vscode.LogOutputChannel,
  keep: readonly string[] = [],
  signIn?: SignInSource,
): GitHost {
  return {
    run: gitRunner(log, keep, signIn),
    exists: async (target) => {
      try {
        await fs.stat(target);
        return true;
      } catch {
        return false;
      }
    },
    tempDir: async () => {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'scribbler-index-'));
      return {
        path: dir,
        // Runs in a `finally`: an error here would hide how the git
        // commands before it went (a save point made, or why not). On
        // Windows a git that just exited can keep a file locked a moment;
        // a temp folder left behind is harmless.
        release: () =>
          fs
            .rm(dir, {
              recursive: true,
              force: true,
              maxRetries: 5,
              retryDelay: 100,
            })
            .catch((error: unknown) =>
              log.warn(`Could not remove ${dir}: ${String(error)}`),
            ),
      };
    },
  };
}

/**
 * Deletes Scribbler's own temp folders that earlier sessions left in the
 * temp directory and that are more than a day old (see `staleTempFolders`).
 * Links are never followed; anything that fails is left for the next time.
 */
export async function sweepTempFolders(
  log: vscode.LogOutputChannel,
  now = Date.now(),
): Promise<void> {
  const tmp = os.tmpdir();
  let names: string[];
  try {
    names = (await fs.readdir(tmp)).filter(isTempFolderName);
  } catch {
    return;
  }
  const entries: TempEntry[] = [];
  for (const name of names) {
    const stat = await fs.lstat(path.join(tmp, name)).catch(() => undefined);
    if (stat) {
      entries.push({
        name,
        directory: stat.isDirectory(),
        modified: stat.mtimeMs,
      });
    }
  }
  for (const name of staleTempFolders(entries, now)) {
    const dir = path.join(tmp, name);
    try {
      await fs.rm(dir, { recursive: true, force: true });
      log.info(`Removed ${dir}, left by an earlier session.`);
    } catch {
      // In use, or not ours to remove (a shared /tmp): leave it.
    }
  }
}
