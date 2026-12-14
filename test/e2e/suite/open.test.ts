import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { closeAllEditors, getApi, type TestApi, waitFor } from '../helpers';

function basicDir(): string {
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder);
  return folder.uri.fsPath;
}

function activeFile(): string | undefined {
  return vscode.window.activeTextEditor?.document.uri.fsPath;
}

function activeTabIsPreview(): boolean | undefined {
  return vscode.window.tabGroups.activeTabGroup.activeTab?.isPreview;
}

suite('Open scribbles', () => {
  let api: TestApi;
  let dir: string;

  suiteSetup(async () => {
    api = await getApi();
    await api.idle();
    dir = basicDir();
    await closeAllEditors();
  });

  teardown(async () => {
    await closeAllEditors();
  });

  test('a click opens a preview, a double click keeps the editor', async () => {
    // The test sets the time, so a slow machine cannot split the double click.
    let time = 0;
    api.setClock(() => time);
    try {
      const calm = api.element(dir, 'calm');
      await vscode.commands.executeCommand('scribbler.openScribble', calm);
      assert.equal(activeFile(), path.join(dir, 'draft', 'calm.md'));
      assert.equal(activeTabIsPreview(), true);

      time = 2000;
      const storm = api.element(dir, 'stor');
      await vscode.commands.executeCommand('scribbler.openScribble', storm);
      assert.equal(activeFile(), path.join(dir, 'draft', 'the-storm.md'));
      assert.equal(
        activeTabIsPreview(),
        true,
        'a click on another scribble is a single click',
      );

      time = 2300;
      await vscode.commands.executeCommand('scribbler.openScribble', storm);
      assert.equal(activeTabIsPreview(), false);
    } finally {
      api.setClock(undefined);
    }
  });

  test('Enter in the outline opens the selected scribble', async () => {
    await api.select(dir, 'calm');
    await vscode.commands.executeCommand(
      'scribbler.openScribble',
      'outlineKey',
    );
    await waitFor(() => activeFile() === path.join(dir, 'draft', 'calm.md'));
  });

  test('the outline follows the active editor', async () => {
    await vscode.commands.executeCommand('scribbler.outline.focus');
    const storm = vscode.Uri.file(path.join(dir, 'draft', 'the-storm.md'));
    await vscode.window.showTextDocument(storm);
    await waitFor(() => api.selection().some((key) => key.endsWith('|stor')));

    await vscode.workspace
      .getConfiguration('scribbler.outline')
      .update('followActiveEditor', false, vscode.ConfigurationTarget.Global);
    try {
      const notes = vscode.Uri.file(path.join(dir, 'notes', 'characters.md'));
      await vscode.window.showTextDocument(notes);
      assert.ok(api.selection().every((key) => !key.endsWith('|char')));
    } finally {
      await vscode.workspace
        .getConfiguration('scribbler.outline')
        .update(
          'followActiveEditor',
          undefined,
          vscode.ConfigurationTarget.Global,
        );
    }
  });

  test('typing does not move the outline selection', async () => {
    await vscode.commands.executeCommand('scribbler.outline.focus');
    const storm = vscode.Uri.file(path.join(dir, 'draft', 'the-storm.md'));
    const editor = await vscode.window.showTextDocument(storm);
    await waitFor(() => api.selection().some((key) => key.endsWith('|stor')));
    await api.select(dir, 'draft');
    await waitFor(() => api.selection().some((key) => key.endsWith('|draft')));

    const end = editor.document.lineAt(editor.document.lineCount - 1).range.end;
    await editor.edit((edit) => edit.insert(end, ' Rain.'));
    await api.idle();
    assert.ok(
      api.selection().some((key) => key.endsWith('|draft')),
      `selection moved to ${api.selection().join(', ')}`,
    );
    await vscode.window.showTextDocument(editor.document);
    await vscode.commands.executeCommand('workbench.action.files.revert');
    assert.equal(editor.document.isDirty, false);
    await api.idle();
  });

  test('Reveal in Scribbler View selects the file', async () => {
    const characters = vscode.Uri.file(
      path.join(dir, 'notes', 'characters.md'),
    );
    await vscode.commands.executeCommand('workbench.action.closeSidebar');
    await vscode.commands.executeCommand(
      'scribbler.revealInOutline',
      characters,
    );
    await waitFor(() => api.selection().some((key) => key.endsWith('|char')));
  });

  test('Reveal in Scribbler View explains files outside the outline', async () => {
    const before = api.messages.length;
    const manifest = vscode.Uri.file(path.join(dir, 'scribbler.yaml'));
    await vscode.commands.executeCommand('scribbler.revealInOutline', manifest);
    assert.match(api.messages[before]?.text ?? '', /not a scribble/);
  });
});
