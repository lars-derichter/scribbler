import * as vscode from 'vscode';
import {
  formatDate,
  formatWordDelta,
  relativeTime,
  pickableSavePoints,
} from '../../core/git/history';
import { cleanName } from '../../core/git/parse';
import { HISTORY_LIMIT, REFUSALS } from '../../core/git/project';
import { changedFiles, showChanges } from '../git/changesEditor';
import {
  entryLabel,
  findEntry,
  previousOf,
  restoredTitle,
} from '../git/entries';
import { withGitErrors } from '../git/gitErrors';
import { requireIdentity } from '../git/identity';
import type { ProjectGit } from '../git/projectGit';
import { showInfo, showStatus, UserError } from '../notify';
import type { Project } from '../project/project';
import { registerCommand, type Services } from '../services';
import { gitProject, readyGit } from './gitCommands';
import { afterSavePoint } from './remoteCommands';
import { parseCompositeUri } from '../composite/compositeUri';
import { saveFirst } from './structure';

export function registerSavePointCommands(services: Services): void {
  registerCommand(services, 'scribbler.createSavePoint', (arg) =>
    createSavePoint(services, arg),
  );
  registerCommand(services, 'scribbler.undoLastSavePoint', (arg) =>
    undoLastSavePoint(services, arg),
  );
  registerCommand(services, 'scribbler.restoreSavePoint', (arg) =>
    restoreSavePoint(services, arg),
  );
  // The same for a before-delete copy, under a title that does not call
  // it a save point.
  registerCommand(services, 'scribbler.restoreCopy', (arg) =>
    restoreSavePoint(services, arg),
  );
  registerCommand(services, 'scribbler.showSavePointChanges', (arg) =>
    showSavePointChanges(services, arg),
  );
  registerCommand(services, 'scribbler.compareWithCurrent', (arg) =>
    compareWithCurrent(services, arg),
  );
  // The palette's way to the two commands above, which need a save point
  // from the Save Points view: a quick pick of the save points first.
  registerCommand(services, 'scribbler.restoreToSavePoint', async (arg) => {
    const element = await pickSavePoint(services, arg, {
      title: 'Restore Project to Save Point',
      placeHolder: 'Pick the save point to restore the project to',
    });
    return element && restoreSavePoint(services, element);
  });
  registerCommand(services, 'scribbler.compareSavePoint', async (arg) => {
    const element = await pickSavePoint(services, arg, {
      title: 'Compare Save Point with Current',
      placeHolder: 'Pick the save point to compare with the files now',
    });
    return element && compareWithCurrent(services, element);
  });
  // The Save Points view's last item when the history goes further back.
  registerCommand(services, 'scribbler.showOlderSavePoints', async (arg) => {
    const project = await gitProject(services, arg);
    const git = await readyGit(services, project);
    git.core.historyLimit += HISTORY_LIMIT;
    await services.git.refresh(git);
  });
  registerCommand(services, 'scribbler.refreshSavePoints', () => {
    services.git.refreshAll();
    return services.git.idle();
  });
}

/**
 * A quick pick of the project's save points, newest first, as the Save
 * Points view element a command expects; undefined when cancelled.
 */
async function pickSavePoint(
  services: Services,
  arg: unknown,
  options: { title: string; placeHolder: string },
): Promise<{ projectKey: string; kind: string; sha: string } | undefined> {
  const project = await gitProject(services, arg);
  const git = await readyGit(services, project);
  const points = git.state.history ? pickableSavePoints(git.state.history) : [];
  if (points.length === 0) {
    throw new UserError(REFUSALS.unbornHead, [
      {
        title: 'Create Save Point…',
        run: () =>
          vscode.commands.executeCommand(
            'scribbler.createSavePoint',
            project.key,
          ),
      },
    ]);
  }
  const locale = vscode.env.language;
  const now = Date.now();
  const picked = await services.prompter.pick(
    points.map((point) => ({
      id: point.sha,
      label: point.name,
      description: relativeTime(point.time * 1000, now, locale),
      detail: formatDate(point.time * 1000, locale),
      icon: 'history',
    })),
    options,
  );
  return picked
    ? { projectKey: project.key, kind: 'savePoint', sha: picked.id }
    : undefined;
}

