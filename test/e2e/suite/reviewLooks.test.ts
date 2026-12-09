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

suite('CriticMarkup colours', () => {
  let api: TestApi;
  let dir: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  /** What each look covers, as `look text`. */
  const shown = (uri: vscode.Uri) =>
    api.review.looks(uri).map((look) => `${look.look} ${look.text}`);

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('review');
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('each part of a mark has its look in a scribble', async () => {
    const uri = vscode.Uri.file(file('draft', 'the-storm.md'));
    await vscode.window.showTextDocument(uri);
    await waitFor(() => api.review.looks(uri).length > 0);
    assert.deepEqual(shown(uri), [
      'delimiter {~~',
      'deletion wind',
      'delimiter ~>',
      'insertion gale',
      'delimiter ~~}',
      'delimiter {==',
      'highlight the light',
      'delimiter ==}',
      'delimiter {>>',
      'comment @Ed: Which light?',
      'delimiter <<}',
    ]);
    assert.equal(api.review.looks(uri)[1]?.range, '2:7-2:11');
  });

  test('the looks follow typing', async () => {
    const editor = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'plain.md')),
    );
    const { uri } = editor.document;
    await editor.edit((edit) =>
      edit.insert(new vscode.Position(2, 0), '{--Gone--} {>>why<<} '),
    );
    await waitFor(() => shown(uri).includes('deletion Gone'));
    assert.deepEqual(shown(uri), [
      'delimiter {--',
      'deletion Gone',
      'delimiter --}',
      'delimiter {>>',
      'comment why',
      'delimiter <<}',
    ]);
    // A mark broken by typing is no longer drawn.
    await editor.edit((edit) => edit.delete(new vscode.Range(2, 7, 2, 10)));
    await waitFor(() => !shown(uri).includes('deletion Gone'));
    assert.deepEqual(shown(uri), [
      'delimiter {>>',
      'comment why',
      'delimiter <<}',
    ]);
    await vscode.commands.executeCommand('workbench.action.files.revert');
  });

  test('marks have their looks in the Scroll, markers aside', async () => {
    const element = api.element(dir, 'draft');
    const uri = await vscode.commands.executeCommand<vscode.Uri>(
      'scribbler.openScroll',
      element,
      [element],
    );
    await waitFor(() => shown(uri).includes('insertion one to add'));
    const looks = shown(uri).filter((look) => !look.startsWith('delimiter'));
    assert.deepEqual(looks, [
      'insertion very ',
      'deletion quite ',
      'deletion wind',
      'insertion gale',
      'highlight the light',
      'comment @Ed: Which light?',
      'comment Add a scene here',
      'deletion to cut',
      'insertion one to add',
    ]);
  });

  test('colours, warnings and the light bulb share one scan per version', async () => {
    const editor = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'calm.md')),
    );
    const { uri } = editor.document;
    await waitFor(() => shown(uri).includes('deletion to cut'));
    await waitFor(
      () => api.links.checked(uri)?.version === editor.document.version,
    );
    // The colours and the warnings read the same scan of this version.
    const before = api.review.scans(uri);
    assert.equal(before, 1);
    for (const character of [8, 9, 10]) {
      const at = new vscode.Position(4, character);
      const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>(
        'vscode.executeCodeActionProvider',
        uri,
        new vscode.Range(at, at),
      );
      assert.ok(actions.some((action) => action.title === 'Accept Change'));
    }
    assert.equal(api.review.scans(uri), before);
  });
});
