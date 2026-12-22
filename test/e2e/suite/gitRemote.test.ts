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
  removeTree,
  type TestApi,
  waitFor,
} from '../helpers';

/** Turns on a `git` setting in a project's scribbler.yaml. */
function setting(dir: string, line: string): void {
  fs.appendFileSync(path.join(dir, 'scribbler.yaml'), `git:\n  ${line}\n`);
}

/** A bare remote next to `dir` that `dir`'s main tracks, and a clone of it. */
function remoteFor(dir: string): { remote: string; other: string } {
  const base = path.dirname(dir);
  const remote = path.join(base, 'remote.git');
  const other = path.join(base, 'laptop');
  git(base, 'init', '-q', '--bare', '-b', 'main', remote);
  git(dir, 'remote', 'add', 'origin', remote);
  git(dir, 'push', '-q', '-u', 'origin', 'main');
  git(base, 'clone', '-q', remote, other);
  return { remote, other };
}

/** Makes a change on the other computer and sends it. */
function changeElsewhere(other: string, text: string, subject: string): void {
  git(other, 'pull', '-q', '--ff-only');
  fs.writeFileSync(path.join(other, 'draft', 'calm.md'), text);
  git(other, 'commit', '-q', '-am', subject);
  git(other, 'push', '-q');
}

suite('Save points: sending save points to a remote', function () {
  this.timeout(GIT_TIMEOUT);
  let api: TestApi;
  let dir: string;
  let remote: string;
  let other: string;
  const key = () => vscode.Uri.file(dir).toString();
  const remoteSubject = () => git(remote, 'log', '-1', '--format=%s', 'main');

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('basic');
    setting(dir, 'pushOnSavePoint: true');
    await addFolder(dir);
    await vscode.commands.executeCommand(
      'scribbler.startTrackingHistory',
      key(),
    );
    await api.idle();
    ({ remote, other } = remoteFor(dir));
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('a save point goes to the remote right away', async () => {
    fs.appendFileSync(path.join(dir, 'draft', 'calm.md'), 'More.\n');
    await api.idle();
    api.prompter.queue('Sent', '');
    await vscode.commands.executeCommand('scribbler.createSavePoint', key());
    await api.idle();
    assert.equal(remoteSubject(), 'Sent');
    assert.equal(
      git(remote, 'rev-parse', 'main'),
      git(dir, 'rev-parse', 'HEAD'),
    );
    assert.equal(
      api.messages.at(-1)?.text,
      'Sent the save point to the server',
    );
  });

  test('autosave never sends anything', async () => {
    fs.appendFileSync(path.join(dir, 'draft', 'calm.md'), 'Even more.\n');
    await api.idle();
    assert.equal((await api.git.autosave(dir)).kind, 'saved');
    await api.idle();
    assert.equal(remoteSubject(), 'Sent');
  });

  test('a remote that takes too long gets its own message', async () => {
    fs.appendFileSync(path.join(dir, 'draft', 'calm.md'), 'Slow.\n');
    await api.idle();
    api.git.fault('push', 'timeout');
    try {
      api.prompter.queue('Slow', '');
      await vscode.commands.executeCommand('scribbler.createSavePoint', key());
      await api.idle();
    } finally {
      api.git.fault('push', undefined);
    }
    const message = api.messages.at(-1);
    assert.equal(message?.level, 'warning');
    assert.match(message?.text ?? '', /took too long to answer/);
    assert.equal(remoteSubject(), 'Sent');
  });

  test('a remote with newer changes refuses it, and nothing is forced', async () => {
    changeElsewhere(other, '# Calm\n\nThe laptop.\n', 'From the laptop');
    const head = () => git(dir, 'rev-parse', 'HEAD');
    api.prompter.queue('Local', '');
    await vscode.commands.executeCommand('scribbler.createSavePoint', key());
    await api.idle();
    assert.equal(remoteSubject(), 'From the laptop');
    const message = api.messages.at(-1);
    assert.equal(message?.level, 'warning');
    assert.match(message?.text ?? '', /^The server has newer changes/);
    assert.deepEqual(message?.actions, ['Get Latest Changes', 'Show Output']);

    const before = head();
    await api.pressMessageButton('Get Latest Changes');
    await api.idle();
    assert.match(
      api.messages.at(-1)?.text ?? '',
      /both have save points that the other doesn't have/,
    );
    assert.equal(head(), before);
    assert.match(read(path.join(dir, 'draft', 'calm.md')), /Even more\./);
  });
});

