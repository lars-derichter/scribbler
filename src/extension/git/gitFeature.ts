import * as vscode from 'vscode';
import { gitGate, type GitGate } from '../../core/git/history';
import type { GitHost } from '../../core/git/project';
import type { Project } from '../project/project';
import type { ProjectManager } from '../project/projectManager';
import {
  NO_OUTER_REPOSITORIES,
  type OuterRepositories,
} from './outerRepository';
import { ProjectGit } from './projectGit';

/** How long after a change the state is read again. */
const REFRESH_DELAY_MS = 300;

/**
 * The git features of every project: one `ProjectGit` per project, kept in
 * step with the projects, the `scribbler.git.enabled` setting and
 * workspace trust. In an untrusted workspace no git command runs at all.
 */
export class GitFeature implements vscode.Disposable {
  private readonly projects = new Map<string, ProjectGit>();
  private readonly emitter = new vscode.EventEmitter<ProjectGit | undefined>();
  /** Fires with the project whose state changed, or undefined for all. */
  readonly onDidChange = this.emitter.event;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** A file watcher per project folder. */
  private readonly watchers = new Map<string, vscode.Disposable>();
  private readonly pending = new Set<Promise<unknown>>();
  private context = '';
  /** Projects asked about a repository above them in this session. */
  private readonly askedOuter = new Set<string>();

