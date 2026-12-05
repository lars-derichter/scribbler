import * as vscode from 'vscode';
import { openFile } from '../editors';
import { UserError } from '../notify';
import type { ScribbleElement } from '../outline/outlineProvider';
import { registerCommand, type Services } from '../services';

/** Two clicks on the same item within this time count as a double click. */
const DOUBLE_CLICK_MS = 500;

export function registerOpenCommands(services: Services): void {
  const { manager, outline, context } = services;
  let lastClick: { key: string; time: number } | undefined;

  // Run by a click on a scribble. A single click opens a preview editor (if
  // previews are on), a double click keeps the editor open, like the
  // Explorer.
  registerCommand(services, 'scribbles.openScribble', async (arg) => {
    const [element] = outline.scribbleTargets(arg);
    if (!element) {
      return;
    }
    const now = Date.now();
    const double =
      lastClick?.key === element.key && now - lastClick.time < DOUBLE_CLICK_MS;
    lastClick = double ? undefined : { key: element.key, time: now };
    await openScribble(services, element, double ? { preview: false } : {});
  });

  registerCommand(services, 'scribbles.revealInOutline', async (arg) => {
    const uri =
      arg instanceof vscode.Uri
        ? arg
        : vscode.window.activeTextEditor?.document.uri;
    const project = uri && manager.projectFor(uri);
    const scribble = uri && project?.findByUri(uri);
    if (!project || !scribble) {
      throw new UserError(
        'This file is not a scribble in a Scribbles project.',
      );
    }
    await outline.select(project, scribble.id, { reveal: true });
  });

  // Follow the active editor without stealing focus, while the view is
  // visible.
  const updateContextKey = () => {
    const uri = vscode.window.activeTextEditor?.document.uri;
    const isScribble = !!uri && !!manager.projectFor(uri)?.findByUri(uri);
    void vscode.commands.executeCommand(
      'setContext',
      'scribbles.activeEditorIsScribble',
      isScribble,
    );
  };
  updateContextKey();
  context.subscriptions.push(
    manager.onDidChange(() => {
      updateContextKey();
      // A renamed or newly loaded file can become a scribble only now.
      void followEditor(services, vscode.window.activeTextEditor);
    }),
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      updateContextKey();
      void followEditor(services, editor);
    }),
    outline.treeView.onDidChangeVisibility(({ visible }) => {
      if (visible) {
        void followEditor(services, vscode.window.activeTextEditor);
      }
    }),
  );
}

/** Counts follow requests, so a slow retry yields to a newer one. */
let followGeneration = 0;

async function followEditor(
  services: Services,
  editor: vscode.TextEditor | undefined,
): Promise<void> {
  const generation = ++followGeneration;
  const { manager, outline } = services;
  const enabled = vscode.workspace
    .getConfiguration('scribbles.outline')
    .get<boolean>('followActiveEditor', true);
  if (!enabled || !editor || !outline.treeView.visible) {
    return;
  }
  const uri = editor.document.uri;
  const project = manager.projectFor(uri);
  const scribble = project?.findByUri(uri);
  if (!project || !scribble) {
    return;
  }
  const element = outline.provider.scribbleElement(project, scribble.id);
  if (outline.treeView.selection.includes(element)) {
    return;
  }
  try {
    await outline.select(project, scribble.id, {
      isCurrent: () => generation === followGeneration,
    });
  } catch {
    // Still not in the tree after the retries; the next change tries again.
  }
}

export async function openScribble(
  services: Services,
  element: ScribbleElement,
  options: { preview?: boolean } = {},
): Promise<void> {
  const project = services.outline.provider.project(element);
  const scribble = project?.scribbles.get(element.nodeId);
  if (!project || !scribble) {
    return;
  }
  if (!scribble.exists) {
    throw new UserError(
      `The file ${scribble.fileName} of this scribble is missing. It may have been renamed, moved or deleted outside Scribbles.`,
      [
        {
          title: 'Locate File…',
          run: () =>
            vscode.commands.executeCommand('scribbles.locateFile', element),
        },
        {
          title: 'Remove from Outline',
          run: () =>
            vscode.commands.executeCommand(
              'scribbles.removeFromOutline',
              element,
            ),
        },
      ],
    );
  }
  await openFile(scribble.uri, options);
}
