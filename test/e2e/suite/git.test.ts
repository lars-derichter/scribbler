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

suite('Save points: starting a history', function () {
  this.timeout(GIT_TIMEOUT);
  let api: TestApi;
  let dir: string;
  const key = () => vscode.Uri.file(dir).toString();
  const lastMessage = () => api.messages[api.messages.length - 1];

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('basic');
    await addFolder(dir);
    await api.idle();
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('a project without a repository has no history yet', async () => {
    await waitFor(() => api.git.state(dir)?.kind === 'noRepo');
    assert.equal(fs.existsSync(path.join(dir, '.git')), false);
    await vscode.window.showTextDocument(
      vscode.Uri.file(path.join(dir, 'draft', 'calm.md')),
    );
    const bar = api.git.statusBar();
    assert.equal(bar.visible, true);
    assert.equal(bar.text, '$(history) No save points');
    assert.match(bar.tooltip, /Click to turn on save points\./);
    assert.equal(bar.command, 'scribbler.startTrackingHistory');
  });

  test('Turn On Save Points makes a repository and a first save point', async () => {
    await vscode.commands.executeCommand(
      'scribbler.startTrackingHistory',
      key(),
    );
    await api.idle();
    assert.equal(read(path.join(dir, '.gitignore')), 'exports/\n.DS_Store\n');
    assert.equal(git(dir, 'log', '--format=%s'), 'Start');
    assert.equal(
      git(
        dir,
        'log',
        '-1',
        '--format=%(trailers:key=Scribbler-Save-Point,valueonly)',
      ),
      '.',
    );
    assert.equal(git(dir, 'status', '--porcelain'), '');
    const state = api.git.state(dir);
    assert.equal(state?.kind, 'ready');
    assert.deepEqual(state?.entries, [
      { name: 'Start', kind: 'savePoint', autosaves: 0 },
    ]);
    assert.match(
      lastMessage()?.text ?? '',
      /starting with the save point 'Start'/,
    );
  });

  test('a second start changes nothing', async () => {
    await vscode.commands.executeCommand(
      'scribbler.startTrackingHistory',
      key(),
    );
    assert.equal(lastMessage()?.text, 'Basic already keeps its history.');
    assert.equal(git(dir, 'log', '--format=%s'), 'Start');
  });
});

