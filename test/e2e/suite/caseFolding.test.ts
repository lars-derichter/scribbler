import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  copyFixture,
  getApi,
  type PlainNode,
  projectAt,
  read,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

// On macOS and Windows a file name's letter case doesn't matter, so a
// manifest may spell a folder or a file unlike the disk, and VS Code keeps
// an editor under the spelling it was opened with. Scribbler still knows
// the file.
suite('A manifest that spells files in another case than the disk', () => {
  let api: TestApi;
  let dir: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const run = (command: string, ...args: unknown[]) =>
    vscode.commands.executeCommand(`scribbler.${command}`, ...args);
  const words = (id: string): number | undefined => {
    const all: PlainNode[] = [];
    const visit = (nodes: readonly PlainNode[]) => {
      for (const node of nodes) {
        all.push(node);
        visit(node.children);
      }
    };
    for (const section of projectAt(api, dir)?.sections ?? []) {
      visit(section.children);
    }
    return all.find((node) => node.id === id)?.words;
  };

  suiteSetup(async function () {
    dir = copyFixture('metadata');
    if (!fs.existsSync(file('SCRIBBLER.YAML'))) {
      // A case-sensitive disk: there the two spellings are two files.
      this.skip();
    }
    api = await getApi();
    fs.writeFileSync(
      file('scribbler.yaml'),
      read(file('scribbler.yaml'))
        .replace('folder: draft', 'folder: Draft')
        .replace('file: scene-1.md', 'file: Scene-1.md')
        .replace('file: scene-2.md', 'file: SCENE-2.md'),
    );
    await addFolder(dir);
    await waitFor(() => projectAt(api, dir) !== undefined);
  });

  suiteTeardown(async () => {
    if (api === undefined) {
      return;
    }
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('the status bar knows a scribble opened as the disk spells it', async () => {
    await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'scene-1.md')),
    );
    await waitFor(
      () =>
        api.statusBar().visible && api.statusBar().text === '$(pencil) 6 words',
    );
  });

  test('a change on disk is read again', async () => {
    await waitFor(() => words('sc2') !== undefined);
    fs.writeFileSync(
      file('draft', 'scene-2.md'),
      '# Scene 2\n\nShe walks to the harbour and back again.\n',
    );
    await waitFor(() => words('sc2') === 10);
  });

  test('metadata goes into the open editor, unsaved text and all', async () => {
    const editor = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'scene-1.md')),
    );
    const end = editor.document.positionAt(editor.document.getText().length);
    await editor.edit((edit) => edit.insert(end, '\nTyped, not saved.\n'));
    assert.ok(editor.document.isDirty);
    api.prompter.queue('final');
    await run('setStatus', api.element(dir, 'sc1'), [api.element(dir, 'sc1')]);
    const text = editor.document.getText();
    assert.match(text, /status: final/);
    assert.match(text, /Typed, not saved\./);
    await editor.document.save();
    assert.match(read(file('draft', 'scene-1.md')), /Typed, not saved\./);
  });
});