/** The Save Points view element a command got, if it is one. */
function viewElement(
  arg: unknown,
): { projectKey: string; kind: string; sha?: string } | undefined {
  if (
    typeof arg === 'object' &&
    arg !== null &&
    'projectKey' in arg &&
    'kind' in arg &&
    typeof arg.projectKey === 'string' &&
    typeof arg.kind === 'string'
  ) {
    return {
      projectKey: arg.projectKey,
      kind: arg.kind,
      sha: 'sha' in arg && typeof arg.sha === 'string' ? arg.sha : undefined,
    };
  }
  return undefined;
}

/**
 * Opens the changes between two states of the project, one editor with a
 * diff per changed file. `to` undefined compares with the files now.
 */
async function openChanges(
  services: Services,
  git: ProjectGit,
  options: {
    title: string;
    from: string | undefined;
    to: string | undefined;
    fromLabel?: string;
    toLabel?: string;
    none: string;
  },
): Promise<void> {
  const location = git.state.location;
  if (!location) {
    throw new UserError(notReadyText(git));
  }
  const changes = await withGitErrors(
    services.log,
    {
      projectKey: git.project.key,
      failed: 'Scribbler could not read what changed.',
    },
    () => git.core.changedFiles(options.from, options.to),
  );
  if (changes.length === 0) {
    showInfo(options.none);
    return;
  }
  const folder = git.project.folder.uri;
  const files = changedFiles({
    projectKey: git.project.key,
    folder,
    prefix: location.prefix,
    from: options.from,
    to: options.to,
    changes,
    fromLabel: options.fromLabel,
    toLabel: options.toLabel,
  });
  await showChanges(options.title, files, folder);
}

function notReadyText(git: ProjectGit): string {
  return git.state.message ?? 'The history of this project cannot be read.';
}

/**
 * A click in the Save Points view: what a save point (or autosave, or
 * outside change) changed since the one before it, or, for "Changes
 * since …", what changed since the last save point.
 */
async function showSavePointChanges(
  services: Services,
  arg: unknown,
): Promise<void> {
  const element = viewElement(arg);
  if (!element) {
    throw new UserError(
      'Click a save point in the Save Points view to see what it changed.',
    );
  }
  const project = await gitProject(services, element.projectKey);
  const git = await readyGit(services, project);
  if (element.kind === 'changes') {
    const last = git.state.history?.lastSavePoint;
    await openChanges(services, git, {
      title: last ? `Changes since '${last.name}'` : 'Changes',
      from: last?.sha,
      to: undefined,
      fromLabel: last?.name,
      none: last
        ? `Nothing changed on disk since '${last.name}'.`
        : 'Nothing changed on disk yet.',
    });
    return;
  }
  const entry = element.sha ? findEntry(git, element.sha) : undefined;
  if (!entry) {
    throw new UserError('That save point is no longer in the history.');
  }
  const previous = previousOf(git, entry);
  const before = previous ? findEntry(git, previous) : undefined;
  const label = entryLabel(entry);
  await openChanges(services, git, {
    title: before
      ? `${label} since ${entryLabel(before)}`
      : `Changes in ${label}`,
    from: previous,
    to: entry.sha,
    fromLabel: before?.name,
    toLabel: entry.name,
    none: `${capitalize(label)} changed no files in the project.`,
  });
}

