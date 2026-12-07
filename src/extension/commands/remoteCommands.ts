import * as vscode from 'vscode';
import { type RemoteProblem, serverName } from '../../core/git/parse';
import { GitSpawnError } from '../../core/git/runner';
import { showOutputAction, withGitErrors } from '../git/gitErrors';
import type { ProjectGit } from '../git/projectGit';
import { guard, showInfo, showStatus, UserError } from '../notify';
import type { Project } from '../project/project';
import { registerCommand, type Services } from '../services';
import { gitProject, readyGit } from './gitCommands';
import { unsavedInProject } from './savePointCommands';

/** Where the answer to "send the whole repository?" is kept. */
const SEND_APPROVED = 'scribbles.git.sendWholeRepository';

export function registerRemoteCommands(services: Services): void {
  registerCommand(services, 'scribbles.getLatestChanges', async (arg) => {
    const project = await gitProject(services, arg);
    const git = await readyGit(services, project);
    await getLatestChanges(services, project, git, { onOpen: false });
  });
  // pullOnOpen: once per project and session, when its history is ready.
  const opened = new Set<string>();
  services.context.subscriptions.push(
    services.git.onDidChange((changed) => {
      for (const git of changed ? [changed] : services.git.list()) {
        const { project } = git;
        if (git.state.kind !== 'ready' || opened.has(project.key)) {
          continue;
        }
        opened.add(project.key);
        if (project.manifest?.git.pullOnOpen) {
          background(services, () =>
            getLatestChanges(services, project, git, { onOpen: true }),
          );
        }
      }
    }),
  );
}

/**
 * Runs remote work in the background: activation and commands never wait
 * for the network, and problems show as messages.
 */
function background(services: Services, body: () => Promise<void>): void {
  void services.git.track(
    guard(services.testMode, body).then(
      () => undefined,
      () => undefined,
    ),
  );
}

/**
 * After a save point: sends it to the remote when the project asks for
 * that (`git: pushOnSavePoint`), in the background.
 */
export function afterSavePoint(
  services: Services,
  project: Project,
  git: ProjectGit,
): void {
  if (project.manifest?.git.pushOnSavePoint) {
    background(services, () => sendSavePoints(services, project, git));
  }
}

/** Network work with a spinner in the status bar. */
function withProgress<T>(title: string, body: () => Promise<T>): Thenable<T> {
  return vscode.window.withProgress(
    { location: vscode.ProgressLocation.Window, title },
    body,
  );
}

/** A remote that takes too long gets its own message. */
async function network<T>(
  services: Services,
  remote: string,
  body: () => Promise<T>,
): Promise<T> {
  try {
    return await body();
  } catch (error) {
    if (error instanceof GitSpawnError && error.reason === 'timeout') {
      services.log.warn(error.message);
      throw new UserError(
        `${capitalize(remote)} took too long to answer, so Scribbles stopped waiting. Nothing changed.`,
        [showOutputAction(services.log)],
      );
    }
    throw error;
  }
}

/** Sends the history to the upstream, never forcing. */
async function sendSavePoints(
  services: Services,
  project: Project,
  git: ProjectGit,
): Promise<void> {
  const failed = 'Scribbles could not send the save point.';
  const upstream = await withGitErrors(
    services.log,
    { projectKey: project.key, failed },
    () => git.core.upstream(),
  );
  if (!upstream) {
    services.log.info(
      `${project.title}: no upstream to send save points to; they stay on this computer.`,
    );
    return;
  }
  const remote = serverName(upstream.url);
  if (!(await git.core.isWholeRepo())) {
    const key = `${SEND_APPROVED}:${project.key}`;
    if (!services.context.workspaceState.get<boolean>(key)) {
      const approved = await services.prompter.confirm({
        message: `Send the save points of ${project.title} to ${remote}?`,
        detail: `${project.title} is part of a larger repository. Sending a save point sends that repository's whole history up to it, including changes outside the project folder that were made with git. Scribbles asks this once in this workspace.`,
        action: 'Send Save Points',
      });
      if (!approved) {
        showInfo(
          `The save point stays on this computer. To stop sending save points, set pushOnSavePoint to false in scribbles.yaml.`,
        );
        return;
      }
      await services.context.workspaceState.update(key, true);
    }
  }
  const result = await withProgress(`Sending save points to ${remote}…`, () =>
    // The timeout becomes its own message before the generic one.
    withGitErrors(services.log, { projectKey: project.key, failed }, () =>
      network(services, remote, () => git.core.push()),
    ),
  );
  // What went to the remote is no longer folded into the next save point.
  await services.git.refresh(git);
  switch (result.kind) {
    case 'pushed':
      showStatus(`Sent the save point to ${remote}`);
      return;
    case 'noUpstream':
      return;
    case 'failed':
      throw remoteError(services, project, remote, 'send', result);
  }
}

