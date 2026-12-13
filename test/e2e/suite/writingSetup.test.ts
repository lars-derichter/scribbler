import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  emptyFolder,
  getApi,
  projectAt,
  read,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

suite('Wrap width', () => {
  let api: TestApi;
  let dir: string;

  suiteSetup(async () => {
    api = await getApi();
    dir = emptyFolder('wrapped');
    await addFolder(dir);
    api.prompter.queue('Wrapped');
    await vscode.commands.executeCommand('scribbler.createProject');
    await waitFor(() => projectAt(api, dir) !== undefined);
    await closeAllEditors();
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  setup(() => {
    assert.equal(api.prompter.pending(), 0, 'answers left from a test');
  });

  test('Set Wrap Width changes scribbler.yaml and .editorconfig', async () => {
    await vscode.window.showTextDocument(
      vscode.Uri.file(path.join(dir, 'draft', 'untitled.md')),
    );
    api.prompter.queue('60');
    await vscode.commands.executeCommand('scribbler.setWrapWidth');
    await api.idle();
    assert.equal(api.prompter.pending(), 0);
    assert.match(read(path.join(dir, 'scribbler.yaml')), /^wrap: 60$/m);
    assert.match(
      read(path.join(dir, '.editorconfig')),
      /^\[\*\.md\]\nmax_line_length = 60\n$/m,
    );
  });

  test('cancelling leaves the width as it was', async () => {
    api.prompter.queue(undefined);
    await vscode.commands.executeCommand('scribbler.setWrapWidth');
    assert.match(read(path.join(dir, 'scribbler.yaml')), /^wrap: 60$/m);
  });
});

suite('Zen mode', () => {
  let api: TestApi;
  let dir: string;

  suiteSetup(async () => {
    api = await getApi();
    dir = emptyFolder('zen');
    await addFolder(dir);
    api.prompter.queue('Zen');
    await vscode.commands.executeCommand('scribbler.createProject');
    await waitFor(() => projectAt(api, dir) !== undefined);
  });

  suiteTeardown(async () => {
    await vscode.commands.executeCommand('workbench.action.exitZenMode');
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('enters and leaves Zen mode, with and without arguments', async () => {
    // Extensions can't read inZenMode, so this only checks that every form
    // runs; that exit then toggle enters Zen is VS Code's own behaviour.
    try {
      await vscode.commands.executeCommand('scribbler.toggleZenMode', {
        zen: true,
      });
      await vscode.commands.executeCommand('scribbler.toggleZenMode', {
        zen: true,
      });
      await vscode.commands.executeCommand('scribbler.toggleZenMode');
      await vscode.commands.executeCommand('scribbler.toggleZenMode', {
        zen: false,
      });
    } finally {
      await vscode.commands.executeCommand('workbench.action.exitZenMode');
    }
    assert.equal(api.prompter.pending(), 0);
  });
});
