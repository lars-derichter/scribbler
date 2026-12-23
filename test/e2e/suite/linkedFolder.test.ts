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
  projectAt,
  read,
  removeFolder,
  skipWithoutLinks,
  type TestApi,
  waitFor,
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
    skipWithoutLinks(this);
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
    // The project is gone, and with it the extension's watchers.
    await waitFor(() => projectAt(api, dir) === undefined);
    await api.idle();
    // `outside` stays in the temp folder, as every fixture copy does. On
    // Windows VS Code can still hold a handle on the linked folder for a
    // moment after the workspace folder went, and nothing says when it
    // lets go: deleting it here failed the run with EPERM.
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
    assert.doesNotMatch(read(file('scribbler.yaml')), /more\.md/);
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

// A link that stays inside the project but leads somewhere Scribbler never
// writes by name: a section folder linked to .git, a folder on the way to a
// section linked to a hidden folder. Git can't carry links portably, so the
// suite makes them itself.
suite('A section folder linked to a hidden folder in the project', () => {
  let api: TestApi;
  let dir: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const element = (id: string) => api.element(dir, id);
  const run = (command: string, ...args: unknown[]) =>
    vscode.commands.executeCommand(`scribbler.${command}`, ...args);
  const lastMessage = () => api.messages[api.messages.length - 1];
  const config = '[core]\n\trepositoryformatversion = 0\n';
  const refused = () => {
    const message = lastMessage();
    assert.equal(message?.level, 'error');
    assert.match(
      message?.text ?? '',
      /^Scribbler won't write notes(\/.*)?: it leads into \.git\/ through a link, and Scribbler doesn't write in a folder whose name starts with a dot\.$/,
    );
  };

  suiteSetup(async function () {
    skipWithoutLinks(this);
    api = await getApi();
    dir = copyFixture('metadata');
    fs.mkdirSync(file('.git'));
    fs.writeFileSync(file('.git', 'config'), config);
    fs.rmSync(file('notes'), { recursive: true, force: true });
    fs.symlinkSync('.git', file('notes'), 'dir');
    // A section whose folder lies behind a link to a hidden folder.
    fs.mkdirSync(file('.hidden', 'empty'), { recursive: true });
    fs.symlinkSync('.hidden', file('deep'), 'dir');
    const manifest = read(file('scribbler.yaml'))
      .replace('{ id: idea, file: ideas.md }', '{ id: idea, file: config }')
      .replace(
        '  - { id: trash,',
        '  - { id: deep, title: Deep, folder: deep/empty, children: [] }\n  - { id: trash,',
      );
    fs.writeFileSync(file('scribbler.yaml'), manifest);
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    if (dir === undefined) {
      return;
    }
    await closeAllEditors();
    await removeFolder(dir);
  });

  setup(async () => {
    await closeAllEditors();
    api.messages.length = 0;
  });

  teardown(() => {
    assert.equal(api.prompter.pending(), 0, 'unused test answers');
    assert.equal(read(file('.git', 'config')), config);
    assert.deepEqual(fs.readdirSync(file('.git')), ['config']);
  });

  test('Set Status is refused for a closed file', async () => {
    api.prompter.queue('final');
    await run('setStatus', element('idea'), [element('idea')]);
    refused();
  });

  test('Set Status is refused for a file open in an editor', async () => {
    await vscode.window.showTextDocument(
      vscode.Uri.file(file('notes', 'config')),
    );
    api.prompter.queue('final');
    await run('setStatus', element('idea'), [element('idea')]);
    refused();
  });

  test('Rename is refused', async () => {
    api.prompter.queue('Settings');
    await run('renameScribble', element('idea'));
    refused();
  });

  test('Move to Trash is refused', async () => {
    await run('moveToTrash', element('idea'), [element('idea')]);
    refused();
    assert.equal(fs.existsSync(file('trash', 'config')), false);
  });

  test('Merge into it is refused', async () => {
    const scene = read(file('draft', 'scene-3.md'));
    api.prompter.queue('keep');
    await run('mergeScribbles', element('idea'), [
      element('idea'),
      element('sc3'),
    ]);
    refused();
    assert.equal(read(file('draft', 'scene-3.md')), scene);
  });

  test('Delete Section is refused for a folder behind a link to a hidden folder', async () => {
    const manifest = read(file('scribbler.yaml'));
    await run('deleteSection', element('deep'));
    assert.equal(
      projectAt(api, dir)?.sections.some((section) => section.id === 'deep'),
      true,
    );
    assert.equal(read(file('scribbler.yaml')), manifest);
    assert.ok(fs.existsSync(file('.hidden', 'empty')));
    const message = lastMessage();
    assert.equal(message?.level, 'error');
    assert.equal(
      message?.text,
      "Scribbler won't delete the section 'Deep': its folder deep/empty/ leads into .hidden/ through a link, and Scribbler doesn't write in a folder whose name starts with a dot. The section stays.",
    );
  });

  test('a section folder in the project is still written', async () => {
    api.prompter.queue('final');
    await run('setStatus', element('sc1'), [element('sc1')]);
    assert.match(read(file('draft', 'scene-1.md')), /status: final/);
  });
});

