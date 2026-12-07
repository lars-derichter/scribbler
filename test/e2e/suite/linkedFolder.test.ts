import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  copyFixture,
  getApi,
  read,
  removeFolder,
  type TestApi,
} from '../helpers';

// A section folder that is a committed symlink to a folder elsewhere: an
// untrusted project could aim ordinary actions at files outside it.
suite('A section folder linked out of the project', () => {
  let api: TestApi;
  let dir: string;
  let outside: string;
  let ideas: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const element = (id: string) => api.element(dir, id);
  const run = (command: string, ...args: unknown[]) =>
    vscode.commands.executeCommand(`scribbler.${command}`, ...args);
  const lastMessage = () => api.messages[api.messages.length - 1];
  const refused = () => {
    const message = lastMessage();
    assert.equal(message?.level, 'error');
    assert.match(
      message?.text ?? '',
      /^Scribbler won't write notes(\/.*)?: it leads outside the project folder through a link\.$/,
    );
  };

  suiteSetup(async function () {
    if (process.platform === 'win32') {
      this.skip(); // Symlinks need extra rights on Windows.
    }
    api = await getApi();
    dir = copyFixture('metadata');
    outside = fs.mkdtempSync(path.join(os.tmpdir(), 'scribbler-outside-'));
    fs.cpSync(file('notes'), outside, { recursive: true });
    fs.rmSync(file('notes'), { recursive: true, force: true });
    fs.symlinkSync(outside, file('notes'), 'dir');
    ideas = read(path.join(outside, 'ideas.md'));
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    if (dir === undefined) {
      return;
    }
    await closeAllEditors();
    await removeFolder(dir);
    fs.rmSync(outside, { recursive: true, force: true });
  });

  setup(async () => {
    await closeAllEditors();
    api.messages.length = 0;
  });

  teardown(() => {
    assert.equal(api.prompter.pending(), 0, 'unused test answers');
    assert.equal(read(path.join(outside, 'ideas.md')), ideas);
    assert.deepEqual(fs.readdirSync(outside), ['ideas.md']);
  });

  test('Set Status is refused for a closed file', async () => {
    api.prompter.queue('final');
    await run('setStatus', element('idea'), [element('idea')]);
    refused();
  });

  test('Set Status is refused for a file open in an editor', async () => {
    await vscode.window.showTextDocument(
      vscode.Uri.file(file('notes', 'ideas.md')),
    );
    api.prompter.queue('final');
    await run('setStatus', element('idea'), [element('idea')]);
    refused();
  });

  test('Rename is refused before the title changes', async () => {
    api.prompter.queue('Better ideas');
    await run('renameScribble', element('idea'));
    refused();
  });

  test('New Scribble is refused', async () => {
    api.prompter.queue('More');
    await run('newScribble', element('notes'));
    refused();
    assert.doesNotMatch(read(file('scribbles.yaml')), /more\.md/);
  });

  test('Move to Trash is refused', async () => {
    await run('moveToTrash', element('idea'), [element('idea')]);
    refused();
    assert.equal(fs.existsSync(file('trash', 'ideas.md')), false);
  });

  test('a section folder in the project is still written', async () => {
    api.prompter.queue('final');
    await run('setStatus', element('sc1'), [element('sc1')]);
    assert.match(read(file('draft', 'scene-1.md')), /status: final/);
  });
});
