import * as vscode from 'vscode';
import {
  displayUrl,
  type RemoteProblem,
  serverName,
} from '../../core/git/parse';
import { SIGN_IN_GIT_VERSION } from '../../core/git/env';
import { versionAtLeast } from '../../core/git/parse';
import { checkAddress } from '../../core/git/project';
import { GitRefusal } from '../../core/git/runner';
import {
  GIT_DOWNLOAD_URL,
  showOutputAction,
  withGitErrors,
} from '../git/gitErrors';
import { type GitHubRepo, repoNameFor, repoNameProblem } from '../git/github';
import type { ProjectGit } from '../git/projectGit';
import { showInfo, showWarning, UserError } from '../notify';
import { MANIFEST_FILE, type Project } from '../project/project';
import { applyEdit } from '../project/transaction';
import { registerCommand, type Services } from '../services';
import { gitProject, readyGit } from './gitCommands';
import {
  capitalize,
  mayAffectWholeRepository,
  network,
  withProgress,
} from './remoteCommands';

export function registerConnectCommands(services: Services): void {
  registerCommand(services, 'scribbler.connectToServer', async (arg) => {
    const project = await gitProject(services, arg);
    const git = await readyGit(services, project);
    await connectToServer(services, project, git);
  });
  registerCommand(services, 'scribbler.connectToGitHub', async (arg) => {
    const project = await gitProject(services, arg);
    const git = await readyGit(services, project);
    await connectToGitHub(services, project, git);
  });
}

type Action = { title: string; run: () => unknown };

/** Signs in to GitHub again (a new session), then runs `retry`. */
export function signInAgainAction(
  services: Services,
  retry: () => unknown,
): Action {
  return {
    title: 'Sign In to GitHub',
    run: async () => {
      if (await services.github.signIn(true)) {
        await retry();
      }
    },
  };
}

/**
 * The GitHub sign-in rides on `GIT_CONFIG_COUNT`, which older git ignores:
 * refused up front instead of failing at the first send.
 */
function refuseOldGit(git: ProjectGit): void {
  const version = git.core.gitVersion;
  if (version && !versionAtLeast(version, SIGN_IN_GIT_VERSION)) {
    throw new UserError(
      `Signing in to GitHub through VS Code needs git ${SIGN_IN_GIT_VERSION.join('.')} or newer, and this computer has git ${version.join('.')}. Update git, or create the repository on github.com and use Connect to a Server… with git signing in on its own.`,
      [
        {
          title: 'Download Git',
          run: () =>
            vscode.env.openExternal(vscode.Uri.parse(GIT_DOWNLOAD_URL)),
        },
      ],
    );
  }
}

/**
 * Connect to GitHub: signs in with VS Code's GitHub account, creates a
 * private repository, connects to it with a first send, and keeps using
 * that sign-in for this repository's sends and gets.
 */
async function connectToGitHub(
  services: Services,
  project: Project,
  git: ProjectGit,
): Promise<void> {
  if (alreadyConnected(project, git)) {
    return;
  }
  refuseUnsavedManifest(project);
  refuseOldGit(git);
  const session = await services.github.signIn();
  if (!session) {
    return;
  }
  const errors = {
    projectKey: project.key,
    failed: `Scribbler could not connect ${project.title} to GitHub.`,
  };
  const branch = await withGitErrors(services.log, errors, () =>
    git.core.branch(),
  );
  let name = repoNameFor(project.title);
  let taken: string | undefined;
  let repo: GitHubRepo | undefined;
  while (!repo) {
    const typed = await services.prompter.input({
      title: `Connect ${project.title} to GitHub`,
      prompt: taken
        ? `${session.account} has a repository called '${taken}' on GitHub already. Pick another name.`
        : `A name for the new private repository of ${session.account} on GitHub.`,
      value: name,
      placeHolder: 'my-novel',
      ignoreFocusOut: true,
      validateInput: repoNameProblem,
    });
    if (typed === undefined) {
      return;
    }
    name = typed.trim();
    // Asked before anything exists on GitHub.
    if (
      branch &&
      !(await mayAffectWholeRepository(services, project, git, {
        pushUrl: `https://github.com/${session.account}/${name}.git`,
        remoteRef: branch,
      }))
    ) {
      showInfo(`${project.title} stays on this computer only.`);
      return;
    }
    const created = await withProgress(
      `Creating the repository '${name}' on GitHub…`,
      () => services.github.createRepo(session.token, name, project.title),
    );
    switch (created.kind) {
      case 'taken':
        taken = name;
        break;
      case 'failed':
        services.log.warn(
          `Creating the repository ${name}: ${created.message}`,
        );
        throw new UserError(
          `GitHub did not create the repository, so nothing changed: ${created.message}`,
          [showOutputAction(services.log)],
        );
      case 'created':
        repo = created.repo;
    }
  }
  const made = repo;
  services.log.info(`${project.title}: created ${made.htmlUrl}.`);
  // Before the first send, so that send is signed in already.
  await withGitErrors(services.log, errors, () => git.core.setSignIn('github'));
  try {
    await connect(services, project, git, made.cloneUrl, [
      {
        title: 'Open on GitHub',
        run: () => vscode.env.openExternal(vscode.Uri.parse(made.htmlUrl)),
      },
    ]);
  } catch (error) {
    if (error instanceof UserError) {
      throw new UserError(
        `${error.message} The new repository ${made.fullName} stays on GitHub, empty: to try again, run Connect to a Server… with ${made.cloneUrl}.`,
        error.actions,
        error.level,
      );
    }
    throw error;
  }
}

