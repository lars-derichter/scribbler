import * as vscode from 'vscode';
import { OUTLINE_TOOLBAR } from '../outline/outlineView';
import { openManifest } from '../project/projectManager';
import { pickProject, registerCommand, type Services } from '../services';

export function registerOutlineCommands(services: Services): void {
  const { manager, outline } = services;

  registerCommand(services, 'scribbler.refreshOutline', async () => {
    await Promise.all(
      manager.list().map((project) => manager.reload(project, { all: true })),
    );
  });

  // The outline's toolbar: the same commands, as used from the outline.
  // They show their own errors.
  for (const name of [
    'newScribble',
    'addSection',
    'openManifest',
    'editExportPresets',
  ]) {
    services.context.subscriptions.push(
      vscode.commands.registerCommand(`scribbler.outline.${name}`, () =>
        vscode.commands.executeCommand(`scribbler.${name}`, OUTLINE_TOOLBAR),
      ),
    );
  }

  registerCommand(services, 'scribbler.openManifest', async (arg) => {
    const [element] = outline.targets(arg);
    const project = await pickProject(services, element);
    if (project) {
      await openManifest(project, project.errors[0]?.line);
    }
  });
}
