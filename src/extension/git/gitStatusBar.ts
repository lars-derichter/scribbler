import * as vscode from 'vscode';
import { formatDate, relativeTime } from '../../core/git/history';
import { intervalText } from '../../core/git/status';
import { escapeMarkdown } from '../outline/outlineProvider';
import type { Project } from '../project/project';
import type { ProjectManager } from '../project/projectManager';
import type { GitFeature } from './gitFeature';
import { isInside } from '../fsUtil';

/** How often the "Save point: 4 min ago" text is brought up to date. */
const TICK_MS = 30_000;

/**
 * `$(history) Save point: 4 min ago` (or `Autosave: …`): when the project
 * of the active editor (or the only project) was last saved in its
 * history, by a save point or an autosave. The tooltip says what is not
 * in the history yet and whether autosave runs, and if not, why. A
 * project without a history shows `No save points`, to turn them on.
 */
export class GitStatusBar implements vscode.Disposable {
  readonly item = vscode.window.createStatusBarItem(
    'scribbler.savePoint',
    vscode.StatusBarAlignment.Right,
    99,
  );
  /** Whether the item is shown (a StatusBarItem cannot tell). */
  visible = false;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly ticker: ReturnType<typeof setInterval>;

  constructor(
    private readonly manager: ProjectManager,
    private readonly git: GitFeature,
    /** The clock, replaceable in tests. */
    private readonly now: () => number = Date.now,
  ) {
    this.item.name = 'Scribbler Save Points';
    this.disposables.push(
      this.item,
      git.onDidChange(() => this.update()),
      vscode.window.onDidChangeActiveTextEditor(() => this.update()),
      vscode.workspace.onDidChangeTextDocument(({ document }) => {
        if (document.isDirty !== this.dirtyShown) {
          this.update();
        }
      }),
    );
    this.ticker = setInterval(() => this.update(), TICK_MS);
    this.update();
  }

  /** Whether the tooltip mentions unsaved editors, as last drawn. */
  private dirtyShown = false;

  dispose(): void {
    clearInterval(this.ticker);
    vscode.Disposable.from(...this.disposables).dispose();
  }

  /** The project the item is about: the active editor's, else the only one. */
  project(): Project | undefined {
    const uri = vscode.window.activeTextEditor?.document.uri;
    const fromEditor = uri && this.manager.projectFor(uri);
    if (fromEditor) {
      return fromEditor;
    }
    const all = this.manager.list();
    return all.length === 1 ? all[0] : undefined;
  }

  update(): void {
    const project = this.project();
    const git = project && this.git.get(project);
    if (project && git?.state.kind === 'noRepo') {
      this.item.text = '$(history) No save points';
      this.item.tooltip = new vscode.MarkdownString(
        `**${escapeMarkdown(project.title)}**  \nThis project keeps no history yet. Click to turn on save points.`,
      );
      this.item.command = {
        command: 'scribbler.startTrackingHistory',
        title: 'Turn On Save Points',
        arguments: [project.key],
      };
      this.item.show();
      this.visible = true;
      return;
    }
    if (!project || !git || git.state.kind !== 'ready') {
      this.item.hide();
      this.visible = false;
      return;
    }
    const locale = vscode.env.language;
    const now = this.now();
    const { history, changes } = git.state;
    const lastSaved = history?.lastSaved;
    this.item.text = lastSaved
      ? `$(history) ${lastSaved.kind === 'autosave' ? 'Autosave' : 'Save point'}: ${relativeTime(lastSaved.time * 1000, now, locale)}`
      : '$(history) No save points';

    const lines: string[] = [`**${escapeMarkdown(project.title)}**`];
    const last = history?.lastSavePoint;
    if (last) {
      lines.push(
        `Last save point: '${escapeMarkdown(last.name)}', ${relativeTime(last.time * 1000, now, locale)} (${formatDate(last.time * 1000, locale)})`,
      );
    } else {
      lines.push('No save points yet.');
    }
    if (lastSaved && lastSaved.kind === 'autosave') {
      lines.push(
        `Last autosave: ${relativeTime(lastSaved.time * 1000, now, locale)}`,
      );
    }
    lines.push(
      changes === 0
        ? 'Every saved change is in the history.'
        : `$(circle-filled) Changes not in the history yet: ${changes} ${changes === 1 ? 'file' : 'files'}.`,
    );
    for (const nested of git.state.nested ?? []) {
      lines.push(
        `'${escapeMarkdown(nested)}' has a history of its own, which Scribbler doesn't keep.`,
      );
    }
    this.dirtyShown = vscode.workspace.textDocuments.some(
      (document) =>
        document.isDirty &&
        document.uri.scheme === 'file' &&
        isInside(document.uri, project.folder.uri),
    );
    if (this.dirtyShown) {
      lines.push(
        'Unsaved changes in your editors go into the history once you save them.',
      );
    }
    const pause = git.autosavePause();
    lines.push(
      git.lastAutosaveProblem ??
        pause ??
        `Autosave runs ${intervalText(git.settings.intervalMinutes)} when something changed.`,
    );
    lines.push('', 'Click to create a save point.');
    this.item.command = {
      command: 'scribbler.createSavePoint',
      title: 'Create Save Point',
      arguments: [project.key],
    };
    const tooltip = new vscode.MarkdownString(lines.join('  \n'), true);
    this.item.tooltip = tooltip;
    this.item.show();
    this.visible = true;
  }
}
