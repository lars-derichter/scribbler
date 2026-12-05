import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  copyFixture,
  findNode,
  getApi,
  read,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

suite('Word counts and targets', () => {
  let api: TestApi;
  let dir: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const description = async (id: string) => {
    const node = await findNode(api, dir, id);
    assert.ok(node, `no outline node ${id}`);
    return node.description;
  };

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('metadata');
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('scribbles with children show the total, sections their words', async () => {
    assert.equal(await description('ch1'), '4 words · 17 total');
    assert.equal(await description('ch2'), '5 words · 9 total · excluded');
    assert.equal(await description('sc1'), '6 words');
    assert.equal(await description('draft'), '26 words');
    assert.equal(await description('notes'), '4 words');
    assert.equal(await description('trash'), undefined);
  });

  test('a target shows the progress toward it', async () => {
    api.prompter.queue('1000');
    await vscode.commands.executeCommand(
      'scribbles.setTarget',
      api.element(dir, 'sc1'),
    );
    await api.idle();
    assert.equal(await description('sc1'), '6 / 1,000 words');
    const node = await findNode(api, dir, 'sc1');
    assert.match(node?.tooltip ?? '', /6 words, 0% of 1,000 words/);
    assert.match(
      (await findNode(api, dir, 'ch1'))?.tooltip ?? '',
      /17 words including children/,
    );
  });

  test('counts follow unsaved text while typing', async () => {
    const uri = vscode.Uri.file(file('draft', 'scene-3.md'));
    const editor = await vscode.window.showTextDocument(uri);
    await api.idle();
    const before = api.changes();
    await editor.edit((edit) =>
      edit.insert(new vscode.Position(2, 0), 'Three more words. '),
    );
    await waitFor(
      async () => (await description('sc3')) === '7 words · excluded',
    );
    assert.equal(await description('ch2'), '5 words · 12 total · excluded');
    // Only the counts changed: no whole-project change.
    assert.equal(api.changes().all, before.all);
    assert.ok(api.changes().words > before.words);

    // Front matter typed by hand is a whole change.
    await editor.edit((edit) =>
      edit.insert(new vscode.Position(0, 0), '---\nstatus: final\n---\n'),
    );
    await waitFor(() => api.changes().all === before.all + 1);
    assert.equal(
      read(file('draft', 'scene-3.md')),
      '# Scene 3\n\nBen arrives.\n',
    );

    await vscode.commands.executeCommand('workbench.action.files.revert');
    await waitFor(
      async () => (await description('sc3')) === '4 words · excluded',
    );
  });
});
