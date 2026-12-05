import * as vscode from 'vscode';
import { guard } from './notify';
import type { ProjectManager } from './project/projectManager';
import type { Prompter } from './prompts';

/** What command handlers need; built once in `activate`. */
export interface Services {
  readonly context: vscode.ExtensionContext;
  readonly manager: ProjectManager;
  readonly prompter: Prompter;
  readonly testMode: boolean;
}

/** Registers a command whose errors are shown instead of lost. */
export function registerCommand(
  services: Services,
  id: string,
  handler: (...args: unknown[]) => unknown,
): void {
  services.context.subscriptions.push(
    vscode.commands.registerCommand(id, (...args: unknown[]) =>
      guard(services.testMode, () => handler(...args)),
    ),
  );
}
