import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  copyFixture,
  findNode,
  getApi,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

suite('CriticMarkup word counts', () => {
  let api: TestApi;
  let dir: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const description = async (id: string) =>
    (await findNode(api, dir, id))?.description;

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('review');
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('the outline leaves deletions and comments out', async () => {
    // "The night was {++very ++}dark and {--quite --}cold." and its title.
    assert.equal(await description('open'), '8 words · 22 total');
    // A substitution counts its new side, a highlight its text, not the
    // comment: "The Storm The gale rose over the bay. She saw the light
    // at last."
    assert.equal(await description('stor'), '14 words');
    assert.equal(await description('calm'), '13 words');
  });

  test('the status bar counts as the outline does, while typing', async () => {
    const editor = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'the-storm.md')),
    );
    await waitFor(() => api.statusBar().text === '$(pencil) 14 words');
    await editor.edit((edit) =>
      edit.insert(
        new vscode.Position(2, 0),
        '{--Two words--} {++Three more words++} {>>not counted at all<<} ',
      ),
    );
    await waitFor(() => api.statusBar().text === '$(pencil) 17 words');
    await api.idle();
    assert.equal(await description('stor'), '17 words');
    await vscode.commands.executeCommand('workbench.action.files.revert');
    await waitFor(() => api.statusBar().text === '$(pencil) 14 words');
  });
});
