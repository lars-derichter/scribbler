/**
 * Test support for the git core (not shipped, not covered): a Node runner
 * and temporary repositories, isolated from the developer's git config.
 */
import { execFile, execFileSync } from 'node:child_process';
import { promises as fs, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GitProject, type GitHost } from './project';
import { type GitRunner, GitSpawnError } from './runner';

/** An environment without the developer's config, with a fixed identity. */
export const ISOLATED_ENV: Record<string, string> = {
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Test Writer',
  GIT_AUTHOR_EMAIL: 'writer@example.com',
  GIT_COMMITTER_NAME: 'Test Writer',
  GIT_COMMITTER_EMAIL: 'writer@example.com',
  GIT_TERMINAL_PROMPT: '0',
};

/** The parent environment without anything that could leak an identity. */
function baseEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !/^(GIT_|EMAIL$)/.test(key)) {
      env[key] = value;
    }
  }
  return env;
}

/** A runner like the extension's, with `env` instead of the user's config. */
export function nodeRunner(
  env: Record<string, string> = ISOLATED_ENV,
): GitRunner {
  return (args, options = {}) =>
    new Promise((resolve, reject) => {
      const child = execFile(
        'git',
        [...args],
        {
          cwd: options.cwd,
          env: { ...baseEnv(), ...env, ...options.env },
          encoding: 'buffer',
          maxBuffer: 64 * 1024 * 1024,
        },
        (error, stdout, stderr) => {
          const spawnError = error as NodeJS.ErrnoException | null;
          if (spawnError?.code === 'ENOENT') {
            reject(new GitSpawnError('notFound', spawnError.message));
            return;
          }
          resolve({
            stdout: stdout.toString(options.binary ? 'latin1' : 'utf8'),
            stderr: stderr.toString('utf8'),
            code: error ? (typeof error.code === 'number' ? error.code : 1) : 0,
          });
        },
      );
      // git may exit without reading its input (a failed command, or one
      // that reads no stdin): the write then fails with EPIPE, which the
      // callback above reports through the exit code instead.
      child.stdin?.on('error', () => undefined);
      child.stdin?.end(options.input ?? '');
    });
}

/** A host on the real file system with the given runner. */
export function nodeHost(run: GitRunner = nodeRunner()): GitHost {
  return {
    run,
    exists: (path) => Promise.resolve(existsSync(path)),
    tempDir: async () => {
      const path = await fs.mkdtemp(join(tmpdir(), 'scribbler-index-'));
      return {
        path,
        release: () => fs.rm(path, { recursive: true, force: true }),
      };
    },
  };
}

/** Runs git synchronously in `cwd` for test setup; returns stdout. */
export function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    env: { ...baseEnv(), ...ISOLATED_ENV },
    encoding: 'utf8',
  }).trim();
}

/** A new temporary folder; remove it with `cleanup`. */
export function tempFolder(): string {
  return mkdtempSync(join(tmpdir(), 'scribbler-git-'));
}

/**
 * Removes a folder made by `tempFolder`. On Windows a file a process has
 * just closed (git, a virus scanner) can't be deleted for a moment: node
 * retries EBUSY and EPERM.
 */
export function cleanup(dir: string): void {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

/** Writes files (paths relative to `root`, folders created). */
export async function writeFiles(
  root: string,
  files: Record<string, string>,
): Promise<void> {
  for (const [path, text] of Object.entries(files)) {
    const full = join(root, path);
    await fs.mkdir(join(full, '..'), { recursive: true });
    await fs.writeFile(full, text);
  }
}

/** A minimal manifest with draft and trash sections. */
export function manifest(
  draft: { id: string; file: string }[],
  trash: { id: string; file: string }[] = [],
): string {
  const nodes = (list: { id: string; file: string }[]) =>
    list.length === 0
      ? '[]'
      : `\n${list.map((n) => `      - { id: ${n.id}, file: ${n.file} }`).join('\n')}`;
  return `version: 1
title: Test
sections:
  - id: draft
    title: Draft
    folder: draft
    children: ${nodes(draft)}
  - id: trash
    title: Trash
    folder: trash
    kind: trash
    children: ${nodes(trash)}
`;
}

/**
 * A repository at `root` (`git init -b main`) with a first commit of
 * `files`; returns the GitProject for `projectDir` (relative to root).
 */
export async function repoWith(
  root: string,
  files: Record<string, string>,
  projectDir = '.',
  run?: GitRunner,
): Promise<GitProject> {
  git(root, 'init', '-q', '-b', 'main');
  await writeFiles(root, files);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'First');
  const project = new GitProject(nodeHost(run), join(root, projectDir));
  // A project below the top of `root` uses the repository around it.
  project.useOuterRepository = projectDir !== '.';
  return project;
}
