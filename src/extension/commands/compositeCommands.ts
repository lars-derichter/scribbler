import * as vscode from 'vscode';
import { defaultSection } from '../../core/project';
import {
  compositeMembers,
  isMarkerLike,
  segmentAt,
} from '../../core/composite';
import {
  bodyStartLine,
  CompositeFileSystem,
  titleOf,
} from '../composite/compositeFileSystem';
import {
  CompositeDecorations,
  OPEN_AT_COMMAND,
} from '../composite/compositeDecorations';
import { CompositeGuard } from '../composite/compositeGuard';
import {
  COMPOSITE_SAVED_SCHEME,
  COMPOSITE_SCHEME,
  compositeUri,
  isComposite,
  parseCompositeUri,
} from '../composite/compositeUri';
import { openFile } from '../editors';
import { showInfo, showWarning, UserError } from '../notify';
import type { OutlineElement } from '../outline/outlineProvider';
import { type Project, unsavedText } from '../project/project';
import { pickProject, registerCommand, type Services } from '../services';
import type { ScribbleActions } from './scribbleCommands';

/** What the Scrivenings feature is made of, for the test API. */
export interface Composites {
  files: CompositeFileSystem;
  decorations: CompositeDecorations;
  guard: CompositeGuard;
}

/** Registers the Scrivenings file system, views and commands. */
export function registerCompositeCommands(
  services: Services,
  actions: ScribbleActions,
): Composites {
  const files = new CompositeFileSystem(services.manager, actions);
  const decorations = new CompositeDecorations(services.manager);
  const guard = new CompositeGuard(services.manager, files);
  services.context.subscriptions.push(
    files,
    decorations,
    guard,
    vscode.workspace.registerFileSystemProvider(COMPOSITE_SCHEME, files, {
      isCaseSensitive: true,
    }),
    vscode.workspace.registerTextDocumentContentProvider(
      COMPOSITE_SAVED_SCHEME,
      {
        onDidChange: files.onDidChangeSaved,
        provideTextDocumentContent: (uri) => files.savedText(uri),
      },
    ),
  );
  registerCommand(services, 'scribbles.openScrivenings', (arg, args) =>
    openScrivenings(services, files, arg, args),
  );
  registerCommand(services, 'scribbles.revertScrivenings', (arg) =>
    files.revert(compositeArg(arg)),
  );
  registerCommand(services, 'scribbles.compareScrivenings', (arg) =>
    files.compare(compositeArg(arg)),
  );
  registerCommand(services, 'scribbles.openScribbleAtCursor', () =>
    openScribbleAtCursor(services, files),
  );
  registerCommand(
    services,
    OPEN_AT_COMMAND,
    (projectKey, id, line, character) =>
      openScribbleAt(services, projectKey, id, line, character),
  );
  return { files, decorations, guard };
}

/** Where the cursor of a Scrivenings view is: which scribble, which line. */
export interface SegmentUnderCursor {
  project: Project;
  id: string;
  /** The 0-based line in the scribble's body; -1 on its marker. */
  bodyLine: number;
}

/**
 * The scribble under the cursor of a Scrivenings editor: the nearest
 * marker above it of a scribble the view shows. Undefined above the first
 * marker or outside a Scrivenings view.
 */
export function segmentUnderCursor(
  services: Services,
  files: CompositeFileSystem,
  editor: vscode.TextEditor,
): SegmentUnderCursor | undefined {
  const { uri } = editor.document;
  const key = isComposite(uri) ? parseCompositeUri(uri) : undefined;
  const project = key && services.manager.get(key.projectKey);
  if (!project) {
    return undefined;
  }
  const expected = files.expectedOf(uri);
  const at = segmentAt(
    editor.document.getText(),
    editor.selection.active.line,
    expected?.ids,
    expected && new Map(expected.segments.map((s) => [s.id, s.text])),
  );
  return at && { project, id: at.id, bodyLine: at.bodyLine };
}

/**
 * Open Scribble at Cursor: the scribble under the cursor of a Scrivenings
 * view, in its own editor, at the same place in its text.
 */
async function openScribbleAtCursor(
  services: Services,
  files: CompositeFileSystem,
): Promise<vscode.TextEditor | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (!editor || !isComposite(editor.document.uri)) {
    throw new UserError(
      'Open a Scrivenings view and put the cursor in the scribble to open.',
    );
  }
  const at = segmentUnderCursor(services, files, editor);
  if (!at) {
    const { document, selection } = editor;
    const belowMarker = Array.from(
      { length: selection.active.line + 1 },
      (_, line) => document.lineAt(line).text,
    ).some((line) => isMarkerLike(line));
    throw new UserError(
      belowMarker
        ? 'A damaged marker near the cursor leaves unclear which scribble this is. Restore the marker (the Problems panel shows it), then open the scribble.'
        : 'The cursor is above the first marker. Put it in a scribble, then open it.',
    );
  }
  const scribble = at.project.scribbles.get(at.id);
  // On the marker: the start of the scribble.
  const onMarker = at.bodyLine < 0;
  const start = scribble?.exists ? await bodyStartLine(scribble.uri) : 0;
  return openScribbleAt(
    services,
    at.project.key,
    at.id,
    start + (onMarker ? 0 : at.bodyLine),
    onMarker ? 0 : editor.selection.active.character,
  );
}

