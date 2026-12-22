/**
 * Git for one Scribbler project: finding its repository, the preconditions
 * of every write, autosaves, save points (with the autosave squash), undo,
 * restore, history, old versions and the remote. Commits are built with
 * plumbing in a temporary index, so the user's own index and files outside
 * the project folder are never touched; HEAD moves with a compare-and-swap.
 */
import { RECORDS_FOLDER } from '../exportRecord';
import { isGitHubHttps } from './env';
import { type Manifest, parseManifest, type Section } from '../manifest';
import { walk } from '../tree';
import { countWords } from '../wordcount';
import { countedSections } from '../words';
import {
  buildHistory,
  type EntryKind,
  entryKind,
  formatDate,
  type History,
  type HistoryEntry,
  RECENT_SAVE_POINTS,
  savePoints,
  toEntry,
} from './history';
import {
  autosaveMessage,
  beforeDeleteMessage,
  isAutosave,
  type BatchObject,
  type CommitInfo,
  cleanName,
  decodeBinary,
  type FileChange,
  isIndexLocked,
  isRefRace,
  AUTOSAVE_TRAILER,
  BEFORE_DELETE_TRAILER,
  LOG_FORMAT,
  MIN_GIT_VERSION,
  parseBatch,
  parseLog,
  parseNameStatus,
  parseStatus,
  parseVersion,
  remoteProblem,
  type RemoteProblem,
  SAVE_POINT_TRAILER,
  savePointMessage,
  type StatusEntry,
  versionAtLeast,
} from './parse';
import {
  GitCommandError,
  GitIncomplete,
  GitRefusal,
  type GitResult,
  type GitRunner,
  type GitRunOptions,
  GitSpawnError,
} from './runner';

export const MANIFEST_NAME = 'scribbler.yaml';

/** Retries while the index is locked: 100 ms, 200 ms, ... 800 ms, 4.4 s in all. */
const INDEX_RETRIES = 9;

/** How many commits along the history Scribbler reads at most. */
export const HISTORY_LIMIT = 1000;

/** Where to read about setting user.name and user.email. */
export const IDENTITY_HELP_URL =
  'https://git-scm.com/book/en/v2/Getting-Started-First-Time-Git-Setup#_your_identity';

/** The name and email git puts on save points. */
export interface Identity {
  name: string;
  email: string;
}

/**
 * Why a name for save points is refused, or undefined when git takes it.
 * Git refuses `<`, `>` and line breaks in a name.
 */
export function identityNameProblem(name: string): string | undefined {
  if (name.trim() === '') {
    return 'Enter your name.';
  }
  return /[<>\r\n]/.test(name)
    ? 'A name cannot hold < or > or a line break.'
    : undefined;
}

/** Why an email for save points is refused, or undefined when it is fine. */
export function identityEmailProblem(email: string): string | undefined {
  const trimmed = email.trim();
  return /^[^\s<>@]+@[^\s<>@]+$/.test(trimmed)
    ? undefined
    : 'Enter an email address, such as anna@example.com.';
}

/** What the git core needs from its host besides the runner. */
export interface GitHost {
  run: GitRunner;
  /** Whether a file or folder exists at this absolute path. */
  exists(path: string): Promise<boolean>;
  /** A new empty folder outside the repository, for a temporary index. */
  tempDir(): Promise<{ path: string; release(): Promise<void> }>;
}

/** Where the project sits in its repository. */
export interface RepoLocation {
  /** The repository's top folder, as git reports it. */
  top: string;
  /** The project folder relative to `top`, with a trailing `/`; `''` at the top. */
  prefix: string;
  /** The project path in trailers: `prefix` without the `/`, or `.`. */
  projectPath: string;
  /** The absolute git directory. */
  gitDir: string;
}

/**
 * How the choice to keep the name and email in the repository's own config
 * is offered. For a project inside a larger repository that config is the
 * larger repository's, and covers every commit made there, so the choice
 * says so.
 */
export function repositoryScope(location: RepoLocation | undefined): {
  label: string;
  detail: string;
} {
  if (location && location.prefix !== '') {
    const name =
      location.top.split(/[\\/]/).filter(Boolean).pop() ?? location.top;
    return {
      label: `Only the repository in '${name}'`,
      detail: `Covers everything in that repository, not only this project: git keeps them in the settings of the repository in ${location.top}.`,
    };
  }
  return {
    label: 'Only this project',
    detail: "Git keeps them in this project's history settings.",
  };
}

/** The state a write starts from, once its preconditions hold. */
interface WriteContext {
  location: RepoLocation;
  /** The current commit; undefined before the first one. */
  head: string | undefined;
  /** The branch ref HEAD points to, e.g. `refs/heads/main`. */
  branch: string;
}

/** What a save point did. */
export interface SavePointResult {
  sha: string;
  /** The branch it was made on, e.g. `refs/heads/main`. */
  branch: string;
  /** How many autosaves it replaced. */
  squashed: number;
}

/** What a restore did. */
export type RestoreResult =
  | { kind: 'restored'; sha: string; branch: string; captured: boolean }
  | { kind: 'unchanged' };

export interface Upstream {
  /** The local branch, e.g. `refs/heads/main`. */
  branch: string;
  remote: string;
  /** The branch on the remote, e.g. `refs/heads/main`. */
  remoteRef: string;
  /** The local copy of it, e.g. `refs/remotes/origin/main`. */
  trackingRef: string;
  /** The remote's URL; empty when git can't tell. */
  url: string;
  /**
   * Where a push goes (`remote.<name>.pushurl`, else the URL); empty when
   * git can't tell.
   */
  pushUrl: string;
}

export type PushResult =
  | { kind: 'pushed' }
  | { kind: 'noUpstream' }
  /** The remote, its push address or branch changed since it was shown. */
  | { kind: 'changed' }
  | { kind: 'failed'; problem: RemoteProblem; detail: string };

/** What is at an address, before connecting to it. */
export type ProbeResult =
  | { kind: 'empty' }
  /** It has branches already: connecting would mix two histories. */
  | { kind: 'hasHistory' }
  | { kind: 'failed'; problem: RemoteProblem; detail: string };

export type ConnectResult =
  | { kind: 'connected'; upstream: Upstream }
  /** The branch has an upstream already; nothing changed. */
  | { kind: 'alreadyConnected'; upstream: Upstream }
  /** The repository has an `origin` with another address; nothing changed. */
  | { kind: 'otherServer'; url: string }
  /** The first push failed; a remote added for it was removed again. */
  | { kind: 'failed'; problem: RemoteProblem; detail: string };

export type CloneResult =
  | { kind: 'cloned' }
  | { kind: 'failed'; problem: RemoteProblem; detail: string };

/** What a remote is called when Scribbler adds one. */
export const REMOTE_NAME = 'origin';

/** The repository-local config key that says how Scribbler signs in. */
export const SIGN_IN_KEY = 'scribbler.signIn';

export type SignIn = 'github';

/**
 * Refuses an address git could read as an option, or that can't be one:
 * empty, with whitespace, or starting with a dash.
 */
export function checkAddress(url: string): void {
  if (url === '' || /\s/.test(url) || url.startsWith('-')) {
    throw new GitRefusal('badAddress', REFUSALS.badAddress, url);
  }
}

export type PullResult =
  | { kind: 'upToDate' }
  | { kind: 'ahead' }
  | { kind: 'fastForwarded'; from: string; to: string }
  | { kind: 'diverged' }
  | { kind: 'blocked'; detail: string }
  /** The remote's changes touch files outside the project folder. */
  | { kind: 'outside'; paths: string[] }
  /**
   * `beforeApply` said no: the remote's changes are fetched (the tracking
   * branch has them) but no file or branch changed.
   */
  | { kind: 'stopped' }
  | { kind: 'noUpstream' }
  | { kind: 'failed'; problem: RemoteProblem; detail: string };

/** One version of a file in a commit. */
export interface FileVersion {
  /** Path relative to the repository root. */
  path: string;
  /** The text, decoded as UTF-8 with bad bytes replaced. */
  text: string;
  /** False when the bytes are not valid UTF-8. */
  utf8: boolean;
}

