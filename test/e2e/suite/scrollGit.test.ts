import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  copyFixture,
  getApi,
  git,
  GIT_TIMEOUT,
  read,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

const STORM = '# The Storm\n\nRain hit the deck.\n\nThe mast held.\n';

suite('The Scroll and save points', function () {
  this.timeout(GIT_TIMEOUT);
  let api: TestApi;
  let dir: string;
  let start: string;
  const file = (...parts: string[]) => path.join(dir, ...parts);
  const lastMessage = () => api.messages[api.messages.length - 1];
  const sha = (subject: string) =>
    git(dir, 'log', '--format=%H %s')
      .split('\n')
      .find((line) => line.slice(41) === subject)
      ?.slice(0, 40) ?? '';

  async function open(id: string): Promise<vscode.TextEditor> {
    const element = api.element(dir, id);
    const uri = await vscode.commands.executeCommand<vscode.Uri | undefined>(
      'scribbler.openScroll',
      element,
      [element],
    );
    assert.ok(uri);
    const editor = vscode.window.activeTextEditor;
    assert.equal(editor?.document.uri.toString(), uri.toString());
    return editor;
  }

  async function replace(
    editor: vscode.TextEditor,
    from: string,
    to: string,
  ): Promise<void> {
    const offset = editor.document.getText().indexOf(from);
    assert.ok(offset >= 0, `${from} not in the view`);
    assert.ok(
      await editor.edit((edit) =>
        edit.replace(
          new vscode.Range(
            editor.document.positionAt(offset),
            editor.document.positionAt(offset + from.length),
          ),
          to,
        ),
      ),
    );
  }

  async function restore(target: string): Promise<void> {
    api.prompter.queue(true);
    await vscode.commands.executeCommand('scribbler.restoreSavePoint', {
      projectKey: vscode.Uri.file(dir).toString(),
      sha: target,
    });
    assert.equal(api.prompter.pending(), 0);
    await api.idle();
  }

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('composite');
    await addFolder(dir);
    await vscode.commands.executeCommand(
      'scribbler.startTrackingHistory',
      vscode.Uri.file(dir).toString(),
    );
    await api.idle();
    start = sha('Start');
    assert.ok(start);
    fs.writeFileSync(
      file('draft', 'the-storm.md'),
      STORM.replace('Rain', 'Hail'),
    );
    await api.idle();
    api.prompter.queue('Hail', '');
    await vscode.commands.executeCommand(
      'scribbler.createSavePoint',
      vscode.Uri.file(dir).toString(),
    );
    await api.idle();
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  teardown(async () => {
    await closeAllEditors();
  });

  test('a clean view follows a restore', async () => {
    const editor = await open('ch01');
    assert.match(editor.document.getText(), /Hail hit the deck/);
    await restore(start);
    assert.equal(read(file('draft', 'the-storm.md')), STORM);
    // What the Scroll's file system saw, for a timeout on Windows.
    await waitFor(
      () => editor.document.getText().includes('Rain hit the deck'),
      {
        explain: () => ({
          activity: api.scroll.activity(editor.document.uri),
          text: editor.document.getText(),
          log: api.log().slice(-10),
        }),
      },
    );
    assert.equal(editor.document.isDirty, false);
  });

  test('a restore saves a view with unsaved changes first and keeps them in the history', async () => {
    const editor = await open('ch01');
    await replace(editor, 'Boats rocked', 'Boats bobbed');
    await restore(sha('Hail'));
    // Saved before the restore: the text is in the history, the files
    // are as at "Hail", and the view shows them.
    assert.match(git(dir, 'log', '-p', '--all'), /Boats bobbed/);
    assert.match(read(file('draft', 'the-harbour.md')), /Boats rocked/);
    assert.match(read(file('draft', 'the-storm.md')), /Hail hit the deck/);
    await waitFor(
      () =>
        !editor.document.isDirty &&
        editor.document.getText().includes('Boats rocked') &&
        editor.document.getText().includes('Hail hit the deck'),
    );
  });

  test('a view with unsaved changes never writes over restored files', async () => {
    const editor = await open('ch01');
    await replace(editor, 'Hail hit the deck', 'Hail hammered the deck');
    await replace(editor, 'Boats rocked', 'Boats swayed');
    // A restore from outside Scribbler: git in a terminal.
    git(dir, 'checkout', start, '--', 'draft/the-storm.md');
    await api.idle();
    assert.equal(read(file('draft', 'the-storm.md')), STORM);
    const harbour = read(file('draft', 'the-harbour.md'));

    assert.equal(await editor.document.save(), false);
    // Overwrite in VS Code's conflict message: Scribbler still refuses.
    await assert.rejects(
      Promise.resolve(
        vscode.workspace.fs.writeFile(
          editor.document.uri,
          new TextEncoder().encode(editor.document.getText()),
        ),
      ),
    );
    assert.match(
      lastMessage()?.text ?? '',
      /^'The Storm' changed on disk since the Scroll showed it/,
    );
    assert.equal(read(file('draft', 'the-storm.md')), STORM);
    assert.equal(read(file('draft', 'the-harbour.md')), harbour);

    // Without the conflicting change, the rest saves; the restored file
    // stays as restored.
    await replace(editor, 'Hail hammered the deck', 'Hail hit the deck');
    await vscode.workspace.fs.writeFile(
      editor.document.uri,
      new TextEncoder().encode(editor.document.getText()),
    );
    await api.idle();
    assert.equal(read(file('draft', 'the-storm.md')), STORM);
    assert.match(read(file('draft', 'the-harbour.md')), /Boats swayed/);
    await vscode.commands.executeCommand(
      'scribbler.revertScroll',
      editor.document.uri,
    );
    await waitFor(
      () =>
        !editor.document.isDirty &&
        editor.document.getText().includes('Rain hit the deck'),
    );
  });
});
