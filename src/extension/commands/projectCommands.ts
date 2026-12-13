import * as vscode from 'vscode';
import type { Document } from 'yaml';
import {
  createManifest,
  type Manifest,
  parseManifest,
  updateManifestDocument,
} from '../../core/manifest';
import { newId } from '../../core/ids';
import { defaultSection, newScribbleText } from '../../core/project';
import { uniqueFileName } from '../../core/slug';
import { collectIds, insertNodes } from '../../core/tree';
import { openFile } from '../editors';
import { exists, listFiles, writeNewFile, writeTextAtomic } from '../fsUtil';
import { showInfo, showWarning, UserError } from '../notify';
import { MANIFEST_FILE } from '../project/project';
import { writeWrapWidth } from '../project/wrapWidth';
import { registerCommand, type Services } from '../services';

export function registerProjectCommands(services: Services): void {
  registerCommand(services, 'scribbler.createProject', (arg) =>
    createProject(services, arg instanceof vscode.Uri ? arg : undefined),
  );
}

/**
 * Turns a workspace folder into a Scribbler project: writes the manifest,
 * creates the section folders and a first scribble, and opens it.
 */
async function createProject(
  services: Services,
  target: vscode.Uri | undefined,
): Promise<vscode.Uri | undefined> {
  const folder = await folderForNewProject(services, target);
  if (!folder) {
    return undefined;
  }
  const title = await askProjectTitle(services, folder);
  if (title === undefined) {
    return undefined;
  }
  const { manifestUri, first } = await writeProject(services, folder, title, {
    firstScribble: true,
  });
  await offerWritingSetup(services, folder);
  if (first) {
    await openFile(first.uri, { cursorLine: first.cursorLine });
  }
  return manifestUri;
}

const SET_UP = 'Set Up…';

/**
 * Offers the writing setup for the project just created in `folder`. The
 * project is there either way, so a setup that fails is a warning.
 */
