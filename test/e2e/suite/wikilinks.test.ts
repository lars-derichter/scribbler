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

suite('Wikilinks', () => {
  let api: TestApi;
  let dir: string;
  const file = (...parts: string[]) => path.join(dir, ...parts);

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('links');
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('the model knows what each scribble links to and from', () => {
    assert.deepEqual(api.links.targets(dir, 'open'), ['calm', 'the storm']);
    assert.deepEqual(api.links.targets(dir, 'calm'), [
      'cut',
      'nowhere',
      'the storm',
      'twin',
    ]);
    assert.deepEqual(api.links.backlinks(dir, 'open'), ['stor', 'char']);
    assert.deepEqual(api.links.backlinks(dir, 'stor'), ['open', 'calm']);
    // A trashed target still has its backlinks; ambiguous ones have none.
    assert.deepEqual(api.links.backlinks(dir, 'cut'), ['calm']);
    assert.deepEqual(api.links.backlinks(dir, 'twd'), []);
  });

  test('unsaved text changes the links as a words-only change', async () => {
    const document = await vscode.workspace.openTextDocument(
      file('draft', 'twin.md'),
    );
    await vscode.window.showTextDocument(document);
    await api.idle();
    const before = api.changes();
    const edit = new vscode.WorkspaceEdit();
    edit.insert(document.uri, new vscode.Position(2, 0), 'See [[Calm]].\n');
    assert.ok(await vscode.workspace.applyEdit(edit));
    await waitFor(() => api.links.targets(dir, 'twd').includes('calm'));
    await api.idle();
    assert.deepEqual(api.links.backlinks(dir, 'calm'), ['open', 'twd']);
    assert.equal(api.changes().all, before.all);
    await vscode.commands.executeCommand('workbench.action.files.revert');
    await waitFor(() => api.links.targets(dir, 'twd').length === 0);
  });

  test('a title changed on disk changes where links lead', async () => {
    fs.writeFileSync(file('draft', 'calm.md'), '# Calm Sea\n\nQuiet.\n');
    await waitFor(() => api.links.backlinks(dir, 'calm').length === 0);
    fs.writeFileSync(
      file('notes', 'characters.md'),
      '# Characters\n\nSee [[calm  sea]].\n',
    );
    await waitFor(() => api.links.backlinks(dir, 'calm').join() === 'char', {
      explain: () => api.links.targets(dir, 'char'),
    });
  });
});
