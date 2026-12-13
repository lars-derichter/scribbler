import * as vscode from 'vscode';
import type { Project } from '../project/project';
import type { Services } from '../services';

/** `workspaceState` key: the projects whose first open showed the view. */
const SHOWN = 'scribbler.outline.shownOnFirstOpen';

/**
 * Shows the Scribbler view the first time a project opens in this window's
 * folder or workspace. After that VS Code reopens whatever side bar view
 * the writer left open, so it is shown once and never forced. A project
 * that starts in Zen mode is left alone: showing the view would bring
 * back the side bar Zen hides.
 */
export function showOutlineOnFirstOpen(services: Services): void {
  const { workspaceState } = services.context;
  const check = async () => {
    const shown = workspaceState.get<string[]>(SHOWN) ?? [];
    const first = services.manager
      .list()
      .filter((project) => !shown.includes(project.key));
    if (first.length === 0 || first.every(startsInZen)) {
      return;
    }
    await workspaceState.update(SHOWN, [
      ...shown,
      ...first.filter((project) => !startsInZen(project)).map((p) => p.key),
    ]);
    const editor = vscode.window.activeTextEditor;
    await vscode.commands.executeCommand('workbench.view.extension.scribbler');
    if (editor) {
      // Showing the view focuses it; typing should go on in the editor.
      await vscode.commands.executeCommand(
        'workbench.action.focusActiveEditorGroup',
      );
    }
  };
  // One check at a time, so two quick changes can't show it twice.
  let queue = Promise.resolve();
  const run = () => {
    queue = queue
      .then(check)
      .catch((error: unknown) =>
        services.log.error(
          `Could not show the Scribbler view: ${String(error)}`,
        ),
      );
  };
  services.context.subscriptions.push(services.manager.onDidChange(run));
  run();
}

function startsInZen(project: Project): boolean {
  return (
    vscode.workspace
      .getConfiguration('scribbler.zen', project.folder.uri)
      .get<boolean>('onOpen') === true
  );
}