suite('Save points: sending save points by hand', function () {
  this.timeout(GIT_TIMEOUT);
  let api: TestApi;
  let dir: string;
  let remote: string;
  const key = () => vscode.Uri.file(dir).toString();
  const remoteSubject = () => git(remote, 'log', '-1', '--format=%s', 'main');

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

  test('a project without a server says so', async () => {
    await vscode.commands.executeCommand('scribbler.sendSavePoints', key());
    await api.idle();
    const message = api.messages.at(-1);
    assert.equal(message?.level, 'warning');
    assert.match(message?.text ?? '', /isn't connected to a server\.$/);
  });

  test('sends the newest save point, never the autosaves after it', async () => {
    ({ remote } = remoteFor(dir));
    fs.appendFileSync(path.join(dir, 'draft', 'calm.md'), 'By hand.\n');
    await api.idle();
    api.prompter.queue('By hand', '');
    await vscode.commands.executeCommand('scribbler.createSavePoint', key());
    await api.idle();
    assert.equal(remoteSubject(), 'Start');

    fs.appendFileSync(path.join(dir, 'draft', 'calm.md'), 'Later.\n');
    await api.idle();
    assert.equal((await api.git.autosave(dir)).kind, 'saved');
    await api.idle();

    await vscode.commands.executeCommand('scribbler.sendSavePoints', key());
    await api.idle();
    assert.equal(remoteSubject(), 'By hand');
    assert.notEqual(
      git(remote, 'rev-parse', 'main'),
      git(dir, 'rev-parse', 'HEAD'),
    );
    assert.equal(
      api.messages.at(-1)?.text,
      'Sent the save point to the server',
    );
  });

  test('nothing new to send says so, and offers a save point', async () => {
    await vscode.commands.executeCommand('scribbler.sendSavePoints', key());
    await api.idle();
    const message = api.messages.at(-1);
    assert.equal(
      message?.text,
      'The server has the latest save point of Basic already. Changes since then go along with the next save point.',
    );
    assert.deepEqual(message?.actions, ['Create Save Point…']);
    assert.equal(remoteSubject(), 'By hand');
  });
});

suite('Save points: getting the latest changes on open', function () {
  this.timeout(GIT_TIMEOUT);
  let api: TestApi;
  let dir: string;
  let second: string;
  let other: string;

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('basic');
    setting(dir, 'pullOnOpen: true');
    git(dir, 'init', '-q', '-b', 'main');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'Start');
    ({ other } = remoteFor(dir));
    second = path.join(path.dirname(dir), 'second');
    git(
      path.dirname(dir),
      'clone',
      '-q',
      path.join(path.dirname(dir), 'remote.git'),
      second,
    );
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
    await removeFolder(second);
  });

  test('opening the project moves it forward to the remote', async () => {
    changeElsewhere(other, '# Calm\n\nWritten on the laptop.\n', 'Laptop');
    await addFolder(dir);
    await waitFor(() => git(dir, 'log', '-1', '--format=%s') === 'Laptop');
    await api.idle();
    assert.equal(
      read(path.join(dir, 'draft', 'calm.md')),
      '# Calm\n\nWritten on the laptop.\n',
    );
    assert.equal(git(dir, 'status', '--porcelain'), '');
    assert.equal(api.git.state(dir)?.entries[0]?.name, 'Laptop');
    assert.ok(
      api.messages.some(
        (message) => message.text === 'Got the latest changes from the server',
      ),
    );
  });

  test('an editor changed while downloading stops the pull before files change', async () => {
    changeElsewhere(other, '# Calm\n\nWhile downloading.\n', 'Downloading');
    // A slow server: the download waits until the editor has changes.
    const started = path.join(path.dirname(dir), 'download-started');
    const go = path.join(path.dirname(dir), 'download-go');
    git(
      dir,
      'config',
      'remote.origin.uploadpack',
      `touch '${started}'; while [ ! -e '${go}' ]; do sleep 0.1; done; git-upload-pack`,
    );
    const calm = path.join(dir, 'draft', 'calm.md');
    const before = read(calm);
    const head = git(dir, 'rev-parse', 'HEAD');
    const editor = await vscode.window.showTextDocument(vscode.Uri.file(calm));
    api.messages.length = 0;
    try {
      const pulling = vscode.commands.executeCommand(
        'scribbler.getLatestChanges',
        vscode.Uri.file(dir).toString(),
      );
      await waitFor(() => fs.existsSync(started), GIT_WAIT);
      await editor.edit((edit) =>
        edit.insert(
          new vscode.Position(editor.document.lineCount, 0),
          'Typed meanwhile.\n',
        ),
      );
      fs.writeFileSync(go, '');
      await pulling;
      await api.idle();
    } finally {
      git(dir, 'config', '--unset', 'remote.origin.uploadpack');
      // A download still waiting for the go would never end.
      fs.writeFileSync(go, '');
    }
    const message = api.messages.at(-1);
    assert.equal(
      message?.text,
      "'Calm' got unsaved changes while Scribbler was getting the latest changes from the server, so it changed no files. Save it, then get the latest changes again.",
    );
    assert.deepEqual(message?.actions, ['Save', 'Get Latest Changes']);
    assert.equal(git(dir, 'rev-parse', 'HEAD'), head);
    assert.equal(read(calm), before);
    assert.equal(
      git(dir, 'log', '-1', '--format=%s', 'origin/main'),
      'Downloading',
    );

    await vscode.commands.executeCommand('workbench.action.files.revert');
    await vscode.commands.executeCommand(
      'scribbler.getLatestChanges',
      vscode.Uri.file(dir).toString(),
    );
    await api.idle();
    assert.equal(git(dir, 'log', '-1', '--format=%s'), 'Downloading');
    assert.equal(read(calm), '# Calm\n\nWhile downloading.\n');
  });

  test('an editor changed while downloading on open says so', async () => {
    changeElsewhere(other, '# Calm\n\nOn open.\n', 'On open');
    const base = path.dirname(dir);
    const third = path.join(base, 'third');
    git(base, 'clone', '-q', path.join(base, 'remote.git'), third);
    git(third, 'reset', '-q', '--hard', 'HEAD~1');
    const started = path.join(base, 'open-started');
    const go = path.join(base, 'open-go');
    git(
      third,
      'config',
      'remote.origin.uploadpack',
      `touch '${started}'; while [ ! -e '${go}' ]; do sleep 0.1; done; git-upload-pack`,
    );
    const calm = path.join(third, 'draft', 'calm.md');
    const before = read(calm);
    const head = git(third, 'rev-parse', 'HEAD');
    api.messages.length = 0;
    let adding: Promise<unknown> = Promise.resolve();
    try {
      // Adding waits until Scribbler is idle, which the download is not.
      adding = addFolder(third);
      // The fetch starts after the project has loaded and git has looked at
      // the repository: on Windows that took more than 5 s.
      await waitFor(() => fs.existsSync(started), {
        timeoutMs: GIT_WAIT,
        explain: () => ({
          folders: vscode.workspace.workspaceFolders?.length,
          log: api.log().slice(-10),
        }),
      });
      const editor = await vscode.window.showTextDocument(
        vscode.Uri.file(calm),
      );
      await editor.edit((edit) =>
        edit.insert(
          new vscode.Position(editor.document.lineCount, 0),
          'Typed on open.\n',
        ),
      );
      fs.writeFileSync(go, '');
      await adding;
      await waitFor(
        () =>
          api.messages.some((message) =>
            /got unsaved changes/.test(message.text),
          ),
        GIT_WAIT,
      );
      const message = api.messages.find((candidate) =>
        /got unsaved changes/.test(candidate.text),
      );
      assert.equal(message?.level, 'warning');
      assert.equal(
        message?.text,
        "'Calm' got unsaved changes while Scribbler was getting the latest changes from the server, so it changed no files. Save it, then get the latest changes again.",
      );
      assert.deepEqual(message?.actions, ['Save', 'Get Latest Changes']);
      assert.equal(git(third, 'rev-parse', 'HEAD'), head);
      assert.equal(read(calm), before);
      await vscode.commands.executeCommand('workbench.action.files.revert');
    } finally {
      git(third, 'config', '--unset', 'remote.origin.uploadpack');
      // Let a download still waiting go on, and the add finish, before the
      // folder goes: an add that outlives the test fails unhandled.
      fs.writeFileSync(go, '');
      await adding.catch(() => undefined);
      await closeAllEditors();
      await removeFolder(third);
    }
  });

  test('diverged histories change nothing and say why', async () => {
    fs.writeFileSync(
      path.join(second, 'draft', 'calm.md'),
      '# Calm\n\nWritten here.\n',
    );
    git(second, 'commit', '-q', '-am', 'Here');
    changeElsewhere(other, '# Calm\n\nLaptop again.\n', 'Laptop again');
    const head = git(second, 'rev-parse', 'HEAD');
    api.messages.length = 0;
    await addFolder(second);
    await waitFor(() =>
      api.messages.some((message) =>
        /both have save points that the other doesn't have/.test(message.text),
      ),
    );
    const message = api.messages.find((candidate) =>
      /both have save points/.test(candidate.text),
    );
    assert.deepEqual(message?.actions, ['Show Output']);
    assert.equal(git(second, 'rev-parse', 'HEAD'), head);
    assert.equal(
      read(path.join(second, 'draft', 'calm.md')),
      '# Calm\n\nWritten here.\n',
    );
  });
});

