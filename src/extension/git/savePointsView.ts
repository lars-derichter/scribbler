import * as vscode from 'vscode';
import {
  formatDate,
  formatWordDelta,
  type HistoryEntry,
  relativeTime,
} from '../../core/git/history';
import { escapeMarkdown } from '../outline/outlineProvider';
import type { ProjectManager } from '../project/projectManager';
import { findEntry, previousOf } from './entries';
import type { GitFeature } from './gitFeature';
import type { ProjectGit } from './projectGit';

export const SAVE_POINTS_VIEW = 'scribbler.savePoints';

/** Word counts are worked out for this many entries per project. */
const COUNTED_ENTRIES = 60;
/** At most this many changed files are named in a tooltip. */
const TOOLTIP_FILES = 12;

interface Base {
  key: string;
  projectKey: string;
}

export type SavePointElement =
  | (Base & { kind: 'project' })
  | (Base & { kind: 'notice'; text: string; command?: string })
  | (Base & { kind: 'changes' })
  | (Base & { kind: 'entry'; sha: string })
  | (Base & { kind: 'older' });

/** What a project without a readable history shows under its name. */
function notice(
  git: ProjectGit,
): { text: string; command?: string } | undefined {
  switch (git.state.kind) {
    case 'noRepo':
      return {
        text: 'No save points yet: turn them on',
        command: 'scribbler.startTrackingHistory',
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
    default: {
      const history = git.state.history;
      return history &&
        history.entries.length === 0 &&
        history.pending.length === 0 &&
        history.movedFrom === undefined &&
        !history.truncated &&
        git.state.changes === 0
        ? { text: 'No save points yet', command: 'scribbler.createSavePoint' }
        : undefined;
    }
  }
}

/** The line for a project whose earlier save points were made elsewhere. */
export function movedText(path: string): string {
  return `Earlier save points were made when this project was in '${path}'; Scribbler can't follow a moved project`;
}

/**
 * The Save Points view: each project's history, newest first. On top,
 * "Changes since …" when there are autosaves or changes that no save point
 * holds; then the save points, with their autosaves below them, and the
 * changes made outside Scribbler, muted.
 */
export class SavePointsProvider
  implements vscode.TreeDataProvider<SavePointElement>, vscode.Disposable
{
  private readonly emitter = new vscode.EventEmitter<
    SavePointElement | SavePointElement[] | undefined
  >();
  readonly onDidChangeTreeData = this.emitter.event;
  private readonly elements = new Map<string, SavePointElement>();
  private readonly subscriptions: vscode.Disposable[];
  /** Word counts by `<project key>|<commit>`. */
  private readonly words = new Map<string, number>();
  private readonly counting = new Set<Promise<unknown>>();
  private redraw: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly manager: ProjectManager,
    private readonly git: GitFeature,
    /** The clock, for "4 min ago". */
    private readonly now: () => number = Date.now,
  ) {
    this.subscriptions = [
      git.onDidChange((changed) => {
        for (const projectGit of changed ? [changed] : git.list()) {
          this.count(projectGit);
        }
        this.emitter.fire(undefined);
      }),
      // "Changes since" compares with the words on disk and in editors.
      manager.onDidChangeWords(() => this.scheduleRedraw()),
    ];
  }

  dispose(): void {
    if (this.redraw) {
      clearTimeout(this.redraw);
    }
    vscode.Disposable.from(...this.subscriptions).dispose();
    this.emitter.dispose();
  }

  refresh(): void {
    this.emitter.fire(undefined);
  }

  /** Resolves when the word counts started so far are known. */
  async settled(): Promise<void> {
    while (this.counting.size > 0) {
      await Promise.all([...this.counting]);
    }
  }

  private scheduleRedraw(): void {
    if (this.redraw) {
      return;
    }
    this.redraw = setTimeout(() => {
      this.redraw = undefined;
      this.emitter.fire(undefined);
    }, 200);
  }

  /** Starts counting the words of the commits the view shows. */
  private count(git: ProjectGit): void {
    const history = git.state.kind === 'ready' ? git.state.history : undefined;
    if (!history) {
      return;
    }
    const shas = new Set<string>();
    const add = (sha: string | undefined) => {
      if (sha) {
        shas.add(sha);
      }
    };
    if (history.lastSavePoint) {
      add(history.lastSavePoint.sha);
    }
    const entries = history.entries.slice(0, COUNTED_ENTRIES);
    for (const entry of [...history.pending, ...entries]) {
      add(entry.sha);
      add(previousOf(git, entry));
      for (const autosave of entry.autosaves) {
        add(autosave.sha);
        add(autosave.parent);
      }
    }
    for (const sha of shas) {
      const key = `${git.project.key}|${sha}`;
      if (this.words.has(key)) {
        continue;
      }
      const counted = git.words(sha).then(
        (words) => {
          this.words.set(key, words);
          this.scheduleRedraw();
        },
        () => undefined,
      );
      this.counting.add(counted);
      void counted.finally(() => this.counting.delete(counted));
    }
  }

  private wordsOf(
    git: ProjectGit,
    sha: string | undefined,
  ): number | undefined {
    if (!sha) {
      return 0;
    }
    return this.words.get(`${git.project.key}|${sha}`);
  }

  /** `+345 words` for what `entry` changed, once both counts are known. */
  private delta(git: ProjectGit, entry: HistoryEntry): string | undefined {
    const words = this.wordsOf(git, entry.sha);
    const before = this.wordsOf(git, previousOf(git, entry));
    return words === undefined || before === undefined
      ? undefined
      : formatWordDelta(words - before, vscode.env.language);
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
    const git = this.projectGit(element);
    return element.kind === 'entry' && git
      ? findEntry(git, element.sha)
      : undefined;
  }

  getChildren(element?: SavePointElement): SavePointElement[] {
    if (!element) {
      const all = this.git.list();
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
    switch (element.kind) {
      case 'project': {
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
      case 'changes':
        return (git.state.history?.pending ?? []).map((entry) =>
          this.entryElement(git, entry),
        );
      case 'entry':
        return (this.entry(element)?.autosaves ?? []).map((entry) =>
          this.entryElement(git, entry),
        );
      default:
        return [];
    }
  }

  /** A ready project's items: "Changes since …", then its entries. */
  private projectChildren(git: ProjectGit): SavePointElement[] {
    const history = git.state.kind === 'ready' ? git.state.history : undefined;
    if (!history) {
      return [];
    }
    const items: SavePointElement[] = [];
    if (history.pending.length > 0 || git.state.changes > 0) {
      items.push(
        this.cached({
          kind: 'changes',
          key: `${git.project.key}|changes`,
          projectKey: git.project.key,
        }),
      );
    }
    for (const entry of history.entries) {
      items.push(this.entryElement(git, entry));
    }
    if (history.truncated) {
      items.push(
        this.cached({
          kind: 'older',
          key: `${git.project.key}|older`,
          projectKey: git.project.key,
        }),
      );
    }
    if (history.movedFrom !== undefined) {
      items.push(
        this.cached({
          kind: 'notice',
          key: `${git.project.key}|moved`,
          projectKey: git.project.key,
          text: movedText(history.movedFrom),
        }),
      );
    }
    return items;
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
        item.tooltip = element.text;
        if (element.command) {
          item.command = {
            command: element.command,
            title: element.text,
            arguments: [element.projectKey],
          };
        }
        return item;
      }
      case 'changes':
        return this.changesItem(element, git);
      case 'entry':
        return this.entryItem(element, git);
      case 'older': {
        const item = new vscode.TreeItem('Show Older Save Points');
        item.id = element.key;
        item.iconPath = new vscode.ThemeIcon('history');
        item.tooltip =
          'The history shows the newest entries. Click to show older ones.';
        item.command = {
          command: 'scribbler.showOlderSavePoints',
          title: 'Show Older',
          arguments: [element.projectKey],
        };
        return item;
      }
    }
  }

  /** "Changes since <last save point>": autosaves and unsaved work. */
  private changesItem(
    element: SavePointElement,
    git: ProjectGit | undefined,
  ): vscode.TreeItem {
    const history = git?.state.history;
    const last = history?.lastSavePoint;
    const pending = history?.pending ?? [];
    const item = new vscode.TreeItem(
      last ? `Changes since '${last.name}'` : 'Changes',
      pending.length > 0
        ? vscode.TreeItemCollapsibleState.Collapsed
        : vscode.TreeItemCollapsibleState.None,
    );
    item.id = element.key;
    item.iconPath = new vscode.ThemeIcon('circle-large-outline');
    item.contextValue = 'changes';
    const parts: string[] = [];
    if (pending.length > 0) {
      parts.push(
        `${pending.length} ${pending.length === 1 ? 'autosave' : 'autosaves'}`,
      );
    }
    const words = git && last ? this.wordsOf(git, last.sha) : undefined;
    if (git && words !== undefined) {
      const delta = formatWordDelta(
        git.project.projectWords() - words,
        vscode.env.language,
      );
      if (delta) {
        parts.push(delta);
      }
    }
    item.description = parts.join(' · ');
    const changes = git?.state.changes ?? 0;
    item.tooltip = new vscode.MarkdownString(
      [
        last
          ? `What changed since the save point '${escapeMarkdown(last.name)}'.`
          : 'What changed so far.',
        changes > 0
          ? `${changes} changed ${changes === 1 ? 'file is' : 'files are'} not in the history yet.`
          : 'Every saved change is in the history.',
        'Click to compare with now. Create a save point to keep these changes under a name.',
      ].join('\n\n'),
    );
    item.command = {
      command: 'scribbler.showSavePointChanges',
      title: 'Show Changes',
      arguments: [element],
    };
    return item;
  }

  private entryItem(
    element: SavePointElement & { kind: 'entry' },
    git: ProjectGit | undefined,
  ): vscode.TreeItem {
    const entry = this.entry(element);
    if (!git || !entry) {
      return new vscode.TreeItem('');
    }
    const item = new vscode.TreeItem(
      entry.name,
      entry.autosaves.length > 0
        ? vscode.TreeItemCollapsibleState.Collapsed
        : vscode.TreeItemCollapsibleState.None,
    );
    item.id = element.key;
    item.contextValue = entry.kind;
    const when = relativeTime(
      entry.time * 1000,
      this.now(),
      vscode.env.language,
    );
    const delta = this.delta(git, entry);
    if (entry.kind === 'outside') {
      item.iconPath = new vscode.ThemeIcon(
        'circle-small',
        new vscode.ThemeColor('disabledForeground'),
      );
      item.description = ['changed outside Scribbler', when, delta]
        .filter(Boolean)
        .join(' · ');
    } else {
      item.iconPath = new vscode.ThemeIcon(ENTRY_ICONS[entry.kind]);
      item.description = [when, delta].filter(Boolean).join(' · ');
    }
    // The tooltip is left out here: resolveTreeItem fills it in on hover.
    item.command = {
      command: 'scribbler.showSavePointChanges',
      title: 'Show Changes',
      arguments: [element],
    };
    return item;
  }

  /** The tooltip of an entry: date, description and the changed files. */
  async resolveTreeItem(
    item: vscode.TreeItem,
    element: SavePointElement,
  ): Promise<vscode.TreeItem> {
    const git = this.projectGit(element);
    const entry = this.entry(element);
    if (element.kind !== 'entry' || !git || !entry || item.tooltip) {
      return item;
    }
    const locale = vscode.env.language;
    const lines = [`**${escapeMarkdown(entry.name)}**`];
    lines.push(
      [formatDate(entry.time * 1000, locale), this.delta(git, entry)]
        .filter(Boolean)
        .join(' · '),
    );
    if (entry.kind === 'outside') {
      lines.push('Changed outside Scribbler.');
    }
    if (entry.kind === 'beforeDelete') {
      lines.push(
        'The project right before a permanent delete. Compare it with now or restore it to get the deleted text back. It is not a save point.',
      );
    }
    if (entry.description) {
      lines.push(escapeMarkdown(entry.description).replace(/\n/g, '  \n'));
    }
    try {
      const changed = await git.core.changedFiles(
        previousOf(git, entry),
        entry.sha,
      );
      lines.push(changedFilesLine(changed, git.state.location?.prefix ?? ''));
    } catch {
      // The list of files is a nicety; the rest of the tooltip stands.
    }
    item.tooltip = new vscode.MarkdownString(lines.join('\n\n'));
    return item;
  }
}

/** The codicon of each kind of entry Scribbler writes. */
const ENTRY_ICONS = {
  savePoint: 'circle-filled',
  autosave: 'circle-outline',
  beforeDelete: 'trash',
} as const;

/** "Changed: draft/a.md, notes/b.md and 3 more", relative to the project. */
function changedFilesLine(
  changed: readonly { path: string }[],
  prefix: string,
): string {
  if (changed.length === 0) {
    return 'No files changed.';
  }
  const names = changed.map((change) =>
    escapeMarkdown(
      change.path.startsWith(prefix)
        ? change.path.slice(prefix.length)
        : change.path,
    ),
  );
  const more = names.length - TOOLTIP_FILES;
  return `Changed: ${names.slice(0, TOOLTIP_FILES).join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
}
