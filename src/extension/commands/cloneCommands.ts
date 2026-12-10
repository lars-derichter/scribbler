import * as vscode from 'vscode';
import {
  displayUrl,
  type RemoteProblem,
  serverName,
} from '../../core/git/parse';
import { GitProject } from '../../core/git/project';
import { GitRefusal, GitSpawnError } from '../../core/git/runner';
import { showOutputAction } from '../git/gitErrors';
import type { GitHubRepo } from '../git/github';
import { UserError } from '../notify';
import { registerCommand, type Services } from '../services';
import { addressProblem, signInAgainAction } from './connectCommands';
import { capitalize, withProgress } from './remoteCommands';

/** Folders the e2e tests asked to open, instead of opening them. */
export const openedFolders: { folder: string; newWindow: boolean }[] = [];

export function registerCloneCommands(services: Services): void {
  registerCommand(services, 'scribbler.openFromServer', () =>
    openFromServer(services),
  );
}

const FROM_GITHUB = 'github';
const FROM_ADDRESS = 'address';

/** Where to copy from: a repository on GitHub, or an address. */
interface Source {
  url: string;
  /** The folder name the copy gets. */
  name: string;
  /** Sign in with VS Code's GitHub account, for this copy and later. */
  github: boolean;
}

/**
 * Open Project from Server: copies a repository into a new folder on this
 * computer (a GitHub repository of the writer's, or any address), then
 * opens that folder.
 */
async function openFromServer(services: Services): Promise<void> {
  const from = await services.prompter.pick(
    [
      {
        id: FROM_GITHUB,
        label: 'From GitHub',
        description: 'Sign in and pick one of your repositories',
        icon: 'github',
      },
      {
        id: FROM_ADDRESS,
        label: 'From an Address',
        description:
          'GitLab, Codeberg, a server of your own, or any GitHub address',
        icon: 'link',
      },
    ],
    {
      title: 'Open Project from Server',
      placeHolder: 'Where is the project?',
    },
  );
  if (!from) {
    return;
  }
  const source =
    from.id === FROM_GITHUB
      ? await fromGitHub(services)
      : await fromAddress(services);
  if (!source) {
    return;
  }
  const parent = await services.prompter.pickFile({
    title: `Where should the folder '${source.name}' go?`,
    openLabel: 'Copy Here',
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
  });
  if (!parent) {
    return;
  }
  const target = vscode.Uri.joinPath(parent, source.name);
  const remote = source.github ? 'GitHub' : serverName(source.url);
  const host = services.git.host;
  let result;
  try {
    result = await withProgress(
      `Copying '${source.name}' from ${remote}…`,
      () =>
        GitProject.clone(
          host,
          source.url,
          target.fsPath,
          source.github ? 'github' : undefined,
        ),
    );
  } catch (error) {
    if (error instanceof GitRefusal) {
      throw new UserError(error.message);
    }
    if (error instanceof GitSpawnError && error.reason === 'timeout') {
      throw new UserError(
        `${capitalize(remote)} took too long to answer, so Scribbler stopped copying. Delete the folder '${source.name}' if it was made, then try again.`,
        [showOutputAction(services.log)],
      );
    }
    throw error;
  }
  if (result.kind === 'failed') {
    throw cloneError(services, remote, source, result);
  }
  if (source.github) {
    await new GitProject(host, target.fsPath).setSignIn('github');
  }
  services.log.info(`Copied ${displayUrl(source.url)} to ${target.fsPath}.`);
  await offerToOpen(services, target, source.name);
}

