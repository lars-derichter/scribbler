/**
 * How the git core talks to git: an injected runner, so the core never
 * spawns processes itself. The extension runs git with `execFile` (see
 * src/extension/git/runner.ts); unit tests use a Node runner on temporary
 * repositories (testkit.ts).
 */

export interface GitRunOptions {
  /** The folder git runs in; the runner's default when left out. */
  cwd?: string;
  /** Written to git's standard input. */
  input?: string;
  /** Added to the environment git runs with. */
  env?: Record<string, string>;
  /**
   * Standard output as a binary string: one character per byte (latin1),
   * for output whose byte lengths matter (`cat-file --batch`) or whose
   * bytes may not be UTF-8. Otherwise it is decoded as UTF-8.
   */
  binary?: boolean;
  /** A command that talks to a remote: it gets a longer timeout. */
  network?: boolean;
  /**
   * Set by the core on a network command to a GitHub https address in a
   * repository Scribbler connected to GitHub: the runner may sign it in
   * (see `signInEnv`). Never set otherwise.
   */
  signIn?: 'github';
}

export interface GitResult {
  stdout: string;
  stderr: string;
  /** The exit code; 0 is success. */
  code: number;
}

/**
 * Runs git with `args` (never through a shell). Resolves with the result
 * whatever the exit code; rejects with a `GitSpawnError` only when git
 * could not run or finish.
 */
export type GitRunner = (
  args: readonly string[],
  options?: GitRunOptions,
) => Promise<GitResult>;

/** Git could not run at all, or did not finish. */
export class GitSpawnError extends Error {
  constructor(
    readonly reason: 'notFound' | 'timeout' | 'tooLarge' | 'failed',
    message: string,
  ) {
    super(message);
    this.name = 'GitSpawnError';
  }
}

/** A git command failed where success was expected. */
export class GitCommandError extends Error {
  constructor(
    readonly args: readonly string[],
    readonly code: number,
    readonly stderr: string,
  ) {
    const first = stderr.trim().split('\n').at(-1) ?? '';
    super(
      `git ${args[0] ?? ''} failed (exit code ${code})${first ? `: ${first}` : ''}`,
    );
    this.name = 'GitCommandError';
  }
}

/** Why a git operation was refused before it changed anything. */
export type RefusalReason =
  | 'notInstalled'
  | 'tooOld'
  | 'notRepo'
  | 'alreadyRepo'
  | 'detached'
  | 'inProgress'
  | 'noIdentity'
  | 'moved'
  | 'unbornHead'
  | 'noEarlierSavePoint'
  | 'notInSavePoint'
  | 'unsafePath'
  | 'ignoredInTheWay'
  | 'ignoredFiles'
  | 'busy'
  | 'badAddress'
  | 'folderExists'
  | 'error';

/**
 * An operation refused, with a message for the writer (no git terms) and
 * a technical detail for the log. Nothing was changed.
 */
export class GitRefusal extends Error {
  constructor(
    readonly reason: RefusalReason,
    message: string,
    readonly detail?: string,
  ) {
    super(message);
    this.name = 'GitRefusal';
  }
}

/**
 * A write that failed half way and could not be undone completely. The
 * message says, in the writer's words, what state the branch and the
 * files are in and which commit holds the writer's text; `detail` is for
 * the log.
 */
export class GitIncomplete extends Error {
  constructor(
    message: string,
    readonly detail: string,
  ) {
    super(message);
    this.name = 'GitIncomplete';
  }
}