/**
 * Opens a scribble by project and id, optionally at a 0-based line and
 * character of its file (the hover of a marker, Open Scribble at Cursor).
 */
async function openScribbleAt(
  services: Services,
  projectKey: unknown,
  id: unknown,
  line?: unknown,
  character?: unknown,
): Promise<vscode.TextEditor | undefined> {
  const project =
    typeof projectKey === 'string'
      ? services.manager.get(projectKey)
      : undefined;
  const scribble =
    typeof id === 'string' ? project?.scribbles.get(id) : undefined;
  if (!project || !scribble) {
    throw new UserError('That scribble is no longer in the outline.');
  }
  if (!scribble.exists) {
    throw new UserError(
      `The file ${scribble.fileName} of '${scribble.title}' is missing.`,
    );
  }
  const editor = await vscode.window.showTextDocument(scribble.uri, {
    preview: false,
  });
  if (typeof line === 'number') {
    const target = editor.document.validatePosition(
      new vscode.Position(line, typeof character === 'number' ? character : 0),
    );
    editor.selection = new vscode.Selection(target, target);
    editor.revealRange(
      new vscode.Range(target, target),
      vscode.TextEditorRevealType.InCenterIfOutsideViewport,
    );
  }
  return editor;
}

/** The Scrivenings uri a command acts on: its argument or the active editor. */
function compositeArg(arg: unknown): vscode.Uri {
  const uri =
    arg instanceof vscode.Uri
      ? arg
      : vscode.window.activeTextEditor?.document.uri;
  if (!uri || !isComposite(uri)) {
    throw new UserError('Open a Scrivenings view first.');
  }
  return uri;
}

/**
 * Open as Scrivenings: the selected sections and scribbles (with their
 * subtrees) as one text, in outline order, without the Trash. Returns the
 * view's uri.
 */
async function openScrivenings(
  services: Services,
  files: CompositeFileSystem,
  arg: unknown,
  args: unknown,
): Promise<vscode.Uri | undefined> {
  const { outline } = services;
  // Without an argument: the visible selection, else the active editor's
  // scribble (see `targets`), else the Draft section.
  let usable = outline
    .targets(arg, args)
    .filter(
      (
        element,
      ): element is Extract<OutlineElement, { kind: 'section' | 'scribble' }> =>
        element.kind === 'section' || element.kind === 'scribble',
    );
  if (usable.length === 0 && arg === undefined) {
    const project = await pickProject(services);
    const draft =
      project?.manifest && defaultSection(project.manifest.sections);
    if (project && draft) {
      usable = [outline.provider.sectionElement(project, draft.id)];
    }
  }
  const [first] = usable;
  const project = first && outline.provider.project(first);
  const manifest = project?.manifest;
  if (!project || !manifest) {
    throw new UserError(
      'Select the scribbles or the section to open as Scrivenings in the outline.',
    );
  }
  const roots = usable
    .filter((element) => element.projectKey === project.key)
    .map((element) =>
      element.kind === 'section' ? element.sectionId : element.nodeId,
    );
  const { ids } = compositeMembers(manifest.sections, roots);
  if (ids.length === 0) {
    const inTrash = roots.every((id) => {
      const section =
        project.section(id) ??
        project.section(project.locate(id)?.sectionId ?? '');
      return section?.kind === 'trash';
    });
    throw new UserError(
      inTrash
        ? 'Scrivenings leaves out the Trash. Restore the scribbles first, or select others.'
        : 'There are no scribbles to show here yet.',
    );
  }
  const [root] = roots;
  const label =
    roots.length === 1 && root !== undefined
      ? (project.section(root)?.title ?? titleOf(project, root))
      : `${ids.length} scribbles`;
  const uri = compositeUri(project, roots, label);
  const rendered = await files.render({ projectKey: project.key, roots });
  if (rendered.kind === 'gone') {
    throw new UserError(
      'The files of these scribbles are missing, so there is nothing to show.',
    );
  }
  if (rendered.kind === 'refused') {
    const scribble = project.scribbles.get(rendered.id);
    const file = scribble?.uri;
    throw new UserError(
      rendered.message,
      file
        ? [
            {
              title: `Open '${scribble.title}'`,
              run: async () =>
                openFile(file, {
                  cursorLine:
                    rendered.line >= 0
                      ? rendered.line + (await bodyStartLine(file))
                      : undefined,
                }),
            },
          ]
        : [],
    );
  }
  const document = await vscode.workspace.openTextDocument(uri);
  await vscode.window.showTextDocument(document, { preview: false });

  const names = (list: readonly string[]) =>
    joinNames(list.map((id) => `'${titleOf(project, id)}'`));
  if (rendered.missing.length > 0) {
    showWarning(
      `Scrivenings leaves out ${names(rendered.missing)}: the file is missing.`,
    );
  }
  const unsaved = rendered.snapshot.ids.filter((id) => {
    const scribble = project.scribbles.get(id);
    return scribble !== undefined && unsavedText(scribble.uri) !== undefined;
  });
  if (unsaved.length > 0) {
    showInfo(
      `Scrivenings shows the saved text of ${names(unsaved)}. ${unsaved.length === 1 ? 'It has' : 'They have'} unsaved changes in another editor.`,
    );
  }
  return parseCompositeUri(uri) ? uri : undefined;
}

function joinNames(names: readonly string[]): string {
  if (names.length <= 1) {
    return names.join('');
  }
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1] ?? ''}`;
}
