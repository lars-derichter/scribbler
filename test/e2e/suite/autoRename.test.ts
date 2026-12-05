import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  copyFixture,
  getApi,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

suite('Auto-rename on save', () => {
  let api: TestApi;
  let dir: string;
  const file = (...parts: string[]) => path.join(dir, ...parts);
  const files = vscode.workspace.getConfiguration('files');

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('basic');
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    await files.update(
      'autoSave',
      undefined,
      vscode.ConfigurationTarget.Global,
    );
    await files.update(
      'autoSaveDelay',
      undefined,
      vscode.ConfigurationTarget.Global,
    );
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('waits for a manual save when auto-save saves after a delay', async () => {
    const document = await vscode.workspace.openTextDocument(
      file('draft', 'calm.md'),
    );
    await vscode.window.showTextDocument(document, { preview: false });
    await files.update(
      'autoSave',
      'afterDelay',
      vscode.ConfigurationTarget.Global,
    );
    await files.update('autoSaveDelay', 100, vscode.ConfigurationTarget.Global);

    const edit = new vscode.WorkspaceEdit();
    edit.replace(document.uri, new vscode.Range(0, 2, 0, 6), 'Calm Sea');
    assert.ok(await vscode.workspace.applyEdit(edit));
    await waitFor(() => !document.isDirty);
    await api.idle();
    assert.ok(
      fs.existsSync(file('draft', 'calm.md')),
      'not renamed on auto-save',
    );

    await files.update('autoSave', 'off', vscode.ConfigurationTarget.Global);
    const more = new vscode.WorkspaceEdit();
    more.insert(document.uri, new vscode.Position(3, 0), 'Still flat.\n');
    assert.ok(await vscode.workspace.applyEdit(more));
    assert.ok(await document.save());
    await waitFor(() => fs.existsSync(file('draft', 'calm-sea.md')));
    assert.equal(fs.existsSync(file('draft', 'calm.md')), false);
  });

  test('the outline follows a scribble whose file was renamed', async () => {
    await vscode.commands.executeCommand('scribbles.outline.focus');
    await vscode.window.showTextDocument(
      vscode.Uri.file(file('notes', 'characters.md')),
    );
    await waitFor(() => api.selection().some((key) => key.endsWith('|char')));
    await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'calm-sea.md')),
    );
    await waitFor(() => api.selection().some((key) => key.endsWith('|calm')));
  });
});
