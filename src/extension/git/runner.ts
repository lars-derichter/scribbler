import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type * as vscode from 'vscode';
import type { GitHost } from '../../core/git/project';
import { type GitRunner, GitSpawnError } from '../../core/git/runner';
import { commandLine } from '../../core/pandoc';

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

/** The git command in `args`, after any `-c key=value` options. */
function subcommand(args: readonly string[]): string {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-c') {
      i++;
    } else {
      return args[i] ?? '';
    }
  }
  return '';
}

/** Test hook (e2e only): environment added to every git command. */
export const gitTestEnv: { env?: Record<string, string> } = {};

/**
 * Runs git with `execFile`: no shell, so arguments are never parsed or
 * expanded. Prompts are off (`GIT_TERMINAL_PROMPT=0`): git fails instead of
 * waiting for a password nobody can type. Every command goes to `log`, with
 * its standard error; commands that change something at info level.
 */
export function gitRunner(log: vscode.LogOutputChannel): GitRunner {
  return (args, options = {}) =>
    new Promise((resolve, reject) => {
      const line = commandLine('git', args);
      const write = READS.has(subcommand(args))
        ? (text: string) => log.debug(text)
        : (text: string) => log.info(text);
      write(`${line}${options.cwd ? `  (in ${options.cwd})` : ''}`);
      const child = execFile(
        'git',
        [...args],
        {
          cwd: options.cwd,
          env: {
            ...process.env,
            GIT_TERMINAL_PROMPT: '0',
            ...gitTestEnv.env,
            ...options.env,
          },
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
}

/** The git host on the real file system, with a temp folder per index. */
export function gitHost(log: vscode.LogOutputChannel): GitHost {
  return {
    run: gitRunner(log),
    exists: async (target) => {
      try {
        await fs.stat(target);
        return true;
      } catch {
        return false;
      }
    },
    tempDir: async () => {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'scribbles-index-'));
      return {
        path: dir,
        release: () => fs.rm(dir, { recursive: true, force: true }),
      };
    },
  };
}