/** Buttons that connect a project that has no server yet. */
export function connectActions(project: Project): Action[] {
  return [
    {
      title: 'Connect to GitHub…',
      run: () =>
        vscode.commands.executeCommand(
          'scribbler.connectToGitHub',
          project.key,
        ),
    },
    {
      title: 'Connect to a Server…',
      run: () =>
        vscode.commands.executeCommand(
          'scribbler.connectToServer',
          project.key,
        ),
    },
  ];
}

/** What is wrong with a typed address, for the input box. */
export function addressProblem(value: string): string | undefined {
  try {
    checkAddress(value.trim());
    return undefined;
  } catch (error) {
    return error instanceof GitRefusal ? error.message : String(error);
  }
}

/**
 * Connect to a Server: an address the writer pastes, tested first, then
 * connected with a first send. Signing in is git's own business here.
 */
async function connectToServer(
  services: Services,
  project: Project,
  git: ProjectGit,
): Promise<void> {
  if (alreadyConnected(project, git)) {
    return;
  }
  refuseUnsavedManifest(project);
  const typed = await services.prompter.input({
    title: `Connect ${project.title} to a Server`,
    prompt:
      'The address of an empty repository on GitHub, GitLab or a server of your own. Create it on the website first, without a README.',
    placeHolder:
      'https://gitlab.com/you/novel.git or git@gitlab.com:you/novel.git',
    ignoreFocusOut: true,
    validateInput: addressProblem,
  });
  if (typed === undefined) {
    return;
  }
  const url = typed.trim();
  const remote = serverName(url);
  const errors = {
    projectKey: project.key,
    failed: `Scribbler could not connect ${project.title} to ${remote}.`,
  };
  const probed = await withProgress(`Checking ${remote}…`, () =>
    withGitErrors(services.log, errors, () =>
      network(services, remote, () => git.core.probe(url)),
    ),
  );
  switch (probed.kind) {
    case 'failed':
      throw await connectError(services, project, git, remote, probed);
    case 'hasHistory':
      throw new UserError(
        `The repository at ${displayUrl(url)} has save points of its own already, so Scribbler connected nothing. Create an empty repository, without a README, and connect to that. To work on the project in that repository instead, copy it here with Open Project from Server.`,
        [
          {
            title: 'Open Project from Server…',
            run: () =>
              vscode.commands.executeCommand('scribbler.openFromServer'),
          },
        ],
      );
    case 'empty':
      await connect(services, project, git, url);
  }
}

/** Says so, and returns true, when the project has a server already. */
export function alreadyConnected(project: Project, git: ProjectGit): boolean {
  const { upstream } = git.state;
  if (!upstream) {
    return false;
  }
  showInfo(
    `${project.title} is connected to ${serverName(upstream.url)} already.`,
  );
  return true;
}

/**
 * Connecting turns on sending and getting in scribbler.yaml: refused up
 * front when the writer has unsaved changes to it.
 */
export function refuseUnsavedManifest(project: Project): void {
  const dirty = vscode.workspace.textDocuments.some(
    (document) =>
      document.isDirty &&
      document.uri.toString() === project.manifestUri.toString(),
  );
  if (dirty) {
    throw new UserError(
      `Save or revert your changes to ${MANIFEST_FILE} first: connecting turns on sending and getting save points in that file.`,
    );
  }
}

