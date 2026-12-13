import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  emptyFolder,
  getApi,
  projectAt,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

suite('The Scribbler view on a first open', () => {
  let api: TestApi;
  let dir: string;

  const showExplorer = async () => {
    await vscode.commands.executeCommand('workbench.view.explorer');
    await waitFor(() => !api.outlineVisible());
  };

  suiteSetup(async () => {
    api = await getApi();
    dir = emptyFolder('first-open');
    fs.writeFileSync(
      path.join(dir, 'scribbler.yaml'),
      'version: 1\ntitle: First Open\nsections:\n  - { id: draft, title: Draft, folder: draft, children: [] }\n',
    );
    fs.mkdirSync(path.join(dir, 'draft'));
  });

  suiteTeardown(async () => {
    await removeFolder(dir);
    await vscode.commands.executeCommand('workbench.view.extension.scribbler');
  });

  test('shows when a project first opens in the workspace', async () => {
    await showExplorer();
    await addFolder(dir);
    await waitFor(() => projectAt(api, dir) !== undefined);
    await waitFor(() => api.outlineVisible());
  });

  test('stays away the next time: the side bar is left as it was', async () => {
    await showExplorer();
    await removeFolder(dir);
    await waitFor(() => projectAt(api, dir) === undefined);
    await addFolder(dir);
    await waitFor(() => projectAt(api, dir) !== undefined);
    await api.idle();
    // Give a reveal, if one were coming, the time the first test needed.
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal(api.outlineVisible(), false);
  });
});
