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

suite('CriticMarkup warnings', () => {
  let api: TestApi;
  let dir: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const warnings = (uri: vscode.Uri) =>
    vscode.languages
      .getDiagnostics(uri)
      .filter((diagnostic) => diagnostic.source === 'Scribbler')
      .map(
        (diagnostic) =>
          `${diagnostic.range.start.line}:${diagnostic.range.start.character}-${diagnostic.range.end.character} ${diagnostic.code as string} ${diagnostic.severity}`,
      );
  /** Waits until the warnings of the document's version are worked out. */
  const checked = (document: vscode.TextDocument) =>
    waitFor(() => {
      const check = api.links.checked(document.uri);
      return check?.shown === true && check.version === document.version;
    });

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('review');
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  // A test that fails halfway must not leave its edits to the next one.
  teardown(async () => {
    for (const document of vscode.workspace.textDocuments) {
      if (document.isDirty) {
        await vscode.window.showTextDocument(document);
        await vscode.commands.executeCommand('workbench.action.files.revert');
      }
    }
  });

  test('marks that are not closed get a warning on their opening', async () => {
    const editor = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'plain.md')),
    );
    const { document } = editor;
    await checked(document);
    assert.deepEqual(warnings(document.uri), []);
    await editor.edit((edit) =>
      edit.insert(
        new vscode.Position(2, 0),
        '{++open\n\nclosed++} {~~no separator~~} {--a {==b==} c--} ',
      ),
    );
    await checked(document);
    const warning = vscode.DiagnosticSeverity.Warning;
    assert.deepEqual(warnings(document.uri), [
      `2:0-3 unclosed-critic-mark ${warning}`,
      `4:10-13 critic-substitution-without-separator ${warning}`,
      `4:29-32 nested-critic-mark ${warning}`,
    ]);
    const [first] = vscode.languages.getDiagnostics(document.uri);
    assert.match(first?.message ?? '', /This \{\+\+ has no \+\+\}/);
    // Closing the mark mends it.
    await editor.edit((edit) =>
      edit.replace(new vscode.Range(3, 0, 3, 0), 'x++}'),
    );
    await checked(document);
    assert.equal(
      warnings(document.uri).filter((line) => line.includes('unclosed')).length,
      0,
    );
    await vscode.commands.executeCommand('workbench.action.files.revert');
    await checked(document);
    assert.deepEqual(warnings(document.uri), []);
  });

  test('the warnings stay when wikilink features are off', async () => {
    const config = vscode.workspace.getConfiguration('scribbler');
    await config.update(
      'wikilinks.enabled',
      false,
      vscode.ConfigurationTarget.Global,
    );
    try {
      const editor = await vscode.window.showTextDocument(
        vscode.Uri.file(file('draft', 'plain.md')),
      );
      await editor.edit((edit) =>
        edit.insert(new vscode.Position(2, 0), '[[Nowhere]] {>>open '),
      );
      await checked(editor.document);
      assert.deepEqual(
        warnings(editor.document.uri).map((line) => line.split(' ')[1]),
        ['unclosed-critic-mark'],
      );
      await vscode.commands.executeCommand('workbench.action.files.revert');
    } finally {
      await config.update(
        'wikilinks.enabled',
        undefined,
        vscode.ConfigurationTarget.Global,
      );
    }
  });

  test('a Scroll gets warnings, a scribble in the Trash none', async () => {
    const element = api.element(dir, 'calm');
    const uri = await vscode.commands.executeCommand<vscode.Uri>(
      'scribbler.openScroll',
      element,
      [element],
    );
    const editor = vscode.window.activeTextEditor;
    assert.equal(editor?.document.uri.toString(), uri.toString());
    await editor.edit((edit) =>
      edit.insert(new vscode.Position(1, 6), ' {==open highlight'),
    );
    await checked(editor.document);
    assert.deepEqual(
      warnings(uri).map((line) => line.split(' ').slice(0, 2).join(' ')),
      ['1:7-10 unclosed-critic-mark'],
    );
    await vscode.commands.executeCommand('workbench.action.files.revert');

    const trash = await vscode.window.showTextDocument(
      vscode.Uri.file(file('trash', 'cut.md')),
    );
    await trash.edit((edit) =>
      edit.insert(new vscode.Position(2, 0), '{--open '),
    );
    await checked(trash.document);
    assert.deepEqual(warnings(trash.document.uri), []);
    await vscode.commands.executeCommand('workbench.action.files.revert');
  });
});
