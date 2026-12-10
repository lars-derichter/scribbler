import * as vscode from 'vscode';
import {
  displayUrl,
  type RemoteProblem,
  sendConsentKey,
  serverName,
} from '../../core/git/parse';
import { GitSpawnError } from '../../core/git/runner';
import { parseCompositeUri } from '../composite/compositeUri';
import { showOutputAction, withGitErrors } from '../git/gitErrors';
import type { ProjectGit } from '../git/projectGit';
import { guard, saveAction, showInfo, showStatus, UserError } from '../notify';
import type { Project } from '../project/project';
import { registerCommand, type Services } from '../services';
import { gitProject, readyGit } from './gitCommands';
import { connectActions, signInAgainAction } from './connectCommands';
import { unsavedInProject } from './savePointCommands';

export function registerRemoteCommands(services: Services): void {
  registerCommand(services, 'scribbler.sendSavePoints', async (arg) => {
    const project = await gitProject(services, arg);
    const git = await readyGit(services, project);
    await sendLatestSavePoint(services, project, git);
  });
  registerCommand(services, 'scribbler.getLatestChanges', async (arg) => {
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

/** A save point just made: its commit and the branch it is on. */
export interface MadeSavePoint {
  sha: string;
  branch: string;
}

/**
 * After a save point: sends it to the remote when the project asks for
 * that (`git: pushOnSavePoint`), in the background.
 */
export function afterSavePoint(
  services: Services,
  project: Project,
  git: ProjectGit,
  made: MadeSavePoint,
): void {
  if (project.manifest?.git.pushOnSavePoint) {
    background(services, () => sendSavePoint(services, project, git, made));
  }
}

/** Network work with a spinner in the status bar. */
export function withProgress<T>(
  title: string,
  body: () => Promise<T>,
): Thenable<T> {
  return vscode.window.withProgress(
    { location: vscode.ProgressLocation.Window, title },
    body,
  );
}

/** A remote that takes too long gets its own message. */
export async function network<T>(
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
        `${capitalize(remote)} took too long to answer, so Scribbler stopped waiting. Nothing changed.`,
        [showOutputAction(services.log)],
      );
    }
    throw error;
  }
}

/** The address and branch a send goes to, as the consent remembers them. */
export interface SendTarget {
  pushUrl: string;
  remoteRef: string;
}

/**
 * Whether sending from this project may go ahead: always for a project
 * that is its whole repository; for one inside a larger repository only
 * after the writer said yes for this address and branch, once per
 * workspace. Only a yes is remembered: Escape is no lasting no.
 */
export async function mayAffectWholeRepository(
  services: Services,
  project: Project,
  git: ProjectGit,
  target: SendTarget,
): Promise<boolean> {
  if (await git.core.isWholeRepo()) {
    return true;
  }
  // A different address or branch is a different question.
  const key = sendConsentKey(project.key, target.pushUrl, target.remoteRef);
  if (services.context.workspaceState.get<boolean>(key)) {
    return true;
  }
  const remote = serverName(target.pushUrl);
  const approved = await services.prompter.confirm({
    message: `Send the save points of ${project.title} to ${remote}?`,
    detail: `${project.title} is part of a larger repository. Sending a save point sends that repository's whole history up to it, including changes outside the project folder that were made with git. It goes to ${displayUrl(target.pushUrl)}, branch ${shortRef(target.remoteRef)}. Scribbler asks this once in this workspace for each address and branch.`,
    action: 'Send Save Points',
  });
  if (approved) {
    await services.context.workspaceState.update(key, true);
  }
  return approved;
}

/**
 * Send Save Points: the newest save point on this branch, with the
 * history below it. Never an autosave: those are folded into the next
 * save point, which only works while they are on this computer alone.
 */
