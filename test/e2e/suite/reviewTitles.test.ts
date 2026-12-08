import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  copyFixture,
  getApi,
  read,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

suite('CriticMarkup in title headings', () => {
  let api: TestApi;
  let dir: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const calmTitle = () =>
    api
      .projects()
      .find((project) => project.folder === dir)
      ?.sections[0]?.children.find((node) => node.id === 'calm');
  const linkMessages = () =>
    api.messages.filter((message) => /^Updated \d+ links?/.test(message.text));

  suiteSetup(async () => {
    api = await getApi();
  });

  setup(async () => {
    dir = copyFixture('review');
    fs.writeFileSync(
      file('draft', 'plain.md'),
      '# Plain\n\nSee [[Calm]] now.\n',
    );
    await addFolder(dir);
  });

  teardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('a suggestion or comment in the title renames nothing; accepting does', async () => {
    const before = linkMessages().length;
    const editor = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'calm.md')),
    );
    editor.selection = new vscode.Selection(0, 2, 0, 6);
    api.prompter.queue('Better title?');
    await vscode.commands.executeCommand('scribbler.addComment');
    assert.equal(
      editor.document.lineAt(0).text,
      '# {==Calm==}{>>Better title?<<}',
    );
    assert.ok(await editor.document.save());
    await api.idle();
    assert.equal(calmTitle()?.title, 'Calm');
    assert.equal(calmTitle()?.file, 'calm.md');

    // A pending substitution is not the title either.
    await editor.edit((edit) =>
      edit.replace(editor.document.lineAt(0).range, '# {~~Calm~>Still Sea~~}'),
    );
    assert.ok(await editor.document.save());
    await api.idle();
    assert.equal(calmTitle()?.title, 'Calm');
    assert.equal(calmTitle()?.file, 'calm.md');
    assert.equal(
      read(file('draft', 'plain.md')),
      '# Plain\n\nSee [[Calm]] now.\n',
    );
    assert.equal(linkMessages().length, before);

    // Accepted, it is the title: the file is renamed and links follow.
    editor.selection = new vscode.Selection(0, 5, 0, 5);
    await vscode.commands.executeCommand('scribbler.acceptChange');
    assert.equal(editor.document.lineAt(0).text, '# Still Sea');
    assert.ok(await editor.document.save());
    await waitFor(() => fs.existsSync(file('draft', 'still-sea.md')));
    await waitFor(() =>
      read(file('draft', 'plain.md')).includes('See [[Still Sea]] now.'),
    );
    await api.idle();
    assert.equal(calmTitle()?.title, 'Still Sea');
    assert.equal(fs.existsSync(file('draft', 'calm.md')), false);
  });
});
