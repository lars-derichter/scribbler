import * as vscode from 'vscode';
import type { Project } from '../project/project';
import { registerCommand, type Services } from '../services';
import {
  projectValue,
  setProjectValue,
  windowSettingsApply,
} from '../settings/folderSettings';

/**
 * What Zen hides on top of VS Code's own Zen settings, in each project's
 * settings while Scribbler has Zen on. In Zen's centred layout the
 * scrollbar would stand beside the page instead of at the window's edge.
 */
const ZEN_EXTRAS: readonly {
  key: string;
  value: string;
  language?: string;
  window: boolean;
}[] = [
  {
    key: 'editor.scrollbar.vertical',
    value: 'hidden',
    language: 'markdown',
    window: false,
  },
  {
    key: 'workbench.editor.editorActionsLocation',
    value: 'hidden',
    window: true,
  },
];

/**
 * Zen mode through Scribbler. VS Code has a toggle and an exit command but
 * no command that enters Zen, and an extension can't read whether Zen is
 * on (keybindings can: `inZenMode`). Exit does nothing outside Zen, so exit
 * then toggle always ends in Zen, even in a window VS Code reopened in Zen
 * (`zenMode.restore`).
 */
export class Zen {
  /** Whether Zen is on, as far as Scribbler knows. */
  private on = false;
  /** Whether a project already asked for Zen this session. */
  private opened = false;
  private readonly seen = new Set<string>();
  private readonly listeners: ((on: boolean) => Promise<void>)[] = [];

  constructor(private readonly services: Services) {
    registerCommand(services, 'scribbler.toggleZenMode', (args) =>
      this.toggle(args),
    );
    services.context.subscriptions.push(
      services.manager.onDidChange(() => this.projectsChanged()),
    );
    this.projectsChanged();
  }

  /** Whether Zen is on, as far as Scribbler knows. */
  get active(): boolean {
    return this.on;
  }

  /** Calls `listener` after Scribbler enters or leaves Zen. */
  onDidChange(listener: (on: boolean) => Promise<void>): void {
    this.listeners.push(listener);
  }

  /**
   * Enters or leaves Zen: `{ zen: true }` or `{ zen: false }` from the
   * keybindings, which know the state; without arguments (the palette),
   * the opposite of what Scribbler last did.
   */
  private async toggle(args: unknown): Promise<void> {
    const wanted =
      typeof args === 'object' &&
      args !== null &&
      typeof (args as { zen?: unknown }).zen === 'boolean'
        ? (args as { zen: boolean }).zen
        : !this.on;
    await this.set(wanted);
  }

  async set(on: boolean): Promise<void> {
    await vscode.commands.executeCommand('workbench.action.exitZenMode');
    if (on) {
      await vscode.commands.executeCommand('workbench.action.toggleZenMode');
    }
    this.on = on;
    await this.extras(on);
    for (const listener of this.listeners) {
      await listener(on);
    }
  }

  /**
   * Hides the extras in every project, or shows them again: removes only
   * Scribbler's own value, so a value of the writer's own stays.
   */
  private async extras(on: boolean): Promise<void> {
    for (const project of this.services.manager.list()) {
      const folder = project.folder.uri;
      for (const extra of ZEN_EXTRAS) {
        if (extra.window && !windowSettingsApply()) {
          continue;
        }
        const current = projectValue(folder, extra.key, extra.language);
        if (on && current !== extra.value) {
          await setProjectValue(folder, extra.key, extra.value, extra.language);
        } else if (!on && current === extra.value) {
          await setProjectValue(folder, extra.key, undefined, extra.language);
        }
      }
    }
  }

  /** Enters Zen once a session, when a project that opens asks for it. */
  private projectsChanged(): void {
    for (const project of this.services.manager.list()) {
      if (this.seen.has(project.key)) {
        continue;
      }
      this.seen.add(project.key);
      if (!this.opened && zenOnOpen(project)) {
        this.opened = true;
        this.set(true).catch((error: unknown) =>
          this.services.log.error(`Could not enter Zen mode: ${String(error)}`),
        );
      }
    }
  }
}

/** The project's `scribbler.zen.onOpen` setting. */
function zenOnOpen(project: Project): boolean {
  return (
    vscode.workspace
      .getConfiguration('scribbler.zen', project.folder.uri)
      .get<boolean>('onOpen') === true
  );
}
