import * as vscode from 'vscode';
import { exportKind } from '../../core/exportFiles';
import { openFile } from '../editors';
import { baseName } from '../fsUtil';
import { UserError } from '../notify';

/**
 * Test hook (e2e only): what opens a file outside VS Code. A test never
 * starts a program on the machine it runs on.
 */
export const openerHooks: {
  external?: (uri: vscode.Uri) => Promise<boolean>;
} = {};

/**
 * Opens an export: markdown in an editor, anything else in the program the
 * system opens such a file with. On a remote (SSH, WSL) that program is on
 * another computer than the file, so VS Code shows it as well as it can.
 */
export async function openExport(uri: vscode.Uri): Promise<void> {
  if (exportKind(uri.path).id === 'markdown') {
    await openFile(uri, { preview: true });
    return;
  }
  if (vscode.env.remoteName !== undefined) {
    await vscode.commands.executeCommand('vscode.open', uri);
    return;
  }
  const open = openerHooks.external ?? ((target) => openExternal(target));
  if (!(await open(uri))) {
    throw new UserError(
      `No program opened ${baseName(uri)}. Show it in its folder to open it from there.`,
      [{ title: 'Show in Folder', run: () => showInFolder(uri) }],
    );
  }
}

async function openExternal(uri: vscode.Uri): Promise<boolean> {
  return vscode.env.openExternal(uri);
}

/** Shows a file in the Finder, the File Explorer or the file manager. */
export async function showInFolder(uri: vscode.Uri): Promise<void> {
  await vscode.commands.executeCommand('revealFileInOS', uri);
}