/** Compare with Current: a save point against the files now. */
async function compareWithCurrent(
  services: Services,
  arg: unknown,
): Promise<void> {
  const element = viewElement(arg);
  if (!element?.sha) {
    throw new UserError(
      'Right-click a save point in the Save Points view to compare it with now.',
    );
  }
  const project = await gitProject(services, element.projectKey);
  const git = await readyGit(services, project);
  const entry = findEntry(git, element.sha);
  if (!entry) {
    throw new UserError('That save point is no longer in the history.');
  }
  const label = entryLabel(entry);
  await openChanges(services, git, {
    title: `${label} ↔ Now`,
    from: entry.sha,
    to: undefined,
    fromLabel: entry.name,
    none: `The project on disk is the same as in ${label}.`,
  });
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Go Back to Previous Save Point: the project goes back to the save point
 * before the last one, as a new save point; the last one and the current
 * text stay in the history.
 */
async function undoLastSavePoint(
  services: Services,
  arg: unknown,
): Promise<void> {
  const project = await gitProject(services, arg);
  const git = await readyGit(services, project);
  await requireIdentity(services, git, () => undoLastSavePoint(services, arg));
  // The view may read fewer commits than lie between them.
  const [last, previous] = await withGitErrors(
    services.log,
    {
      projectKey: project.key,
      failed: 'Scribbler could not read the save points.',
    },
    () => git.core.newestSavePoints(2),
  );
  if (!last || !previous) {
    throw new UserError(REFUSALS.noEarlierSavePoint);
  }
  // How many words the writer is about to take out, if git can tell.
  const delta = await git.words(previous.sha).then(
    (words) =>
      formatWordDelta(words - project.projectWords(), vscode.env.language),
    () => undefined,
  );
  const confirmed = await services.prompter.confirm({
    message: `Go back to '${previous.name}'?`,
    detail: `This takes out everything written since '${previous.name}'${delta ? ` (${delta})` : ''}, including the save point '${last.name}'. It all stays in the history: you can restore it.`,
    action: 'Go Back',
  });
  if (!confirmed) {
    return;
  }
  await saveFirst(unsavedInProject(project));
  const result = await withGitErrors(
    services.log,
    {
      projectKey: project.key,
      failed: 'Scribbler could not go back to the previous save point.',
    },
    () => git.write((core) => core.undoLastSavePoint(), { files: true }),
  );
  showStatus(`The project is back at '${result.restoredTo}'`);
  if (result.result.kind === 'restored') {
    afterSavePoint(services, project, git, result.result);
  }
}

/**
 * Restore Project to This Save Point: every file of the project goes back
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
  await requireIdentity(services, git, () => restoreSavePoint(services, arg));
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
  const title = restoredTitle(entry);
  const result = await withGitErrors(
    services.log,
    {
      projectKey: project.key,
      failed: 'Scribbler could not restore the project.',
    },
    () => git.write((core) => core.restoreTo(sha, title), { files: true }),
  );
  if (result.kind === 'unchanged') {
    showInfo(`The project already matches ${label}.`);
    return;
  }
  showStatus(`Restored the project to ${label}`);
  afterSavePoint(services, project, git, result);
}

/**
 * The project's files with unsaved changes in an editor, and its
 * Scrolls with unsaved changes (saving one writes its files).
 */
export function unsavedInProject(project: Project): vscode.Uri[] {
  const folder = `${project.folder.uri.toString()}/`;
  return vscode.workspace.textDocuments
    .filter(
      (document) =>
        document.isDirty &&
        (document.uri.toString().startsWith(folder) ||
          parseCompositeUri(document.uri)?.projectKey === project.key),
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
  await requireIdentity(services, git, () => createSavePoint(services, arg));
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
    title: `Create Save Point '${cleanName(name)}'`,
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
      failed: 'Scribbler could not make the save point.',
    },
    () => git.write((core) => core.savePoint(name, description)),
  );
  if (!result.indexSynced) {
    services.log.warn(
      'The save point was made, but git could not update its index for the project; `git status` may show the project as changed.',
    );
  }
  showStatus(`Saved '${cleanName(name)}'`);
  afterSavePoint(services, project, git, result);
}
