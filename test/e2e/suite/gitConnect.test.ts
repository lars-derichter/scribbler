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
  removeTree,
  type TestApi,
} from '../helpers';

/** A project with save points turned on, its key and a bare remote path. */
async function trackedProject(
  api: TestApi,
): Promise<{ dir: string; key: string; remote: string }> {
  const dir = copyFixture('basic');
  const key = vscode.Uri.file(dir).toString();
  await addFolder(dir);
  await vscode.commands.executeCommand('scribbler.startTrackingHistory', key);
  await api.idle();
  return { dir, key, remote: path.join(path.dirname(dir), 'remote.git') };
}

suite('Save points: connecting to a server', function () {
  this.timeout(GIT_TIMEOUT);
  let api: TestApi;
  let dir: string;
  let key: string;
  let remote: string;
  const connect = async (address: string) => {
    api.prompter.queue(address);
    await vscode.commands.executeCommand('scribbler.connectToServer', key);
    await api.idle();
    assert.equal(api.prompter.pending(), 0, 'unused answers');
  };
  const remotes = () => git(dir, 'remote');

  suiteSetup(async () => {
    api = await getApi();
    ({ dir, key, remote } = await trackedProject(api));
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('a server that cannot be reached connects nothing', async () => {
    await connect(path.join(path.dirname(dir), 'nowhere.git'));
    const message = api.messages.at(-1);
    assert.equal(message?.level, 'warning');
    assert.match(message?.text ?? '', /^Scribbler could not reach the server/);
    assert.equal(remotes(), '');
  });

  test('a repository with history of its own connects nothing', async () => {
    const busy = path.join(path.dirname(dir), 'busy.git');
    const scratch = path.join(path.dirname(dir), 'scratch');
    git(path.dirname(dir), 'init', '-q', '--bare', '-b', 'main', busy);
    git(path.dirname(dir), 'init', '-q', '-b', 'main', scratch);
    fs.writeFileSync(path.join(scratch, 'README.md'), '# Readme\n');
    git(scratch, 'add', '-A');
    git(scratch, 'commit', '-q', '-m', 'Readme');
    git(scratch, 'push', '-q', busy, 'main');
    await connect(busy);
    assert.match(
      api.messages.at(-1)?.text ?? '',
      /has save points of its own already, so Scribbler connected nothing/,
    );
    assert.equal(remotes(), '');
  });

  test('an empty repository gets the project, and sending turns on', async () => {
    git(path.dirname(dir), 'init', '-q', '--bare', '-b', 'main', remote);
    await connect(remote);
    assert.equal(
      api.messages.at(-1)?.text,
      'Connected Basic to the server. Every save point now goes there, and opening the project gets the latest changes.',
    );
    assert.equal(
      git(remote, 'rev-parse', 'main'),
      git(dir, 'rev-parse', 'HEAD'),
    );
    assert.equal(
      git(dir, 'rev-parse', '--abbrev-ref', '@{upstream}'),
      'origin/main',
    );
    const yaml = read(path.join(dir, 'scribbler.yaml'));
    assert.match(yaml, /pushOnSavePoint: true/);
    assert.match(yaml, /pullOnOpen: true/);

    fs.appendFileSync(path.join(dir, 'draft', 'calm.md'), 'Connected.\n');
    await api.idle();
    api.prompter.queue('After connecting', '');
    await vscode.commands.executeCommand('scribbler.createSavePoint', key);
    await api.idle();
    assert.equal(
      git(remote, 'log', '-1', '--format=%s', 'main'),
      'After connecting',
    );
  });

  test('a connected project says so and asks nothing', async () => {
    await vscode.commands.executeCommand('scribbler.connectToServer', key);
    await api.idle();
    assert.equal(
      api.messages.at(-1)?.text,
      'Basic is connected to the server already.',
    );
  });
});

suite(
  'Save points: connecting a project inside a larger repository',
  function () {
    this.timeout(GIT_TIMEOUT);
    let api: TestApi;
    let dir: string;
    let remote: string;
    const key = () => vscode.Uri.file(dir).toString();

    suiteSetup(async () => {
      api = await getApi();
      dir = copyFixture('basic');
      const repo = path.dirname(dir);
      remote = `${repo}-remote.git`;
      fs.writeFileSync(path.join(repo, 'code.txt'), 'code\n');
      git(repo, 'init', '-q', '-b', 'main');
      git(repo, 'add', '-A');
      git(repo, 'commit', '-q', '-m', 'Code and book');
      git(repo, 'init', '-q', '--bare', '-b', 'main', remote);
      api.prompter.queue('Use That Repository');
      await addFolder(dir);
      await api.idle();
    });

    suiteTeardown(async () => {
      await closeAllEditors();
      await removeFolder(dir);
      await removeTree(remote);
    });

    test('asks first, and connects nothing on no', async () => {
      api.prompter.queue(remote, false);
      await vscode.commands.executeCommand('scribbler.connectToServer', key());
      await api.idle();
      assert.match(
        api.prompter.asked.at(-1) ?? '',
        /^Send the save points of Basic to the server\?/,
      );
      assert.equal(
        api.messages.at(-1)?.text,
        'Basic stays on this computer only.',
      );
      assert.equal(git(path.dirname(dir), 'remote'), '');
    });

    test('connects on yes, and does not ask again when sending', async () => {
      api.prompter.queue(remote, true);
      await vscode.commands.executeCommand('scribbler.connectToServer', key());
      await api.idle();
      assert.equal(
        git(remote, 'log', '-1', '--format=%s', 'main'),
        'Code and book',
      );
      const asked = api.prompter.asked.length;
      fs.appendFileSync(path.join(dir, 'draft', 'calm.md'), 'Sent.\n');
      await api.idle();
      api.prompter.queue('Sent', '');
      await vscode.commands.executeCommand('scribbler.createSavePoint', key());
      await api.idle();
      assert.equal(api.prompter.asked.length, asked + 2, 'asked only the name');
      assert.equal(git(remote, 'log', '-1', '--format=%s', 'main'), 'Sent');
      assert.equal(api.prompter.pending(), 0, 'unused answers');
    });
  },
);

suite('Save points: connecting to GitHub', function () {
  this.timeout(GIT_TIMEOUT);
  const token = 'gho_fake_token_for_tests';
  let api: TestApi;
  let dir: string;
  let key: string;
  let base: string;
  const connect = async (...answers: unknown[]) => {
    api.prompter.queue(...answers);
    await vscode.commands.executeCommand('scribbler.connectToGitHub', key);
    await api.idle();
    assert.equal(api.prompter.pending(), 0, 'unused answers');
  };

  suiteSetup(async () => {
    api = await getApi();
    api.github.reset();
    ({ dir, key } = await trackedProject(api));
    base = path.dirname(dir);
    api.github.cloneUrlFor = (name) => path.join(base, `${name}.git`);
  });

  suiteTeardown(async () => {
    api.github.reset();
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('cancelling the sign-in changes nothing', async () => {
    api.github.signInToken = undefined;
    await connect();
    assert.deepEqual(api.github.calls, ['signIn']);
    assert.equal(git(dir, 'remote'), '');
    api.github.signInToken = token;
    api.github.calls.length = 0;
  });

  test('a taken name asks again', async () => {
    api.github.taken.add('basic');
    git(base, 'init', '-q', '--bare', '-b', 'main', 'basic-novel.git');
    await connect('basic', 'basic-novel');
    assert.match(
      api.prompter.asked.at(-1) ?? '',
      /writer has a repository called 'basic' on GitHub already/,
    );
    assert.deepEqual(
      api.github.calls.filter((call) => call.startsWith('createRepo')),
      ['createRepo basic', 'createRepo basic-novel'],
    );
  });

  test('the new private repository gets the project, and the sign-in is kept', () => {
    const remote = path.join(base, 'basic-novel.git');
    assert.equal(
      git(remote, 'rev-parse', 'main'),
      git(dir, 'rev-parse', 'HEAD'),
    );
    assert.equal(git(dir, 'config', '--local', 'scribbler.signIn'), 'github');
    assert.equal(api.github.repos[0]?.private, true);
    const message = api.messages.at(-1);
    assert.match(message?.text ?? '', /^Connected Basic to /);
    assert.deepEqual(message?.actions, ['Open on GitHub']);
    assert.match(
      read(path.join(dir, 'scribbler.yaml')),
      /pushOnSavePoint: true/,
    );
  });

  test('a connected project says so', async () => {
    await vscode.commands.executeCommand('scribbler.connectToGitHub', key);
    await api.idle();
    assert.match(
      api.messages.at(-1)?.text ?? '',
      /is connected to .* already\.$/,
    );
  });

  test('the token is written nowhere', () => {
    const places = {
      log: api.log().join('\n'),
      messages: JSON.stringify(api.messages),
      gitConfig: read(path.join(dir, '.git', 'config')),
      manifest: read(path.join(dir, 'scribbler.yaml')),
      asked: api.prompter.asked.join('\n'),
    };
    for (const [place, text] of Object.entries(places)) {
      assert.ok(!text.includes(token), `token in ${place}`);
    }
  });
});
