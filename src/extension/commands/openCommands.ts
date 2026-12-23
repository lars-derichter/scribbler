import * as vscode from 'vscode';
import { ClickTracker } from '../../core/clicks';
import { isComposite } from '../composite/compositeUri';
import { openFile } from '../editors';
import { UserError } from '../notify';
import type { ScribbleElement } from '../outline/outlineProvider';
import { OUTLINE_KEY } from '../outline/outlineView';
import type { Project } from '../project/project';
import type { ProjectManager } from '../project/projectManager';
import { registerCommand, type Services } from '../services';
import { sameFile } from '../openDocuments';

export function registerOpenCommands(
  services: Services,
  clicks = new ClickTracker(),
): void {
  const { manager, outline, context } = services;

  // Run by a click on a scribble, like the Explorer: a single click opens a
  // preview editor (if previews are on) and leaves the focus in the
  // outline, so its keys go on working; a double click keeps the editor
  // open and moves the focus to it. Enter in the outline (`OUTLINE_KEY`)
  // opens the selected scribble and moves the focus to it, to write.
  registerCommand(services, 'scribbler.openScribble', async (arg) => {
    const [element] = outline.scribbleTargets(arg);
    if (!element) {
      return;
    }
    if (arg === OUTLINE_KEY) {
      await openScribble(services, element);
      return;
    }
    const double = clicks.click(element.key);
    await openScribble(
      services,
      element,
      double ? { preview: false } : { preserveFocus: true },
    );
    if (!double) {
      clicks.done(element.key);
    }
  });

  registerCommand(services, 'scribbler.revealInOutline', async (arg) => {
    const uri =
      arg instanceof vscode.Uri
        ? arg
        : vscode.window.activeTextEditor?.document.uri;
    const project = uri && manager.projectFor(uri);
    const scribble = uri && project?.findByUri(uri);
    if (!project || !scribble) {
      throw new UserError(
        'This file is not a scribble in a Scribbler project.',
      );
    }
    await outline.select(project, scribble.id, { reveal: true });
  });

  // Follow the active editor without stealing focus, while the view is
  // visible. Only a change of editor (or showing the view) moves the
  // selection; edits and reloads never do, so typing does not make the
  // outline jump.
  const updateContextKey = () => {
    const { isScribble, inTrash } = activeEditorFlags(manager);
    void vscode.commands.executeCommand(
      'setContext',
      'scribbler.activeEditorIsScribble',
      isScribble,
    );
    // For palette commands that work on trashed scribbles only (Restore,
    // Delete Permanently) or never on them (Move to Trash, New Child).
    void vscode.commands.executeCommand(
      'setContext',
      'scribbler.activeEditorInTrash',
      inTrash,
    );
  };
  // Every scribble file, for `resource in scribbler.scribbleFiles`: menus
  // of an editor tab that may not be the active editor.
  let publishedFiles = '';
  const updateScribbleFiles = () => {
    const files = manager
      .list()
      .flatMap((project) =>
        [...project.scribbles.values()].map((scribble) =>
          scribble.uri.toString(),
        ),
      );
    const signature = files.join('\n');
    if (signature === publishedFiles) {
      return;
    }
    publishedFiles = signature;
    void vscode.commands.executeCommand(
      'setContext',
      'scribbler.scribbleFiles',
      files,
    );
  };
  updateScribbleFiles();
  updateContextKey();
  context.subscriptions.push(
    manager.onDidChange(() => {
      updateContextKey();
      updateScribbleFiles();
      // An editor that opened before its file was loaded (a rename, a new
      // scribble) becomes a scribble only now: finish that one follow.
      const editor = vscode.window.activeTextEditor;
      if (
        pendingFollow &&
        editor &&
        sameFile(editor.document.uri, pendingFollow)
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

/**
 * What the active editor holds, for the `scribbler.activeEditorIsScribble`
 * and `scribbler.activeEditorInTrash` context keys.
 */
export function activeEditorFlags(manager: ProjectManager): {
  isScribble: boolean;
  inTrash: boolean;
} {
  const uri = vscode.window.activeTextEditor?.document.uri;
  const project = uri && manager.projectFor(uri);
  const scribble = uri && project?.findByUri(uri);
  const sectionId = scribble && project?.locate(scribble.id)?.sectionId;
  const inTrash =
    sectionId !== undefined &&
    project?.manifest?.sections.find((section) => section.id === sectionId)
      ?.kind === 'trash';
  return { isScribble: !!scribble, inTrash };
}

/** Counts follow requests, so a slow retry yields to a newer one. */
let followGeneration = 0;
/** An active editor that was not a scribble yet when it was followed. */
let pendingFollow: vscode.Uri | undefined;

/** The scribble under the cursor of a Scroll. */
type SegmentOf = (
  editor: vscode.TextEditor,
) => { project: Project; id: string } | undefined;
/** Set once the Scroll is registered. */
let segmentOf: SegmentOf | undefined;

/** How long the cursor rests in the Scroll before the outline follows. */
const SEGMENT_FOLLOW_DELAY_MS = 200;

/**
 * In a Scroll the outline follows the scribble under the cursor.
 * Only moving the cursor into another scribble moves the selection: a
 * cursor moved by an edit (typing, a quick fix, a reload) never does.
 */
export function registerScrollFollow(
  services: Services,
  segment: SegmentOf,
): void {
  segmentOf = segment;
  /** Per view: the scribble the cursor was in, at which text version. */
  const last = new WeakMap<
    vscode.TextDocument,
    { id: string | undefined; version: number }
  >();
  let timer: ReturnType<typeof setTimeout> | undefined;
  services.context.subscriptions.push(
    new vscode.Disposable(() => clearTimeout(timer)),
    vscode.window.onDidChangeTextEditorSelection(({ textEditor }) => {
      if (
        !isComposite(textEditor.document.uri) ||
        textEditor !== vscode.window.activeTextEditor
      ) {
        return;
      }
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (textEditor !== vscode.window.activeTextEditor) {
          return;
        }
        const { document } = textEditor;
        const id = segment(textEditor)?.id;
        const before = last.get(document);
        last.set(document, { id, version: document.version });
        if (before?.version === document.version && before.id !== id) {
          void followEditor(services, textEditor);
        }
      }, SEGMENT_FOLLOW_DELAY_MS);
    }),
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (editor && isComposite(editor.document.uri)) {
        last.set(editor.document, {
          id: segment(editor)?.id,
          version: editor.document.version,
        });
      }
    }),
  );
  // The Scroll may already be the active editor.
  void followEditor(services, vscode.window.activeTextEditor);
}

async function followEditor(
  services: Services,
  editor: vscode.TextEditor | undefined,
): Promise<void> {
  const generation = ++followGeneration;
  pendingFollow = undefined;
  const { manager, outline } = services;
  const enabled = vscode.workspace
    .getConfiguration('scribbler.outline')
    .get<boolean>('followActiveEditor', true);
  if (!enabled || !editor || !outline.treeView.visible) {
    return;
  }
  const uri = editor.document.uri;
  let project: Project | undefined;
  let id: string | undefined;
  if (isComposite(uri)) {
    // Not a file of the project: the scribble under the cursor.
    const segment = segmentOf?.(editor);
    project = segment?.project;
    id = segment?.id;
    if (!project || id === undefined) {
      return;
    }
  } else {
    project = manager.projectFor(uri);
    id = project?.findByUri(uri)?.id;
    if (!project || id === undefined) {
      pendingFollow = uri;
      return;
    }
  }
  const element = outline.provider.scribbleElement(project, id);
  if (outline.selection.includes(element)) {
    return;
  }
  const isCurrent = () => generation === followGeneration;
  let held: boolean;
  try {
    held = await outline.select(project, id, { isCurrent });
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
  options: { preview?: boolean; preserveFocus?: boolean } = {},
): Promise<void> {
  const project = services.outline.provider.project(element);
  const scribble = project?.scribbles.get(element.nodeId);
  if (!project || !scribble) {
    return;
  }
  if (!scribble.exists) {
    throw new UserError(
      `The file ${scribble.fileName} of this scribble is missing. It may have been renamed, moved or deleted outside Scribbler.`,
      [
        {
          title: 'Locate File…',
          run: () =>
            vscode.commands.executeCommand('scribbler.locateFile', element),
        },
        {
          title: 'Remove from Project',
          run: () =>
            vscode.commands.executeCommand(
              'scribbler.removeFromOutline',
              element,
            ),
        },
      ],
    );
  }
  await openFile(scribble.uri, options);
}
