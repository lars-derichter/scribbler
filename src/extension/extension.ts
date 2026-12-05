import * as vscode from 'vscode';
import { registerProjectCommands } from './commands/projectCommands';
import { ProjectManager } from './project/projectManager';
import { QueuedPrompter, windowPrompter } from './prompts';
import type { Services } from './services';
import { createTestApi, type TestApi } from './testApi';

export async function activate(
  context: vscode.ExtensionContext,
): Promise<TestApi | undefined> {
  const { version } = context.extension.packageJSON as { version: string };
  const testMode = context.extensionMode === vscode.ExtensionMode.Test;
  const prompter = testMode ? new QueuedPrompter() : windowPrompter;
  const manager = new ProjectManager();
  context.subscriptions.push(manager);
  const services: Services = { context, manager, prompter, testMode };

  context.subscriptions.push(
    vscode.commands.registerCommand('scribbles.hello', () => {
      // Not awaited: the message promise only settles when the user dismisses
      // it, and the command should return right away.
      void vscode.window.showInformationMessage(`Scribbles ${version}`);
      return version;
    }),
    // The outline view arrives in the next step; until then it stays empty
    // and shows its welcome content.
    vscode.window.registerTreeDataProvider('scribbles.outline', {
      getChildren: () => [],
      getTreeItem: (element: vscode.TreeItem) => element,
    }),
  );
  registerProjectCommands(services);

  await manager.start();
  await vscode.commands.executeCommand('setContext', 'scribbles.ready', true);

  return prompter instanceof QueuedPrompter
    ? createTestApi(manager, prompter)
    : undefined;
}

export function deactivate(): void {
  // Disposables live in context.subscriptions.
}
