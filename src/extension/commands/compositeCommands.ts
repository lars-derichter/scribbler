import * as vscode from 'vscode';
import { compositeMembers } from '../../core/composite';
import {
  bodyStartLine,
  CompositeFileSystem,
  titleOf,
} from '../composite/compositeFileSystem';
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
import { unsavedText } from '../project/project';
import { registerCommand, type Services } from '../services';
import type { ScribbleActions } from './scribbleCommands';

/** Registers the Scrivenings file system and commands; returns the former. */
export function registerCompositeCommands(
  services: Services,
  actions: ScribbleActions,
): CompositeFileSystem {
  const files = new CompositeFileSystem(services.manager, actions);
  services.context.subscriptions.push(
    files,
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
  return files;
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
  const elements =
    arg === undefined
      ? [...outline.visibleSelection]
      : outline.targets(arg, args);
  const usable = elements.filter(
    (
      element,
    ): element is Extract<OutlineElement, { kind: 'section' | 'scribble' }> =>
      element.kind === 'section' || element.kind === 'scribble',
  );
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
