import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  copyFixture,
  fsPathOf,
  getApi,
  git,
  GIT_TIMEOUT,
  read,
  removeTree,
  type TestApi,
} from '../helpers';

suite('Save points: opening a project from a server', function () {
  this.timeout(GIT_TIMEOUT);
  let api: TestApi;
  let source: string;
  let remote: string;
  let empty: string;
  let parent: string;
  const open = async (...answers: unknown[]) => {
    api.prompter.queue(...answers);
    await vscode.commands.executeCommand('scribbler.openFromServer');
    await api.idle();
    assert.equal(api.prompter.pending(), 0, 'unused answers');
  };

  suiteSetup(async () => {
    api = await getApi();
    api.github.reset();
    source = copyFixture('basic');
    const base = path.dirname(source);
    remote = path.join(base, 'novel.git');
    empty = path.join(base, 'empty.git');
    git(source, 'init', '-q', '-b', 'main');
    git(source, 'add', '-A');
    git(source, 'commit', '-q', '-m', 'From the desktop');
    git(base, 'init', '-q', '--bare', '-b', 'main', remote);
    git(base, 'init', '-q', '--bare', '-b', 'main', empty);
    git(source, 'push', '-q', remote, 'main');
    parent = fs.mkdtempSync(path.join(os.tmpdir(), 'scribbler-copies-'));
  });

  suiteTeardown(async () => {
    api.github.reset();
    await removeTree(path.dirname(source));
    await removeTree(parent);
  });

  test('copies a project from an address and opens it', async () => {
    const before = api.openedFolders.length;
    await open('address', remote, vscode.Uri.file(parent), 'Open');
    const copy = path.join(parent, 'novel');
    assert.equal(
      read(path.join(copy, 'scribbler.yaml')),
      read(path.join(source, 'scribbler.yaml')),
    );
    assert.equal(git(copy, 'status', '--porcelain'), '');
    assert.equal(
      git(copy, 'rev-parse', '--abbrev-ref', '@{upstream}'),
      'origin/main',
    );
    // The folder as VS Code spells it: on Windows with a lowercase drive
    // letter, where path.join keeps the uppercase one of os.tmpdir().
    assert.deepEqual(api.openedFolders.slice(before), [
      { folder: fsPathOf(copy), newWindow: false },
    ]);
    assert.equal(api.prompter.details.at(-1), fsPathOf(copy));
  });

  test('never copies over a folder that exists', async () => {
    const before = api.openedFolders.length;
    await open('address', remote, vscode.Uri.file(parent));
    assert.equal(
      api.messages.at(-1)?.text,
      "There is already a folder 'novel' there. Pick another place, or rename that folder first.",
    );
    assert.equal(api.openedFolders.length, before);
  });

  test('an address that cannot be reached copies nothing', async () => {
    const nowhere = path.join(path.dirname(source), 'nowhere.git');
    await open('address', nowhere, vscode.Uri.file(parent));
    assert.match(api.messages.at(-1)?.text ?? '', /^Scribbler could not reach/);
    assert.ok(!fs.existsSync(path.join(parent, 'nowhere')));
  });

  test('a copy without scribbler.yaml says so before it opens', async () => {
    await open('address', empty, vscode.Uri.file(parent), 'Open');
    assert.match(
      api.prompter.details.at(-1) ?? '',
      /It has no scribbler\.yaml at the top/,
    );
  });

  test('copies one of your GitHub repositories and keeps the sign-in', async () => {
    api.github.repos.push({
      fullName: 'writer/my-novel',
      cloneUrl: remote,
      htmlUrl: 'https://github.com/writer/my-novel',
      private: true,
      description: 'Basic',
    });
    await open('github', remote, vscode.Uri.file(parent), 'Open');
    const picks = api.prompter.picks.at(-1);
    assert.equal(picks?.title, 'Open Project from GitHub');
    assert.deepEqual(
      picks?.choices.map((choice) => [choice.label, choice.description]),
      [['writer/my-novel', 'private']],
    );
    const copy = path.join(parent, 'my-novel');
    assert.ok(fs.existsSync(path.join(copy, 'scribbler.yaml')));
    assert.equal(git(copy, 'config', '--local', 'scribbler.signIn'), 'github');
    assert.deepEqual(api.github.calls, ['signIn', 'listRepos']);
  });

  test('cancelling the GitHub sign-in copies nothing', async () => {
    api.github.reset();
    api.github.signInToken = undefined;
    await open('github');
    assert.deepEqual(api.github.calls, ['signIn']);
  });
});