async function sendLatestSavePoint(
  services: Services,
  project: Project,
  git: ProjectGit,
): Promise<void> {
  const failed = 'Scribbler could not send the save point.';
  const errors = { projectKey: project.key, failed };
  const upstream = await withGitErrors(services.log, errors, () =>
    git.core.upstream(),
  );
  if (!upstream) {
    throw new UserError(
      `${project.title} isn't connected to a server.`,
      connectActions(project),
    );
  }
  const [newest] = await withGitErrors(services.log, errors, () =>
    git.core.newestSavePoints(1),
  );
  const createSavePoint = {
    title: 'Create Save Point…',
    run: () =>
      vscode.commands.executeCommand('scribbler.createSavePoint', project.key),
  };
  if (!newest) {
    throw new UserError(`${project.title} has no save points to send yet.`, [
      createSavePoint,
    ]);
  }
  const remote = serverName(upstream.pushUrl);
  if (await git.core.sent(newest.sha, upstream)) {
    const head = await git.core.head();
    if (head !== newest.sha || git.state.changes > 0) {
      showInfo(
        `${capitalize(remote)} has the latest save point of ${project.title} already. Changes since then go along with the next save point.`,
        [createSavePoint],
      );
    } else {
      showInfo(
        `${capitalize(remote)} has the latest save point of ${project.title} already.`,
      );
    }
    return;
  }
  await sendSavePoint(
    services,
    project,
    git,
    { sha: newest.sha, branch: upstream.branch },
    { manual: true },
  );
}

/**
 * Sends the save point `made` to the upstream of its branch, never forcing:
 * that commit (with the history below it) and to the push address the
 * message names, even when HEAD moved on meanwhile.
 */