// A scribble file that is itself a link: Scribbler writes through it, as an
// editor's save does, and the link stays a link. One leads elsewhere in the
// project, one out of it.
suite('A scribble that is a link', () => {
  let api: TestApi;
  let dir: string;
  let outside: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const element = (id: string) => api.element(dir, id);
  const run = (command: string, ...args: unknown[]) =>
    vscode.commands.executeCommand(`scribbler.${command}`, ...args);
  const lastMessage = () => api.messages[api.messages.length - 1];
  const isLink = (...parts: string[]) =>
    fs.lstatSync(file(...parts)).isSymbolicLink();
  const away = '# Scene 3\n\nBen arrives{++ late++}.\n';

  suiteSetup(async function () {
    skipWithoutLinks(this);
    api = await getApi();
    dir = copyFixture('metadata');
    fs.mkdirSync(file('shared'));
    fs.writeFileSync(
      file('shared', 'scene-2.md'),
      read(file('draft', 'scene-2.md')).replace(
        'harbour.',
        'harbour{++ at dawn++}.',
      ),
    );
    fs.rmSync(file('draft', 'scene-2.md'));
    fs.symlinkSync(
      path.join('..', 'shared', 'scene-2.md'),
      file('draft', 'scene-2.md'),
    );
    outside = fs.mkdtempSync(path.join(os.tmpdir(), 'scribbler-outside-'));
    fs.writeFileSync(path.join(outside, 'scene-3.md'), away);
    fs.rmSync(file('draft', 'scene-3.md'));
    fs.symlinkSync(
      path.join(outside, 'scene-3.md'),
      file('draft', 'scene-3.md'),
    );
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    if (dir === undefined) {
      return;
    }
    await closeAllEditors();
    await removeFolder(dir);
  });

  setup(() => {
    api.messages.length = 0;
  });

  teardown(() => {
    assert.equal(api.prompter.pending(), 0, 'unused test answers');
    assert.ok(isLink('draft', 'scene-2.md'), 'still a link');
    assert.ok(isLink('draft', 'scene-3.md'), 'still a link');
    assert.equal(read(path.join(outside, 'scene-3.md')), away);
  });

  test('Set Status on a closed scribble writes through its link', async () => {
    api.prompter.queue('final');
    await run('setStatus', element('sc2'), [element('sc2')]);
    assert.match(read(file('shared', 'scene-2.md')), /status: final/);
  });

  test('Accept All on a closed scribble writes through its link', async () => {
    await run('acceptAllChanges', element('sc2'), [element('sc2')]);
    assert.match(read(file('shared', 'scene-2.md')), /harbour at dawn\./);
  });

  test('a scribble linked out of the project is refused on both paths', async () => {
    const refused = () => {
      assert.equal(lastMessage()?.level, 'error');
      assert.match(
        lastMessage()?.text ?? '',
        /^Scribbler won't write draft\/scene-3\.md: it leads outside the project folder through a link\.$/,
      );
    };
    api.prompter.queue('final');
    await run('setStatus', element('sc3'), [element('sc3')]);
    refused();
    await run('acceptAllChanges', element('sc3'), [element('sc3')]);
    refused();
  });
});
