import * as vscode from 'vscode';
import {
  formatSigned,
  localDay,
  type SessionRecord,
  sessionWords,
  statusBarText,
} from '../core/session';
import { formatPercent, formatWords, progress } from '../core/words';
import { escapeMarkdown } from './outline/outlineProvider';
import { progressInfo } from './inspector/inspectorState';
import type { InspectorView } from './inspector/inspectorView';
import type { Project } from './project/project';
import type { ProjectManager } from './project/projectManager';

const SESSION_KEY = 'scribbles.sessions';

/**
 * Session words per project: the net words added today. The day's
 * baseline is kept in `workspaceState`, so a restart on the same day
 * continues the count.
 */
export class SessionTracker {
  /** Today's words by project key, as of the last count. */
  private readonly words = new Map<string, number>();

  constructor(
    private readonly state: vscode.Memento,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Counts `project` again; returns today's words. */
  update(project: Project): number {
    const records = this.state.get<Record<string, SessionRecord>>(
      SESSION_KEY,
      {},
    );
    const { record, words } = sessionWords(
      records[project.key],
      localDay(this.now()),
      project.projectWords(),
    );
    if (records[project.key] !== record) {
      void this.state.update(SESSION_KEY, {
        ...records,
        [project.key]: record,
      });
    }
    this.words.set(project.key, words);
    return words;
  }

  get(project: Project): number {
    return this.words.get(project.key) ?? this.update(project);
  }
}

/**
 * A right-aligned word count while the active editor is a scribble:
 * `$(pencil) 1,234 words`, or progress toward its target. The tooltip adds
 * the project total and today's session; a click shows the Inspector.
 */
export class WordCountStatusBar implements vscode.Disposable {
  readonly item = vscode.window.createStatusBarItem(
    'scribbles.wordCount',
    vscode.StatusBarAlignment.Right,
    100,
  );
  private readonly disposables: vscode.Disposable[] = [];
  /** Whether the item is shown (a StatusBarItem cannot tell). */
  visible = false;

  constructor(
    private readonly manager: ProjectManager,
    private readonly sessions: SessionTracker,
    inspector: InspectorView,
  ) {
    this.item.name = 'Scribbles Word Count';
    this.item.command = 'scribbles.inspector.focus';
    this.disposables.push(
      this.item,
      manager.onDidChange((project) => {
        for (const changed of project ? [project] : manager.list()) {
          if (changed.manifest) {
            sessions.update(changed);
          }
        }
        this.update();
      }),
      manager.onDidChangeWords(({ project }) => {
        sessions.update(project);
        this.update();
      }),
      vscode.window.onDidChangeActiveTextEditor(() => this.update()),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('scribbles.statusBar.enabled')) {
          this.update();
        }
      }),
    );
    for (const project of manager.list()) {
      if (project.manifest) {
        sessions.update(project);
      }
    }
    inspector.decorate((state, project) => {
      if (state.kind !== 'project' || !project.manifest) {
        return;
      }
      // Counted here too: the inspector may update before this class does.
      const words = sessions.update(project);
      const locale = vscode.env.language;
      state.sessionWords = formatSigned(words, locale);
      const info = progressInfo(
        Math.max(words, 0),
        project.manifest.targets.session,
        locale,
      );
      if (info) {
        state.sessionProgress = info;
      }
    });
    this.update();
  }

  dispose(): void {
    vscode.Disposable.from(...this.disposables).dispose();
  }

  update(): void {
    const enabled = vscode.workspace
      .getConfiguration('scribbles.statusBar')
      .get<boolean>('enabled', true);
    const uri = vscode.window.activeTextEditor?.document.uri;
    const project = uri && this.manager.projectFor(uri);
    const scribble = uri && project?.findByUri(uri);
    if (!enabled || !project?.manifest || !scribble) {
      this.item.hide();
      this.visible = false;
      return;
    }
    const locale = vscode.env.language;
    const target = scribble.meta.target;
    this.item.text = statusBarText(scribble.words, target, locale);

    const line = (
      label: string,
      words: string,
      count: number,
      goal: number | undefined,
    ) => {
      const fraction = progress(count, goal);
      return fraction === undefined || goal === undefined
        ? `${label}: ${words}`
        : `${label}: ${words}, ${formatPercent(fraction, locale)} of ${formatWords(goal, locale)}`;
    };
    const total = project.projectWords();
    const today = this.sessions.get(project);
    const targets = project.manifest.targets;
    const tooltip = new vscode.MarkdownString(
      [
        line(
          `**${escapeMarkdown(scribble.title)}**`,
          formatWords(scribble.words, locale),
          scribble.words,
          target,
        ),
        line(
          escapeMarkdown(project.title),
          formatWords(total, locale),
          total,
          targets.project,
        ),
        line(
          'Today',
          `${formatSigned(today, locale)} ${Math.abs(today) === 1 ? 'word' : 'words'}`,
          Math.max(today, 0),
          targets.session,
        ),
      ].join('  \n') + '\n\nClick to show the Inspector.',
    );
    this.item.tooltip = tooltip;
    this.item.show();
    this.visible = true;
  }
}