/** Messages for refusals, in the writer's words. */
export const REFUSALS = {
  notInstalled:
    'Save points need git, which Scribbler could not find. Install git, then reload the window.',
  tooOld: (version: string) =>
    `Save points need git ${MIN_GIT_VERSION.join('.')} or newer; this computer has git ${version}.`,
  notRepo: 'This project keeps no history yet. Turn on save points first.',
  alreadyRepo:
    'This project already has a history, so Scribbler did not start a new one.',
  detached:
    "The project's history is showing an earlier version right now, so Scribbler won't make or restore save points. Go back to the latest version with your git tool first; Scribbler changed nothing.",
  inProgress:
    'Another git tool is in the middle of combining changes in this project. Finish or cancel that first; Scribbler changed nothing.',
  noIdentity:
    "Save points carry your name and email, and git on this computer doesn't know them yet.",
  moved:
    "The project's history changed while Scribbler was saving, so nothing was changed. Try again.",
  movedDuringPull:
    "The project's history changed while Scribbler was getting the latest changes, so it changed no files. Get the latest changes again.",
  unbornHead: 'This project has no save points yet.',
  badAddress:
    "That doesn't look like the address of a repository: it is empty, has spaces in it, or starts with a dash.",
  folderExists: (name: string) =>
    `There is already a folder '${name}' there. Pick another place, or rename that folder first.`,
  noEarlierSavePoint:
    'There is no earlier save point to go back to: that needs at least two save points.',
  notInSavePoint: 'That save point does not hold this project.',
  unsafePath:
    "Scribbler can't keep a history for this project: its folder name has a line break in it.",
  busy: "Another program is using the project's history right now. Try again in a moment.",
  ignoredFiles: (path: string, more: number) =>
    `'${path}'${more > 0 ? ` and ${more} more of the project's files are` : ' is'} ignored by git (a .gitignore file says so), so a save point would leave ${more > 0 ? 'them' : 'it'} out. Change the .gitignore so it keeps the project's files; Scribbler saved nothing.`,
  ignoredInTheWay: (path: string, more: number) =>
    `'${path}'${more > 0 ? ` (and ${more} more)` : ''} would be overwritten: ${more > 0 ? 'these files are' : 'it is a file that is'} not in the history, because git ignores ${more > 0 ? 'them' : 'it'}, and the version you are going to has a file there. Move or rename it first; Scribbler changed nothing.`,
} as const;

/**
 * The project in `folder` and the repository around it. Every command runs
 * in the project folder, so the pathspec `.` is the project.
 */
export class GitProject {
  private versionChecked = false;
  /** The version of git, once `checkGit` has read it. */
  gitVersion: readonly number[] | undefined;
  /**
   * Whether a repository above the project folder may be used. Off by
   * default: git then stops looking at the project folder
   * (`GIT_CEILING_DIRECTORIES` is its parent), so no repository the writer
   * did not choose (a dotfiles repository in the home folder, say) is
   * read, written, or gets to run its hooks.
   */
  useOuterRepository = false;

  /**
   * How many commits along the first parents `history()` reads. The Save
   * Points view raises it to show older entries; the last save point is
   * found beyond it.
   */
  historyLimit = HISTORY_LIMIT;

  /**
   * The files every save point and autosave must hold, relative to the
   * project folder: set by the host to the manifest and the scribbles.
   * When git ignores one of them, the write is refused instead of quietly
   * leaving it out.
   */
  requiredFiles: () => readonly string[] = () => [MANIFEST_NAME];

  constructor(
    private readonly host: GitHost,
    readonly folder: string,
  ) {}

  /** The parent of the project folder, where git stops looking. */
  private get ceiling(): string {
    const trimmed = this.folder.replace(/[/\\]+$/, '');
    const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
    if (cut < 0) {
      return trimmed;
    }
    const parent = trimmed.slice(0, cut);
    // The parent of `/book` is `/`, of `C:\book` it is `C:\`.
    return parent === '' || /^[A-Za-z]:$/.test(parent)
      ? trimmed.slice(0, cut + 1)
      : parent;
  }

  /** Runs git in the project folder with literal pathspecs. */
  private async git(
    args: readonly string[],
    options: GitRunOptions & { allowFail?: boolean } = {},
  ): Promise<GitResult> {
    const { allowFail, ...rest } = options;
    const result = await this.host.run(args, {
      ...rest,
      cwd: this.folder,
      env: {
        GIT_LITERAL_PATHSPECS: '1',
        ...(this.useOuterRepository
          ? {}
          : { GIT_CEILING_DIRECTORIES: this.ceiling }),
        ...rest.env,
      },
    });
    if (result.code !== 0 && !allowFail) {
      throw new GitCommandError(args, result.code, result.stderr);
    }
    return result;
  }

  /**
   * `git` for commands that write the index: retried for about four
   * seconds while another program holds `index.lock`, then refused as
   * busy. Other failures throw a `GitCommandError`.
   */
  private async gitIndex(
    args: readonly string[],
    options: GitRunOptions = {},
  ): Promise<GitResult> {
    for (let attempt = 0; ; attempt++) {
      const result = await this.git(args, { ...options, allowFail: true });
      if (result.code === 0) {
        return result;
      }
      if (!isIndexLocked(result.stderr)) {
        throw new GitCommandError(args, result.code, result.stderr);
      }
      if (attempt >= INDEX_RETRIES) {
        throw new GitRefusal('busy', REFUSALS.busy, result.stderr.trim());
      }
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(100 * (attempt + 1), 800)),
      );
    }
  }

  private async text(args: readonly string[], options?: GitRunOptions) {
    return (await this.git(args, options)).stdout.trim();
  }

  /** Refuses when git is missing or too old. Checked once. */
  async checkGit(): Promise<void> {
    if (this.versionChecked) {
      return;
    }
    let result: GitResult;
    try {
      result = await this.host.run(['--version'], { cwd: this.folder });
    } catch (error) {
      if (error instanceof GitSpawnError && error.reason === 'notFound') {
        throw new GitRefusal(
          'notInstalled',
          REFUSALS.notInstalled,
          error.message,
        );
      }
      throw error;
    }
    const version = parseVersion(result.stdout);
    if (result.code !== 0 || !version) {
      throw new GitRefusal(
        'notInstalled',
        REFUSALS.notInstalled,
        result.stderr,
      );
    }
    this.gitVersion = version;
    if (!versionAtLeast(version, MIN_GIT_VERSION)) {
      throw new GitRefusal('tooOld', REFUSALS.tooOld(version.join('.')));
    }
    this.versionChecked = true;
  }

  /**
   * The repository the project folder is in, or undefined when it is in
   * none. Refuses (with the reason) when git cannot tell, for example a
   * repository owned by another user: then a new one must not be started.
   */
  async locate(): Promise<RepoLocation | undefined> {
    await this.checkGit();
    const result = await this.git(
      ['rev-parse', '--show-toplevel', '--show-prefix', '--absolute-git-dir'],
      { allowFail: true },
    );
    if (result.code !== 0) {
      if (/not a git repository/i.test(result.stderr)) {
        return undefined;
      }
      throw new GitRefusal(
        'error',
        "Scribbler can't read this project's history.",
        result.stderr.trim(),
      );
    }
    const [top = '', prefix = '', gitDir = ''] = result.stdout
      .replace(/\r/g, '')
      .split('\n');
    if (prefix.includes('\n') || /[\0\r]/.test(prefix)) {
      throw new GitRefusal('unsafePath', REFUSALS.unsafePath);
    }
    return {
      top,
      prefix,
      projectPath: prefix === '' ? '.' : prefix.replace(/\/$/, ''),
      gitDir,
    };
  }

  /**
   * The top folder of a repository above the project folder, found when
   * git may look past it; undefined when there is none, or when the
   * project folder has a repository of its own.
   */
  async outerRepository(): Promise<string | undefined> {
    await this.checkGit();
    const result = await this.git(
      ['rev-parse', '--show-toplevel', '--show-prefix'],
      { allowFail: true, env: { GIT_CEILING_DIRECTORIES: '' } },
    );
    if (result.code !== 0) {
      return undefined;
    }
    const [top = '', prefix = ''] = result.stdout
      .replace(/\r/g, '')
      .split('\n');
    return prefix === '' ? undefined : top;
  }

  /** The repository, or a refusal when there is none. */
  private async requireRepo(): Promise<RepoLocation> {
    const location = await this.locate();
    if (!location) {
      throw new GitRefusal('notRepo', REFUSALS.notRepo);
    }
    return location;
  }

  /** Whether git knows a name and email to write save points with. */
  async hasIdentity(): Promise<boolean> {
    for (const variable of ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT']) {
      const result = await this.git(
        ['-c', 'user.useConfigOnly=true', 'var', variable],
        { allowFail: true },
      );
      if (result.code !== 0) {
        return false;
      }
    }
    return true;
  }

  /** The name git writes on commits here (`user.name`), if it has one. */
  async userName(): Promise<string | undefined> {
    const result = await this.git(['config', 'user.name'], {
      allowFail: true,
    });
    const name = result.stdout.trim();
    return result.code === 0 && name !== '' ? name : undefined;
  }

  /**
   * Checks everything a write needs, in the order a writer can fix them:
   * a repository, on a branch, nothing half done, a name and email.
   */
  async prepareWrite(): Promise<WriteContext> {
    const location = await this.requireRepo();
    const symbolic = await this.git(['symbolic-ref', '-q', 'HEAD'], {
      allowFail: true,
    });
    if (symbolic.code !== 0) {
      throw new GitRefusal('detached', REFUSALS.detached, 'HEAD is detached');
    }
    const branch = symbolic.stdout.trim();
    for (const name of [
      'MERGE_HEAD',
      'CHERRY_PICK_HEAD',
      'REVERT_HEAD',
      'rebase-merge',
      'rebase-apply',
    ]) {
      if (await this.host.exists(`${location.gitDir}/${name}`)) {
        throw new GitRefusal(
          'inProgress',
          REFUSALS.inProgress,
          `${name} exists in ${location.gitDir}`,
        );
      }
    }
    if (!(await this.hasIdentity())) {
      throw new GitRefusal(
        'noIdentity',
        REFUSALS.noIdentity,
        'git has no user.name and user.email',
      );
    }
    return { location, head: await this.head(), branch };
  }

  /** The current commit, or undefined before the first one. */
  async head(): Promise<string | undefined> {
    const result = await this.git(
      ['rev-parse', '-q', '--verify', 'HEAD^{commit}'],
      { allowFail: true },
    );
    return result.code === 0 ? result.stdout.trim() : undefined;
  }

  private async treeOf(
    commit: string | undefined,
  ): Promise<string | undefined> {
    return commit ? this.text(['rev-parse', `${commit}^{tree}`]) : undefined;
  }

  /**
   * The project's changed paths (against HEAD and the index). Folders
   * with a repository of its own are left out: their changes are in that
   * repository, never in a save point (see `changes`).
   */
  async status(): Promise<StatusEntry[]> {
    return (await this.rawStatus()).filter((entry) => !entry.nested);
  }

  /**
   * The project's changed paths, and the folders in it that have a git
   * repository of their own (paths relative to the repository root, no
   * trailing slash): with changes, or not yet known to this one.
   */
  async changes(): Promise<{ changed: StatusEntry[]; nested: string[] }> {
    const all = await this.rawStatus();
    return {
      changed: all.filter((entry) => !entry.nested),
      nested: all
        .filter((entry) => entry.nested)
        .map((entry) => entry.path.replace(/\/$/, '')),
    };
  }

  private async rawStatus(): Promise<StatusEntry[]> {
    const result = await this.git(
      ['status', '--porcelain=v2', '-z', '--untracked-files=all', '--', '.'],
      { env: { GIT_OPTIONAL_LOCKS: '0' } },
    );
    return parseStatus(result.stdout).filter(
      (entry) => entry.kind !== 'ignored',
    );
  }

  /**
   * Ignored files in the project folder (never in the history, so git
   * replaces them without asking) that moving the project to `commit`
   * would overwrite or remove: a file where `commit` has a file, a file
   * where it has a folder, or a file inside a folder where it has a file.
   * Paths are relative to the repository root.
   */
  async ignoredInTheWay(commit: string): Promise<string[]> {
    const read = { env: { GIT_OPTIONAL_LOCKS: '0' } };
    const list = (output: string) => output.split('\0').filter(Boolean);
    const ignored = list(
      (
        await this.git(
          [
            'ls-files',
            '-z',
            '--full-name',
            '--others',
            '--ignored',
            '--exclude-standard',
            '--directory',
            '--',
            '.',
          ],
          read,
        )
      ).stdout,
    );
    if (ignored.length === 0) {
      return [];
    }
    const files = new Set(
      list(
        (
          await this.git(
            ['ls-tree', '-r', '-z', '--full-name', '--name-only', commit],
            read,
          )
        ).stdout,
      ),
    );
    const folders = new Set<string>();
    for (const file of files) {
      for (let i = file.indexOf('/'); i >= 0; i = file.indexOf('/', i + 1)) {
        folders.add(file.slice(0, i));
      }
    }
    // An ignored folder (listed as `dir/`) matters only where `commit` has
    // something inside it: then its files are looked at one by one.
    const location = await this.requireRepo();
    const expand = ignored.filter(
      (path) =>
        path.endsWith('/') &&
        (folders.has(path.slice(0, -1)) ||
          files.has(path.slice(0, -1)) ||
          hasFileAbove(path.slice(0, -1), files)),
    );
    const paths = ignored.filter((path) => !path.endsWith('/'));
    if (expand.length > 0) {
      paths.push(
        ...list(
          (
            await this.git(
              [
                'ls-files',
                '-z',
                '--full-name',
                '--others',
                '--ignored',
                '--exclude-standard',
                '--',
                ...expand.map((path) => path.slice(location.prefix.length)),
              ],
              read,
            )
          ).stdout,
        ),
      );
    }
    return paths
      .filter(
        (path) =>
          files.has(path) || folders.has(path) || hasFileAbove(path, files),
      )
      .sort();
  }

  /** Refuses, naming the file, when ignored files are in the way of `commit`. */
  private async refuseIgnoredInTheWay(
    commit: string,
    location: RepoLocation,
  ): Promise<void> {
    const paths = await this.ignoredInTheWay(commit);
    if (paths.length > 0) {
      const shown = (paths[0] as string).slice(location.prefix.length);
      throw new GitRefusal(
        'ignoredInTheWay',
        REFUSALS.ignoredInTheWay(shown, paths.length - 1),
        `Ignored files in the way: ${paths.join(', ')}`,
      );
    }
  }

  /**
   * Refuses, naming them, when git ignores files the project needs:
   * `add -A` would skip them without a word. Tracked files are never
   * ignored, so only new ones can be.
   */
  private async refuseIgnoredFiles(location: RepoLocation): Promise<void> {
    const paths = this.requiredFiles().filter(
      (path) => path !== '' && !/[\0\n\r]/.test(path),
    );
    if (paths.length === 0) {
      return;
    }
    // check-ignore takes plain paths and refuses pathspec magic.
    const result = await this.git(['check-ignore', '-z', '--stdin'], {
      input: `${paths.join('\0')}\0`,
      allowFail: true,
      env: { GIT_LITERAL_PATHSPECS: '0' },
    });
    if (result.code === 1) {
      return;
    }
    if (result.code !== 0) {
      throw new GitCommandError(['check-ignore'], result.code, result.stderr);
    }
    const ignored = result.stdout.split('\0').filter(Boolean);
    if (ignored.length > 0) {
      throw new GitRefusal(
        'ignoredFiles',
        REFUSALS.ignoredFiles(ignored[0] as string, ignored.length - 1),
        `Ignored project files in ${location.top}: ${ignored.join(', ')}`,
      );
    }
  }

  /** Whether the project folder has changes that are not committed. */
  async hasChanges(): Promise<boolean> {
    return (await this.status()).length > 0;
  }

  /**
   * Runs `body` with a temporary index (its path in `GIT_INDEX_FILE`),
   * removed afterwards. The user's index is never read or written.
   */
  private async withTempIndex<T>(
    body: (env: Record<string, string>) => Promise<T>,
  ): Promise<T> {
    const dir = await this.host.tempDir();
    try {
      return await body({ GIT_INDEX_FILE: `${dir.path}/index` });
    } finally {
      await dir.release();
    }
  }

  /**
   * The tree of `base` with the project folder as it is on disk: what
   * `git add -A` would stage, in the temporary index `env` names.
   */
  private async captureTree(
    base: string | undefined,
    env: Record<string, string>,
  ): Promise<string> {
    await this.git(base ? ['read-tree', base] : ['read-tree', '--empty'], {
      env,
    });
    await this.git(['add', '-A', '--', '.'], { env });
    return this.text(['write-tree'], { env });
  }

  private async commitTree(
    tree: string,
    parents: readonly (string | undefined)[],
    message: string,
  ): Promise<string> {
    const args = ['-c', 'user.useConfigOnly=true', 'commit-tree', tree];
    for (const parent of parents) {
      if (parent) {
        args.push('-p', parent);
      }
    }
    args.push('-F', '-');
    return this.text(args, { input: message });
  }

  /**
   * Moves `branch` (the one `prepareWrite` found HEAD on) from `from` to
   * `to`, only if HEAD still points to it and it is still at `from`: when
   * another program switched or moved it meanwhile, nothing changes and the
   * writer is told to try again.
   */
  private async swap(
    branch: string,
    from: string | undefined,
    to: string,
    reason: string,
  ): Promise<void> {
    const symbolic = await this.git(['symbolic-ref', '-q', 'HEAD'], {
      allowFail: true,
    });
    if (symbolic.code !== 0 || symbolic.stdout.trim() !== branch) {
      throw new GitRefusal(
        'moved',
        REFUSALS.moved,
        `HEAD no longer points to ${branch}`,
      );
    }
    const old = from ?? '0'.repeat(to.length);
    const result = await this.git(
      ['update-ref', '-m', `scribbles: ${reason}`, branch, to, old],
      { allowFail: true },
    );
    if (result.code !== 0) {
      if (isRefRace(result.stderr)) {
        throw new GitRefusal('moved', REFUSALS.moved, result.stderr.trim());
      }
      throw new GitCommandError(['update-ref'], result.code, result.stderr);
    }
  }

  /**
   * Brings the user's index in line with HEAD for the project's paths only.
   * False when that failed (the commit stands; the index is only stale).
   */
  private async syncIndex(): Promise<boolean> {
    try {
      await this.gitIndex(['reset', '-q', '--', '.']);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Commits the project's changes as an autosave. Undefined when nothing
   * changed. Only paths in the project folder are committed.
   */
  async autosave(): Promise<{ sha: string; indexSynced: boolean } | undefined> {
    const context = await this.prepareWrite();
    if (!(await this.hasChanges())) {
      return undefined;
    }
    await this.refuseIgnoredFiles(context.location);
    const { head } = context;
    const sha = await this.withTempIndex(async (env) => {
      const tree = await this.captureTree(head, env);
      if (tree === (await this.treeOf(head))) {
        return undefined;
      }
      return this.commitTree(
        tree,
        [head],
        autosaveMessage(context.location.projectPath),
      );
    });
    if (!sha) {
      return undefined;
    }
    await this.swap(context.branch, head, sha, 'autosave');
    return { sha, indexSynced: await this.syncIndex() };
  }

  /**
   * Keeps the project's files as they are on disk in the history, before a
   * change nothing can undo (a permanent delete of `what`: `'Storm'`, `3
   * scribbles`). Always makes a commit of its own, `Before deleting <what>`
   * with the `Scribbler-Before-Delete` trailer, even when nothing changed
   * since HEAD. Like a save point it replaces the unpushed autosaves
   * directly below it, and no later save point replaces it (`squashRun`
   * stops at it). Returns the commit. Refused, like an autosave, when git cannot write.
   */
  async keepInHistory(what: string): Promise<string> {
    const context = await this.prepareWrite();
    await this.refuseIgnoredFiles(context.location);
    const { head } = context;
    // Like a save point, it replaces the autosaves directly below it: its
    // tree holds the whole project, so their changes are in it.
    const run = await this.squashRun(head, context.location);
    const sha = await this.withTempIndex(async (env) =>
      this.commitTree(
        await this.captureTree(head, env),
        [run.parent],
        beforeDeleteMessage(what, context.location.projectPath),
      ),
    );
    await this.swap(context.branch, head, sha, 'before delete');
    await this.syncIndex();
    return sha;
  }

  /**
   * The autosaves a save point may replace: the longest run of commits
   * directly below `head` (first parents) that are this project's
   * autosaves, are no merges, and are on no remote. An autosave is a
   * commit whose message is exactly the one Scribbler writes and that
   * changes nothing outside the project folder: a commit amended or
   * written by hand with the trailer is never replaced.
   */
  async squashRun(
    head: string | undefined,
    location: RepoLocation,
  ): Promise<{ count: number; parent: string | undefined }> {
    if (!head) {
      return { count: 0, parent: undefined };
    }
    const chain = parseLog(
      (
        await this.git([
          'log',
          '-z',
          '--first-parent',
          `--format=format:${LOG_FORMAT}`,
          '-n',
          String(HISTORY_LIMIT),
          head,
        ])
      ).stdout,
    );
    // Unpushed commits along the first parents are a prefix of the chain.
    const unpushed = (
      await this.text([
        'rev-list',
        '--first-parent',
        '-n',
        String(HISTORY_LIMIT),
        head,
        '--not',
        '--remotes',
      ])
    )
      .split('\n')
      .filter(Boolean).length;
    let count = 0;
    while (count < chain.length && count < unpushed) {
      const commit = chain[count] as CommitInfo;
      if (
        commit.parents.length !== 1 ||
        !isAutosave(commit, location.projectPath) ||
        (await this.changesOutside(commit, location))
      ) {
        break;
      }
      count++;
    }
    return {
      count,
      parent: count === 0 ? head : chain[count - 1]?.parents[0],
    };
  }

  /** Whether `commit` changes a path outside the project folder. */
  private async changesOutside(
    commit: CommitInfo,
    location: RepoLocation,
  ): Promise<boolean> {
    if (location.prefix === '') {
      return false;
    }
    const changed = await this.git([
      'diff-tree',
      '-r',
      '-z',
      '--no-renames',
      '--name-only',
      commit.parents[0] as string,
      commit.sha,
    ]);
    return changed.stdout
      .split('\0')
      .some((path) => path !== '' && !path.startsWith(location.prefix));
  }

  /**
   * Makes a save point of the project as it is on disk. The autosaves
   * directly below it that are ours and unpushed are replaced by it (their
   * changes are in it); otherwise it is a new commit on top, even when
   * nothing changed.
   */
  async savePoint(
    name: string,
    descriptionText: string,
  ): Promise<SavePointResult & { indexSynced: boolean }> {
    const context = await this.prepareWrite();
    const { head, location } = context;
    const message = savePointMessage(
      name,
      descriptionText,
      location.projectPath,
    );
    await this.refuseIgnoredFiles(location);
    const run = await this.squashRun(head, location);
    const sha = await this.withTempIndex(async (env) => {
      const tree = await this.captureTree(head, env);
      return this.commitTree(tree, [run.parent], message);
    });
    await this.swap(context.branch, head, sha, `save point ${cleanName(name)}`);
    return {
      sha,
      branch: context.branch,
      squashed: run.count,
      indexSynced: await this.syncIndex(),
    };
  }

  /**
   * Replaces the project folder with its state in `target` as a new save
   * point named `title`. Changes not yet committed are first kept in an
   * autosave below it, so they stay in the history. Files outside the
   * project and the user's index entries for them stay as they are.
   * `allowEmpty` makes the commit even when nothing changes.
   */
  async restoreTo(
    target: string,
    title: string,
    { allowEmpty = false }: { allowEmpty?: boolean } = {},
  ): Promise<RestoreResult> {
    const context = await this.prepareWrite();
    const { head, location } = context;
    const message = savePointMessage(title, '', location.projectPath);
    if (!head) {
      throw new GitRefusal('unbornHead', REFUSALS.unbornHead);
    }
    const planned = await this.withTempIndex(async (env) => {
      const captured = await this.captureTree(head, env);
      const base =
        captured === (await this.treeOf(head))
          ? head
          : await this.commitTree(
              captured,
              [head],
              autosaveMessage(location.projectPath),
            );
      if (location.prefix === '') {
        await this.git(['read-tree', target], { env });
      } else {
        // `<commit>:<path>^{tree}` would read `^{tree}` as part of the path.
        const subtree = await this.git(
          ['rev-parse', '-q', '--verify', `${target}:${location.projectPath}`],
          { allowFail: true },
        );
        const type =
          subtree.code === 0
            ? await this.git(['cat-file', '-t', subtree.stdout.trim()], {
                allowFail: true,
              })
            : undefined;
        if (type?.stdout.trim() !== 'tree') {
          throw new GitRefusal('notInSavePoint', REFUSALS.notInSavePoint);
        }
        await this.git(
          ['rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', '.'],
          {
            env,
          },
        );
        await this.git(
          ['read-tree', `--prefix=${location.prefix}`, subtree.stdout.trim()],
          { env },
        );
      }
      await this.keepRecords(base, location, env);
      const tree = await this.text(['write-tree'], { env });
      if (!allowEmpty && tree === (await this.treeOf(base))) {
        return undefined;
      }
      return { base, commit: await this.commitTree(tree, [base], message) };
    });
    if (!planned) {
      return { kind: 'unchanged' };
    }
    const { base, commit } = planned;
    await this.refuseIgnoredInTheWay(commit, location);
    await this.swap(context.branch, head, commit, cleanName(title));
    try {
      // The index holds the captured state for the project, so the merge
      // below sees exactly what is on disk and refuses to overwrite a file
      // that changed since.
      await this.gitIndex(['reset', '-q', base, '--', '.']);
      await this.git(['update-index', '-q', '--refresh'], { allowFail: true });
      await this.gitIndex(['read-tree', '-m', '-u', base, commit]);
    } catch (error) {
      await this.rollBackRestore(context.branch, base, commit, error);
      throw error;
    }
    return {
      kind: 'restored',
      sha: commit,
      branch: context.branch,
      captured: base !== head,
    };
  }

  /**
   * Puts the export records (`.scribbler/exports`) of `base`, the state on
   * disk, into the temporary index `env` in place of the restored ones: a
   * restore leaves them as they are. An export sent out for review stays
   * sent, whatever the manuscript goes back to.
   */
  private async keepRecords(
    base: string,
    location: { prefix: string },
    env: Record<string, string>,
  ): Promise<void> {
    await this.git(
      [
        'rm',
        '-r',
        '-q',
        '-f',
        '--cached',
        '--ignore-unmatch',
        '--',
        RECORDS_FOLDER,
      ],
      { env },
    );
    const records = await this.git(
      [
        'rev-parse',
        '-q',
        '--verify',
        `${base}:${location.prefix}${RECORDS_FOLDER}`,
      ],
      { allowFail: true },
    );
    if (records.code === 0) {
      await this.git(
        [
          'read-tree',
          `--prefix=${location.prefix}${RECORDS_FOLDER}/`,
          records.stdout.trim(),
        ],
        { env },
      );
    }
  }

  /**
   * After a failed restore: moves `branch` back from `commit` to `base` (the
   * captured state) and the index with it; the files on disk are kept as
   * they are, and every version of them is in the history. Each step is
   * checked: when the branch or the index cannot be put back, throws a
   * `GitIncomplete` that says what state they are in and which commit
   * holds the writer's text.
   */
  private async rollBackRestore(
    branch: string,
    base: string,
    commit: string,
    cause: unknown,
  ): Promise<void> {
    const problems: string[] = [];
    const moved = await this.git(['update-ref', branch, base, commit], {
      allowFail: true,
    });
    if (moved.code !== 0) {
      problems.push(`update-ref: ${moved.stderr.trim()}`);
    }
    let indexBack = true;
    try {
      await this.gitIndex(['reset', '-q', base, '--', '.']);
    } catch (error) {
      indexBack = false;
      problems.push(
        `reset: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (problems.length === 0) {
      return;
    }
    const name = branch.replace(/^refs\/heads\//, '');
    const now = (
      await this.git(['rev-parse', '-q', '--verify', branch], {
        allowFail: true,
      })
    ).stdout.trim();
    const parts = [
      'Scribbler could not restore the project, and could not put everything back as it was.',
      now === base
        ? `The branch '${name}' is back where it was.`
        : `The branch '${name}' points to ${now === commit ? 'the restore that failed' : 'a commit Scribbler did not expect'}, not to your text.`,
      'The files in the project folder are as you left them, or partly restored.',
    ];
    if (!indexBack) {
      parts.push(
        "Git's record of the project's files (the index) was not put back, so the git status command may show changes that are not there.",
      );
    }
    parts.push(
      `Your text from before the restore is in ${await this.entryName(base)} in the Save Points view: restore it to get back to it.`,
    );
    problems.push(`Branch ${branch} at ${now || '(none)'}; text in ${base}`);
    throw new GitIncomplete(
      parts.join(' '),
      [
        `Restore of ${commit} failed: ${cause instanceof Error ? cause.message : String(cause)}`,
        ...problems,
      ].join('\n'),
    );
  }

  /**
   * A commit as the Save Points view names it, for messages: `the save
   * point 'Draft'`, `the autosave of 7 Dec 2026, 14:03`, `the copy from
   * before deleting 'Storm'`, `the commit 'Fix typo'`.
   */
  private async entryName(sha: string): Promise<string> {
    const location = await this.locate();
    const [commit] = parseLog(
      (
        await this.git(
          ['log', '-1', '-z', `--format=format:${LOG_FORMAT}`, sha],
          {
            allowFail: true,
          },
        )
      ).stdout,
    );
    if (!commit || !location) {
      return 'the commit before the restore';
    }
    switch (entryKind(commit, location.projectPath, true)) {
      case 'savePoint':
        return `the save point '${commit.subject}'`;
      case 'autosave':
        return `the autosave of ${formatDate(commit.time * 1000, 'en')}`;
      case 'beforeDelete':
        return `the copy from ${commit.subject.charAt(0).toLowerCase()}${commit.subject.slice(1)}`;
      default:
        return `the commit '${commit.subject}'`;
    }
  }

  /**
   * Restores the project to the save point before the last one, as a new
   * commit `Back to '<previous name>'`. Refused when there is no earlier save point.
   */
  async undoLastSavePoint(): Promise<{
    undone: string;
    restoredTo: string;
    result: RestoreResult;
  }> {
    const [last, previous] = await this.newestSavePoints(2);
    if (!last || !previous) {
      throw new GitRefusal('noEarlierSavePoint', REFUSALS.noEarlierSavePoint);
    }
    const result = await this.restoreTo(
      previous.sha,
      `Back to '${previous.name}'`,
      {
        allowEmpty: true,
      },
    );
    return { undone: last.name, restoredTo: previous.name, result };
  }

  /**
   * The newest `historyLimit` commits along the first-parent chain, which
   * of them touch the project, and whether there are older ones.
   */
  async log(): Promise<{
    commits: CommitInfo[];
    touched: Set<string>;
    truncated: boolean;
  }> {
    const head = await this.head();
    if (!head) {
      return { commits: [], touched: new Set(), truncated: false };
    }
    // One more than shown tells whether there are older commits.
    const limit = String(this.historyLimit + 1);
    const [all, touching] = await Promise.all([
      this.git([
        'log',
        '-z',
        '--first-parent',
        `--format=format:${LOG_FORMAT}`,
        '-n',
        limit,
        head,
      ]),
      this.git([
        'log',
        '--first-parent',
        '--format=%H',
        '-n',
        limit,
        head,
        '--',
        '.',
      ]),
    ]);
    const commits = parseLog(all.stdout);
    return {
      commits: commits.slice(0, this.historyLimit),
      touched: new Set(touching.stdout.split('\n').filter(Boolean)),
      truncated: commits.length > this.historyLimit,
    };
  }

  /**
   * The project's newest `count` save points along the first parents,
   * however far back: Go Back and the status bar need them even when
   * `history()` reads fewer commits.
   */
  async newestSavePoints(count: number): Promise<HistoryEntry[]> {
    return this.newestEntries(['savePoint'], count);
  }

  /**
   * The newest `count` commits of the given Scribbler kinds for this
   * project, searched by their trailers through the whole first-parent
   * chain. The search matches text, so each hit is confirmed by parsing its
   * trailers (`book` must not match a trailer for `book/old`).
   */
  private async newestEntries(
    kinds: readonly EntryKind[],
    count: number,
  ): Promise<HistoryEntry[]> {
    const location = await this.locate();
    const head = await this.head();
    if (!location || !head) {
      return [];
    }
    const trailers: Partial<Record<EntryKind, string>> = {
      savePoint: SAVE_POINT_TRAILER,
      autosave: AUTOSAVE_TRAILER,
      beforeDelete: BEFORE_DELETE_TRAILER,
    };
    const greps = kinds.flatMap((kind) => {
      const trailer = trailers[kind];
      return trailer ? [`--grep=${trailer}: ${location.projectPath}`] : [];
    });
    const found: HistoryEntry[] = [];
    const page = 50;
    for (let skip = 0; greps.length > 0; skip += page) {
      const commits = parseLog(
        (
          await this.git([
            'log',
            '-z',
            '--first-parent',
            '-F',
            ...greps,
            `--format=format:${LOG_FORMAT}`,
            '-n',
            String(page),
            `--skip=${skip}`,
            head,
          ])
        ).stdout,
      );
      for (const commit of commits) {
        const kind = entryKind(commit, location.projectPath, false);
        if (kind && kinds.includes(kind)) {
          found.push(toEntry(commit, kind));
          if (found.length === count) {
            return found;
          }
        }
      }
      if (commits.length < page) {
        break;
      }
    }
    return found;
  }

  /** The project's history; empty when there is no repository. */
  async history(): Promise<History> {
    const location = await this.locate();
    if (!location) {
      return buildHistory([], '.', new Set());
    }
    const { commits, touched, truncated } = await this.log();
    const history = buildHistory(commits, location.projectPath, touched);
    history.truncated = truncated;
    if (truncated && savePoints(history).length < RECENT_SAVE_POINTS) {
      history.recentSavePoints =
        await this.newestSavePoints(RECENT_SAVE_POINTS);
    }
    if (truncated) {
      history.lastSavePoint ??= history.recentSavePoints?.[0];
      history.lastSaved ??= (
        await this.newestEntries(['savePoint', 'autosave'], 1)
      )[0];
    }
    if (!history.lastSaved) {
      const movedFrom = await this.movedFrom(commits, location);
      if (movedFrom !== undefined) {
        history.movedFrom = movedFrom;
      }
    }
    return history;
  }

  /**
   * For a project without save points or autosaves of its own: the newest
   * other project path in Scribbler's trailers whose folder no longer has a
   * `scribbler.yaml` on disk, where the project probably was before its
   * folder was renamed or moved.
   */
  private async movedFrom(
    commits: readonly CommitInfo[],
    location: RepoLocation,
  ): Promise<string | undefined> {
    const seen = new Set<string>([location.projectPath]);
    for (const commit of commits) {
      for (const path of [...commit.savePoint, ...commit.autosave]) {
        if (seen.has(path)) {
          continue;
        }
        seen.add(path);
        const folder = path === '.' ? location.top : `${location.top}/${path}`;
        if (!(await this.host.exists(`${folder}/${MANIFEST_NAME}`))) {
          return path;
        }
      }
    }
    return undefined;
  }

  /**
   * Reads objects by name (`<commit>:<path>`) in one `cat-file --batch`.
   * Names with a line break cannot be asked for and come back missing.
   */
  async readObjects(names: readonly string[]): Promise<BatchObject[]> {
    const asked = names.filter((name) => !/[\n\r]/.test(name));
    if (asked.length === 0) {
      return names.map((name) => ({ name }));
    }
    const result = await this.git(['cat-file', '--batch'], {
      input: `${asked.join('\n')}\n`,
      binary: true,
    });
    const found = new Map(
      parseBatch(result.stdout, asked).map((object) => [object.name, object]),
    );
    return names.map((name) => found.get(name) ?? { name });
  }

  /** The manifest of the project in `commit`, if it has a valid one. */
  async manifestAt(
    commit: string,
    location: RepoLocation,
  ): Promise<Manifest | undefined> {
    const [object] = await this.readObjects([
      `${commit}:${location.prefix}${MANIFEST_NAME}`,
    ]);
    return manifestOf(object);
  }

  /**
   * The project's word count in `commit`: the scribbles of the sections
   * counted by its manifest there (`countedSections`). 0 without a valid
   * manifest.
   */
  async commitWords(commit: string): Promise<number> {
    const location = await this.requireRepo();
    const manifest = await this.manifestAt(commit, location);
    if (!manifest) {
      return 0;
    }
    const names: string[] = [];
    // The same sections as the project's word count, by that commit's
    // scribbler.yaml.
    const counted = new Map(
      countedSections(manifest).map((section) => [section.id, section]),
    );
    walk(manifest.sections, ({ node, sectionId }) => {
      const section = counted.get(sectionId);
      if (section) {
        names.push(
          `${commit}:${location.prefix}${section.folder}/${node.file}`,
        );
      }
    });
    let words = 0;
    for (const object of await this.readObjects(names)) {
      if (object.type === 'blob' && object.content !== undefined) {
        words += countWords(decodeBinary(object.content) ?? '');
      }
    }
    return words;
  }

  /**
   * The text of the scribble `nodeId` in each of `commits`, found by id in
   * each commit's manifest (file names change on rename). Commits where
   * the scribble did not exist are left out.
   */
  async scribbleVersions(
    nodeId: string,
    commits: readonly string[],
  ): Promise<Map<string, FileVersion>> {
    const location = await this.requireRepo();
    const manifests = await this.readObjects(
      commits.map((commit) => `${commit}:${location.prefix}${MANIFEST_NAME}`),
    );
    const paths = new Map<string, string>();
    commits.forEach((commit, index) => {
      const manifest = manifestOf(manifests[index]);
      const path = manifest && scribblePath(manifest, nodeId);
      if (path !== undefined) {
        paths.set(commit, `${location.prefix}${path}`);
      }
    });
    const wanted = [...paths];
    const objects = await this.readObjects(
      wanted.map(([commit, path]) => `${commit}:${path}`),
    );
    const versions = new Map<string, FileVersion>();
    wanted.forEach(([commit, path], index) => {
      const object = objects[index];
      if (object?.type !== 'blob' || object.content === undefined) {
        return;
      }
      const strict = decodeBinary(object.content, { fatal: true });
      versions.set(commit, {
        path,
        text: strict ?? decodeBinary(object.content) ?? '',
        utf8: strict !== undefined,
      });
    });
    return versions;
  }

  /** The text of a file (path relative to the repository root) in a commit. */
  async fileAt(commit: string, path: string): Promise<FileVersion | undefined> {
    const [object] = await this.readObjects([`${commit}:${path}`]);
    if (object?.type !== 'blob' || object.content === undefined) {
      return undefined;
    }
    const strict = decodeBinary(object.content, { fatal: true });
    return {
      path,
      text: strict ?? decodeBinary(object.content) ?? '',
      utf8: strict !== undefined,
    };
  }

  /**
   * The project's files that differ between `from` (undefined: an empty
   * project) and `to`, or the files on disk when `to` is undefined.
   * Paths are relative to the repository root.
   */
  async changedFiles(
    from: string | undefined,
    to: string | undefined,
  ): Promise<FileChange[]> {
    const base =
      from ??
      (await this.text(['hash-object', '-t', 'tree', '--stdin'], {
        input: '',
      }));
    const args = [
      'diff',
      '--no-ext-diff',
      '--no-renames',
      '--name-status',
      '-z',
      base,
    ];
    if (to) {
      args.push(to);
    }
    const changes = parseNameStatus(
      (
        await this.git([...args, '--', '.'], {
          env: { GIT_OPTIONAL_LOCKS: '0' },
        })
      ).stdout,
    );
    if (!to) {
      const untracked = await this.git(
        [
          'ls-files',
          '-z',
          '--full-name',
          '--others',
          '--exclude-standard',
          '--',
          '.',
        ],
        { env: { GIT_OPTIONAL_LOCKS: '0' } },
      );
      for (const path of untracked.stdout.split('\0').filter(Boolean)) {
        changes.push({ status: 'added', path });
      }
    }
    return changes.sort((a, b) => a.path.localeCompare(b.path));
  }

  // ---------------------------------------------------------------------
  // Starting a history

  /**
   * Starts a repository in the project folder. Refused inside an existing
   * repository, and before anything is written when git has no name and
   * email, unless `identity` gives the ones to write into the new
   * repository's own config.
   */
  async init(identity?: Identity): Promise<void> {
    if (await this.locate()) {
      throw new GitRefusal('alreadyRepo', REFUSALS.alreadyRepo);
    }
    if (!identity && !(await this.hasIdentity())) {
      throw new GitRefusal('noIdentity', REFUSALS.noIdentity);
    }
    await this.git(['init', '-q']);
    if (identity) {
      await this.setIdentity(identity, 'repository');
    }
  }

  /**
   * Tells git the name and email for save points: in the writer's own git
   * config (`global`, every repository on this computer) or in the config
   * of the project's repository only. Only ever called on the writer's
   * explicit choice.
   */
  async setIdentity(
    identity: Identity,
    scope: 'global' | 'repository',
  ): Promise<void> {
    const problem =
      identityNameProblem(identity.name) ??
      identityEmailProblem(identity.email);
    if (problem) {
      throw new Error(problem);
    }
    if (scope === 'repository') {
      await this.requireRepo();
    }
    const where = scope === 'global' ? '--global' : '--local';
    await this.git(['config', where, 'user.name', identity.name.trim()]);
    await this.git(['config', where, 'user.email', identity.email.trim()]);
  }

  // ---------------------------------------------------------------------
  // The remote

  /** The branch's upstream, if it has one. */
  async upstream(branch?: string): Promise<Upstream | undefined> {
    const ref =
      branch ??
      (
        await this.git(['symbolic-ref', '-q', 'HEAD'], { allowFail: true })
      ).stdout.trim();
    if (!ref) {
      return undefined;
    }
    const result = await this.git(
      [
        'for-each-ref',
        '--format=%(upstream:remotename)%00%(upstream:remoteref)%00%(upstream)',
        ref,
      ],
      { allowFail: true },
    );
    const [remote = '', remoteRef = '', trackingRef = ''] = result.stdout
      .trim()
      .split('\0');
    if (!remote || !remoteRef || !trackingRef) {
      return undefined;
    }
    const [url, pushUrl] = await Promise.all(
      [['--'], ['--push', '--']].map((flags) =>
        this.git(['remote', 'get-url', ...flags, remote], { allowFail: true }),
      ),
    );
    const text = (result: GitResult | undefined) =>
      result?.code === 0 ? result.stdout.trim() : '';
    return {
      branch: ref,
      remote,
      remoteRef,
      trackingRef,
      url: text(url),
      pushUrl: text(pushUrl),
    };
  }

  /** Whether the project folder is the whole repository. */
  async isWholeRepo(): Promise<boolean> {
    return (await this.requireRepo()).prefix === '';
  }

  /**
   * Sends the commit `sha` (a save point just made) to `shown`, the upstream
   * the writer was told about: nothing newer that HEAD may have got since,
   * and nowhere else. When the remote, its push address or branch changed
   * since, sends nothing. A commit the remote has already is sent. Never
   * forces: a remote with newer changes rejects it.
   */
  async push(sha: string, shown: Upstream): Promise<PushResult> {
    await this.requireRepo();
    const upstream = await this.upstream(shown.branch);
    if (!upstream) {
      return { kind: 'noUpstream' };
    }
    if (
      upstream.remote !== shown.remote ||
      upstream.remoteRef !== shown.remoteRef ||
      upstream.pushUrl !== shown.pushUrl
    ) {
      return { kind: 'changed' };
    }
    // A newer save point went first: pushing this one would be refused as
    // going backwards, and the remote has it.
    if (await this.sent(sha, upstream)) {
      return { kind: 'pushed' };
    }
    const result = await this.git(
      ['push', '--porcelain', upstream.remote, `${sha}:${upstream.remoteRef}`],
      {
        network: true,
        allowFail: true,
        signIn: await this.signInFor(upstream.url, upstream.pushUrl),
      },
    );
    if (result.code === 0) {
      return { kind: 'pushed' };
    }
    const output = `${result.stdout}\n${result.stderr}`;
    return {
      kind: 'failed',
      problem: remoteProblem(output),
      detail: output.trim(),
    };
  }

  /** The branch HEAD is on, e.g. `refs/heads/main`; undefined when detached. */
  async branch(): Promise<string | undefined> {
    const result = await this.git(['symbolic-ref', '-q', 'HEAD'], {
      allowFail: true,
    });
    return result.code === 0 ? result.stdout.trim() : undefined;
  }

  /**
   * Whether `upstream`'s tracking branch (what the remote had at the last
   * fetch or push) already holds the commit `sha`.
   */
  async sent(sha: string, upstream: Upstream): Promise<boolean> {
    const there = await this.git(
      ['merge-base', '--is-ancestor', sha, upstream.trackingRef],
      { allowFail: true },
    );
    return there.code === 0;
  }

  /**
   * What is at `url`: an empty repository, one with history, or a problem
   * reaching it. Changes nothing.
   */
  async probe(url: string): Promise<ProbeResult> {
    checkAddress(url);
    const result = await this.git(['ls-remote', '--', url], {
      network: true,
      allowFail: true,
    });
    if (result.code !== 0) {
      return {
        kind: 'failed',
        problem: remoteProblem(result.stderr),
        detail: result.stderr.trim(),
      };
    }
    return result.stdout.trim() === ''
      ? { kind: 'empty' }
      : { kind: 'hasHistory' };
  }

  /**
   * Connects the current branch to `url`: adds the remote `origin` (or
   * uses one with that address), then sends the branch and makes it the
   * upstream. Never forces. A remote added here is removed again when the
   * first send fails, so trying again starts from where it was.
   */
  async connect(url: string): Promise<ConnectResult> {
    checkAddress(url);
    await this.requireRepo();
    const symbolic = await this.git(['symbolic-ref', '-q', 'HEAD'], {
      allowFail: true,
    });
    if (symbolic.code !== 0) {
      throw new GitRefusal('detached', REFUSALS.detached, 'HEAD is detached');
    }
    const branch = symbolic.stdout.trim();
    if (!(await this.head())) {
      throw new GitRefusal('unbornHead', REFUSALS.unbornHead);
    }
    const before = await this.upstream(branch);
    if (before) {
      return { kind: 'alreadyConnected', upstream: before };
    }
    const existing = await this.git(['remote', 'get-url', '--', REMOTE_NAME], {
      allowFail: true,
    });
    const added = existing.code !== 0;
    if (added) {
      await this.git(['remote', 'add', '--', REMOTE_NAME, url]);
    } else if (existing.stdout.trim() !== url) {
      return { kind: 'otherServer', url: existing.stdout.trim() };
    }
    const pushUrl = await this.git(
      ['remote', 'get-url', '--push', '--', REMOTE_NAME],
      { allowFail: true },
    );
    const pushed = await this.git(
      [
        'push',
        '--porcelain',
        '--set-upstream',
        REMOTE_NAME,
        `${branch}:${branch}`,
      ],
      {
        network: true,
        allowFail: true,
        signIn: await this.signInFor(url, pushUrl.stdout.trim()),
      },
    );
    const upstream =
      pushed.code === 0 ? await this.upstream(branch) : undefined;
    if (!upstream) {
      if (added) {
        await this.git(['remote', 'remove', '--', REMOTE_NAME], {
          allowFail: true,
        });
      }
      const output = `${pushed.stdout}\n${pushed.stderr}`;
      return {
        kind: 'failed',
        problem: remoteProblem(output),
        detail: output.trim(),
      };
    }
    return { kind: 'connected', upstream };
  }

  /**
   * Copies the repository at `url` into the new folder `target`, which
   * must not exist yet. The copy gets no hooks from git's templates, and
   * its files are checked out by a separate, local command: a sign-in
   * (`signIn`, for a GitHub https address only) never reaches a hook or a
   * filter.
   */
  static async clone(
    host: GitHost,
    url: string,
    target: string,
    signIn?: SignIn,
  ): Promise<CloneResult> {
    checkAddress(url);
    if (await host.exists(target)) {
      throw new GitRefusal(
        'folderExists',
        REFUSALS.folderExists(target.replace(/^.*[/\\]/, '')),
        target,
      );
    }
    const cloned = await host.run(
      ['clone', '--quiet', '--template=', '--no-checkout', '--', url, target],
      {
        network: true,
        signIn:
          signIn === 'github' && isGitHubHttps(url) ? 'github' : undefined,
      },
    );
    if (cloned.code !== 0) {
      return {
        kind: 'failed',
        problem: remoteProblem(cloned.stderr),
        detail: cloned.stderr.trim(),
      };
    }
    const head = await host.run(['rev-parse', '-q', '--verify', 'HEAD'], {
      cwd: target,
    });
    if (head.code === 0) {
      const checkout = await host.run(
        ['checkout', '-q', '-f', 'HEAD', '--', '.'],
        {
          cwd: target,
        },
      );
      if (checkout.code !== 0) {
        throw new GitCommandError(
          ['checkout', '-f', 'HEAD'],
          checkout.code,
          checkout.stderr,
        );
      }
    }
    return { kind: 'cloned' };
  }

  /** How Scribbler signs in for this repository, if it set that up. */
  async signIn(): Promise<SignIn | undefined> {
    await this.requireRepo();
    const result = await this.git(['config', '--local', '--get', SIGN_IN_KEY], {
      allowFail: true,
    });
    return result.code === 0 && result.stdout.trim() === 'github'
      ? 'github'
      : undefined;
  }

  /**
   * Whether a network command to `url` (fetching) and `pushUrl` may carry
   * the GitHub sign-in: only in a repository Scribbler connected to GitHub
   * itself, and only when both addresses are GitHub https addresses.
   */
  private async signInFor(
    url: string,
    pushUrl: string,
  ): Promise<SignIn | undefined> {
    if (!isGitHubHttps(url) || !isGitHubHttps(pushUrl)) {
      return undefined;
    }
    return (await this.signIn()) === 'github' ? 'github' : undefined;
  }

  /** Remembers, in the repository's own config, how Scribbler signs in. */
  async setSignIn(signIn: SignIn): Promise<void> {
    await this.requireRepo();
    await this.git(['config', '--local', SIGN_IN_KEY, signIn]);
  }

  /**
   * Gets the remote's changes: fetch, then move forward only if the local
   * history is behind and nothing local is in the way. Diverged histories
   * and local changes stop it, changing nothing. The fetch can take a
   * while: `beforeApply` runs after it, right before files change, and
   * stops the pull when it returns false (editors that got unsaved changes
   * meanwhile). What was fetched stays for the next pull.
   */
  async pull({
    beforeApply,
  }: {
    beforeApply?: () => boolean | Promise<boolean>;
  } = {}): Promise<PullResult> {
    const context = await this.prepareWrite();
    const upstream = await this.upstream(context.branch);
    if (!upstream) {
      return { kind: 'noUpstream' };
    }
    const fetched = await this.git(['fetch', '--quiet', upstream.remote], {
      network: true,
      allowFail: true,
      signIn: await this.signInFor(upstream.url, upstream.pushUrl),
    });
    if (fetched.code !== 0) {
      return {
        kind: 'failed',
        problem: remoteProblem(fetched.stderr),
        detail: fetched.stderr.trim(),
      };
    }
    const theirs = await this.git(
      ['rev-parse', '-q', '--verify', `${upstream.trackingRef}^{commit}`],
      { allowFail: true },
    );
    if (theirs.code !== 0) {
      return { kind: 'noUpstream' };
    }
    const target = theirs.stdout.trim();
    const head = context.head;
    if (head === target) {
      return { kind: 'upToDate' };
    }
    if (head) {
      const behind = await this.git(
        ['merge-base', '--is-ancestor', head, target],
        {
          allowFail: true,
        },
      );
      if (behind.code !== 0) {
        const ahead = await this.git(
          ['merge-base', '--is-ancestor', target, head],
          { allowFail: true },
        );
        return ahead.code === 0 ? { kind: 'ahead' } : { kind: 'diverged' };
      }
    }
    if (context.location.prefix !== '') {
      // Moving forward changes the whole working tree; Scribbler changes
      // only the project folder, so it stops when more would change.
      const base =
        head ??
        (await this.text(['hash-object', '-t', 'tree', '--stdin'], {
          input: '',
        }));
      const changed = await this.git([
        'diff',
        '--no-ext-diff',
        '--no-renames',
        '--name-only',
        '-z',
        base,
        target,
      ]);
      const paths = changed.stdout
        .split('\0')
        .filter((path) => path && !path.startsWith(context.location.prefix));
      if (paths.length > 0) {
        return { kind: 'outside', paths };
      }
    }
    await this.refuseIgnoredInTheWay(target, context.location);
    if (beforeApply && !(await beforeApply())) {
      return { kind: 'stopped' };
    }
    // The fetch can take a while: the checks above hold only for the branch
    // and commit they were made on.
    const [symbolic, now] = await Promise.all([
      this.git(['symbolic-ref', '-q', 'HEAD'], { allowFail: true }),
      this.head(),
    ]);
    if (symbolic.stdout.trim() !== context.branch || now !== head) {
      throw new GitRefusal(
        'moved',
        REFUSALS.movedDuringPull,
        `HEAD moved from ${context.branch} at ${head ?? '(none)'} during the fetch`,
      );
    }
    try {
      await this.gitIndex([
        'merge',
        '--ff-only',
        '--no-overwrite-ignore',
        '--quiet',
        target,
      ]);
    } catch (error) {
      if (error instanceof GitCommandError) {
        return { kind: 'blocked', detail: error.stderr.trim() };
      }
      throw error;
    }
    return { kind: 'fastForwarded', from: head ?? '', to: target };
  }
}

/** Whether one of the folders above `path` is a file in `files`. */
function hasFileAbove(path: string, files: ReadonlySet<string>): boolean {
  for (let i = path.indexOf('/'); i >= 0; i = path.indexOf('/', i + 1)) {
    if (files.has(path.slice(0, i))) {
      return true;
    }
  }
  return false;
}

/** A manifest from a `cat-file` object, if it is a valid one. */
function manifestOf(object: BatchObject | undefined): Manifest | undefined {
  if (object?.type !== 'blob' || object.content === undefined) {
    return undefined;
  }
  const parsed = parseManifest(decodeBinary(object.content) ?? '');
  return parsed.ok ? parsed.manifest : undefined;
}

/** `folder/file` of a scribble in a manifest, by node id. */
export function scribblePath(
  manifest: Manifest,
  nodeId: string,
): string | undefined {
  const sections = new Map(manifest.sections.map((s) => [s.id, s]));
  let found: string | undefined;
  walk(manifest.sections, ({ node, sectionId }) => {
    if (node.id === nodeId && found === undefined) {
      const section = sections.get(sectionId) as Section;
      found = `${section.folder}/${node.file}`;
    }
  });
  return found;
}
