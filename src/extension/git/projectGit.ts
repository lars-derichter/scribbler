import * as vscode from 'vscode';
import type { GitGate, History } from '../../core/git/history';
import {
  type GitHost,
  GitProject,
  type RepoLocation,
} from '../../core/git/project';
import { GitRefusal } from '../../core/git/runner';
import { DEFAULT_GIT_SETTINGS, type GitSettings } from '../../core/manifest';
import type { Project } from '../project/project';

export type GitStateKind =
  'disabled' | 'untrusted' | 'loading' | 'noGit' | 'noRepo' | 'error' | 'ready';

/** What Scribbles knows about a project's history, as of the last refresh. */
export interface GitState {
  kind: GitStateKind;
  /** For `noGit` and `error`: what to tell the writer. */
  message?: string;
  location?: RepoLocation;
  history?: History;
  /** Changed paths in the project folder that no commit holds yet. */
  changes: number;
  /** Why writes are refused right now, if they are. */
  blocked?: GitRefusal;
}

/**
 * Git for one project in the extension: its state for the views. Writes run inside
 * `project.run`, so they never interleave with edits to the project.
 */
export class ProjectGit implements vscode.Disposable {
  readonly core: GitProject;
  state: GitState = { kind: 'loading', changes: 0 };

  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChange = this.emitter.event;
  private running: Promise<void> | undefined;
  private queued = false;
  private disposed = false;

  constructor(
    readonly project: Project,
    host: GitHost,
    private readonly gate: () => GitGate,
    private readonly log: vscode.LogOutputChannel,
  ) {
    this.core = new GitProject(host, project.folder.uri.fsPath);
  }

  dispose(): void {
    this.disposed = true;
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
      const location = await this.core.locate();
      if (!location) {
        return { kind: 'noRepo', changes: 0 };
      }
      const [history, status] = await Promise.all([
        this.core.history(),
        this.core.status(),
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
        changes: status.length,
      };
      if (blocked) {
        state.blocked = blocked;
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
        message: "Scribbles can't read this project's history.",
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

  /** Set by the feature: reloads the project's files after a restore. */
  reloadProject: () => Promise<void> = () => Promise.resolve();
}