async function offerWritingSetup(
  services: Services,
  folder: vscode.WorkspaceFolder,
): Promise<void> {
  const project = services.manager.get(folder.uri.toString());
  if (!project) {
    return;
  }
  const answer = await services.prompter.choose({
    message: 'Set up VS Code for writing in this project?',
    detail:
      "Scribbler asks for a typeface, a quieter editor and window, a theme, the spelling language and the extensions to recommend, and writes them to this project's own settings. Other folders keep working as before. Set Up Writing Environment changes it later; Remove Writing Setup takes it out.",
    actions: [SET_UP, 'Skip'],
  });
  if (answer !== SET_UP) {
    return;
  }
  // Through the command, so the walkthrough step for it ticks too.
  try {
    await vscode.commands.executeCommand(
      'scribbler.setUpWritingEnvironment',
      project.folder.uri,
    );
  } catch (error) {
    showWarning(
      `Scribbler couldn't finish the writing setup: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * The workspace folder a new project goes in: `target`'s, the only one
 * without a project, or the one the user picks. Undefined when cancelled
 * or when every folder has a project (which it says). Refuses a folder
 * that has a manifest already.
 */
export async function folderForNewProject(
  services: Services,
  target?: vscode.Uri,
): Promise<vscode.WorkspaceFolder | undefined> {
  const folders = vscode.workspace.workspaceFolders ?? [];
  if (folders.length === 0) {
    throw new UserError('Open a folder to create a Scribbler project in.', [
      {
        title: 'Open Folder',
        run: () => vscode.commands.executeCommand('vscode.openFolder'),
      },
    ]);
  }
  const free = freeFolders(services);
  let folder: vscode.WorkspaceFolder | undefined;
  if (target) {
    folder = vscode.workspace.getWorkspaceFolder(target);
  } else if (free.length === 1) {
    folder = free[0];
  } else if (free.length > 1) {
    folder = await services.prompter.pickFolder(
      free,
      'Pick the folder for the new Scribbler project',
    );
    if (!folder) {
      return undefined;
    }
  }
  if (!folder) {
    showInfo('Every workspace folder already has a Scribbler project.');
    return undefined;
  }
  if (await exists(vscode.Uri.joinPath(folder.uri, MANIFEST_FILE))) {
    throw new UserError(
      `${folder.name} already has a Scribbler project (${MANIFEST_FILE}).`,
    );
  }
  return folder;
}

/** Workspace folders without a project. */
export function freeFolders(services: Services): vscode.WorkspaceFolder[] {
  return (vscode.workspace.workspaceFolders ?? []).filter(
    (folder) => !services.manager.get(folder.uri.toString()),
  );
}

/** Asks for a new project's title; undefined when cancelled. */
export function askProjectTitle(
  services: Services,
  folder: vscode.WorkspaceFolder,
): Promise<string | undefined> {
  return services.prompter.input({
    title: 'Create Scribbler Project',
    prompt: 'Title of the project',
    placeHolder: 'My Novel',
    value: folder.name,
    validateInput: (value) =>
      value.trim() === '' ? 'Enter a title for the project.' : undefined,
  });
}

/** The manifest a new project titled `title` gets. */
export function newProjectManifest(title: string): {
  manifest: Manifest;
  document: Document;
} {
  const parsed = parseManifest(createManifest({ title }));
  if (!parsed.ok) {
    throw new Error('The new manifest is not valid');
  }
  return { manifest: parsed.manifest, document: parsed.document };
}

/**
 * Writes a new project into `folder`: the section folders, with
 * `firstScribble` an empty first scribble in Draft, and the manifest; then
 * loads it, and writes the wrap width to `.editorconfig` (and a
 * `.prettierrc` when Prettier has no config).
 */
export async function writeProject(
  services: Services,
  folder: vscode.WorkspaceFolder,
  title: string,
  { firstScribble }: { firstScribble: boolean },
): Promise<{
  manifestUri: vscode.Uri;
  first?: { uri: vscode.Uri; cursorLine: number };
}> {
  const manifestUri = vscode.Uri.joinPath(folder.uri, MANIFEST_FILE);
  const { manifest, document } = newProjectManifest(title);
  for (const section of manifest.sections) {
    await vscode.workspace.fs.createDirectory(
      vscode.Uri.joinPath(folder.uri, ...section.folder.split('/')),
    );
  }
  let sections = manifest.sections;
  let first: { uri: vscode.Uri; cursorLine: number } | undefined;
  if (firstScribble) {
    // A first, empty scribble, so the writer can start right away.
    const draft = defaultSection(manifest.sections);
    if (!draft) {
      throw new Error('The new manifest has no section for scribbles');
    }
    const draftUri = vscode.Uri.joinPath(
      folder.uri,
      ...draft.folder.split('/'),
    );
    const fileName = uniqueFileName(
      'untitled',
      new Set(await listFiles(draftUri)),
    );
    const fileUri = vscode.Uri.joinPath(draftUri, fileName);
    const { text, cursorLine } = newScribbleText(
      manifest.titleMode,
      'Untitled',
    );
    const inserted = insertNodes(
      manifest.sections,
      [{ id: newId(collectIds(manifest.sections)), file: fileName }],
      { sectionId: draft.id, parentId: null, index: Infinity },
    );
    if (!inserted.ok) {
      throw new Error(inserted.error);
    }
    await writeNewFile(fileUri, text, folder.uri);
    sections = inserted.sections;
    first = { uri: fileUri, cursorLine };
  }
  await writeTextAtomic(
    manifestUri,
    updateManifestDocument(document, { ...manifest, sections }),
    folder.uri,
  );
  await services.manager.addFolder(folder);
  if (manifest.wrap !== undefined) {
    // The project is there either way; a width that can't be written is
    // worth a warning, not a failed Create Project.
    await writeWrapWidth(folder.uri, manifest.wrap).catch((error: unknown) =>
      showWarning(
        `Scribbler couldn't write the wrap width to .editorconfig: ${error instanceof Error ? error.message : String(error)}`,
      ),
    );
  }
  return first ? { manifestUri, first } : { manifestUri };
}
