import * as assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  emptyFolder,
  getApi,
  projectAt,
  read,
  removeFolder,
  type TestApi,
  type TestFont,
  waitFor,
} from '../helpers';

/** The project's own value of `key` for markdown, as VS Code reads it. */
function markdownValue(dir: string, key: string): unknown {
  return vscode.workspace
    .getConfiguration(undefined, {
      uri: vscode.Uri.file(dir),
      languageId: 'markdown',
    })
    .inspect(key)?.workspaceFolderLanguageValue;
}

suite('Wrap width', () => {
  let api: TestApi;
  let dir: string;

  suiteSetup(async () => {
    api = await getApi();
    dir = emptyFolder('wrapped');
    await addFolder(dir);
    api.prompter.queue('Wrapped');
    await vscode.commands.executeCommand('scribbler.createProject');
    await waitFor(() => projectAt(api, dir) !== undefined);
    await closeAllEditors();
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  setup(() => {
    assert.equal(api.prompter.pending(), 0, 'answers left from a test');
  });

  test('Set Wrap Width changes scribbler.yaml and .editorconfig', async () => {
    await vscode.window.showTextDocument(
      vscode.Uri.file(path.join(dir, 'draft', 'untitled.md')),
    );
    api.prompter.queue('60');
    await vscode.commands.executeCommand('scribbler.setWrapWidth');
    await api.idle();
    assert.equal(api.prompter.pending(), 0);
    assert.match(read(path.join(dir, 'scribbler.yaml')), /^wrap: 60$/m);
    assert.match(
      read(path.join(dir, '.editorconfig')),
      /^\[\*\.md\]\nmax_line_length = 60\n$/m,
    );
  });

  test('cancelling leaves the width as it was', async () => {
    api.prompter.queue(undefined);
    await vscode.commands.executeCommand('scribbler.setWrapWidth');
    assert.match(read(path.join(dir, 'scribbler.yaml')), /^wrap: 60$/m);
  });
});

suite('Zen mode', () => {
  let api: TestApi;
  let dir: string;

  suiteSetup(async () => {
    api = await getApi();
    dir = emptyFolder('zen');
    await addFolder(dir);
    api.prompter.queue('Zen');
    await vscode.commands.executeCommand('scribbler.createProject');
    await waitFor(() => projectAt(api, dir) !== undefined);
  });

  suiteTeardown(async () => {
    await vscode.commands.executeCommand('workbench.action.exitZenMode');
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('enters and leaves Zen mode, with and without arguments', async () => {
    // Extensions can't read inZenMode, so this only checks that every form
    // runs; that exit then toggle enters Zen is VS Code's own behaviour.
    try {
      await vscode.commands.executeCommand('scribbler.toggleZenMode', {
        zen: true,
      });
      await vscode.commands.executeCommand('scribbler.toggleZenMode', {
        zen: true,
      });
      await vscode.commands.executeCommand('scribbler.toggleZenMode');
      await vscode.commands.executeCommand('scribbler.toggleZenMode', {
        zen: false,
      });
    } finally {
      await vscode.commands.executeCommand('workbench.action.exitZenMode');
    }
    assert.equal(api.prompter.pending(), 0);
  });

  test('hides the scrollbar of scribbles while in Zen mode', async () => {
    try {
      await vscode.commands.executeCommand('scribbler.toggleZenMode', {
        zen: true,
      });
      await waitFor(
        () => markdownValue(dir, 'editor.scrollbar.vertical') === 'hidden',
      );
      // A window setting: the e2e window is a workspace of several folders,
      // where VS Code won't apply it from a folder, so Scribbler leaves it.
      assert.equal(
        vscode.workspace
          .getConfiguration('workbench.editor', vscode.Uri.file(dir))
          .inspect('editorActionsLocation')?.workspaceFolderValue,
        undefined,
      );
      await vscode.commands.executeCommand('scribbler.toggleZenMode', {
        zen: false,
      });
      await waitFor(
        () => markdownValue(dir, 'editor.scrollbar.vertical') === undefined,
      );
    } finally {
      await vscode.commands.executeCommand('workbench.action.exitZenMode');
    }
  });
});

suite('Typewriter scrolling', () => {
  let api: TestApi;
  let dir: string;
  const lines = () => markdownValue(dir, 'editor.cursorSurroundingLines');

  suiteSetup(async () => {
    api = await getApi();
    dir = emptyFolder('typewriter');
    await addFolder(dir);
    api.prompter.queue('Typewriter');
    await vscode.commands.executeCommand('scribbler.createProject');
    await waitFor(() => projectAt(api, dir) !== undefined);
  });

  suiteTeardown(async () => {
    await vscode.commands.executeCommand('workbench.action.exitZenMode');
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('is a [markdown] setting of the project, and of no other', async () => {
    await vscode.commands.executeCommand('scribbler.toggleTypewriterScrolling');
    await waitFor(() => lines() === 999);
    const inspected = vscode.workspace
      .getConfiguration(undefined, {
        uri: vscode.Uri.file(dir),
        languageId: 'markdown',
      })
      .inspect('editor.cursorSurroundingLines');
    assert.equal(inspected?.globalLanguageValue, undefined);
    assert.equal(inspected?.globalValue, undefined);
    assert.equal(inspected?.workspaceFolderValue, undefined);
    assert.match(
      read(path.join(dir, '.vscode', 'settings.json')),
      /"\[markdown\]"[\s\S]*"editor\.cursorSurroundingLines": 999/,
    );

    await vscode.commands.executeCommand('scribbler.toggleTypewriterScrolling');
    await waitFor(() => lines() === undefined);
  });

  test('follows Zen mode with the withZen default', async () => {
    await vscode.workspace
      .getConfiguration('scribbler.typewriter', vscode.Uri.file(dir))
      .update('default', 'withZen', vscode.ConfigurationTarget.WorkspaceFolder);
    try {
      await vscode.commands.executeCommand('scribbler.toggleZenMode', {
        zen: true,
      });
      await waitFor(() => lines() === 999);
      await vscode.commands.executeCommand('scribbler.toggleZenMode', {
        zen: false,
      });
      await waitFor(() => lines() === undefined);
    } finally {
      await vscode.commands.executeCommand('workbench.action.exitZenMode');
      await vscode.workspace
        .getConfiguration('scribbler.typewriter', vscode.Uri.file(dir))
        .update(
          'default',
          undefined,
          vscode.ConfigurationTarget.WorkspaceFolder,
        );
    }
  });

  test('opening the project puts it in the state of its default', async () => {
    await vscode.workspace
      .getConfiguration('scribbler.typewriter', vscode.Uri.file(dir))
      .update('default', 'on', vscode.ConfigurationTarget.WorkspaceFolder);
    try {
      await removeFolder(dir);
      await waitFor(() => projectAt(api, dir) === undefined);
      await addFolder(dir);
      await waitFor(() => projectAt(api, dir) !== undefined);
      await waitFor(() => lines() === 999);
    } finally {
      await vscode.workspace
        .getConfiguration('scribbler.typewriter', vscode.Uri.file(dir))
        .update(
          'default',
          undefined,
          vscode.ConfigurationTarget.WorkspaceFolder,
        );
      // Clear it directly: toggling would turn it on in every open project.
      await vscode.workspace
        .getConfiguration(undefined, {
          uri: vscode.Uri.file(dir),
          languageId: 'markdown',
        })
        .update(
          'editor.cursorSurroundingLines',
          undefined,
          vscode.ConfigurationTarget.WorkspaceFolder,
          true,
        );
      await waitFor(() => lines() === undefined);
    }
  });
});

suite('Font install', () => {
  let api: TestApi;
  let fonts: string;
  const bytes = new TextEncoder().encode('not really a font');
  const font = (sha256: string): TestFont => ({
    id: 'typewriter',
    family: 'Test Writer',
    stack: "'Test Writer', monospace",
    serif: false,
    description: 'A test font',
    licence: 'https://example.com/licence',
    files: [
      {
        name: 'TestWriter-Regular.ttf',
        url: 'https://example.com/TestWriter-Regular.ttf',
        sha256,
        style: 'Regular',
      },
    ],
  });
  const good = createHash('sha256').update(bytes).digest('hex');

  suiteSetup(async () => {
    api = await getApi();
    fonts = emptyFolder('user-fonts');
  });

  setup(() => {
    api.fonts({
      fetch: () => Promise.resolve(bytes),
      userFolder: fonts,
      systemFolders: [],
    });
  });

  suiteTeardown(() => {
    api.fonts(undefined);
  });

  test('a file with the wrong checksum installs nothing', async () => {
    const bad = font('0'.repeat(64));
    await assert.rejects(api.installFont(bad), /checksum differs/);
    assert.deepEqual(fs.readdirSync(fonts), []);
    assert.equal(await api.fontInstalled(bad), false);
  });

  test('a checked file lands in the user font folder', async () => {
    const checked = font(good);
    assert.equal(await api.fontInstalled(checked), false);
    await api.installFont(checked);
    assert.deepEqual(
      fs.readFileSync(path.join(fonts, 'TestWriter-Regular.ttf')),
      Buffer.from(bytes),
    );
    assert.equal(await api.fontInstalled(checked), true);
  });
});

suite('Change Font', () => {
  let api: TestApi;
  let dir: string;
  const family = () => markdownValue(dir, 'editor.fontFamily');
  const column = () => markdownValue(dir, 'editor.wordWrapColumn');
  const openScribble = () =>
    vscode.window.showTextDocument(
      vscode.Uri.file(path.join(dir, 'draft', 'untitled.md')),
    );

  suiteSetup(async () => {
    api = await getApi();
    dir = emptyFolder('font');
    await addFolder(dir);
    api.prompter.queue('Font');
    await vscode.commands.executeCommand('scribbler.createProject');
    await waitFor(() => projectAt(api, dir) !== undefined);
    await closeAllEditors();
    api.fonts({
      fetch: () => Promise.reject(new Error('no network in tests')),
      userFolder: emptyFolder('font-folder'),
      systemFolders: [],
    });
  });

  suiteTeardown(async () => {
    api.fonts(undefined);
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('writes the font for scribbles and offers a missing one', async () => {
    const asked = api.prompter.asked.length;
    await openScribble();
    api.prompter.queue('serif', undefined);
    await vscode.commands.executeCommand('scribbler.changeFont');
    await waitFor(() => api.prompter.pending() === 0);
    await waitFor(() => family() === "'Source Serif 4', Charter, serif");
    assert.ok(
      api.prompter.asked
        .slice(asked)
        .some((question) =>
          question.includes("Source Serif 4 isn't installed"),
        ),
      api.prompter.asked.slice(asked).join('\n'),
    );
    const typefaces = api.prompter.picks.at(-1)?.choices ?? [];
    assert.match(typefaces[0]?.description ?? '', /Scribbler downloads it/);
  });

  test('moves a wrap column the setup wrote with the font', async () => {
    await vscode.workspace
      .getConfiguration(undefined, {
        uri: vscode.Uri.file(dir),
        languageId: 'markdown',
      })
      .update(
        'editor.wordWrapColumn',
        84,
        vscode.ConfigurationTarget.WorkspaceFolder,
        true,
      );
    await waitFor(() => column() === 84);
    await openScribble();
    api.prompter.queue('other', 'Menlo, monospace');
    await vscode.commands.executeCommand('scribbler.changeFont');
    await waitFor(() => family() === 'Menlo, monospace');
    await waitFor(() => column() === 76);
  });
});
