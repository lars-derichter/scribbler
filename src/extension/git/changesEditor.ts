import * as vscode from 'vscode';
import type { FileChange } from '../../core/git/parse';
import { versionUri } from './versions';

/**
 * One file in a changes editor: its version on each side. Every path is
 * the project's (`git diff -- .` run in the project folder), so `label`
 * is the path below the project folder.
 */
export interface ShownFile {
  /** Path relative to the project folder. */
  label: string;
  original: vscode.Uri;
  modified: vscode.Uri;
}

/** The changes editors opened so far, oldest first (test hook). */
export const shownChanges: { title: string; files: ShownFile[] }[] = [];

/**
 * The files of a changes editor between commit `from` (undefined: an empty
 * project) and commit `to` (undefined: the files on disk, unsaved editor
 * text included, as editors show it). A side where the file does not exist
 * is an empty version.
 */
export function changedFiles(options: {
  projectKey: string;
  /** The project folder, as the workspace knows it. */
  folder: vscode.Uri;
  /** The project folder's path in the repository, with a trailing slash. */
  prefix: string;
  from: string | undefined;
  to: string | undefined;
  changes: readonly FileChange[];
  fromLabel?: string;
  toLabel?: string;
}): ShownFile[] {
  const { projectKey, folder, prefix, from, to, changes } = options;
  const version = (sha: string | undefined, path: string, label?: string) =>
    versionUri({ projectKey, sha: sha ?? '', path, label });
  return changes.map((change) => {
    const label = change.path.startsWith(prefix)
      ? change.path.slice(prefix.length)
      : change.path;
    const original =
      change.status === 'added'
        ? version(undefined, change.path)
        : version(from, change.path, options.fromLabel);
    let modified: vscode.Uri;
    if (change.status === 'deleted') {
      modified = version(undefined, change.path);
    } else if (to) {
      modified = version(to, change.path, options.toLabel);
    } else {
      modified = vscode.Uri.joinPath(folder, ...label.split('/'));
    }
    return { label, original, modified };
  });
}

/** Opens the multi-file changes editor. */
export async function showChanges(
  title: string,
  files: ShownFile[],
  folder: vscode.Uri,
): Promise<void> {
  shownChanges.push({ title, files });
  await vscode.commands.executeCommand(
    'vscode.changes',
    title,
    files.map((file) => [
      vscode.Uri.joinPath(folder, ...file.label.split('/')),
      file.original,
      file.modified,
    ]),
  );
}
