import * as vscode from 'vscode';
import { IDENTITY_HELP_URL } from '../../core/git/project';
import {
  GitCommandError,
  GitRefusal,
  GitSpawnError,
} from '../../core/git/runner';
import { UserError } from '../notify';

export const GIT_DOWNLOAD_URL = 'https://git-scm.com/downloads';

/** A message button that shows the Scribbles output channel. */
export function showOutputAction(log: vscode.LogOutputChannel): {
  title: string;
  run: () => unknown;
} {
  return { title: 'Show Output', run: () => log.show(true) };
}

/**
 * Turns a git problem into a message for the writer: a refusal says why
 * and what to do; anything else says that it failed, with the details in
 * the output channel.
 */
export function gitUserError(
  error: unknown,
  log: vscode.LogOutputChannel,
  options: { projectKey?: string; failed?: string } = {},
): unknown {
  if (error instanceof UserError) {
    return error;
  }
  if (error instanceof GitRefusal) {
    if (error.detail) {
      log.info(`Refused: ${error.detail}`);
    }
    switch (error.reason) {
      case 'noIdentity':
        return new UserError(error.message, [
          {
            title: 'How to Set Them',
            run: () =>
              vscode.env.openExternal(vscode.Uri.parse(IDENTITY_HELP_URL)),
          },
        ]);
      case 'notRepo':
        return new UserError(error.message, [
          {
            title: 'Start Tracking History',
            run: () =>
              vscode.commands.executeCommand(
                'scribbles.startTrackingHistory',
                options.projectKey,
              ),
          },
        ]);
      case 'notInstalled':
      case 'tooOld':
        return new UserError(error.message, [
          {
            title: 'Download Git',
            run: () =>
              vscode.env.openExternal(vscode.Uri.parse(GIT_DOWNLOAD_URL)),
          },
        ]);
      case 'moved':
      case 'noEarlierSavePoint':
      case 'alreadyRepo':
      case 'unbornHead':
      case 'ignoredInTheWay':
      case 'ignoredFiles':
      case 'busy':
        return new UserError(error.message);
      default:
        return new UserError(error.message, [showOutputAction(log)]);
    }
  }
  if (error instanceof GitCommandError || error instanceof GitSpawnError) {
    log.error(error.message);
    return new UserError(
      `${options.failed ?? 'The history could not be changed.'} See the output for details.`,
      [showOutputAction(log)],
      'error',
    );
  }
  return error;
}

/** Runs `body`, turning git problems into messages (see `gitUserError`). */
export async function withGitErrors<T>(
  log: vscode.LogOutputChannel,
  options: { projectKey?: string; failed?: string },
  body: () => Promise<T>,
): Promise<T> {
  try {
    return await body();
  } catch (error) {
    throw gitUserError(error, log, options);
  }
}
