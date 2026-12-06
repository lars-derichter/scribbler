import * as vscode from 'vscode';
import {
  createManifest,
  parseManifest,
  updateManifestDocument,
} from '../../core/manifest';
import { newId } from '../../core/ids';
import { defaultSection, newScribbleText } from '../../core/project';
import { uniqueFileName } from '../../core/slug';
import { collectIds, insertNodes } from '../../core/tree';
import { openFile } from '../editors';
import { exists, listFiles, writeNewFile, writeTextAtomic } from '../fsUtil';
import { showInfo, UserError } from '../notify';
import { MANIFEST_FILE } from '../project/project';
import { registerCommand, type Services } from '../services';

export function registerProjectCommands(services: Services): void {
  registerCommand(services, 'scribbles.createProject', (arg) =>
    createProject(services, arg instanceof vscode.Uri ? arg : undefined),
  );
}

/**
 * Turns a workspace folder into a Scribbles project: writes the manifest,
 * creates the section folders and a first scribble, and opens it.
 */
async function createProject(
  services: Services,
  target: vscode.Uri | undefined,
): Promise<vscode.Uri | undefined> {
  const folders = vscode.workspace.workspaceFolders ?? [];
  if (folders.length === 0) {
    throw new UserError('Open a folder to create a Scribbles project in.', [
      {
        title: 'Open Folder',
        run: () => vscode.commands.executeCommand('vscode.openFolder'),
      },
    ]);
  }
  const free = folders.filter(
    (folder) => !services.manager.get(folder.uri.toString()),
  );
  let folder: vscode.WorkspaceFolder | undefined;
  if (target) {
    folder = vscode.workspace.getWorkspaceFolder(target);
  } else if (free.length === 1) {
    folder = free[0];
  } else if (free.length > 1) {
    folder = await services.prompter.pickFolder(
      free,
      'Pick the folder for the new Scribbles project',
    );
    if (!folder) {
      return undefined;
    }
  }
  if (!folder) {
    showInfo('Every workspace folder already has a Scribbles project.');
    return undefined;
  }
  const manifestUri = vscode.Uri.joinPath(folder.uri, MANIFEST_FILE);
  if (await exists(manifestUri)) {
    throw new UserError(
      `${folder.name} already has a Scribbles project (${MANIFEST_FILE}).`,
    );
  }

  const title = await services.prompter.input({
    title: 'Create Scribbles Project',
    prompt: 'Title of the project',
    placeHolder: 'My Novel',
    value: folder.name,
    validateInput: (value) =>
      value.trim() === '' ? 'Enter a title for the project.' : undefined,
  });
  if (title === undefined) {
    return undefined;
  }

  const parsed = parseManifest(createManifest({ title }));
  if (!parsed.ok) {
    throw new Error('The new manifest is not valid');
  }
  const { manifest, document } = parsed;
  for (const section of manifest.sections) {
    await vscode.workspace.fs.createDirectory(
      vscode.Uri.joinPath(folder.uri, ...section.folder.split('/')),
    );
  }

  // A first, empty scribble, so the writer can start right away.
  const draft = defaultSection(manifest.sections);
  if (!draft) {
    throw new Error('The new manifest has no section for scribbles');
  }
  const draftUri = vscode.Uri.joinPath(folder.uri, ...draft.folder.split('/'));
  const fileName = uniqueFileName(
    'untitled',
    new Set(await listFiles(draftUri)),
  );
  const fileUri = vscode.Uri.joinPath(draftUri, fileName);
  const { text, cursorLine } = newScribbleText(manifest.titleMode, 'Untitled');
  const inserted = insertNodes(
    manifest.sections,
    [{ id: newId(collectIds(manifest.sections)), file: fileName }],
    { sectionId: draft.id, parentId: null, index: Infinity },
  );
  if (!inserted.ok) {
    throw new Error(inserted.error);
  }
  await writeNewFile(fileUri, text, folder.uri);
  await writeTextAtomic(
    manifestUri,
    updateManifestDocument(document, {
      ...manifest,
      sections: inserted.sections,
    }),
    folder.uri,
  );

  await services.manager.addFolder(folder);
  await openFile(fileUri, { cursorLine });
  return manifestUri;
}
