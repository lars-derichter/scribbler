import * as vscode from 'vscode';
import { CENTRED, topPadding } from '../../core/typewriter';
import type { Project } from '../project/project';
import { registerCommand, type Services } from '../services';
import { projectValue, setProjectValue } from '../settings/folderSettings';
import type { Zen } from './zen';

/** The editor setting that keeps the cursor line in the middle. */
const KEY = 'editor.cursorSurroundingLines';
/** The space above the first line, so it can sit in the middle too. */
const TOP = 'editor.padding.top';
const BOTTOM = 'editor.padding.bottom';

/** `scribbler.typewriter.default`: the state a project opens in. */
type TypewriterDefault = 'off' | 'on' | 'withZen';

/**
 * Typewriter scrolling: the line you type on stays in the middle of the
 * editor, from the first line on. It is `editor.cursorSurroundingLines` at
 * 999 and a top padding of about half the editor (see `core/typewriter`) in
 * the `[markdown]` block of each project's own settings, so it applies to
 * scribbles in the project's window and nowhere else, and the editor's own
 * scrolling does the work. Mouse clicks don't move the page (the default
 * `editor.cursorSurroundingLinesStyle`).
 */
export class Typewriter {
  private readonly seen = new Set<string>();

  constructor(
    private readonly services: Services,
    private readonly zen: Zen,
  ) {
    registerCommand(services, 'scribbler.toggleTypewriterScrolling', () =>
      this.set(!this.on()),
    );
    zen.onDidChange(async (on) => {
      const projects = this.projects().filter(
        (project) => typewriterDefault(project) === 'withZen',
      );
      await this.set(on, projects);
    });
    services.context.subscriptions.push(
      services.manager.onDidChange(() => this.projectsChanged()),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration(KEY)) {
          void this.updateContext();
        }
      }),
    );
    this.projectsChanged();
  }

  /** Whether typewriter scrolling is on in every project of the window. */
  on(projects: readonly Project[] = this.projects()): boolean {
    return (
      projects.length > 0 &&
      projects.every(
        (project) =>
          projectValue(project.folder.uri, KEY, 'markdown') === CENTRED,
      )
    );
  }

  /**
   * Turns typewriter scrolling on or off in `projects`. Off removes the
   * settings only where they hold Scribbler's value, so a value of the
   * writer's own stays.
   */
  async set(
    on: boolean,
    projects: readonly Project[] = this.projects(),
  ): Promise<void> {
    for (const project of projects) {
      const current = projectValue(project.folder.uri, KEY, 'markdown');
      if (on && current !== CENTRED) {
        await setProjectValue(project.folder.uri, KEY, CENTRED, 'markdown');
      } else if (!on && current === CENTRED) {
        await setProjectValue(project.folder.uri, KEY, undefined, 'markdown');
      }
      const padding = topPadding(
        on,
        projectValue(project.folder.uri, TOP, 'markdown'),
        projectValue(project.folder.uri, BOTTOM, 'markdown'),
      );
      if (padding !== 'keep') {
        await setProjectValue(project.folder.uri, TOP, padding, 'markdown');
      }
    }
    await this.updateContext();
  }

  private projects(): Project[] {
    return this.services.manager.list();
  }

  /** Puts each project that opens in the state its default says. */
  private projectsChanged(): void {
    const open = new Set(this.projects().map((project) => project.key));
    for (const key of this.seen) {
      if (!open.has(key)) {
        this.seen.delete(key);
      }
    }
    const opened = this.projects().filter(
      (project) => !this.seen.has(project.key),
    );
    for (const project of opened) {
      this.seen.add(project.key);
      const fallback = typewriterDefault(project);
      const on =
        fallback === 'on' || (fallback === 'withZen' && this.zen.active);
      this.set(on, [project]).catch((error: unknown) =>
        this.services.log.error(
          `Could not set typewriter scrolling: ${String(error)}`,
        ),
      );
    }
    void this.updateContext();
  }

  private async updateContext(): Promise<void> {
    await vscode.commands.executeCommand(
      'setContext',
      'scribbler.typewriter',
      this.on(),
    );
  }
}

function typewriterDefault(project: Project): TypewriterDefault {
  const value = vscode.workspace
    .getConfiguration('scribbler.typewriter', project.folder.uri)
    .get<string>('default');
  return value === 'on' || value === 'withZen' ? value : 'off';
}
