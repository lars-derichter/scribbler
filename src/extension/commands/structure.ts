/** Helpers shared by split and merge. */
import * as vscode from 'vscode';
import { compositeLabel, isComposite } from '../composite/compositeUri';
import { readTextToRewrite } from '../fsUtil';
import { showInfo, UserError } from '../notify';
import type { Project } from '../project/project';
import type { Services } from '../services';

/** The command that undoes the last split, merge or import. */
export const UNDO_COMMAND = 'scribbler.undoSplitOrMerge';

/**
 * Saves every document of `uris` that has unsaved changes: split and merge
 * work on the saved text. A file that is not UTF-8 on disk, or not saved as
 * UTF-8, is refused before anything is saved; a failed save stops the
 * operation before it changes anything.
 */
export async function saveFirst(uris: readonly vscode.Uri[]): Promise<void> {
  const keys = new Set(uris.map((uri) => uri.toString()));
  const dirty = vscode.workspace.textDocuments.filter(
    (document) => document.isDirty && keys.has(document.uri.toString()),
  );
  for (const document of dirty) {
    await readTextToRewrite(document.uri);
    if (document.encoding !== 'utf8' && document.encoding !== 'utf8bom') {
      throw new UserError(
        `${displayName(document.uri).replace(/^the /, 'The ')} is set to save as ${document.encoding}, not UTF-8; Scribbler won't rewrite it. Save it with the encoding UTF-8 first.`,
      );
    }
  }
  for (const document of dirty) {
    if (!(await document.save())) {
      throw new UserError(
        `Could not save ${displayName(document.uri)}, so Scribbler changed nothing. Save it, then try again.`,
      );
    }
  }
}

/** A document's name in messages: its path, or its Scrivenings label. */
function displayName(uri: vscode.Uri): string {
  return isComposite(uri)
    ? `the Scrivenings view '${compositeLabel(uri)}'`
    : vscode.workspace.asRelativePath(uri, false);
}

/** Shows the outcome of a split or merge with an Undo button. */
export function offerUndo(
  project: Project,
  snapshotId: number,
  message: string,
): void {
  showInfo(message, [
    {
      title: 'Undo',
      run: () =>
        vscode.commands.executeCommand(UNDO_COMMAND, project.key, snapshotId),
    },
  ]);
}

export function plural(count: number, word = 'scribble'): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** Selects a scribble in the outline when it is visible; never fails. */
export async function selectQuietly(
  services: Services,
  project: Project,
  nodeId: string,
): Promise<void> {
  await services.outline.select(project, nodeId).then(undefined, () => false);
}
