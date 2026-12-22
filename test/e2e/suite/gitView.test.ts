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
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

suite('Save points: the Save Points view', function () {
  this.timeout(GIT_TIMEOUT);
  let api: TestApi;
  let dir: string;
  const file = (...parts: string[]) => path.join(dir, ...parts);
  const key = () => vscode.Uri.file(dir).toString();
  const append = (name: string, text: string) =>
    fs.appendFileSync(file(...name.split('/')), text);
  const sha = (subject: string) =>
    git(dir, 'log', '--format=%H', `--grep=^${subject}$`, '-1');
  const textOf = async (uri: string) =>
    (await vscode.workspace.openTextDocument(vscode.Uri.parse(uri))).getText();
  const lastShown = () => api.git.changesShown().at(-1);

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('basic');
    await addFolder(dir);
    await vscode.commands.executeCommand(
      'scribbler.startTrackingHistory',
      key(),
    );
    await api.idle();
    // A save point that adds three words.
    append('draft/calm.md', 'Alpha beta gamma.\n');
    await api.idle();
    api.prompter.queue('More calm', 'Three words more.');
    await vscode.commands.executeCommand('scribbler.createSavePoint', key());
    // A change made with git itself: two words in the notes, which are not
    // in the project's word count.
    append('notes/characters.md', 'Delta epsilon.\n');
    git(dir, 'commit', '-q', '-am', 'Tidy notes');
    // An autosave of one more word, and two words on disk only.
    append('draft/calm.md', 'Zeta.\n');
    await api.idle();
    assert.equal((await api.git.autosave(dir)).kind, 'saved');
    append('draft/calm.md', 'Eta theta.\n');
    await api.idle();
    await waitFor(() => (api.git.state(dir)?.changes ?? 0) > 0);
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('shows the changes since the last save point, then the history, newest first', async () => {
    // Other suites' projects may be open too: take this project's items.
    const all = await api.git.savePoints();
    const items =
      all.find((item) => item.id === `${key()}|project`)?.children ?? all;
    assert.deepEqual(
      items.map((item) => [item.label, item.description]),
      [
        ["Changes since 'More calm'", '1 autosave · +3 words'],
        ['Tidy notes', 'changed outside Scribbler · just now'],
        ['More calm', 'just now · +3 words'],
        ['Start', items[3]?.description],
      ],
    );
    assert.match(items[3]?.description ?? '', /^just now · \+\d+ words$/);
    const [changes, outside, savePoint] = items;
    assert.equal(changes?.collapsible, 'collapsed');
    assert.deepEqual(
      changes?.children.map((item) => [item.label, item.description]),
      [['Autosave', 'just now · +1 word']],
    );
    assert.equal(outside?.iconColor, 'disabledForeground');
    assert.equal(outside?.contextValue, 'outside');
    assert.equal(savePoint?.contextValue, 'savePoint');
    assert.match(savePoint?.tooltip ?? '', /\*\*More calm\*\*/);
    assert.match(savePoint?.tooltip ?? '', /Three words more\./);
    assert.match(savePoint?.tooltip ?? '', /Changed: draft\/calm\.md$/);
    assert.match(outside?.tooltip ?? '', /Changed: notes\/characters\.md$/);
  });

  test('a click shows what a save point changed since the one before', async () => {
    await vscode.commands.executeCommand('scribbler.showSavePointChanges', {
      projectKey: key(),
      kind: 'entry',
      sha: sha('More calm'),
    });
    const shown = lastShown();
    assert.equal(shown?.title, "'More calm' since 'Start'");
    assert.deepEqual(
      shown?.files.map((entry) => entry.label),
      ['draft/calm.md'],
    );
    const [calm] = shown?.files ?? [];
    assert.equal(
      await textOf(calm?.original ?? ''),
      '# Calm\n\nThe sea was flat.\n',
    );
    assert.equal(
      await textOf(calm?.modified ?? ''),
      '# Calm\n\nThe sea was flat.\nAlpha beta gamma.\n',
    );
  });

  test("'Changes since' compares the last save point with the files now", async () => {
    await vscode.commands.executeCommand('scribbler.showSavePointChanges', {
      projectKey: key(),
      kind: 'changes',
    });
    const shown = lastShown();
    assert.equal(shown?.title, "Changes since 'More calm'");
    assert.deepEqual(
      shown?.files.map((entry) => [entry.label, entry.modified]),
      [
        ['draft/calm.md', vscode.Uri.file(file('draft', 'calm.md')).toString()],
        [
          'notes/characters.md',
          vscode.Uri.file(file('notes', 'characters.md')).toString(),
        ],
      ],
    );
  });

  test('Compare with Current shows every file that differs from a save point', async () => {
    await vscode.commands.executeCommand('scribbler.compareWithCurrent', {
      projectKey: key(),
      kind: 'entry',
      sha: sha('Start'),
    });
    const shown = lastShown();
    assert.equal(shown?.title, "'Start' ↔ Now");
    assert.deepEqual(
      shown?.files.map((entry) => entry.label),
      ['draft/calm.md', 'notes/characters.md'],
    );
    assert.equal(
      await textOf(shown?.files[1]?.original ?? ''),
      '# Characters\n\nAnna, the captain.\n',
    );
  });

  test('from the palette, Compare Save Point with Current picks one first', async () => {
    api.prompter.queue(sha('Start'));
    await vscode.commands.executeCommand('scribbler.compareSavePoint', key());
    assert.equal(api.prompter.pending(), 0);
    assert.deepEqual(
      api.prompter.picks.at(-1)?.choices.map((choice) => choice.label),
      ['More calm', 'Start'],
    );
    assert.equal(lastShown()?.title, "'Start' ↔ Now");
  });
});

