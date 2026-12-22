import * as vscode from 'vscode';
import { EXPORTS_FOLDER } from '../../core/exportPaths';
import { exists, writeNewFile } from '../fsUtil';
import {
  withGitErrors,
  GIT_DOWNLOAD_URL,
  showOutputAction,
} from '../git/gitErrors';
import { type ChosenIdentity, noIdentityError } from '../git/identity';
import type { ProjectGit } from '../git/projectGit';
import { showInfo, UserError } from '../notify';
import type { Project } from '../project/project';
import { pickProject, registerCommand, type Services } from '../services';

/** What a new history ignores: exports and macOS folder settings. */
export const GITIGNORE = `${EXPORTS_FOLDER}/\n.DS_Store\n`;

export function registerGitCommands(services: Services): void {
  registerCommand(services, 'scribbler.startTrackingHistory', (arg) =>
    startTracking(services, arg),
  );
  registerCommand(services, 'scribbler.showOutput', () =>
    services.log.show(true),
  );
}

/**
 * The project a git command acts on: a project key (from a message
 * button or the Save Points view), else the active editor's or the only
 * project, else the user's pick.
 */
export async function gitProject(
  services: Services,
  arg: unknown,
): Promise<Project> {
  const key =
    typeof arg === 'string'
      ? arg
      : typeof arg === 'object' && arg !== null && 'projectKey' in arg
        ? String(arg.projectKey)
        : undefined;
  const project = key ? services.manager.get(key) : await pickProject(services);
  if (!project) {
    throw new UserError('Open a Scribbler project first.');
  }
  return project;
}

/**
 * The git of a project whose history can be read and written, refreshed;
 * otherwise a message that says why not.
 */
export async function readyGit(
  services: Services,
  project: Project,
): Promise<ProjectGit> {
  const git = services.git.get(project);
  if (!git) {
    throw new UserError('Open a Scribbler project first.');
  }
  await services.git.refresh(git);
  const { state } = git;
  switch (state.kind) {
    case 'ready':
      return git;
    case 'noRepo':
      throw new UserError('This project has no history yet.', [
        {
          title: 'Turn On Save Points',
          run: () =>
            vscode.commands.executeCommand(
              'scribbler.startTrackingHistory',
              project.key,
            ),
        },
      ]);
    default:
      throw notReady(services, git);
  }
}

/** Why a project's history cannot be used, as a message with a remedy. */
function notReady(services: Services, git: ProjectGit): UserError {
  switch (git.state.kind) {
    case 'disabled':
      return new UserError('Save points are turned off in your settings.', [
        {
          title: 'Open Settings',
          run: () =>
            vscode.commands.executeCommand(
              'workbench.action.openSettings',
              'scribbler.git.enabled',
            ),
        },
      ]);
    case 'untrusted':
      return new UserError(
        "Save points are off in a workspace you have not trusted: git can run programs named in a project's own settings.",
        [
          {
            title: 'Manage Workspace Trust',
            run: () => vscode.commands.executeCommand('workbench.trust.manage'),
          },
        ],
      );
    case 'noGit':
      return new UserError(git.state.message ?? 'Save points need git.', [
        {
          title: 'Download Git',
          run: () =>
            vscode.env.openExternal(vscode.Uri.parse(GIT_DOWNLOAD_URL)),
        },
      ]);
    default:
      return new UserError(
        git.state.message ?? "Scribbler can't read this project's history.",
        [showOutputAction(services.log)],
      );
  }
}

/**
 * Turn On Save Points: a new repository in the project folder, a
 * `.gitignore` when there is none, and a first save point "Start". Never
 * inside an existing repository. When git doesn't know the writer's name
 * and email, asks for them first; `identity` is what the writer entered,
 * for this project only when its scope says so (the new repository's own
 * config, written right after `git init`).
 */
async function startTracking(
  services: Services,
  arg: unknown,
  identity?: ChosenIdentity,
): Promise<void> {
  const project = await gitProject(services, arg);
  const git = services.git.get(project);
  if (!git) {
    throw new UserError('Open a Scribbler project first.');
  }
  await services.git.refresh(git);
  if (git.state.kind === 'ready') {
    showInfo(`${project.title} already keeps its history.`);
    return;
  }
  if (git.state.kind !== 'noRepo') {
    throw notReady(services, git);
  }
  // After a Don't Ask Again: the repository around it is a choice again.
  const outer = identity ? false : await services.git.askOuterAgain(git);
  if (outer === undefined) {
    return;
  }
  if (outer) {
    showInfo(
      `${project.title} now keeps its history in the repository around it.`,
    );
    return;
  }
  if (!identity && !(await git.core.hasIdentity().catch(() => true))) {
    throw noIdentityError(services, async (chosen) => {
      if (chosen.scope === 'global') {
        await git.core.setIdentity(chosen, 'global');
        return startTracking(services, project.key);
      }
      return startTracking(services, project.key, chosen);
    });
  }
  const ownIdentity = identity?.scope === 'repository' ? identity : undefined;
  await withGitErrors(
    services.log,
    {
      projectKey: project.key,
      failed: 'Scribbler could not start the history.',
    },
    () =>
      git.write(async (core) => {
        await core.init(ownIdentity);
        const ignore = vscode.Uri.joinPath(project.folder.uri, '.gitignore');
        if (!(await exists(ignore))) {
          await writeNewFile(ignore, GITIGNORE, project.folder.uri);
        }
        await core.savePoint('Start', '');
      }),
  );
  showInfo(
    `Scribbler now keeps the history of ${project.title}, starting with the save point 'Start'.`,
  );
}