async function sendSavePoint(
  services: Services,
  project: Project,
  git: ProjectGit,
  made: MadeSavePoint,
  { manual = false }: { manual?: boolean } = {},
): Promise<void> {
  const failed = 'Scribbler could not send the save point.';
  const upstream = await withGitErrors(
    services.log,
    { projectKey: project.key, failed },
    () => git.core.upstream(made.branch),
  );
  if (!upstream) {
    services.log.info(
      `${project.title}: no upstream to send save points to; they stay on this computer.`,
    );
    return;
  }
  const remote = serverName(upstream.pushUrl);
  if (!(await mayAffectWholeRepository(services, project, git, upstream))) {
    showInfo(
      manual
        ? 'The save point stays on this computer.'
        : 'The save point stays on this computer. To stop sending save points, set pushOnSavePoint to false in scribbler.yaml.',
    );
    return;
  }
  const result = await withProgress(`Sending save points to ${remote}…`, () =>
    // The timeout becomes its own message before the generic one.
    withGitErrors(services.log, { projectKey: project.key, failed }, () =>
      network(services, remote, () => git.core.push(made.sha, upstream)),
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
    case 'changed':
      throw new UserError(
        `Where ${project.title} sends its save points changed while Scribbler was getting ready to send, so the save point was not sent. It is safe on this computer; it goes along with the next save point.`,
      );
    case 'failed':
      throw await remoteError(services, project, remote, 'send', result, git);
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
  const failed = 'Scribbler could not get the latest changes.';
  const upstream = await withGitErrors(
    services.log,
    { projectKey: project.key, failed },
    () => git.core.upstream(),
  );
  if (!upstream) {
    if (!onOpen) {
      showInfo(
        `${project.title} isn't connected to a server.`,
        connectActions(project),
      );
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
  // Editors can get unsaved changes while the fetch runs: checked again
  // right before the files change.
  let unsaved: vscode.Uri[] = [];
  const result = await withProgress(
    `Getting the latest changes from ${remote}…`,
    () =>
      withGitErrors(services.log, { projectKey: project.key, failed }, () =>
        network(services, remote, () =>
          git.write(
            (core) =>
              core.pull({
                beforeApply: () => {
                  unsaved = unsavedInProject(project);
                  return unsaved.length === 0;
                },
              }),
            { files: true },
          ),
        ),
      ),
  );
  const output = [showOutputAction(services.log)];
  switch (result.kind) {
    case 'stopped': {
      const names = unsavedNames(project, unsaved);
      services.log.info(
        `${project.title}: ${names} got unsaved changes while the latest changes from ${remote} were downloading, so no files changed; the next Get Latest Changes applies them.`,
      );
      // On open too: the writer is typing and expects the latest text.
      const one = unsaved.length === 1;
      throw new UserError(
        `${names.replace(/^a /, 'A ')} got unsaved changes while Scribbler was getting the latest changes from ${remote}, so it changed no files. Save ${one ? 'it' : 'them'}, then get the latest changes again.`,
        [
          saveAction(unsaved),
          {
            title: 'Get Latest Changes',
            run: () =>
              vscode.commands.executeCommand(
                'scribbler.getLatestChanges',
                project.key,
              ),
          },
        ],
      );
    }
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
        `This computer and ${remote} both have save points that the other doesn't have, so Scribbler changed nothing. Combining them takes git itself: see 'Working on two computers' in the Scribbler documentation.`,
        output,
      );
    case 'blocked':
      services.log.warn(result.detail);
      throw new UserError(
        `Changes on this computer that are not in a save point yet are in the way of the latest changes from ${remote}, so Scribbler changed nothing.`,
        output,
      );
    case 'outside':
      services.log.warn(
        `${project.title}: the latest changes from ${remote} also change ${result.paths.join(', ')}.`,
      );
      throw new UserError(
        `The latest changes from ${remote} also change files outside the project folder, and Scribbler only changes the project folder, so it changed nothing. Get them with git itself.`,
        output,
      );
    case 'failed':
      throw await remoteError(services, project, remote, 'get', result, git);
  }
}

/**
 * Unsaved editors by name: scribbles by quoted title, a Scroll as such,
 * other files by path. `'Storm', 'Calm' and notes.txt`.
 */
function unsavedNames(project: Project, uris: readonly vscode.Uri[]): string {
  const names = [
    ...new Set(
      uris.map((uri) => {
        const scribble = project.findByUri(uri);
        if (scribble) {
          return `'${scribble.title}'`;
        }
        return parseCompositeUri(uri)
          ? 'a Scroll'
          : vscode.workspace.asRelativePath(uri, false);
      }),
    ),
  ];
  const last = names.pop() ?? '';
  return names.length > 0 ? `${names.join(', ')} and ${last}` : last;
}

/** A failed push or fetch, in plain words, with the details in the log. */
async function remoteError(
  services: Services,
  project: Project,
  remote: string,
  action: 'send' | 'get',
  result: { problem: RemoteProblem; detail: string },
  git: ProjectGit,
): Promise<UserError> {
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
                'scribbler.getLatestChanges',
                project.key,
              ),
          },
          output,
        ],
      );
    case 'auth':
      if ((await git.core.signIn().catch(() => undefined)) === 'github') {
        return new UserError(
          `${capitalize(remote)} did not let git sign in with your GitHub account in VS Code. Sign in again, then try again.`,
          [
            signInAgainAction(services, () =>
              vscode.commands.executeCommand(
                action === 'send'
                  ? 'scribbler.sendSavePoints'
                  : 'scribbler.getLatestChanges',
                project.key,
              ),
            ),
            output,
          ],
        );
      }
      return new UserError(
        `${capitalize(remote)} did not let git sign in, and Scribbler cannot ask for a password. Set up git to sign in without asking (a credential helper or an SSH key), then try again.`,
        [output],
      );
    case 'network':
      return new UserError(
        action === 'send'
          ? `Scribbler could not reach ${remote}, so the save point was not sent. It is safe on this computer and goes along with the next one.`
          : `Scribbler could not reach ${remote} to get the latest changes. Nothing changed.`,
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
/** `refs/heads/main` as `main`. */
function shortRef(ref: string): string {
  return ref.replace(/^refs\/heads\//, '');
}

export function capitalize(text: string): string {
  return text.startsWith('the ') ? `T${text.slice(1)}` : text;
}
