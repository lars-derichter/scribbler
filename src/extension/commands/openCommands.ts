import * as vscode from 'vscode';
import { ClickTracker } from '../../core/clicks';
import { openFile } from '../editors';
import { UserError } from '../notify';
import type { ScribbleElement } from '../outline/outlineProvider';
import { registerCommand, type Services } from '../services';

export function registerOpenCommands(
  services: Services,
  clicks = new ClickTracker(),
): void {
  const { manager, outline, context } = services;

  // Run by a click on a scribble. A single click opens a preview editor (if
  // previews are on), a double click keeps the editor open, like the
  // Explorer.
  registerCommand(services, 'scribbles.openScribble', async (arg) => {
    const [element] = outline.scribbleTargets(arg);
    if (!element) {
      return;
    }
    const double = clicks.click(element.key);
    await openScribble(services, element, double ? { preview: false } : {});
    if (!double) {
      clicks.done(element.key);
    }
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
  // visible. Only a change of editor (or showing the view) moves the
  // selection; edits and reloads never do, so typing does not make the
  // outline jump.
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
      // An editor that opened before its file was loaded (a rename, a new
      // scribble) becomes a scribble only now: finish that one follow.
      const editor = vscode.window.activeTextEditor;
      if (
        pendingFollow &&
        editor?.document.uri.toString() === pendingFollow.toString()
      ) {
        void followEditor(services, editor);
      }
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
/** An active editor that was not a scribble yet when it was followed. */
let pendingFollow: vscode.Uri | undefined;

async function followEditor(
  services: Services,
  editor: vscode.TextEditor | undefined,
): Promise<void> {
  const generation = ++followGeneration;
  pendingFollow = undefined;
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
    pendingFollow = uri;
    return;
  }
  const element = outline.provider.scribbleElement(project, scribble.id);
  if (outline.selection.includes(element)) {
    return;
  }
  const isCurrent = () => generation === followGeneration;
  let held: boolean;
  try {
    held = await outline.select(project, scribble.id, { isCurrent });
  } catch {
    held = false;
  }
  if (!held && isCurrent()) {
    // Not in the tree, or the selection kept being dropped, after the
    // retries: the next model change tries again.
    pendingFollow = uri;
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
