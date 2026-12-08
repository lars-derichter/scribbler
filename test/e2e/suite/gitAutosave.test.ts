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
  GIT_WAIT,
  read,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

suite('Save points: autosave', function () {
  this.timeout(GIT_TIMEOUT);
  let api: TestApi;
  let dir: string;
  const file = (...parts: string[]) => path.join(dir, ...parts);
  const subjects = () => git(dir, 'log', '--format=%s').split('\n');

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('basic');
    await addFolder(dir);
    await vscode.commands.executeCommand(
      'scribbler.startTrackingHistory',
      vscode.Uri.file(dir).toString(),
    );
    await api.idle();
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('commits the saved changes of the project as an autosave', async () => {
    fs.writeFileSync(file('draft', 'calm.md'), '# Calm\n\nThe sea was calm.\n');
    await api.idle();
    const outcome = await api.git.autosave(dir);
    assert.equal(outcome.kind, 'saved');
    assert.deepEqual(subjects(), ['Autosave', 'Start']);
    assert.equal(
      git(
        dir,
        'log',
        '-1',
        '--format=%(trailers:key=Scribbler-Autosave,valueonly)',
      ),
      '.',
    );
    assert.equal(git(dir, 'status', '--porcelain'), '');
    const state = api.git.state(dir);
    assert.equal(state?.pending.length, 1);
    assert.equal(state?.changes, 0);
  });

  test('does nothing when nothing changed', async () => {
    const outcome = await api.git.autosave(dir);
    assert.equal(outcome.kind, 'nothing');
    assert.equal(subjects().length, 2);
  });

  test('commits only what is saved, never unsaved editor text', async () => {
    const uri = vscode.Uri.file(file('draft', 'opening.md'));
    const editor = await vscode.window.showTextDocument(uri);
    await editor.edit((edit) =>
      edit.insert(
        new vscode.Position(editor.document.lineCount, 0),
        'Unsaved words.\n',
      ),
    );
    await api.idle();
    assert.equal((await api.git.autosave(dir)).kind, 'nothing');
    assert.ok(
      api.git.statusBar().tooltip.includes('Unsaved changes in your editors'),
    );

    await editor.document.save();
    await api.idle();
    assert.equal((await api.git.autosave(dir)).kind, 'saved');
    assert.match(git(dir, 'show', 'HEAD:draft/opening.md'), /Unsaved words\./);
  });

  test('the status bar says when the project was last saved', async () => {
    await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'calm.md')),
    );
    const bar = api.git.statusBar();
    assert.equal(bar.visible, true);
    assert.equal(bar.text, '$(history) Autosave: just now');
    assert.equal(bar.command, 'scribbler.createSavePoint');
    assert.match(bar.tooltip, /Last save point: 'Start'/);
    assert.match(bar.tooltip, /Last autosave: just now/);
    assert.match(bar.tooltip, /Autosave runs every 10 min/);

    // The file watcher, then a refresh: several git processes.
    fs.writeFileSync(file('draft', 'calm.md'), '# Calm\n\nChanged again.\n');
    await waitFor(
      () =>
        /Changes not in the history yet: 1 file\./.test(
          api.git.statusBar().tooltip,
        ),
      {
        timeoutMs: GIT_WAIT,
        explain: () => ({
          tooltip: api.git.statusBar().tooltip,
          state: api.git.state(dir)?.kind,
          changes: api.git.state(dir)?.changes,
          status: git(dir, 'status', '--porcelain'),
        }),
      },
    );
  });

  test('pauses while the history shows an earlier version', async () => {
    git(dir, 'checkout', '-q', '--detach');
    try {
      await api.idle();
      const outcome = await api.git.autosave(dir);
      assert.equal(outcome.kind, 'paused');
      assert.match(outcome.reason ?? '', /earlier version/);
      assert.match(api.git.statusBar().tooltip, /Autosave is paused/);
    } finally {
      git(dir, 'checkout', '-q', 'main');
      await api.idle();
    }
  });

  test('is off when the manifest turns it off', async () => {
    const manifest = file('scribbler.yaml');
    const before = read(manifest);
    fs.writeFileSync(manifest, `${before}git: { autosave: false }\n`);
    try {
      await waitFor(() => api.git.state(dir)?.autosave === false);
      await api.idle();
      const outcome = await api.git.autosave(dir);
      assert.equal(outcome.kind, 'paused');
      assert.match(outcome.reason ?? '', /off for this project/);
    } finally {
      fs.writeFileSync(manifest, before);
      await waitFor(() => api.git.state(dir)?.autosave === true);
      await api.idle();
    }
  });
});
