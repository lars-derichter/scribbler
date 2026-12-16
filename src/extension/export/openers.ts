import { execFile, spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import * as os from 'node:os';
import * as vscode from 'vscode';
import { exportKind } from '../../core/exportFiles';
import { findWord, wordCommand } from '../../core/wordApp';
import { openFile } from '../editors';
import { baseName } from '../fsUtil';
import { UserError } from '../notify';

/**
 * Test hook (e2e only): what opens a file outside VS Code. A test never
 * starts a program on the machine it runs on. In test mode Word counts as
 * installed while `word` is set.
 */
export const openerHooks: {
  external?: (uri: vscode.Uri) => Promise<boolean>;
  word?: (uri: vscode.Uri) => Promise<void>;
} = {};

/** Where Word is on this computer, once `lookForWord` has looked. */
let word: Promise<string | undefined> = Promise.resolve(undefined);

/**
 * Looks for Word, once per session, and sets the context key that shows
 * Open in Word. Not on a remote (SSH, WSL): the extension runs there, and
 * Word and the writer's screen are somewhere else.
 */
export function lookForWord(testMode: boolean): void {
  if (testMode || vscode.env.remoteName !== undefined) {
    return;
  }
  word = findWord({
    platform: process.platform,
    env: process.env,
    home: os.homedir(),
    exists: (file) =>
      access(file).then(
        () => true,
        () => false,
      ),
    run: (file, args) =>
      new Promise((resolve) => {
        execFile(
          file,
          [...args],
          { timeout: 10_000, windowsHide: true },
          (error, stdout) => resolve(error ? undefined : stdout),
        );
      }),
  }).catch(() => undefined);
  void word.then((found) =>
    vscode.commands.executeCommand(
      'setContext',
      'scribbler.word.available',
      found !== undefined,
    ),
  );
}

/** Whether Open in Word can work here. */
export async function hasWord(): Promise<boolean> {
  return openerHooks.word !== undefined || (await word) !== undefined;
}

/** Opens a document in Word itself, whatever opens such files by default. */
export async function openInWord(uri: vscode.Uri): Promise<void> {
  if (openerHooks.word) {
    await openerHooks.word(uri);
    return;
  }
  const open = { title: 'Open', run: () => openExport(uri) };
  const found = await word;
  if (found === undefined) {
    throw new UserError(
      'Scribbler did not find Microsoft Word on this computer.',
      [open],
    );
  }
  const { file, args } = wordCommand(process.platform, found, uri.fsPath);
  try {
    await start(file, args);
  } catch (error) {
    throw new UserError(
      `Word did not open ${baseName(uri)}: ${error instanceof Error ? error.message : String(error)}`,
      [open],
    );
  }
}

/**
 * Starts a program that lives on by itself: closing VS Code leaves it. On
 * macOS `open` ends at once and its exit code says whether it worked; Word
 * itself runs until the writer quits it, so there starting it is enough.
 */
function start(file: string, args: readonly string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, [...args], { detached: true, stdio: 'ignore' });
    child.once('error', reject);
    if (process.platform === 'darwin') {
      child.once('exit', (code) =>
        code === 0
          ? resolve()
          : reject(new Error(`open ended with exit code ${code}`)),
      );
    } else {
      child.once('spawn', resolve);
    }
    child.unref();
  });
}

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
