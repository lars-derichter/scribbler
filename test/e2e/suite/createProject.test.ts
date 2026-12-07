import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  emptyFolder,
  getApi,
  projectAt,
  read,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

suite('Create project', () => {
  let api: TestApi;
  let dir: string;

  suiteSetup(async () => {
    api = await getApi();
    dir = emptyFolder('novel');
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('cancelling the title writes nothing', async () => {
    api.prompter.queue(undefined);
    await vscode.commands.executeCommand('scribbler.createProject');
    assert.equal(fs.existsSync(path.join(dir, 'scribbler.yaml')), false);
    assert.equal(projectAt(api, dir), undefined);
  });

  test('creates the manifest, the sections and a first scribble', async () => {
    api.prompter.queue('My Novel');
    await vscode.commands.executeCommand('scribbler.createProject');

    const manifest = read(path.join(dir, 'scribbler.yaml'));
    assert.match(manifest, /^title: My Novel$/m);
    for (const folder of ['draft', 'notes', 'trash']) {
      assert.ok(fs.statSync(path.join(dir, folder)).isDirectory(), folder);
    }
    assert.equal(
      read(path.join(dir, 'draft', 'untitled.md')),
      '# Untitled\n\n',
    );

    const project = projectAt(api, dir);
    assert.ok(project);
    assert.equal(project.title, 'My Novel');
    assert.deepEqual(
      project.sections.map((section) => section.id),
      ['draft', 'notes', 'trash'],
    );
    const [first] = project.sections[0]?.children ?? [];
    assert.equal(first?.file, 'untitled.md');
    assert.equal(first?.title, 'Untitled');

    await waitFor(
      () =>
        vscode.window.activeTextEditor?.document.uri.fsPath ===
        path.join(dir, 'draft', 'untitled.md'),
    );
    assert.equal(vscode.window.activeTextEditor?.selection.active.line, 2);
  });

  test('does not create a second project', async () => {
    const before = api.messages.length;
    await vscode.commands.executeCommand('scribbler.createProject');
    assert.match(
      api.messages[before]?.text ?? '',
      /Every workspace folder already has a Scribbler project/,
    );
  });
});