/** Signs in, then a pick of the writer's repositories. */
async function fromGitHub(services: Services): Promise<Source | undefined> {
  const session = await services.github.signIn();
  if (!session) {
    return undefined;
  }
  let repos: GitHubRepo[];
  try {
    repos = await withProgress('Getting your repositories from GitHub…', () =>
      services.github.listRepos(session.token),
    );
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    services.log.warn(`Listing GitHub repositories: ${reason}`);
    throw new UserError(
      `Scribbler could not get your repositories from GitHub: ${reason}`,
      [
        signInAgainAction(services, () =>
          vscode.commands.executeCommand('scribbler.openFromServer'),
        ),
        showOutputAction(services.log),
      ],
    );
  }
  if (repos.length === 0) {
    throw new UserError(
      `${session.account} has no repositories on GitHub yet. Connect a project to GitHub on the other computer first.`,
    );
  }
  const picked = await services.prompter.pick(
    repos.map((repo) => ({
      id: repo.cloneUrl,
      label: repo.fullName,
      description: repo.private ? 'private' : 'public',
      ...(repo.description ? { detail: repo.description } : {}),
      icon: repo.private ? 'lock' : 'repo',
    })),
    {
      title: 'Open Project from GitHub',
      placeHolder: 'Pick the repository of your project',
    },
  );
  if (!picked) {
    return undefined;
  }
  return {
    url: picked.id,
    name: folderName(picked.label),
    github: true,
  };
}

/** An address the writer pastes. */
async function fromAddress(services: Services): Promise<Source | undefined> {
  const typed = await services.prompter.input({
    title: 'Open Project from Server',
    prompt:
      'The address of the repository, as the server shows it under Clone or Code.',
    placeHolder:
      'https://gitlab.com/you/novel.git or git@gitlab.com:you/novel.git',
    ignoreFocusOut: true,
    validateInput: addressProblem,
  });
  if (typed === undefined) {
    return undefined;
  }
  const url = typed.trim();
  return { url, name: folderName(url), github: false };
}

/** `you/novel.git` → `novel`; never empty. */
export function folderName(address: string): string {
  const last =
    address
      .replace(/[/\\]+$/, '')
      .split(/[/\\:]/)
      .pop() ?? '';
  const name = last.replace(/\.git$/i, '').replace(/[<>:"|?*]/g, '-');
  return name === '' || name === '.' || name === '..' ? 'project' : name;
}

/**
 * Asks whether to open the copy here or in a new window. A copy without
 * scribbler.yaml at its top is said to be one before it opens: the
 * window that opens it can't say so.
 */
async function offerToOpen(
  services: Services,
  folder: vscode.Uri,
  name: string,
): Promise<void> {
  let hasManifest = true;
  try {
    await vscode.workspace.fs.stat(
      vscode.Uri.joinPath(folder, 'scribbler.yaml'),
    );
  } catch {
    hasManifest = false;
  }
  const empty = !vscode.workspace.workspaceFolders?.length;
  const open = 'Open';
  const newWindow = 'Open in New Window';
  const choice = await services.prompter.choose({
    message: `Copied '${name}' to this computer. Open it?`,
    detail: hasManifest
      ? folder.fsPath
      : `${folder.fsPath}\n\nIt has no scribbler.yaml at the top, so Scribbler won't find a project in it there. If the project is in a folder inside it, open that folder instead.`,
    actions: empty ? [open] : [open, newWindow],
  });
  if (!choice) {
    return;
  }
  const forceNewWindow = choice === newWindow;
  if (services.testMode) {
    openedFolders.push({ folder: folder.fsPath, newWindow: forceNewWindow });
    return;
  }
  await vscode.commands.executeCommand('vscode.openFolder', folder, {
    forceNewWindow,
  });
}

/** A failed copy, in plain words. */
function cloneError(
  services: Services,
  remote: string,
  source: Source,
  result: { problem: RemoteProblem; detail: string },
): UserError {
  services.log.warn(result.detail);
  const output = showOutputAction(services.log);
  const Remote = capitalize(remote);
  switch (result.problem) {
    case 'auth':
      return source.github
        ? new UserError(
            `${Remote} did not let git sign in with your GitHub account in VS Code, so nothing was copied.`,
            [
              signInAgainAction(services, () =>
                vscode.commands.executeCommand('scribbler.openFromServer'),
              ),
              output,
            ],
          )
        : new UserError(
            `${Remote} did not let git sign in, and Scribbler cannot ask for a password, so nothing was copied. Set up git to sign in without asking (a credential helper or an SSH key), or use From GitHub for a GitHub repository.`,
            [output],
          );
    case 'network':
      return new UserError(
        `Scribbler could not reach ${remote}, so nothing was copied. Check the address and your connection.`,
        [output],
      );
    default:
      return new UserError(
        `Copying from ${remote} failed, so nothing was copied.`,
        [output],
      );
  }
}
