import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { waitFor } from '../helpers';

const EXTENSION_ID = 'lars-derichter.scribbles';

function getExtension(): vscode.Extension<unknown> {
  const extension = vscode.extensions.getExtension(EXTENSION_ID);
  assert.ok(extension, `${EXTENSION_ID} is not installed`);
  return extension;
}

suite('Smoke', () => {
  test('opens the basic fixture', () => {
    const folders = vscode.workspace.workspaceFolders ?? [];
    assert.equal(folders.length, 1);
    const [folder] = folders;
    assert.ok(folder);
    assert.equal(path.basename(folder.uri.fsPath), 'basic');
  });

  test('activates because the workspace contains scribbles.yaml', async () => {
    const extension = getExtension();
    await waitFor(() => extension.isActive, 10_000);
  });

  test('scribbles.hello returns the extension version', async () => {
    const { version } = getExtension().packageJSON as { version: string };
    const result =
      await vscode.commands.executeCommand<string>('scribbles.hello');
    assert.equal(result, version);
  });
});