  constructor(
    private readonly manager: ProjectManager,
    /** The git host every project uses; also for copying from a server. */
    readonly host: GitHost,
    private readonly log: vscode.LogOutputChannel,
    private readonly outer: OuterRepositories = NO_OUTER_REPOSITORIES,
  ) {
    this.disposables.push(
      this.emitter,
      manager.onDidChange((project) => {
        if (project) {
          this.schedule(project);
        } else {
          this.sync();
        }
      }),
      vscode.workspace.onDidSaveTextDocument((document) => {
        const project = manager.projectFor(document.uri);
        if (project) {
          this.schedule(project);
        }
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('scribbler.git.enabled')) {
          this.refreshAll();
        }
      }),
      vscode.workspace.onDidGrantWorkspaceTrust(() => this.refreshAll()),
      vscode.window.onDidChangeWindowState((state) => {
        // Another tool may have changed the history meanwhile.
        if (state.focused) {
          this.refreshAll();
        }
      }),
    );
    this.sync();
  }

  dispose(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    for (const git of this.projects.values()) {
      git.dispose();
    }
    this.projects.clear();
    for (const watcher of this.watchers.values()) {
      watcher.dispose();
    }
    this.watchers.clear();
    vscode.Disposable.from(...this.disposables).dispose();
  }

  /** Whether git may run: the setting, then workspace trust. */
  gate(): GitGate {
    return gitGate({
      enabled: vscode.workspace
        .getConfiguration('scribbler.git')
        .get<boolean>('enabled', true),
      trusted: vscode.workspace.isTrusted,
    });
  }

  get(project: Project): ProjectGit | undefined {
    return this.projects.get(project.key);
  }

  /** The git of every project, in workspace folder order. */
  list(): ProjectGit[] {
    return this.manager
      .list()
      .map((project) => this.projects.get(project.key))
      .filter((git): git is ProjectGit => git !== undefined);
  }

  /** Resolves when no refresh is running or waiting. */
  async idle(): Promise<void> {
    while (this.pending.size > 0 || this.timers.size > 0) {
      await Promise.all([...this.pending]);
      if (this.timers.size > 0) {
        await new Promise((resolve) => setTimeout(resolve, REFRESH_DELAY_MS));
      }
    }
    await Promise.all(this.list().map((git) => git.idle()));
  }

  /** Reads every project's state again. */
  refreshAll(): void {
    for (const git of this.projects.values()) {
      void this.track(git.refresh());
    }
  }

  /**
   * After a Don't Ask Again for the repository around `git`'s project,
   * asks again (Turn On Save Points): true when the writer now uses it,
   * false for a separate history, undefined when cancelled. False without
   * such a repository or such an answer.
   */
  async askOuterAgain(git: ProjectGit): Promise<boolean | undefined> {
    const top = git.state.kind === 'noRepo' ? git.state.outer : undefined;
    if (!top || !this.outer.declined(git.project, top)) {
      return false;
    }
    const yes = await this.outer.ask(git.project, top, true);
    if (yes) {
      await this.refresh(git);
    }
    return yes;
  }

  /** Reads one project's state again, now. */
  refresh(git: ProjectGit): Promise<void> {
    return this.track(git.refresh());
  }

  /**
   * Asks once per session whether a project may use the repository found
   * above its folder, unless the writer chose Don't Ask Again; a yes is
   * kept and the state read again.
   */
  private askOuter(git: ProjectGit): void {
    const top = git.state.kind === 'noRepo' ? git.state.outer : undefined;
    if (
      !top ||
      this.askedOuter.has(git.project.key) ||
      this.outer.declined(git.project, top)
    ) {
      return;
    }
    this.askedOuter.add(git.project.key);
    void this.track(
      this.outer.ask(git.project, top).then(
        async (yes) => {
          if (yes) {
            await git.refresh();
          }
        },
        (error: unknown) => {
          this.log.warn(
            `Asking about the repository above ${git.project.title}: ${error instanceof Error ? error.message : String(error)}`,
          );
        },
      ),
    );
  }

  /** Counts `promise` as git work, so `idle` waits for it. */
  track(promise: Promise<void>): Promise<void> {
    this.pending.add(promise);
    void promise.finally(() => this.pending.delete(promise));
    return promise;
  }

  /** Reads a project's state again after a short pause. */
  private schedule(project: Project): void {
    const git = this.projects.get(project.key);
    if (!git) {
      this.sync();
      return;
    }
    const known = this.timers.get(project.key);
    if (known) {
      clearTimeout(known);
    }
    this.timers.set(
      project.key,
      setTimeout(() => {
        this.timers.delete(project.key);
        void this.track(git.refresh());
      }, REFRESH_DELAY_MS),
    );
  }

  /**
   * Watches the project folder: a saved or changed file changes what is
   * not in the history yet, and a change to the repository's HEAD or refs
   * (when the repository is the project folder) changes the history.
   */
  private watch(project: Project): vscode.Disposable {
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(project.folder, '**/*'),
    );
    const changed = (uri: vscode.Uri) => {
      const inGit = /\/\.git(\/|$)/.exec(uri.path);
      if (inGit && !/\/\.git\/(HEAD|refs\/|packed-refs)/.test(uri.path)) {
        return;
      }
      this.schedule(project);
    };
    watcher.onDidCreate(changed);
    watcher.onDidChange(changed);
    watcher.onDidDelete(changed);
    return watcher;
  }

  /** Keeps one ProjectGit per project. */
  private sync(): void {
    const keys = new Set(this.manager.list().map((project) => project.key));
    for (const [key, git] of this.projects) {
      if (!keys.has(key)) {
        git.dispose();
        this.projects.delete(key);
        this.watchers.get(key)?.dispose();
        this.watchers.delete(key);
      }
    }
    for (const project of this.manager.list()) {
      if (this.projects.has(project.key)) {
        continue;
      }
      const git = new ProjectGit(
        project,
        this.host,
        () => this.gate(),
        this.log,
      );
      git.reloadProject = () => this.manager.reload(project, { all: true });
      git.outerApproved = (top) => this.outer.approved(project, top);
      git.onDidChange(() => {
        this.updateContext();
        this.emitter.fire(git);
        this.askOuter(git);
      });
      this.projects.set(project.key, git);
      this.watchers.set(project.key, this.watch(project));
      void this.track(git.refresh());
    }
    this.updateContext();
    this.emitter.fire(undefined);
  }

  /**
   * `scribbler.git.state`, for the Save Points view's welcome content: the
   * single project's state (`empty` for a history without entries), or
   * `multi` with several projects, `none` without any.
   */
  private updateContext(): void {
    const all = this.list();
    let value: string;
    if (all.length === 0) {
      value = 'none';
    } else if (all.length > 1) {
      value = 'multi';
    } else {
      const { state } = all[0] as ProjectGit;
      value =
        state.kind === 'ready' &&
        state.history?.entries.length === 0 &&
        state.history.pending.length === 0
          ? 'empty'
          : state.kind;
    }
    const ready = all.some((git) => git.state.kind === 'ready');
    // With several projects: true only when every ready one is connected,
    // so Connect stays offered while one of them is not.
    const readyOnes = all.filter((git) => git.state.kind === 'ready');
    const connected =
      readyOnes.length > 0 &&
      readyOnes.every((git) => git.state.upstream !== undefined);
    const signature = `${value}|${ready}|${connected}`;
    if (signature === this.context) {
      return;
    }
    this.context = signature;
    void vscode.commands.executeCommand(
      'setContext',
      'scribbler.git.state',
      value,
    );
    void vscode.commands.executeCommand(
      'setContext',
      'scribbler.git.ready',
      ready,
    );
    void vscode.commands.executeCommand(
      'setContext',
      'scribbler.git.connected',
      connected,
    );
  }
}
