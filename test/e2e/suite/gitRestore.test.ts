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

const CALM = '# Calm\n\nThe sea was flat.\n';

/** A copy of the basic fixture with a history that starts at 'Start'. */
async function trackedCopy(api: TestApi): Promise<string> {
  const dir = copyFixture('basic');
  await addFolder(dir);
  await vscode.commands.executeCommand(
    'scribbler.startTrackingHistory',
    vscode.Uri.file(dir).toString(),
  );
  await api.idle();
  return dir;
}

/** Makes a save point through the command, with these answers. */
async function savePoint(api: TestApi, dir: string, name: string) {
  api.prompter.queue(name, '');
  await vscode.commands.executeCommand(
    'scribbler.createSavePoint',
    vscode.Uri.file(dir).toString(),
  );
  assert.equal(api.prompter.pending(), 0);
  await api.idle();
}

suite('Save points: restore and undo', function () {
  this.timeout(GIT_TIMEOUT);
  let api: TestApi;
  let dir: string;
  let start: string;
  const file = (...parts: string[]) => path.join(dir, ...parts);
  const subjects = () => git(dir, 'log', '--format=%s').split('\n');
  const lastMessage = () => api.messages[api.messages.length - 1];
  const sha = (subject: string) =>
    git(dir, 'log', '--format=%H %s')
      .split('\n')
      .find((line) => line.slice(41) === subject)
      ?.slice(0, 40) ?? '';
  const restore = async (target: string, ...answers: unknown[]) => {
    api.prompter.queue(...answers);
    await vscode.commands.executeCommand('scribbler.restoreSavePoint', {
      projectKey: vscode.Uri.file(dir).toString(),
      sha: target,
    });
    assert.equal(api.prompter.pending(), 0);
    await api.idle();
  };

  suiteSetup(async () => {
    api = await getApi();
    dir = await trackedCopy(api);
    start = sha('Start');
    fs.writeFileSync(
      file('draft', 'calm.md'),
      '# Calm\n\nThe sea was rough and grey.\n',
    );
    fs.writeFileSync(file('draft', 'extra.md'), '# Extra\n');
    fs.rmSync(file('notes', 'characters.md'));
    await api.idle();
    await savePoint(api, dir, 'Second');
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  setup(() => {
    api.messages.length = 0;
  });

  test('restores the project to a save point as a new save point', async () => {
    await restore(start, true);
    assert.equal(api.prompter.asked.at(-1), "Restore the project to 'Start'?");
    assert.equal(read(file('draft', 'calm.md')), CALM);
    assert.equal(fs.existsSync(file('draft', 'extra.md')), false);
    assert.equal(fs.existsSync(file('notes', 'characters.md')), true);
    assert.deepEqual(subjects(), ["Restored 'Start'", 'Second', 'Start']);
    assert.equal(git(dir, 'status', '--porcelain'), '');
    assert.deepEqual(lastMessage(), {
      level: 'status',
      text: "Restored the project to 'Start'",
    });
    await waitFor(
      () => api.git.state(dir)?.lastSavePoint === "Restored 'Start'",
    );
  });

  test('a split from before the restore can no longer be undone', async () => {
    const editor = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'opening.md')),
    );
    const offset = editor.document.getText().indexOf('The ship');
    const at = editor.document.positionAt(offset);
    editor.selection = new vscode.Selection(at, at);
    api.prompter.queue('Harbour');
    await vscode.commands.executeCommand('scribbler.splitAtCursor');
    await api.idle();
    assert.ok(fs.existsSync(file('draft', 'harbour.md')));
    await closeAllEditors();

    await restore(sha("Restored 'Start'"), true);
    assert.equal(fs.existsSync(file('draft', 'harbour.md')), false);
    const opening = read(file('draft', 'opening.md'));
    const manifest = read(file('scribbler.yaml'));

    await vscode.commands.executeCommand(
      'scribbler.undoSplitOrMerge',
      vscode.Uri.file(dir).toString(),
    );
    assert.match(
      lastMessage()?.text ?? '',
      /^Cannot undo the split of .* changed since/,
    );
    assert.equal(read(file('draft', 'opening.md')), opening);
    assert.equal(read(file('scribbler.yaml')), manifest);
    assert.equal(fs.existsSync(file('draft', 'harbour.md')), false);
  });

  test('unsaved text is saved and kept in the history before a restore', async () => {
    const editor = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'calm.md')),
    );
    await editor.edit((edit) =>
      edit.insert(
        new vscode.Position(editor.document.lineCount, 0),
        'Typed, not saved.\n',
      ),
    );
    await restore(sha('Second'), true);
    assert.equal(editor.document.isDirty, false);
    assert.deepEqual(subjects().slice(0, 2), ["Restored 'Second'", 'Autosave']);
    assert.match(git(dir, 'show', 'HEAD^:draft/calm.md'), /Typed, not saved\./);
    assert.equal(
      read(file('draft', 'calm.md')),
      '# Calm\n\nThe sea was rough and grey.\n',
    );
    await waitFor(
      () => editor.document.getText() === read(file('draft', 'calm.md')),
    );
    await closeAllEditors();
  });

  test('cancelling the confirmation changes nothing', async () => {
    const head = git(dir, 'rev-parse', 'HEAD');
    await restore(start, false);
    assert.equal(git(dir, 'rev-parse', 'HEAD'), head);
    assert.equal(
      read(file('draft', 'calm.md')),
      '# Calm\n\nThe sea was rough and grey.\n',
    );
  });

  test('from the palette, Restore Project to Save Point picks one first', async () => {
    const head = git(dir, 'rev-parse', 'HEAD');
    api.prompter.queue(start, false);
    await vscode.commands.executeCommand(
      'scribbler.restoreToSavePoint',
      vscode.Uri.file(dir).toString(),
    );
    assert.equal(api.prompter.pending(), 0);
    const pick = api.prompter.picks.at(-1);
    assert.equal(pick?.title, 'Restore Project to Save Point');
    assert.ok(pick?.choices.some((choice) => choice.label === 'Start'));
    assert.equal(api.prompter.asked.at(-1), "Restore the project to 'Start'?");
    assert.equal(git(dir, 'rev-parse', 'HEAD'), head);
  });

  test('Go Back to Previous Save Point goes back to the save point before', async () => {
    api.prompter.queue(true);
    await vscode.commands.executeCommand(
      'scribbler.undoLastSavePoint',
      vscode.Uri.file(dir).toString(),
    );
    assert.equal(api.prompter.pending(), 0);
    await api.idle();
    assert.equal(
      api.prompter.asked.at(-1),
      "Go back to 'Restored 'Restored 'Start'''?",
    );
    assert.equal(
      api.prompter.details.at(-1),
      "This takes out everything written since 'Restored 'Restored 'Start''' (−2 words), including the save point 'Restored 'Second''. It all stays in the history: you can restore it.",
    );
    assert.equal(subjects()[0], "Back to 'Restored 'Restored 'Start'''");
    assert.equal(read(file('draft', 'calm.md')), CALM);
    assert.equal(fs.existsSync(file('draft', 'extra.md')), false);
    assert.equal(
      lastMessage()?.text,
      "The project is back at 'Restored 'Restored 'Start'''",
    );
  });
});