/**
 * Get Latest Changes, and pullOnOpen: fetch, then move forward only when
 * this computer has nothing the remote lacks and nothing is in the way.
 * Anything else changes nothing and says why. On open, the quiet
 * outcomes (nothing to get) say nothing.
 */
async function getLatestChanges(
  services: Services,
  project: Project,
  git: ProjectGit,
  { onOpen }: { onOpen: boolean },
): Promise<void> {
  const failed = 'Scribbles could not get the latest changes.';
  const upstream = await withGitErrors(
    services.log,
    { projectKey: project.key, failed },
    () => git.core.upstream(),
  );
  if (!upstream) {
    if (!onOpen) {
      showInfo(`${project.title} isn't connected to a server.`);
    }
    return;
  }
  const remote = serverName(upstream.url);
  if (unsavedInProject(project).length > 0) {
    if (onOpen) {
      services.log.info(
        `${project.title}: unsaved editors, so the latest changes were not fetched on open.`,
      );
      return;
    }
    throw new UserError(
      `Save the project's open editors first: the latest changes from ${remote} may change those files.`,
    );
  }
  const result = await withProgress(
    `Getting the latest changes from ${remote}…`,
    () =>
      withGitErrors(services.log, { projectKey: project.key, failed }, () =>
        network(services, remote, () =>
          git.write((core) => core.pull(), { files: true }),
        ),
      ),
  );
  const output = [showOutputAction(services.log)];
  switch (result.kind) {
    case 'fastForwarded':
      services.log.info(
        `${project.title}: moved forward from ${result.from || '(nothing)'} to ${result.to}.`,
      );
      showStatus(`Got the latest changes from ${remote}`);
      return;
    case 'upToDate':
      if (!onOpen) {
        showInfo(`${project.title} is up to date with ${remote}.`);
      }
      return;
    case 'ahead':
      if (!onOpen) {
        showInfo(
          `${capitalize(remote)} has nothing new. This computer has save points that ${remote} doesn't have yet.`,
        );
      }
      return;
    case 'noUpstream':
      if (!onOpen) {
        showInfo(`${project.title} isn't connected to a server.`);
      }
      return;
    case 'diverged':
      services.log.warn(
        `${project.title}: this computer and ${remote} both have changes the other lacks; nothing changed.`,
      );
      throw new UserError(
        `This computer and ${remote} both have save points that the other doesn't have, so Scribbles changed nothing. Combining them takes git itself: see 'Working on two computers' in the Scribbles documentation.`,
        output,
      );
    case 'blocked':
      services.log.warn(result.detail);
      throw new UserError(
        `Changes on this computer that are not in a save point yet are in the way of the latest changes from ${remote}, so Scribbles changed nothing.`,
        output,
      );
    case 'outside':
      services.log.warn(
        `${project.title}: the latest changes from ${remote} also change ${result.paths.join(', ')}.`,
      );
      throw new UserError(
        `The latest changes from ${remote} also change files outside the project folder, and Scribbles only changes the project folder, so it changed nothing. Get them with git itself.`,
        output,
      );
    case 'failed':
      throw remoteError(services, project, remote, 'get', result);
  }
}

/** A failed push or fetch, in plain words, with the details in the log. */
function remoteError(
  services: Services,
  project: Project,
  remote: string,
  action: 'send' | 'get',
  result: { problem: RemoteProblem; detail: string },
): UserError {
  services.log.warn(result.detail);
  const output = showOutputAction(services.log);
  switch (result.problem) {
    case 'rejected':
      return new UserError(
        `${capitalize(remote)} has newer changes than this computer, so the save point was not sent. It is safe on this computer.`,
        [
          {
            title: 'Get Latest Changes',
            run: () =>
              vscode.commands.executeCommand(
                'scribbles.getLatestChanges',
                project.key,
              ),
          },
          output,
        ],
      );
    case 'auth':
      return new UserError(
        `${capitalize(remote)} did not let git sign in, and Scribbles cannot ask for a password. Set up git to sign in without asking (a credential helper or an SSH key), then try again.`,
        [output],
      );
    case 'network':
      return new UserError(
        action === 'send'
          ? `Scribbles could not reach ${remote}, so the save point was not sent. It is safe on this computer and goes along with the next one.`
          : `Scribbles could not reach ${remote} to get the latest changes. Nothing changed.`,
        [output],
      );
    default:
      return new UserError(
        action === 'send'
          ? `Sending the save point to ${remote} failed. It is safe on this computer.`
          : `Getting the latest changes from ${remote} failed. Nothing changed.`,
        [output],
      );
  }
}

/** "github.com" stays as it is; "the server" starts a sentence as "The server". */
function capitalize(text: string): string {
  return text.startsWith('the ') ? `T${text.slice(1)}` : text;
}
