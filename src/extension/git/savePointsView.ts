import * as vscode from 'vscode';
import type { HistoryEntry } from '../../core/git/history';
import type { ProjectManager } from '../project/projectManager';
import type { GitFeature } from './gitFeature';
import type { ProjectGit } from './projectGit';

export const SAVE_POINTS_VIEW = 'scribbles.savePoints';

interface Base {
  key: string;
  projectKey: string;
}

export type SavePointElement =
  | (Base & { kind: 'project' })
  | (Base & { kind: 'notice'; text: string; command?: string })
  | (Base & { kind: 'entry'; sha: string });

/** What a project without a readable history shows under its name. */
function notice(
  git: ProjectGit,
): { text: string; command?: string } | undefined {
  switch (git.state.kind) {
    case 'noRepo':
      return {
        text: 'No history yet: start tracking it',
        command: 'scribbles.startTrackingHistory',
      };
    case 'disabled':
      return { text: 'Save points are turned off in your settings' };
    case 'untrusted':
      return { text: 'Save points are off in an untrusted workspace' };
    case 'noGit':
    case 'error':
      return { text: git.state.message ?? 'The history cannot be read' };
    case 'loading':
      return { text: 'Reading the history…' };
    default:
      return undefined;
  }
}

/** The Save Points view: each project's save points, newest first. */
export class SavePointsProvider
  implements vscode.TreeDataProvider<SavePointElement>, vscode.Disposable
{
  private readonly emitter = new vscode.EventEmitter<
    SavePointElement | SavePointElement[] | undefined
  >();
  readonly onDidChangeTreeData = this.emitter.event;
  private readonly elements = new Map<string, SavePointElement>();
  private readonly subscription: vscode.Disposable;

  constructor(
    private readonly manager: ProjectManager,
    private readonly git: GitFeature,
  ) {
    this.subscription = git.onDidChange(() => this.emitter.fire(undefined));
  }

  dispose(): void {
    this.subscription.dispose();
    this.emitter.dispose();
  }

  private cached<T extends SavePointElement>(element: T): T {
    const known = this.elements.get(element.key);
    if (known && JSON.stringify(known) === JSON.stringify(element)) {
      return known as T;
    }
    this.elements.set(element.key, element);
    return element;
  }

  /** The project's git for an element. */
  projectGit(element: SavePointElement): ProjectGit | undefined {
    const project = this.manager.get(element.projectKey);
    return project && this.git.get(project);
  }

  /** The history entry an element stands for. */
  entry(element: SavePointElement): HistoryEntry | undefined {
    if (element.kind !== 'entry') {
      return undefined;
    }
    const history = this.projectGit(element)?.state.history;
    for (const entry of [
      ...(history?.pending ?? []),
      ...(history?.entries ?? []),
    ]) {
      if (entry.sha === element.sha) {
        return entry;
      }
      const autosave = entry.autosaves.find((a) => a.sha === element.sha);
      if (autosave) {
        return autosave;
      }
    }
    return undefined;
  }

  getChildren(element?: SavePointElement): SavePointElement[] {
    const all = this.git.list();
    if (!element) {
      if (all.length === 1) {
        return this.projectChildren(all[0] as ProjectGit);
      }
      return all.map((git) =>
        this.cached({
          kind: 'project',
          key: `${git.project.key}|project`,
          projectKey: git.project.key,
        }),
      );
    }
    const git = this.projectGit(element);
    if (!git) {
      return [];
    }
    if (element.kind === 'project') {
      const shown = notice(git);
      return shown
        ? [
            this.cached({
              kind: 'notice',
              key: `${git.project.key}|notice`,
              projectKey: git.project.key,
              ...shown,
            }),
          ]
        : this.projectChildren(git);
    }
    return [];
  }

  /** A ready project's entries. */
  private projectChildren(git: ProjectGit): SavePointElement[] {
    const history = git.state.kind === 'ready' ? git.state.history : undefined;
    return (history?.entries ?? []).map((entry) =>
      this.entryElement(git, entry),
    );
  }

  entryElement(git: ProjectGit, entry: HistoryEntry): SavePointElement {
    return this.cached({
      kind: 'entry',
      key: `${git.project.key}|${entry.sha}`,
      projectKey: git.project.key,
      sha: entry.sha,
    });
  }

  getTreeItem(element: SavePointElement): vscode.TreeItem {
    const git = this.projectGit(element);
    switch (element.kind) {
      case 'project': {
        const item = new vscode.TreeItem(
          git?.project.title ?? '',
          vscode.TreeItemCollapsibleState.Expanded,
        );
        item.id = element.key;
        item.iconPath = new vscode.ThemeIcon('book');
        item.contextValue = 'project';
        return item;
      }
      case 'notice': {
        const item = new vscode.TreeItem(element.text);
        item.id = element.key;
        item.iconPath = new vscode.ThemeIcon('info');
        if (element.command) {
          item.command = {
            command: element.command,
            title: element.text,
            arguments: [element.projectKey],
          };
        }
        return item;
      }
      case 'entry': {
        const entry = this.entry(element);
        const item = new vscode.TreeItem(entry?.name ?? '');
        item.id = element.key;
        item.iconPath = new vscode.ThemeIcon('git-commit');
        item.contextValue = entry?.kind ?? 'entry';
        return item;
      }
    }
  }

  /** Fills in what is slow to compute; nothing yet. */
  resolveTreeItem(item: vscode.TreeItem): Promise<vscode.TreeItem> {
    return Promise.resolve(item);
  }
}
