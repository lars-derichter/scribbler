import * as vscode from 'vscode';
import { cleanName } from '../../core/git/parse';
import { withGitErrors } from '../git/gitErrors';
import { showStatus } from '../notify';
import type { Project } from '../project/project';
import { registerCommand, type Services } from '../services';
import { gitProject, readyGit } from './gitCommands';
import { saveFirst } from './structure';

export function registerSavePointCommands(services: Services): void {
  registerCommand(services, 'scribbles.createSavePoint', (arg) =>
    createSavePoint(services, arg),
  );
}

/** The project's files with unsaved changes in an editor. */
export function unsavedInProject(project: Project): vscode.Uri[] {
  const folder = `${project.folder.uri.toString()}/`;
  return vscode.workspace.textDocuments
    .filter(
      (document) =>
        document.isDirty && document.uri.toString().startsWith(folder),
    )
    .map((document) => document.uri);
}

/**
 * Create Save Point…: asks for a name and an optional description, saves
 * the project's editors and makes the save point. The autosaves since the
 * last save point that are not on a remote become part of it.
 */
async function createSavePoint(
  services: Services,
  arg: unknown,
): Promise<void> {
  const project = await gitProject(services, arg);
  const git = await readyGit(services, project);
  const name = await services.prompter.input({
    title: 'Create Save Point',
    prompt: 'Name of the save point',
    placeHolder: 'e.g. Finished chapter 3',
    value: '',
    validateInput: (value) =>
      cleanName(value) === '' ? 'Give the save point a name.' : undefined,
  });
  if (name === undefined) {
    return;
  }
  const description = await services.prompter.input({
    title: `Create Save Point "${cleanName(name)}"`,
    prompt: 'Description (optional): what changed, in a sentence or two',
    placeHolder: 'Press Enter to leave it out',
    value: '',
  });
  if (description === undefined) {
    return;
  }
  // A save point holds what the writer sees: unsaved text is saved first.
  await saveFirst(unsavedInProject(project));
  const result = await withGitErrors(
    services.log,
    {
      projectKey: project.key,
      failed: 'Scribbles could not make the save point.',
    },
    () => git.write((core) => core.savePoint(name, description)),
  );
  if (!result.indexSynced) {
    services.log.warn(
      'The save point was made, but git could not update its index for the project; `git status` may show the project as changed.',
    );
  }
  showStatus(`Saved "${cleanName(name)}"`);
}