/**
 * Connects the project's branch to `url` with a first send (asking first
 * for a project inside a larger repository), then turns on sending and
 * getting. Returns whether it connected.
 */
export async function connect(
  services: Services,
  project: Project,
  git: ProjectGit,
  url: string,
  actions: Action[] = [],
): Promise<boolean> {
  const remote = serverName(url);
  const errors = {
    projectKey: project.key,
    failed: `Scribbler could not connect ${project.title} to ${remote}.`,
  };
  const branch = await withGitErrors(services.log, errors, () =>
    git.core.branch(),
  );
  if (
    branch &&
    !(await mayAffectWholeRepository(services, project, git, {
      pushUrl: url,
      remoteRef: branch,
    }))
  ) {
    showInfo(`${project.title} stays on this computer only.`);
    return false;
  }
  const result = await withProgress(`Connecting to ${remote}…`, () =>
    withGitErrors(services.log, errors, () =>
      network(services, remote, () => git.core.connect(url)),
    ),
  );
  await services.git.refresh(git);
  switch (result.kind) {
    case 'alreadyConnected':
      showInfo(
        `${project.title} is connected to ${serverName(result.upstream.url)} already.`,
      );
      return false;
    case 'otherServer':
      throw new UserError(
        `The repository of ${project.title} already knows a server at ${displayUrl(result.url)}, so Scribbler connected nothing. Connect to that address, or change it with git itself.`,
      );
    case 'failed':
      throw await connectError(services, project, git, remote, result);
    case 'connected':
      break;
  }
  services.log.info(
    `${project.title}: connected to ${displayUrl(url)}, branch ${result.upstream.remoteRef}.`,
  );
  await turnOnSyncing(services, project, remote, actions);
  return true;
}

/** pushOnSavePoint and pullOnOpen on, and a message that says so. */
async function turnOnSyncing(
  services: Services,
  project: Project,
  remote: string,
  actions: Action[],
): Promise<void> {
  try {
    await project.run(() =>
      applyEdit(services.manager, project, ({ manifest }) =>
        manifest.git.pushOnSavePoint && manifest.git.pullOnOpen
          ? undefined
          : {
              manifest: {
                ...manifest,
                git: {
                  ...manifest.git,
                  pushOnSavePoint: true,
                  pullOnOpen: true,
                },
              },
            },
      ),
    );
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    services.log.warn(`${project.title}: turning on syncing: ${reason}`);
    showWarning(
      `Connected ${project.title} to ${remote}, but Scribbler could not change ${MANIFEST_FILE}. To send every save point and get the latest changes on open, set pushOnSavePoint and pullOnOpen to true there.`,
      actions,
    );
    return;
  }
  showInfo(
    `Connected ${project.title} to ${remote}. Every save point now goes there, and opening the project gets the latest changes.`,
    actions,
  );
}

/** A failed test or first send, in plain words; nothing changed. */
async function connectError(
  services: Services,
  project: Project,
  git: ProjectGit,
  remote: string,
  result: { problem: RemoteProblem; detail: string },
): Promise<UserError> {
  services.log.warn(result.detail);
  const output = showOutputAction(services.log);
  const Remote = capitalize(remote);
  switch (result.problem) {
    case 'rejected':
      return new UserError(
        `${Remote} has save points of its own already, so Scribbler connected nothing. Create an empty repository, without a README, and connect to that.`,
        [output],
      );
    case 'auth':
      if ((await git.core.signIn().catch(() => undefined)) === 'github') {
        return new UserError(
          `${Remote} did not let git sign in with your GitHub account in VS Code, so Scribbler connected nothing.`,
          [
            signInAgainAction(services, () =>
              vscode.commands.executeCommand(
                'scribbler.connectToServer',
                project.key,
              ),
            ),
            output,
          ],
        );
      }
      return new UserError(
        `${Remote} did not let git sign in, and Scribbler cannot ask for a password, so it connected nothing. Set up git to sign in without asking (a credential helper or an SSH key), then try again.`,
        [output],
      );
    case 'network':
      return new UserError(
        `Scribbler could not reach ${remote}, so it connected nothing. Check the address and your connection.`,
        [output],
      );
    default:
      return new UserError(
        `Connecting to ${remote} failed, so nothing changed.`,
        [output],
      );
  }
}
