import * as vscode from 'vscode';
import type { GitGate, History } from '../../core/git/history';
import {
  type GitHost,
  GitProject,
  type RepoLocation,
  type Upstream,
} from '../../core/git/project';
import { GitRefusal } from '../../core/git/runner';
import {
  autosaveIntervalMs,
  autosavePause,
  type HistoryStateKind,
  keepCopyPause,
} from '../../core/git/status';
import { DEFAULT_GIT_SETTINGS, type GitSettings } from '../../core/manifest';
import { MANIFEST_FILE, type Project } from '../project/project';

export type GitStateKind = HistoryStateKind;

/** What Scribbler knows about a project's history, as of the last refresh. */
export interface GitState {
  kind: GitStateKind;
  /** For `noGit` and `error`: what to tell the writer. */
  message?: string;
  location?: RepoLocation;
  history?: History;
  /** Changed paths in the project folder that no commit holds yet. */
  changes: number;
  /** For `ready`: where the current branch sends and gets save points. */
  upstream?: Upstream;
  /** Why writes are refused right now, if they are. */
  blocked?: GitRefusal;
  /**
   * Folders in the project (relative to it) with a git repository of
   * their own, which save points don't hold.
   */
  nested?: string[];
  /**
   * For `noRepo`: the top of a repository above the project folder that
   * the writer has not agreed to use (yet).
   */
  outer?: string;
}

/** What one autosave attempt did. */
export type AutosaveOutcome =
  | { kind: 'saved'; sha: string }
  | { kind: 'nothing' }
  | { kind: 'paused'; reason: string }
  | { kind: 'failed'; reason: string };

/**
 * Git for one project in the extension: its state for the views, the
 * autosave timer, and the word counts of its commits. Writes run inside
 * `project.run`, so they never interleave with edits to the project.
 */
export class ProjectGit implements vscode.Disposable {
  readonly core: GitProject;
  state: GitState = { kind: 'loading', changes: 0 };
  /** Why the last autosave failed, until one succeeds. */
  lastAutosaveProblem: string | undefined;

  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChange = this.emitter.event;
  private running: Promise<void> | undefined;
  private queued = false;
  private timer: ReturnType<typeof setInterval> | undefined;
  private timerMinutes: number | undefined;
  private readonly wordCache = new Map<string, Promise<number>>();
  private disposed = false;

  constructor(
    readonly project: Project,
    host: GitHost,
    private readonly gate: () => GitGate,
    private readonly log: vscode.LogOutputChannel,
  ) {
    this.core = new GitProject(host, project.folder.uri.fsPath);
    this.core.requiredFiles = () => requiredFiles(project);
  }

  dispose(): void {
    this.disposed = true;
    this.stopTimer();
    this.emitter.dispose();
  }

  get settings(): GitSettings {
    return this.project.manifest?.git ?? DEFAULT_GIT_SETTINGS;
  }