suite('Save points: a name and email for git', function () {
  this.timeout(GIT_TIMEOUT);
  let api: TestApi;
  let dir: string;
  // The test run's own git config (see .vscode-test.mjs), never the
  // developer's: put back as it was after each test.
  const globalConfig = process.env.GIT_CONFIG_GLOBAL ?? '';
  let saved = '';
  const key = () => vscode.Uri.file(dir).toString();
  const lastMessage = () => api.messages[api.messages.length - 1];
  const forgetIdentity = () =>
    fs.writeFileSync(globalConfig, saved.replace(/\[user\][^[]*/, ''));

  suiteSetup(async () => {
    assert.ok(globalConfig, 'GIT_CONFIG_GLOBAL is not set');
    saved = read(globalConfig);
    api = await getApi();
    dir = copyFixture('basic');
    await addFolder(dir);
    await api.idle();
  });

  teardown(() => {
    fs.writeFileSync(globalConfig, saved);
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('Turn On Save Points asks for them, for this project only', async () => {
    forgetIdentity();
    await waitFor(() => api.git.state(dir)?.kind === 'noRepo');
    await vscode.commands.executeCommand(
      'scribbler.startTrackingHistory',
      key(),
    );
    assert.equal(
      lastMessage()?.text,
      "Save points carry your name and email, and git on this computer doesn't know them yet.",
    );
    assert.deepEqual(lastMessage()?.actions, [
      'Enter Name and Email…',
      'How to Set Them',
    ]);
    assert.equal(fs.existsSync(path.join(dir, '.git')), false);

    api.prompter.queue('Anna Writer', 'anna@example.com', 'repository');
    await api.pressMessageButton('Enter Name and Email…');
    await api.idle();
    assert.equal(api.prompter.pending(), 0);
    assert.equal(
      git(dir, 'log', '--format=%an <%ae> %s'),
      'Anna Writer <anna@example.com> Start',
    );
    assert.equal(git(dir, 'config', '--local', 'user.name'), 'Anna Writer');
    assert.doesNotMatch(read(globalConfig), /Anna/);
  });

  test('Create Save Point asks for them, for every project, and goes on', async () => {
    git(dir, 'config', '--local', '--unset', 'user.name');
    git(dir, 'config', '--local', '--unset', 'user.email');
    forgetIdentity();
    await vscode.commands.executeCommand('scribbler.createSavePoint', key());
    assert.equal(lastMessage()?.actions?.[0], 'Enter Name and Email…');

    api.prompter.queue('Bo Writer', 'bo@example.com', 'global', 'Second', '');
    await api.pressMessageButton('Enter Name and Email…');
    await api.idle();
    assert.equal(api.prompter.pending(), 0);
    assert.equal(
      git(dir, 'log', '-1', '--format=%an <%ae> %s'),
      'Bo Writer <bo@example.com> Second',
    );
    assert.match(read(globalConfig), /name = Bo Writer/);
    assert.match(read(globalConfig), /email = bo@example.com/);
  });
});

suite('Save points: a project inside a larger repository', function () {
  this.timeout(GIT_TIMEOUT);
  let api: TestApi;
  let repo: string;
  let dir: string;

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('basic');
    repo = path.dirname(dir);
    fs.writeFileSync(path.join(repo, 'code.txt'), 'not part of the project\n');
    git(repo, 'init', '-q', '-b', 'main');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'Code and book');
    api.prompter.queue('Use That Repository');
    await addFolder(dir);
    await api.idle();
  });

  suiteTeardown(async () => {
    await removeFolder(dir);
  });

  test('asks once before using the repository around the project', () => {
    assert.equal(api.prompter.pending(), 0);
    assert.match(
      api.prompter.asked.at(-1) ?? '',
      /^Keep the history of Basic in the repository around it\?/,
    );
  });

  test('uses the repository around the project and never starts a new one', async () => {
    await waitFor(() => api.git.state(dir)?.kind === 'ready');
    assert.deepEqual(api.git.state(dir)?.entries, [
      { name: 'Code and book', kind: 'outside', autosaves: 0 },
    ]);
    await vscode.commands.executeCommand(
      'scribbler.startTrackingHistory',
      vscode.Uri.file(dir).toString(),
    );
    assert.equal(fs.existsSync(path.join(dir, '.git')), false);
    assert.equal(git(repo, 'log', '--format=%s'), 'Code and book');
  });

  test('autosave waits for the first save point in a repository it did not start', async () => {
    fs.writeFileSync(path.join(dir, 'draft', 'calm.md'), '# Calm\n\nNew.\n');
    await api.idle();
    const outcome = await api.git.autosave(dir);
    assert.equal(outcome.kind, 'paused');
    assert.equal(
      outcome.reason,
      'Autosave starts after your first save point.',
    );
    assert.equal(git(repo, 'log', '--format=%s'), 'Code and book');
  });

  test('a first save point there holds only the project, and starts autosave', async () => {
    fs.writeFileSync(path.join(repo, 'code.txt'), 'changed, not ours\n');
    api.prompter.queue('Book only', '');
    await vscode.commands.executeCommand(
      'scribbler.createSavePoint',
      vscode.Uri.file(dir).toString(),
    );
    assert.equal(api.prompter.pending(), 0);
    const name = path.basename(dir);
    assert.equal(
      git(repo, 'show', '--name-only', '--format=%s', 'HEAD'),
      `Book only\n\n${name}/draft/calm.md`,
    );
    assert.equal(git(repo, 'status', '--porcelain'), 'M code.txt');
    fs.writeFileSync(path.join(dir, 'draft', 'calm.md'), '# Calm\n\nNewer.\n');
    await api.idle();
    assert.equal((await api.git.autosave(dir)).kind, 'saved');
    assert.equal(git(repo, 'status', '--porcelain'), 'M code.txt');
  });
});