suite('Save points: earlier versions of a scribble', function () {
  this.timeout(GIT_TIMEOUT);
  let api: TestApi;
  let dir: string;
  const file = (...parts: string[]) => path.join(dir, ...parts);
  const lastMessage = () => api.messages[api.messages.length - 1];

  suiteSetup(async () => {
    api = await getApi();
    dir = await trackedCopy(api);
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('going back needs two save points', async () => {
    await vscode.commands.executeCommand(
      'scribbler.undoLastSavePoint',
      vscode.Uri.file(dir).toString(),
    );
    assert.equal(
      lastMessage()?.text,
      'There is no earlier save point to go back to: that needs at least two save points.',
    );
  });

  test('shows the save points where the text differs, and restores one into the editor', async () => {
    fs.writeFileSync(
      file('draft', 'calm.md'),
      '# Calm\n\nThe sea was rough.\n',
    );
    await api.idle();
    await savePoint(api, dir, 'Rough');
    await savePoint(api, dir, 'Rough again');
    fs.writeFileSync(
      file('draft', 'calm.md'),
      '# Calm\n\nThe sea was gone, utterly.\n',
    );
    await api.idle();

    const startSha = git(dir, 'rev-list', '--max-parents=0', 'HEAD');
    api.prompter.queue(startSha);
    await vscode.commands.executeCommand(
      'scribbler.showEarlierVersions',
      api.element(dir, 'calm'),
    );
    assert.equal(api.prompter.pending(), 0);
    const pick = api.prompter.picks.at(-1);
    assert.equal(pick?.title, "Earlier Versions of 'Calm'");
    assert.deepEqual(
      pick?.choices.map((choice) => [choice.label, choice.description]),
      [
        ['Rough again', 'just now · −1 word vs. now'],
        ['Start', 'just now · −1 word vs. now'],
      ],
    );
    await waitFor(() => {
      const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
      return input instanceof vscode.TabInputTextDiff;
    });

    await vscode.commands.executeCommand('scribbler.restoreThisVersion');
    const document = vscode.workspace.textDocuments.find(
      (candidate) => candidate.uri.fsPath === file('draft', 'calm.md'),
    );
    assert.equal(document?.getText(), CALM);
    assert.equal(document?.isDirty, true);
    assert.equal(
      read(file('draft', 'calm.md')),
      '# Calm\n\nThe sea was gone, utterly.\n',
    );
    assert.match(
      lastMessage()?.text ?? '',
      /^Restored 'Calm' as it was in 'Start'\. Save it to keep it, or press (Cmd|Ctrl)\+Z to take it back\.$/,
    );
    assert.deepEqual(lastMessage()?.actions, ['Save']);
    await api.pressMessageButton('Save');
    await waitFor(() => document?.isDirty === false);
    assert.equal(read(file('draft', 'calm.md')), CALM);
  });

  test('says when a scribble never changed', async () => {
    await vscode.commands.executeCommand(
      'scribbler.showEarlierVersions',
      vscode.Uri.file(file('draft', 'opening.md')),
    );
    assert.equal(
      lastMessage()?.text,
      "'Opening' is the same in every save point as it is now.",
    );
  });
});
