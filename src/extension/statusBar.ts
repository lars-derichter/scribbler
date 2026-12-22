import * as vscode from 'vscode';
import {
  formatSigned,
  localDay,
  type SessionRecord,
  sessionWords,
  statusBarText,
} from '../core/session';
import { ScrollWordCount } from '../core/composite';
import {
  countedSections,
  countedSuffix,
  formatPercent,
  formatWords,
  progress,
} from '../core/words';
import {
  compositeLabel,
  isComposite,
  parseCompositeUri,
} from './composite/compositeUri';
import { escapeMarkdown } from './outline/outlineProvider';
import { progressInfo } from './inspector/inspectorState';
import type { InspectorView } from './inspector/inspectorView';
import type { Project } from './project/project';
import type { ProjectManager } from './project/projectManager';

const SESSION_KEY = 'scribbler.sessions';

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

/** How long after typing in the Scroll its total is counted again. */
const COMPOSITE_COUNT_DELAY_MS = 300;

/**
 * A right-aligned word count while the active editor is a scribble:
 * `$(pencil) 1,234 words`, or progress toward its target. In a
 * Scroll it counts the whole view, as you type. The tooltip adds
 * the project total and today's session; a click shows the Inspector.
 */
export class WordCountStatusBar implements vscode.Disposable {
  readonly item = vscode.window.createStatusBarItem(
    'scribbler.wordCount',
    vscode.StatusBarAlignment.Right,
    100,
  );
  private readonly disposables: vscode.Disposable[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The words of the Scroll shown last, kept per scribble between counts. */
  private scroll: { uri: string; count: ScrollWordCount } | undefined;
  /** Whether the item is shown (a StatusBarItem cannot tell). */
  visible = false;

  constructor(
    private readonly manager: ProjectManager,
    private readonly sessions: SessionTracker,
    inspector: InspectorView,
  ) {
    this.item.name = 'Scribbler Word Count';
    this.item.command = 'scribbler.inspector.focus';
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
      vscode.workspace.onDidChangeTextDocument(({ document }) => {
        // The project counts its scribbles as you type; the Scroll is
        // counted here.
        if (
          isComposite(document.uri) &&
          document === vscode.window.activeTextEditor?.document
        ) {
          clearTimeout(this.timer);
          this.timer = setTimeout(
            () => this.update(),
            COMPOSITE_COUNT_DELAY_MS,
          );
        }
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('scribbler.statusBar.enabled')) {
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
    clearTimeout(this.timer);
    vscode.Disposable.from(...this.disposables).dispose();
  }

  /** What the active editor shows: a scribble or a Scroll. */
  private counted():
    | {
        project: Project;
        title: string;
        words: number;
        target: number | undefined;
      }
    | undefined {
    const document = vscode.window.activeTextEditor?.document;
    if (!document) {
      return undefined;
    }
    const { uri } = document;
    if (isComposite(uri)) {
      const key = parseCompositeUri(uri);
      const project = key && this.manager.get(key.projectKey);
      return project
        ? {
            project,
            title: `${compositeLabel(uri)} (Scroll)`,
            words: this.scrollWords(uri, document.getText()),
            target: undefined,
          }
        : undefined;
    }
    const project = this.manager.projectFor(uri);
    const scribble = project?.findByUri(uri);
    return project && scribble
      ? {
          project,
          title: scribble.title,
          words: scribble.words,
          target: scribble.meta.target,
        }
      : undefined;
  }

  /** The Scroll's words, counting only the scribbles that changed. */
  private scrollWords(uri: vscode.Uri, text: string): number {
    if (this.scroll?.uri !== uri.toString()) {
      this.scroll = { uri: uri.toString(), count: new ScrollWordCount() };
    }
    return this.scroll.count.words(text);
  }

  update(): void {
    clearTimeout(this.timer);
    const enabled = vscode.workspace
      .getConfiguration('scribbler.statusBar')
      .get<boolean>('enabled', true);
    const counted = this.counted();
    const project = counted?.project;
    if (!enabled || !counted || !project?.manifest) {
      this.item.hide();
      this.visible = false;
      return;
    }
    const locale = vscode.env.language;
    const { target, words } = counted;
    this.item.text = statusBarText(words, target, locale);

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
          `**${escapeMarkdown(counted.title)}**`,
          formatWords(words, locale),
          words,
          target,
        ),
        line(
          escapeMarkdown(project.title),
          escapeMarkdown(
            `${formatWords(total, locale)}${countedSuffix(
              countedSections(project.manifest).map(({ title }) => title),
            )}`,
          ),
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
