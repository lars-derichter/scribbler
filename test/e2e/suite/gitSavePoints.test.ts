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
  projectAt,
  removeFolder,
  type TestApi,
} from '../helpers';

suite('Save points: named save points', function () {
  this.timeout(GIT_TIMEOUT);
  let api: TestApi;
  let dir: string;
  const file = (...parts: string[]) => path.join(dir, ...parts);
  const subjects = () => git(dir, 'log', '--format=%s').split('\n');
  const key = () => vscode.Uri.file(dir).toString();
  const create = async (...answers: unknown[]) => {
    api.prompter.queue(...answers);
    await vscode.commands.executeCommand('scribbler.createSavePoint', key());
    assert.equal(api.prompter.pending(), 0, 'unused answers');
  };

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('basic');
    await addFolder(dir);
    await vscode.commands.executeCommand(
      'scribbler.startTrackingHistory',
      key(),
    );
    await api.idle();
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('a save point replaces the autosaves before it and saves editors first', async () => {
    for (const text of ['One.', 'One. Two.']) {
      fs.writeFileSync(file('draft', 'calm.md'), `# Calm\n\n${text}\n`);
      await api.idle();
      assert.equal((await api.git.autosave(dir)).kind, 'saved');
    }
    assert.deepEqual(subjects(), ['Autosave', 'Autosave', 'Start']);
    const editor = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'opening.md')),
    );
    await editor.edit((edit) =>
      edit.insert(
        new vscode.Position(editor.document.lineCount, 0),
        'Not saved yet.\n',
      ),
    );
    api.messages.length = 0;

    await create('Chapter one', 'Rewrote the opening.\nAnd the calm.');

    assert.deepEqual(subjects(), ['Chapter one', 'Start']);
    assert.equal(
      git(dir, 'log', '-1', '--format=%B'),
      'Chapter one\n\nRewrote the opening.\nAnd the calm.\n\nScribbler-Save-Point: .',
    );
    assert.equal(editor.document.isDirty, false);
    assert.match(git(dir, 'show', 'HEAD:draft/opening.md'), /Not saved yet\./);
    assert.match(git(dir, 'show', 'HEAD:draft/calm.md'), /One\. Two\./);
    assert.equal(git(dir, 'status', '--porcelain'), '');
    await api.idle();
    const state = api.git.state(dir);
    assert.deepEqual(
      state?.entries.map((entry) => entry.name),
      ['Chapter one', 'Start'],
    );
    assert.deepEqual(state?.pending, []);
    assert.deepEqual(api.messages.at(-1), {
      level: 'status',
      text: "Saved 'Chapter one'",
    });
  });

  test('without changes or autosaves it is a save point of its own', async () => {
    await create('Same again', '');
    assert.deepEqual(subjects().slice(0, 2), ['Same again', 'Chapter one']);
  });

  test('cancelling the name or the description makes nothing', async () => {
    await create(undefined);
    await create('Never made', undefined);
    assert.equal(subjects()[0], 'Same again');
  });

  test('a name is required', async () => {
    api.prompter.queue('   ');
    await assert.rejects(
      Promise.resolve(
        vscode.commands.executeCommand('scribbler.createSavePoint', key()),
      ),
      /Give the save point a name/,
    );
    assert.equal(api.prompter.asked.at(-1), 'Name of the save point');
  });

  test('the status bar creates a save point for its project', async () => {
    await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'calm.md')),
    );
    const bar = api.git.statusBar();
    assert.match(bar.tooltip, /Click to create a save point/);
    assert.equal(bar.command, 'scribbler.createSavePoint');
    assert.match(bar.text, /^\$\(history\) Save point: /);
  });
});

