import * as vscode from 'vscode';
import {
  formatDate,
  type HistoryEntry,
  savePoints,
} from '../../core/git/history';
import { cleanName } from '../../core/git/parse';
import { REFUSALS } from '../../core/git/project';
import { withGitErrors } from '../git/gitErrors';
import type { ProjectGit } from '../git/projectGit';
import { showInfo, showStatus, UserError } from '../notify';
import type { Project } from '../project/project';
import { registerCommand, type Services } from '../services';
import { gitProject, readyGit } from './gitCommands';
import { saveFirst } from './structure';

export function registerSavePointCommands(services: Services): void {
  registerCommand(services, 'scribbles.createSavePoint', (arg) =>
    createSavePoint(services, arg),
  );
  registerCommand(services, 'scribbles.undoLastSavePoint', (arg) =>
    undoLastSavePoint(services, arg),
  );
  registerCommand(services, 'scribbles.restoreSavePoint', (arg) =>
    restoreSavePoint(services, arg),
  );
}

/** How a history entry is named in messages: `"Chapter 3"`, or an autosave. */
export function entryLabel(entry: HistoryEntry): string {
  return entry.kind === 'autosave'
    ? `the autosave of ${formatDate(entry.time * 1000, vscode.env.language)}`
    : `"${entry.name}"`;
}

/** The entry with `sha` in a project's history, if it is shown there. */
export function findEntry(
  git: ProjectGit,
  sha: string,
): HistoryEntry | undefined {
  const history = git.state.history;
  for (const entry of [
    ...(history?.pending ?? []),
    ...(history?.entries ?? []),
  ]) {
    if (entry.sha === sha) {
      return entry;
    }
    const autosave = entry.autosaves.find((candidate) => candidate.sha === sha);
    if (autosave) {
      return autosave;
    }
  }
  return undefined;
}

/**
 * Undo Last Save Point: the project goes back to the save point before the
 * last one, as a new save point; the undone one and the current text stay
 * in the history.
 */
async function undoLastSavePoint(
  services: Services,
  arg: unknown,
): Promise<void> {
  const project = await gitProject(services, arg);
  const git = await readyGit(services, project);
  const [last, previous] = git.state.history
    ? savePoints(git.state.history)
    : [];
  if (!last || !previous) {
    throw new UserError(REFUSALS.noEarlierSavePoint);
  }
  const confirmed = await services.prompter.confirm({
    message: `Undo the save point "${last.name}"?`,
    detail: `The project goes back to the save point "${previous.name}". Nothing is lost: "${last.name}" and your current text stay in the history.`,
    action: 'Undo Save Point',
  });
  if (!confirmed) {
    return;
  }
  await saveFirst(unsavedInProject(project));
  const result = await withGitErrors(
    services.log,
    {
      projectKey: project.key,
      failed: 'Scribbles could not undo the save point.',
    },
    () => git.write((core) => core.undoLastSavePoint(), { files: true }),
  );
  showStatus(
    `Undid "${result.undone}": the project is back at "${result.restoredTo}"`,
  );
}

/**
 * Restore Project to This Save Point…: every file of the project goes back
 * to how it was then, as a new save point; the current text stays in the
 * history. The argument is a Save Points view element.
 */
async function restoreSavePoint(
  services: Services,
  arg: unknown,
): Promise<void> {
  const sha =
    typeof arg === 'object' && arg !== null && 'sha' in arg
      ? String(arg.sha)
      : undefined;
  if (!sha) {
    throw new UserError(
      'Right-click a save point in the Save Points view to restore the project to it.',
    );
  }
  const project = await gitProject(services, arg);
  const git = await readyGit(services, project);
  const entry = findEntry(git, sha);
  if (!entry) {
    throw new UserError('That save point is no longer in the history.');
  }
  const label = entryLabel(entry);
  const confirmed = await services.prompter.confirm({
    message: `Restore the project to ${label}?`,
    detail: `Every scribble and the outline go back to how they were at ${formatDate(entry.time * 1000, vscode.env.language)}. Your current text stays in the history, so you can come back to it.`,
    action: 'Restore Project',
  });
  if (!confirmed) {
    return;
  }
  await saveFirst(unsavedInProject(project));
  const title =
    entry.kind === 'autosave'
      ? `Restored the autosave of ${formatDate(entry.time * 1000, 'en')}`
      : `Restored "${entry.name}"`;
  const result = await withGitErrors(
    services.log,
    {
      projectKey: project.key,
      failed: 'Scribbles could not restore the project.',
    },
    () => git.write((core) => core.restoreTo(sha, title), { files: true }),
  );
  if (result.kind === 'unchanged') {
    showInfo(`The project already matches ${label}.`);
    return;
  }
  showStatus(`Restored the project to ${label}`);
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
