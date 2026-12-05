import * as assert from 'node:assert/strict';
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

suite('Status bar word count', () => {
  let api: TestApi;
  let dir: string;
  let editor: vscode.TextEditor;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const bar = () => api.statusBar();

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('metadata');
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('shows the words of the active scribble', async () => {
    editor = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'scene-1.md')),
    );
    await waitFor(() => bar().visible && bar().text === '$(pencil) 6 words');
    assert.match(bar().tooltip, /\*\*Scene 1\*\*: 6 words/);
    assert.match(bar().tooltip, /Metadata: 30 words/);
    assert.match(bar().tooltip, /Today: 0 words/);
  });

  test('shows the progress toward a target', async () => {
    api.prompter.queue('1000');
    await vscode.commands.executeCommand('scribbles.setTarget');
    await waitFor(() => bar().text === '$(pencil) 6 / 1,000');
    assert.match(bar().tooltip, /6 words, 0% of 1,000 words/);
  });

  test('counts session words while typing', async () => {
    await editor.edit((edit) =>
      edit.insert(new vscode.Position(6, 0), 'Three more words. '),
    );
    await waitFor(() => bar().text === '$(pencil) 9 / 1,000');
    assert.match(bar().tooltip, /Today: \+3 words/);

    // The outline follows the active editor on every change; keep the
    // section selected to see the project overview.
    const follow = vscode.workspace.getConfiguration('scribbles.outline');
    await follow.update(
      'followActiveEditor',
      false,
      vscode.ConfigurationTarget.Global,
    );
    try {
      await vscode.commands.executeCommand('scribbles.outline.focus');
      await api.select(dir, 'draft');
      await waitFor(() => api.inspector.state().kind === 'project');
      const overview = api.inspector.state();
      assert.equal(overview.title, 'Metadata');
      assert.equal(overview.sessionWords, '+3');
      await api.inspector.post({
        type: 'setProjectTarget',
        projectKey: overview.projectKey,
        target: 'session',
        value: 100,
      });
      assert.equal(
        api.inspector.state().sessionProgress?.text,
        '3 / 100 words (3%)',
      );
    } finally {
      await follow.update(
        'followActiveEditor',
        undefined,
        vscode.ConfigurationTarget.Global,
      );
    }
    assert.match(bar().tooltip, /Today: \+3 words, 3% of 100 words/);
  });

  test('a removed word counts negative', async () => {
    await vscode.window.showTextDocument(editor.document);
    await vscode.commands.executeCommand('workbench.action.files.revert');
    await editor.edit((edit) => edit.delete(new vscode.Range(7, 0, 7, 5)));
    await waitFor(() => /Today: −1 word\b/.test(bar().tooltip));
    await vscode.commands.executeCommand('workbench.action.files.revert');
  });

  test('is hidden for other editors and when turned off', async () => {
    await vscode.window.showTextDocument(
      vscode.Uri.file(file('scribbles.yaml')),
    );
    await waitFor(() => !bar().visible);

    await vscode.window.showTextDocument(editor.document);
    await waitFor(() => bar().visible);
    const config = vscode.workspace.getConfiguration('scribbles.statusBar');
    await config.update('enabled', false, vscode.ConfigurationTarget.Global);
    try {
      await waitFor(() => !bar().visible);
    } finally {
      await config.update(
        'enabled',
        undefined,
        vscode.ConfigurationTarget.Global,
      );
    }
    await waitFor(() => bar().visible);
  });
});