suite('Save points: declining the repository around the project', function () {
  this.timeout(GIT_TIMEOUT);
  let api: TestApi;
  let repo: string;
  let dir: string;

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('basic');
    repo = path.dirname(dir);
    fs.writeFileSync(path.join(repo, '.gitignore'), '*\n!.gitignore\n');
    git(repo, 'init', '-q', '-b', 'main');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'Dotfiles');
    // Cancel: no for this session.
    api.prompter.queue(undefined);
    await addFolder(dir);
    await api.idle();
  });

  suiteTeardown(async () => {
    await removeFolder(dir);
  });

  test('a project whose writer says no has no history, and starts its own', async () => {
    assert.equal(api.prompter.pending(), 0);
    assert.equal(api.git.state(dir)?.kind, 'noRepo');
    await vscode.commands.executeCommand(
      'scribbler.startTrackingHistory',
      vscode.Uri.file(dir).toString(),
    );
    await api.idle();
    assert.equal(fs.existsSync(path.join(dir, '.git')), true);
    assert.equal(git(dir, 'log', '--format=%s'), 'Start');
    assert.equal(git(repo, 'log', '--format=%s'), 'Dotfiles');
    assert.equal(api.git.state(dir)?.kind, 'ready');
  });
});

suite(
  "Save points: Don't Ask Again for the repository around the project",
  function () {
    this.timeout(GIT_TIMEOUT);
    let api: TestApi;
    let repo: string;
    let dir: string;
    const key = () => vscode.Uri.file(dir).toString();

    suiteSetup(async () => {
      api = await getApi();
      dir = copyFixture('basic');
      repo = path.dirname(dir);
      fs.writeFileSync(
        path.join(repo, 'code.txt'),
        'not part of the project\n',
      );
      git(repo, 'init', '-q', '-b', 'main');
      git(repo, 'add', '-A');
      git(repo, 'commit', '-q', '-m', 'Code and book');
      api.prompter.queue("Don't Ask Again");
      await addFolder(dir);
      await api.idle();
    });

    suiteTeardown(async () => {
      await removeFolder(dir);
    });

    test('Turn On Save Points offers the repository around it again', async () => {
      assert.equal(api.prompter.pending(), 0);
      assert.equal(api.git.state(dir)?.kind, 'noRepo');

      // Cancelled: nothing starts.
      api.prompter.queue(undefined);
      await vscode.commands.executeCommand(
        'scribbler.startTrackingHistory',
        key(),
      );
      await api.idle();
      assert.equal(api.prompter.pending(), 0);
      assert.match(
        api.prompter.details.at(-1) ?? '',
        /Or it can start a separate history in the project folder\.$/,
      );
      assert.equal(fs.existsSync(path.join(dir, '.git')), false);
      assert.equal(api.git.state(dir)?.kind, 'noRepo');

      api.prompter.queue('Use That Repository');
      await vscode.commands.executeCommand(
        'scribbler.startTrackingHistory',
        key(),
      );
      await api.idle();
      assert.equal(
        api.messages.at(-1)?.text,
        'Basic now keeps its history in the repository around it.',
      );
      await waitFor(() => api.git.state(dir)?.kind === 'ready');
      assert.equal(fs.existsSync(path.join(dir, '.git')), false);
      assert.equal(git(repo, 'log', '--format=%s'), 'Code and book');
    });
  },
);

suite('Save points: project files that git ignores', function () {
  this.timeout(GIT_TIMEOUT);
  let api: TestApi;
  let repo: string;
  let dir: string;

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('basic');
    repo = path.dirname(dir);
    fs.writeFileSync(path.join(repo, '.gitignore'), '*\n!.gitignore\n');
    git(repo, 'init', '-q', '-b', 'main');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'Dotfiles');
    api.prompter.queue('Use That Repository');
    await addFolder(dir);
    await api.idle();
  });

  suiteTeardown(async () => {
    await removeFolder(dir);
  });

  test('a save point that would leave them out is refused, naming them', async () => {
    assert.equal(api.git.state(dir)?.kind, 'ready');
    api.prompter.queue('Start', '');
    await vscode.commands.executeCommand(
      'scribbler.createSavePoint',
      vscode.Uri.file(dir).toString(),
    );
    const message = api.messages.at(-1);
    assert.equal(message?.level, 'warning');
    assert.match(
      message?.text ?? '',
      /^'scribbler\.yaml' and 4 more of the project's files are ignored by git/,
    );
    assert.equal(git(repo, 'log', '--format=%s'), 'Dotfiles');
  });
});