suite('Save points: a history longer than the view reads', function () {
  this.timeout(GIT_TIMEOUT);
  let api: TestApi;
  let dir: string;
  const key = () => vscode.Uri.file(dir).toString();

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('basic');
    await addFolder(dir);
    await vscode.commands.executeCommand(
      'scribbler.startTrackingHistory',
      key(),
    );
    await api.idle();
    fs.appendFileSync(path.join(dir, 'draft', 'calm.md'), 'Long ago.\n');
    await api.idle();
    api.prompter.queue('Long ago', '');
    await vscode.commands.executeCommand('scribbler.createSavePoint', key());
    await api.idle();
    // Commits with git itself that change nothing in the project.
    for (const subject of ['One', 'Two', 'Three']) {
      git(dir, 'commit', '-q', '--allow-empty', '-m', subject);
    }
    await api.git.historyLimit(dir, 2);
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('the palette pickers offer save points the view does not show yet', async () => {
    const longAgo = git(dir, 'log', '--format=%H', '--grep=^Long ago$', '-1');
    api.prompter.queue(longAgo);
    await vscode.commands.executeCommand('scribbler.compareSavePoint', key());
    assert.equal(api.prompter.pending(), 0);
    assert.deepEqual(
      api.prompter.picks.at(-1)?.choices.map((choice) => choice.label),
      ['Long ago', 'Start'],
    );
    assert.equal(
      api.messages.at(-1)?.text,
      "The project on disk is the same as in 'Long ago'.",
    );
  });

  test('still knows the last save point, and shows older entries on request', async () => {
    assert.equal(api.git.state(dir)?.lastSavePoint, 'Long ago');
    // The status bar follows the active editor's project.
    await vscode.window.showTextDocument(
      vscode.Uri.file(path.join(dir, 'draft', 'calm.md')),
    );
    assert.match(api.git.statusBar().text, /Save point: just now/);
    // Other suites' projects may be open too: take this project's items.
    const items = async () => {
      const all = await api.git.savePoints();
      return (
        all.find((item) => item.id === `${key()}|project`)?.children ?? all
      );
    };
    let all = await items();
    assert.deepEqual(
      all.map((node) => node.kind),
      ['older'],
    );
    const older = all[0];
    assert.equal(older?.label, 'Show Older Save Points');
    assert.equal(older?.command, 'scribbler.showOlderSavePoints');

    await vscode.commands.executeCommand(
      'scribbler.showOlderSavePoints',
      key(),
    );
    await api.idle();
    all = await items();
    assert.deepEqual(
      all.map((node) => node.label),
      ['Long ago', 'Start'],
    );
  });
});

suite('Save points: a project that moved inside its repository', function () {
  this.timeout(GIT_TIMEOUT);
  let api: TestApi;
  let dir: string;

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('basic');
    const repo = path.dirname(dir);
    // Save points made while the project was in "book", which is gone now.
    fs.cpSync(dir, path.join(repo, 'book'), { recursive: true });
    git(repo, 'init', '-q', '-b', 'main');
    git(repo, 'add', 'book');
    git(
      repo,
      'commit',
      '-q',
      '-m',
      'Chapter one\n\nScribbler-Save-Point: book',
    );
    fs.rmSync(path.join(repo, 'book'), { recursive: true });
    api.prompter.queue('Use That Repository');
    await addFolder(dir);
    await api.idle();
  });

  suiteTeardown(async () => {
    await removeFolder(dir);
  });

  test('says where the earlier save points were', async () => {
    const all = await api.git.savePoints();
    const items =
      all.find(
        (item) => item.id === `${vscode.Uri.file(dir).toString()}|project`,
      )?.children ?? all;
    assert.equal(
      items.at(-1)?.label,
      "Earlier save points were made when this project was in 'book'; Scribbler can't follow a moved project",
    );
  });
});