suite(
  'Save points: sending from a project inside a larger repository',
  function () {
    this.timeout(GIT_TIMEOUT);
    let api: TestApi;
    let dir: string;
    let remote: string;
    const key = () => vscode.Uri.file(dir).toString();
    const save = async (name: string, ...answers: unknown[]) => {
      fs.appendFileSync(path.join(dir, 'draft', 'calm.md'), `${name}.\n`);
      await api.idle();
      api.prompter.queue(name, '', ...answers);
      await vscode.commands.executeCommand('scribbler.createSavePoint', key());
      await api.idle();
      assert.equal(api.prompter.pending(), 0, 'unused answers');
    };

    suiteSetup(async () => {
      api = await getApi();
      dir = copyFixture('basic');
      const repo = path.dirname(dir);
      remote = `${repo}-remote.git`;
      setting(dir, 'pushOnSavePoint: true');
      fs.writeFileSync(path.join(repo, 'code.txt'), 'code\n');
      git(repo, 'init', '-q', '-b', 'main');
      git(repo, 'add', '-A');
      git(repo, 'commit', '-q', '-m', 'Code and book');
      git(repo, 'init', '-q', '--bare', '-b', 'main', remote);
      git(repo, 'remote', 'add', 'origin', remote);
      git(repo, 'push', '-q', '-u', 'origin', 'main');
      api.prompter.queue('Use That Repository');
      await addFolder(dir);
    });

    suiteTeardown(async () => {
      await closeAllEditors();
      await removeFolder(dir);
      await removeTree(remote);
    });

    test('asks before sending the whole repository, until the answer is yes', async () => {
      const asked = () => api.prompter.asked.length;
      const before = asked();
      await save('First', false);
      assert.equal(asked(), before + 3);
      assert.match(
        api.prompter.asked.at(-1) ?? '',
        /^Send the save points of Basic to the server\?/,
      );
      assert.equal(
        git(remote, 'log', '-1', '--format=%s', 'main'),
        'Code and book',
      );
      assert.match(api.messages.at(-1)?.text ?? '', /stays on this computer/);

      await save('Second', true);
      assert.equal(git(remote, 'log', '-1', '--format=%s', 'main'), 'Second');

      const now = asked();
      await save('Third');
      assert.equal(asked(), now + 2, 'asked again');
      assert.equal(git(remote, 'log', '-1', '--format=%s', 'main'), 'Third');
    });

    test('asks again when save points would go to another address', async () => {
      const repo = path.dirname(dir);
      const elsewhere = `${repo}-elsewhere.git`;
      git(repo, 'init', '-q', '--bare', '-b', 'main', elsewhere);
      git(repo, 'remote', 'set-url', '--push', 'origin', elsewhere);
      try {
        const before = api.prompter.asked.length;
        await save('Fourth', true);
        assert.equal(api.prompter.asked.length, before + 3, 'asked again');
        assert.ok(
          (api.prompter.details.at(-1) ?? '').includes(
            `It goes to ${elsewhere}, branch main.`,
          ),
          api.prompter.details.at(-1),
        );
        // The save point goes to the address shown; the fetch address keeps
        // what it had.
        assert.equal(
          git(elsewhere, 'log', '-1', '--format=%s', 'main'),
          'Fourth',
        );
        assert.equal(
          git(elsewhere, 'rev-parse', 'main'),
          git(repo, 'rev-parse', 'HEAD'),
        );
        assert.equal(git(remote, 'log', '-1', '--format=%s', 'main'), 'Third');
      } finally {
        // Not `set-url --delete`: it takes a regex, and the backslashes of a
        // Windows path don't match themselves in one.
        git(repo, 'config', '--unset-all', 'remote.origin.pushurl');
        await removeTree(elsewhere);
      }
    });

    test('sends nothing when the address changes while it asks', async () => {
      const repo = path.dirname(dir);
      const first = `${repo}-first.git`;
      const second = `${repo}-second.git`;
      git(repo, 'init', '-q', '--bare', '-b', 'main', first);
      git(repo, 'init', '-q', '--bare', '-b', 'main', second);
      git(repo, 'remote', 'set-url', '--push', 'origin', first);
      try {
        await save('Sixth', () => {
          // Another tool points the remote elsewhere while the question is open.
          git(repo, 'remote', 'set-url', '--push', 'origin', second);
          return true;
        });
        assert.equal(
          api.messages.at(-1)?.text,
          'Where Basic sends its save points changed while Scribbler was getting ready to send, so the save point was not sent. It is safe on this computer; it goes along with the next save point.',
        );
        for (const bare of [first, second]) {
          assert.equal(git(bare, 'rev-list', '--all'), '');
        }
      } finally {
        git(repo, 'config', '--unset-all', 'remote.origin.pushurl');
        await removeTree(first);
        await removeTree(second);
      }
    });
  },
);