suite('Save points: a permanent delete', function () {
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

  test('Cancel leaves the history and the Trash as they were', async () => {
    await vscode.commands.executeCommand(
      'scribbler.moveToTrash',
      api.element(dir, 'calm'),
    );
    await api.idle();
    fs.writeFileSync(file('trash', 'calm.md'), '# Calm\n\nNot committed.\n');
    await api.idle();
    const head = git(dir, 'rev-parse', 'HEAD');
    api.prompter.queue(false);
    await vscode.commands.executeCommand(
      'scribbler.deletePermanently',
      api.element(dir, 'calm'),
    );
    assert.equal(api.prompter.pending(), 0);
    assert.equal(git(dir, 'rev-parse', 'HEAD'), head);
    assert.ok(fs.existsSync(file('trash', 'calm.md')));
  });

  test('a scribble restored from the Trash while asking is not deleted', async () => {
    const head = git(dir, 'rev-parse', 'HEAD');
    const messages = api.messages.length;
    api.prompter.queue(async () => {
      await vscode.commands.executeCommand(
        'scribbler.restoreFromTrash',
        api.element(dir, 'calm'),
      );
      return true;
    });
    await vscode.commands.executeCommand(
      'scribbler.deletePermanently',
      api.element(dir, 'calm'),
    );
    assert.equal(api.prompter.pending(), 0);
    await api.idle();
    assert.ok(fs.existsSync(file('draft', 'calm.md')));
    assert.equal(git(dir, 'rev-parse', 'HEAD'), head);
    assert.equal(
      api.messages.slice(messages).at(-1)?.text,
      'The Trash changed while Scribbler was asking, so it deleted nothing. Look at the Trash, then delete again.',
    );
    const draft = projectAt(api, dir)?.sections.find((s) => s.id === 'draft');
    assert.ok(draft?.children.some((node) => node.id === 'calm'));
  });

  test('keeps the text written since the last save point in the history first', async () => {
    await vscode.commands.executeCommand(
      'scribbler.moveToTrash',
      api.element(dir, 'calm'),
    );
    await api.idle();
    fs.writeFileSync(
      file('trash', 'calm.md'),
      '# Calm\n\nWritten after the last save point.\n',
    );
    await api.idle();

    api.prompter.queue(true);
    await vscode.commands.executeCommand(
      'scribbler.deletePermanently',
      api.element(dir, 'calm'),
    );
    assert.equal(api.prompter.pending(), 0);
    assert.equal(
      api.prompter.details.at(-1),
      "This deletes its file from disk. Scribbler first keeps a copy from before deleting 'Calm' in the history: to get its text back, compare that copy with now or restore it in the Save Points view.",
    );
    assert.equal(fs.existsSync(file('trash', 'calm.md')), false);
    assert.equal(subjects()[0], "Before deleting 'Calm'");
    assert.equal(
      git(dir, 'show', 'HEAD:trash/calm.md'),
      '# Calm\n\nWritten after the last save point.',
    );
  });

  test('the copy survives the next save point and can be restored', async () => {
    const kept = git(dir, 'rev-parse', 'HEAD');
    api.prompter.queue('After the delete', '');
    await vscode.commands.executeCommand(
      'scribbler.createSavePoint',
      vscode.Uri.file(dir).toString(),
    );
    await api.idle();
    assert.deepEqual(subjects().slice(0, 2), [
      'After the delete',
      "Before deleting 'Calm'",
    ]);
    const state = api.git.state(dir);
    assert.equal(state?.lastSavePoint, 'After the delete');
    assert.deepEqual(
      state?.entries.slice(0, 2).map((entry) => [entry.kind, entry.name]),
      [
        ['savePoint', 'After the delete'],
        ['beforeDelete', "Before deleting 'Calm'"],
      ],
    );

    // The copy has its own menu title; the save point's is not offered.
    const menu = (
      vscode.extensions.getExtension('lars-derichter.scribbler')
        ?.packageJSON as {
        contributes: {
          menus: Record<string, { command: string; when?: string }[]>;
        };
      }
    ).contributes.menus['view/item/context'];
    const offered = (command: string) =>
      new RegExp(
        /viewItem =~ \/(.*)\//.exec(
          menu?.find((item) => item.command === command)?.when ?? '',
        )?.[1] ?? '^$',
      ).test('beforeDelete');
    assert.equal(offered('scribbler.restoreCopy'), true);
    assert.equal(offered('scribbler.restoreSavePoint'), false);
    api.prompter.queue(true);
    await vscode.commands.executeCommand('scribbler.restoreCopy', {
      projectKey: vscode.Uri.file(dir).toString(),
      sha: kept,
    });
    assert.equal(api.prompter.pending(), 0);
    await api.idle();
    assert.equal(
      api.prompter.asked.at(-1),
      "Restore the project to the copy from before deleting 'Calm'?",
    );
    assert.equal(
      fs.readFileSync(file('trash', 'calm.md'), 'utf8'),
      '# Calm\n\nWritten after the last save point.\n',
    );
    assert.equal(
      subjects()[0],
      "Restored the copy from before deleting 'Calm'",
    );
  });

  test('a copy git refuses says why, and deleting without one asks again', async () => {
    await vscode.commands.executeCommand(
      'scribbler.moveToTrash',
      api.element(dir, 'char'),
    );
    await api.idle();
    fs.appendFileSync(file('.gitignore'), 'trash/\n');
    const head = git(dir, 'rev-parse', 'HEAD');
    try {
      api.prompter.queue(true);
      await vscode.commands.executeCommand(
        'scribbler.deletePermanently',
        api.element(dir, 'char'),
      );
      await api.idle();
      const message = api.messages.at(-1);
      assert.match(
        message?.text ?? '',
        /^Scribbler could not keep a copy in the history, so it deleted nothing\. 'trash\/[a-z-]+\.md'.* ignored by git/,
      );
      assert.doesNotMatch(message?.text ?? '', /saved nothing/);
      assert.deepEqual(message?.actions, ['Delete Without a Copy']);
      assert.ok(fs.existsSync(file('trash', 'characters.md')));
      assert.equal(git(dir, 'rev-parse', 'HEAD'), head);

      // The second question says plainly what is lost; No keeps the file.
      api.prompter.queue(false);
      await api.pressMessageButton('Delete Without a Copy');
      await api.idle();
      assert.equal(
        api.prompter.asked.at(-1),
        'Delete 1 scribble without a copy?',
      );
      assert.equal(
        api.prompter.details.at(-1),
        "Scribbler could not keep a copy in the history, so the text of 'Characters' cannot be recovered from it after this. You cannot undo this.",
      );
      assert.ok(fs.existsSync(file('trash', 'characters.md')));

      api.prompter.queue(true);
      await api.pressMessageButton('Delete Without a Copy');
      await api.idle();
      assert.equal(api.prompter.pending(), 0);
      assert.equal(fs.existsSync(file('trash', 'characters.md')), false);
      assert.equal(git(dir, 'rev-parse', 'HEAD'), head);
    } finally {
      const ignore = fs.readFileSync(file('.gitignore'), 'utf8');
      fs.writeFileSync(file('.gitignore'), ignore.replace('trash/\n', ''));
    }
  });
});