  /**
   * Reads the state again. Calls during a refresh are folded into one more
   * refresh after it, so the state is never older than the last call.
   */
  refresh(): Promise<void> {
    if (this.running) {
      this.queued = true;
      return this.running;
    }
    const run = async () => {
      do {
        this.queued = false;
        const next = await this.compute();
        if (this.disposed) {
          return;
        }
        this.state = next;
        this.armTimer();
        this.emitter.fire();
      } while (this.queued && !this.disposed);
    };
    this.running = run().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  /** Resolves when no refresh is running. */
  async idle(): Promise<void> {
    while (this.running) {
      await this.running;
    }
  }

  private async compute(): Promise<GitState> {
    const gate = this.gate();
    if (gate !== 'on') {
      return { kind: gate, changes: 0 };
    }
    try {
      let location = await this.core.locate();
      if (!location && !this.core.useOuterRepository) {
        const outer = await this.core.outerRepository();
        if (outer && this.outerApproved(outer)) {
          this.core.useOuterRepository = true;
          location = await this.core.locate();
        } else if (outer) {
          return { kind: 'noRepo', changes: 0, outer };
        }
      }
      if (!location) {
        return { kind: 'noRepo', changes: 0 };
      }
      const [history, status, upstream] = await Promise.all([
        this.core.history(),
        this.core.changes(),
        this.core.upstream(),
      ]);
      let blocked: GitRefusal | undefined;
      try {
        await this.core.prepareWrite();
      } catch (error) {
        if (!(error instanceof GitRefusal)) {
          throw error;
        }
        blocked = error;
      }
      const state: GitState = {
        kind: 'ready',
        location,
        history,
        changes: status.changed.length,
      };
      if (status.nested.length > 0) {
        state.nested = status.nested.map((path) =>
          path.slice(location.prefix.length),
        );
      }
      if (blocked) {
        state.blocked = blocked;
      }
      if (upstream) {
        state.upstream = upstream;
      }
      return state;
    } catch (error) {
      if (error instanceof GitRefusal) {
        if (error.reason === 'notInstalled' || error.reason === 'tooOld') {
          return { kind: 'noGit', message: error.message, changes: 0 };
        }
        if (error.detail) {
          this.log.warn(error.detail);
        }
        return { kind: 'error', message: error.message, changes: 0 };
      }
      const message = error instanceof Error ? error.message : String(error);
      this.log.error(
        `Reading the history of ${this.project.title}: ${message}`,
      );
      return {
        kind: 'error',
        message: "Scribbler can't read this project's history.",
        changes: 0,
      };
    }
  }

  /**
   * Runs a write inside `project.run`, then reloads the project's files
   * when `files` says the write changed them, and refreshes the state.
   */
  async write<T>(
    body: (core: GitProject) => Promise<T>,
    { files = false }: { files?: boolean } = {},
  ): Promise<T> {
    try {
      return await this.project.run(async () => body(this.core));
    } finally {
      if (files) {
        await this.reloadProject();
      }
      await this.refresh();
    }
  }

  /** Set by the feature: whether the repository at `top` may be used. */
  outerApproved: (top: string) => boolean = () => false;

  /** Set by the feature: reloads the project's files after a restore. */
  reloadProject: () => Promise<void> = () => Promise.resolve();

  /** The total words of the project in `sha`, counted once per commit. */
  words(sha: string): Promise<number> {
    let words = this.wordCache.get(sha);
    if (!words) {
      words = this.core.commitWords(sha);
      words.catch(() => this.wordCache.delete(sha));
      this.wordCache.set(sha, words);
    }
    return words;
  }

  /** The word count of `sha` if it is known already. */
  knownWords(sha: string): Promise<number> | undefined {
    return this.wordCache.get(sha);
  }

  /** Why autosave does not run now, or undefined when it does. */
  autosavePause(): string | undefined {
    const { state } = this;
    const input: Parameters<typeof autosavePause>[0] = {
      settings: this.settings,
      ready: state.kind === 'ready',
      hasSavePoint: state.history?.lastSavePoint !== undefined,
    };
    if (state.blocked) {
      input.blocked = state.blocked.reason;
    }
    return autosavePause(input);
  }

  /**
   * Why no copy can be kept in the history before a permanent delete now,
   * or undefined when one can: the autosave rules without its setting.
   */
  keepCopyPause(): string | undefined {
    const { state } = this;
    return keepCopyPause({
      state: state.kind,
      hasSavePoint: state.history?.lastSavePoint !== undefined,
      ...(state.blocked ? { blocked: state.blocked.reason } : {}),
    });
  }

  /**
   * One timer tick: commits the project's saved changes as an autosave,
   * unless autosave is paused or nothing changed. Problems pause it, shown
   * in the status bar; they are not shown as messages.
   */
  async autosaveNow(): Promise<AutosaveOutcome> {
    await this.refresh();
    const pause = this.autosavePause();
    if (pause) {
      return { kind: 'paused', reason: pause };
    }
    if (this.state.changes === 0) {
      return { kind: 'nothing' };
    }
    let outcome: AutosaveOutcome;
    try {
      const result = await this.project.run(() => this.core.autosave());
      this.lastAutosaveProblem = undefined;
      if (result && !result.indexSynced) {
        this.log.warn(
          'Autosave: the commit was made, but git could not update its index for the project; `git status` may show the project as changed until the next save point.',
        );
      }
      outcome = result
        ? { kind: 'saved', sha: result.sha }
        : { kind: 'nothing' };
    } catch (error) {
      const reason =
        error instanceof GitRefusal
          ? error.message
          : 'The last autosave failed; see the output for details.';
      if (!(error instanceof GitRefusal)) {
        this.log.error(
          `Autosave failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      this.lastAutosaveProblem = reason;
      outcome = { kind: 'failed', reason };
    }
    await this.refresh();
    return outcome;
  }

  /** Starts, restarts or stops the timer to match the settings and state. */
  private armTimer(): void {
    const { autosave, intervalMinutes } = this.settings;
    const wanted =
      autosave && this.state.kind === 'ready' ? intervalMinutes : undefined;
    if (wanted === this.timerMinutes) {
      return;
    }
    this.stopTimer();
    if (wanted !== undefined) {
      this.timerMinutes = wanted;
      this.timer = setInterval(
        () => void this.autosaveNow(),
        autosaveIntervalMs(wanted),
      );
    }
  }

  private stopTimer(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
    this.timer = undefined;
    this.timerMinutes = undefined;
  }
}

/**
 * The files a save point of `project` must hold, relative to its folder:
 * the manifest and every scribble that has a file.
 */
export function requiredFiles(project: Project): string[] {
  const folder = `${project.folder.uri.path.replace(/\/$/, '')}/`;
  const files = [MANIFEST_FILE];
  for (const scribble of project.scribbles.values()) {
    if (scribble.exists && scribble.uri.path.startsWith(folder)) {
      files.push(scribble.uri.path.slice(folder.length));
    }
  }
  return files;
}
