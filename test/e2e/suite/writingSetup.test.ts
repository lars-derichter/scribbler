import * as assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  EXTENSION_ID,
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

/** Sets the project's own value of `key` for markdown; undefined removes it. */
async function setMarkdownValue(
  dir: string,
  key: string,
  value: unknown,
): Promise<void> {
  await vscode.workspace
    .getConfiguration(undefined, {
      uri: vscode.Uri.file(dir),
      languageId: 'markdown',
    })
    .update(key, value, vscode.ConfigurationTarget.WorkspaceFolder, true);
}

suite('Wrap width', () => {
  let api: TestApi;
  let dir: string;

  suiteSetup(async () => {
    api = await getApi();
    dir = emptyFolder('wrapped');
    await addFolder(dir);
    api.prompter.queue('Wrapped', 'Skip');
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
    api.prompter.queue('Zen', 'Skip');
    await vscode.commands.executeCommand('scribbler.createProject');
    await waitFor(() => projectAt(api, dir) !== undefined);
  });

  suiteTeardown(async () => {
    await vscode.commands.executeCommand('workbench.action.exitZenMode');
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('Zen and Typewriter have Cmd+Alt keys on the Mac only', () => {
    const extension = vscode.extensions.getExtension(EXTENSION_ID);
    const bindings = (
      extension?.packageJSON as {
        contributes: {
          keybindings: { command: string; key: string; when: string }[];
        };
      }
    ).contributes.keybindings.filter((binding) =>
      binding.key.startsWith('cmd+alt+'),
    );
    assert.deepEqual(
      bindings.map((binding) => [binding.command, binding.key]),
      [
        ['scribbler.toggleTypewriterScrolling', 'cmd+alt+w'],
        ['scribbler.toggleZenMode', 'cmd+alt+z'],
        ['scribbler.toggleZenMode', 'cmd+alt+z'],
      ],
    );
    for (const binding of bindings) {
      assert.ok(binding.when.startsWith('isMac && '), binding.when);
    }
    // With a Find box open, Cmd+Alt+W is VS Code's Match Whole Word.
    assert.match(bindings[0]?.when ?? '', /!findWidgetVisible/);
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
      // Window settings: the e2e window is a workspace of several folders,
      // where VS Code won't apply them from a folder, so Scribbler leaves
      // them. (The border's merge is unit-tested in zenExtras.test.ts.)
      for (const key of [
        'workbench.editor.editorActionsLocation',
        'workbench.colorCustomizations',
      ]) {
        assert.equal(
          vscode.workspace
            .getConfiguration(undefined, vscode.Uri.file(dir))
            .inspect(key)?.workspaceFolderValue,
          undefined,
          key,
        );
      }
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

  test('takes the ruler away in Zen and gives back its old width', async () => {
    const size = () =>
      markdownValue(dir, 'editor.scrollbar.verticalScrollbarSize');
    const setSize = (value: number | undefined) =>
      vscode.workspace
        .getConfiguration(undefined, {
          uri: vscode.Uri.file(dir),
          languageId: 'markdown',
        })
        .update(
          'editor.scrollbar.verticalScrollbarSize',
          value,
          vscode.ConfigurationTarget.WorkspaceFolder,
          true,
        );
    try {
      await setSize(10);
      await waitFor(() => size() === 10);
      await vscode.commands.executeCommand('scribbler.toggleZenMode', {
        zen: true,
      });
      await waitFor(() => size() === 0);
      await vscode.commands.executeCommand('scribbler.toggleZenMode', {
        zen: false,
      });
      await waitFor(() => size() === 10);

      // Changed by the writer while in Zen: stays when Zen ends.
      await vscode.commands.executeCommand('scribbler.toggleZenMode', {
        zen: true,
      });
      await waitFor(() => size() === 0);
      await setSize(12);
      await waitFor(() => size() === 12);
      await vscode.commands.executeCommand('scribbler.toggleZenMode', {
        zen: false,
      });
      await api.idle();
      assert.equal(size(), 12);
    } finally {
      await vscode.commands.executeCommand('workbench.action.exitZenMode');
      await setSize(undefined);
    }
  });
});

suite('Typewriter scrolling', () => {
  let api: TestApi;
  let dir: string;
  const lines = () => markdownValue(dir, 'editor.cursorSurroundingLines');
  const top = () => markdownValue(dir, 'editor.padding.top');

  suiteSetup(async () => {
    api = await getApi();
    dir = emptyFolder('typewriter');
    await addFolder(dir);
    api.prompter.queue('Typewriter', 'Skip');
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
    assert.equal(top(), 400);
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
    assert.equal(top(), undefined);
  });

  test("takes the top padding over and gives the setup's back", async () => {
    await setMarkdownValue(dir, 'editor.padding.top', 32);
    await setMarkdownValue(dir, 'editor.padding.bottom', 32);
    try {
      await waitFor(() => top() === 32);
      await vscode.commands.executeCommand(
        'scribbler.toggleTypewriterScrolling',
      );
      await waitFor(() => lines() === 999 && top() === 400);
      await vscode.commands.executeCommand(
        'scribbler.toggleTypewriterScrolling',
      );
      await waitFor(() => lines() === undefined && top() === 32);
    } finally {
      await setMarkdownValue(dir, 'editor.padding.top', undefined);
      await setMarkdownValue(dir, 'editor.padding.bottom', undefined);
    }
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
      await setMarkdownValue(dir, 'editor.cursorSurroundingLines', undefined);
      await setMarkdownValue(dir, 'editor.padding.top', undefined);
      await waitFor(() => lines() === undefined && top() === undefined);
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
    api.prompter.queue('Font', 'Skip');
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

const RECOMMENDED = [
  'lars-derichter.scribbler',
  'lars-derichter.scribbler-theme',
  'esbenp.prettier-vscode',
  'davidanson.vscode-markdownlint',
  'yzhang.markdown-all-in-one',
  'streetsidesoftware.code-spell-checker',
];

suite('Set Up Writing Environment', () => {
  let api: TestApi;
  let dir: string;
  // A stand-in for VS Code's extensions: what counts as installed, what
  // the setup installed, and what fails to install.
  const installed = new Set<string>();
  const installs: string[] = [];
  const failing = new Set<string>();
  const resetExtensions = () => {
    installed.clear();
    installed.add('lars-derichter.scribbler');
    installs.length = 0;
    failing.clear();
  };
  const missing = (ids: readonly string[]) =>
    ids.filter((id) => id !== 'lars-derichter.scribbler');
  const value = (key: string) => markdownValue(dir, key);
  const folderValue = (key: string) =>
    vscode.workspace
      .getConfiguration(undefined, vscode.Uri.file(dir))
      .inspect(key)?.workspaceFolderValue;
  const openScribble = () =>
    vscode.window.showTextDocument(
      vscode.Uri.file(path.join(dir, 'draft', 'untitled.md')),
    );

  suiteSetup(async () => {
    api = await getApi();
    dir = emptyFolder('setup');
    await addFolder(dir);
    api.prompter.queue('Setup', 'Skip');
    await vscode.commands.executeCommand('scribbler.createProject');
    await waitFor(() => projectAt(api, dir) !== undefined);
    await closeAllEditors();
    api.fonts({
      fetch: () => Promise.reject(new Error('no network in tests')),
      userFolder: emptyFolder('setup-fonts'),
      systemFolders: [],
    });
    resetExtensions();
    api.extensions({
      installed: (id) => installed.has(id),
      install: (id) => {
        installs.push(id);
        if (failing.has(id)) {
          return Promise.reject(new Error('Marketplace unreachable'));
        }
        installed.add(id);
        return Promise.resolve();
      },
    });
  });

  suiteTeardown(async () => {
    api.fonts(undefined);
    api.extensions(undefined);
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('writes the settings and files for the choices', async () => {
    await openScribble();
    api.prompter.queue(
      'typewriter',
      '18',
      ['typography', 'quietEditor', 'autoSave', 'prettier'],
      'nl',
      [...RECOMMENDED, 'streetsidesoftware.code-spell-checker-dutch'],
      'install',
      undefined, // the font offer
    );
    await vscode.commands.executeCommand('scribbler.setUpWritingEnvironment');
    await waitFor(() => api.prompter.pending() === 0);
    await waitFor(() =>
      fs.existsSync(path.join(dir, '.vscode', 'extensions.json')),
    );
    await waitFor(() => fs.existsSync(path.join(dir, '.markdownlint.jsonc')));

    // A workspace of several folders: no theme step, no window settings.
    const layout = api.prompter.picks.find((pick) =>
      pick.title.includes('3/7'),
    );
    assert.deepEqual(
      layout?.choices.map((choice) => choice.id),
      [
        'typography',
        'quietEditor',
        'autoSave',
        'prettier',
        'typewriterWithZen',
        'zenOnOpen',
      ],
    );
    assert.ok(!api.prompter.picks.some((pick) => pick.title.includes('4/7')));

    // The recommendations this computer lacks, installed when asked.
    const install = api.prompter.picks.find((pick) =>
      pick.title.includes('7/7'),
    );
    assert.deepEqual(
      install?.choices.filter((choice) => choice.current).map((c) => c.id),
      ['install'],
    );
    assert.match(install?.choices[0]?.detail ?? '', /^Scribbler Theme, /);
    assert.match(install?.choices[0]?.detail ?? '', /, dutch dictionary$/);
    assert.deepEqual(
      installs,
      missing([...RECOMMENDED, 'streetsidesoftware.code-spell-checker-dutch']),
    );

    assert.equal(
      value('editor.fontFamily'),
      "'Courier Prime', 'Courier New', monospace",
    );
    assert.equal(value('editor.fontSize'), 18);
    assert.equal(value('editor.wordWrapColumn'), 76);
    assert.equal(value('editor.minimap.enabled'), false);
    assert.equal(value('files.autoSave'), 'onFocusChange');
    assert.equal(value('editor.defaultFormatter'), 'esbenp.prettier-vscode');
    assert.equal(folderValue('markdown.preview.fontSize'), 18);
    assert.equal(folderValue('zenMode.centerLayout'), undefined);
    assert.equal(
      vscode.workspace
        .getConfiguration(undefined, {
          uri: vscode.Uri.file(dir),
          languageId: 'markdown',
        })
        .inspect('editor.fontFamily')?.globalLanguageValue,
      undefined,
    );

    assert.match(read(path.join(dir, 'cspell.json')), /"language": "nl"/);
    const recommended = read(path.join(dir, '.vscode', 'extensions.json'));
    for (const id of [
      ...RECOMMENDED,
      'streetsidesoftware.code-spell-checker-dutch',
    ]) {
      assert.ok(recommended.includes(`"${id}"`), id);
    }
    assert.match(read(path.join(dir, '.markdownlint.jsonc')), /"MD013": false/);
    assert.ok(
      api.messages.some((message) =>
        message.text.includes(
          'The theme, the quiet window and Zen mode were left out',
        ),
      ),
    );
  });

  test('a second run starts from the project and keeps changes by hand', async () => {
    await vscode.workspace
      .getConfiguration(undefined, {
        uri: vscode.Uri.file(dir),
        languageId: 'markdown',
      })
      .update(
        'editor.cursorWidth',
        3,
        vscode.ConfigurationTarget.WorkspaceFolder,
        true,
      );
    await waitFor(() => value('editor.cursorWidth') === 3);
    await openScribble();
    const before = api.prompter.picks.length;
    api.prompter.queue(
      'typewriter',
      '20',
      ['typography'],
      'nl',
      RECOMMENDED,
      undefined, // the font offer
    );
    await vscode.commands.executeCommand('scribbler.setUpWritingEnvironment');
    await waitFor(() => api.prompter.pending() === 0);
    await waitFor(() => value('editor.fontSize') === 20);

    const picks = api.prompter.picks.slice(before);
    const preselected = (n: number) =>
      picks
        .find((pick) => pick.title.includes(`${n}/7`))
        ?.choices.filter((choice) => choice.current)
        .map((choice) => choice.id);
    assert.deepEqual(preselected(1), ['typewriter']);
    assert.deepEqual(preselected(2), ['18']);
    assert.deepEqual(preselected(3), [
      'typography',
      'quietEditor',
      'autoSave',
      'prettier',
    ]);
    assert.deepEqual(preselected(5), ['nl']);
    // Everything recommended is installed by now: no question 7.
    assert.equal(preselected(7), undefined);

    // The groups left out this time go, except a value changed by hand.
    await waitFor(() => value('editor.minimap.enabled') === undefined);
    assert.equal(value('files.autoSave'), undefined);
    assert.equal(value('editor.cursorWidth'), 3);
    assert.equal(value('editor.wordWrapColumn'), 76);
  });

  test('Set Wrap Width moves the wrap column the setup wrote', async () => {
    await openScribble();
    api.prompter.queue('66');
    await vscode.commands.executeCommand('scribbler.setWrapWidth');
    await waitFor(() => value('editor.wordWrapColumn') === 66);
  });

  test('Remove takes out what the setup wrote and nothing else', async () => {
    const extensions = path.join(dir, '.vscode', 'extensions.json');
    fs.writeFileSync(
      extensions,
      read(extensions).replace(
        '"recommendations": [',
        '"recommendations": [\n    "someone.their-own",',
      ),
    );
    await openScribble();
    const before = api.messages.length;
    await vscode.commands.executeCommand('scribbler.removeWritingSetup');
    await waitFor(() => value('editor.fontFamily') === undefined);
    assert.equal(value('editor.fontSize'), undefined);
    assert.equal(value('editor.wordWrapColumn'), undefined);
    assert.equal(folderValue('markdown.preview.fontSize'), undefined);
    // Changed by hand: stays.
    assert.equal(value('editor.cursorWidth'), 3);
    // The writer's own words and recommendation stay.
    assert.ok(fs.existsSync(path.join(dir, 'cspell.json')));
    const left = read(extensions);
    assert.match(left, /"someone\.their-own"/);
    assert.doesNotMatch(left, /lars-derichter|esbenp|streetsidesoftware/);
    assert.equal(fs.existsSync(path.join(dir, '.markdownlint.jsonc')), false);
    const message = api.messages.slice(before).at(-1);
    assert.match(message?.text ?? '', /Removed the writing setup from 'Setup'/);
    assert.deepEqual(message?.actions, ['Set Up Again']);

    await vscode.commands.executeCommand('scribbler.removeWritingSetup');
    assert.match(
      api.messages.at(-1)?.text ?? '',
      /'Setup' has no writing setup to remove/,
    );
  });

  test('VS Code takes every setting the setup writes from a project', async () => {
    // Trial T4: an application or machine setting can't be written to a
    // workspace, and a setting that isn't language-overridable can't be
    // written for markdown. Writing each one proves it is neither.
    const config = (language: boolean) =>
      language
        ? vscode.workspace.getConfiguration(undefined, {
            uri: vscode.Uri.file(dir),
            languageId: 'markdown',
          })
        : vscode.workspace.getConfiguration(undefined, vscode.Uri.file(dir));
    const seen = new Set<string>();
    const refused: string[] = [];
    for (const setting of api.writingSetupSettings()) {
      const id = `${setting.scope}:${setting.key}`;
      if (seen.has(id)) {
        continue;
      }
      seen.add(id);
      const markdown = setting.scope === 'markdown';
      const target =
        setting.scope === 'window'
          ? vscode.ConfigurationTarget.Workspace
          : vscode.ConfigurationTarget.WorkspaceFolder;
      const before = markdown
        ? config(true).inspect(setting.key)?.workspaceFolderLanguageValue
        : setting.scope === 'window'
          ? config(false).inspect(setting.key)?.workspaceValue
          : config(false).inspect(setting.key)?.workspaceFolderValue;
      try {
        await config(markdown).update(
          setting.key,
          setting.value,
          target,
          markdown,
        );
        await config(markdown).update(setting.key, before, target, markdown);
      } catch (error) {
        refused.push(`${id}: ${String(error)}`);
      }
    }
    assert.deepEqual(refused, []);
    assert.ok(seen.size > 40, `only ${seen.size} settings`);
  });

  test('Not now writes the setup and installs nothing', async () => {
    resetExtensions();
    await openScribble();
    api.prompter.queue(
      'typewriter',
      '20',
      ['typography'],
      'nl',
      RECOMMENDED,
      'later',
      undefined, // the font offer
    );
    await vscode.commands.executeCommand('scribbler.setUpWritingEnvironment');
    await waitFor(() => api.prompter.pending() === 0);
    await waitFor(() => value('editor.fontSize') === 20);
    assert.deepEqual(installs, []);
  });

  test('cancelling the install question writes and installs nothing', async () => {
    resetExtensions();
    await openScribble();
    api.prompter.queue(
      'typewriter',
      '16',
      ['typography'],
      'nl',
      RECOMMENDED,
      undefined,
    );
    await vscode.commands.executeCommand('scribbler.setUpWritingEnvironment');
    await waitFor(() => api.prompter.pending() === 0);
    await api.idle();
    assert.equal(value('editor.fontSize'), 20);
    assert.deepEqual(installs, []);
  });

  test('an install that fails leaves the others and says which', async () => {
    resetExtensions();
    failing.add('esbenp.prettier-vscode');
    await openScribble();
    const before = api.messages.length;
    api.prompter.queue(
      'typewriter',
      '20',
      ['typography'],
      'nl',
      RECOMMENDED,
      'install',
      undefined, // the font offer
    );
    await vscode.commands.executeCommand('scribbler.setUpWritingEnvironment');
    await waitFor(() => api.prompter.pending() === 0);
    await waitFor(() => installs.length === missing(RECOMMENDED).length);
    assert.deepEqual(installs, missing(RECOMMENDED));
    assert.equal(installed.has('esbenp.prettier-vscode'), false);
    assert.equal(installed.has('yzhang.markdown-all-in-one'), true);
    const warning = api.messages
      .slice(before)
      .find((message) => message.level === 'warning');
    assert.match(
      warning?.text ?? '',
      /^Scribbler couldn't install Prettier: Marketplace unreachable\./,
    );
  });

  test('a run while typewriter scrolling is on leaves its top padding', async () => {
    resetExtensions();
    for (const id of RECOMMENDED) {
      installed.add(id);
    }
    await setMarkdownValue(dir, 'editor.cursorSurroundingLines', 999);
    await setMarkdownValue(dir, 'editor.padding.top', 400);
    try {
      await waitFor(() => value('editor.padding.top') === 400);
      await openScribble();
      api.prompter.queue(
        'typewriter',
        '20',
        ['quietEditor'],
        'nl',
        RECOMMENDED,
        undefined, // the font offer
      );
      await vscode.commands.executeCommand('scribbler.setUpWritingEnvironment');
      await waitFor(() => api.prompter.pending() === 0);
      await waitFor(() => value('editor.padding.bottom') === 32);
      assert.equal(value('editor.padding.top'), 400);
    } finally {
      await setMarkdownValue(dir, 'editor.cursorSurroundingLines', undefined);
      await setMarkdownValue(dir, 'editor.padding.top', undefined);
    }
  });
});

suite('A project in a font this computer lacks', () => {
  let api: TestApi;
  let dir: string;
  let fonts: string;

  suiteSetup(async () => {
    api = await getApi();
    // The test profile keeps globalState from run to run.
    await api.resetFontOffers(true);
    fonts = emptyFolder('missing-fonts');
    api.fonts({
      fetch: () => Promise.reject(new Error('no network in tests')),
      userFolder: fonts,
      systemFolders: [],
    });
    dir = emptyFolder('serif-book');
    fs.writeFileSync(
      path.join(dir, 'scribbler.yaml'),
      'version: 1\ntitle: Serif Book\nsections:\n  - { id: draft, title: Draft, folder: draft, children: [] }\n',
    );
    fs.mkdirSync(path.join(dir, 'draft'));
    fs.mkdirSync(path.join(dir, '.vscode'));
    fs.writeFileSync(
      path.join(dir, '.vscode', 'settings.json'),
      JSON.stringify({
        '[markdown]': {
          'editor.fontFamily': "'Source Serif 4', Charter, serif",
        },
      }),
    );
  });

  suiteTeardown(async () => {
    api.fonts(undefined);
    await api.resetFontOffers(true);
    await removeFolder(dir);
  });

  test('offers the font once when the project opens', async () => {
    const asked = api.prompter.asked.length;
    api.prompter.queue("Don't Ask Again");
    await addFolder(dir);
    await waitFor(() => projectAt(api, dir) !== undefined);
    await waitFor(() => api.prompter.pending() === 0);
    const questions = api.prompter.asked.slice(asked);
    assert.equal(questions.length, 1, questions.join('\n'));
    assert.match(
      questions[0] ?? '',
      /'Serif Book' writes in Source Serif 4, which isn't installed/,
    );
    assert.deepEqual(fs.readdirSync(fonts), []);
  });

  test("Don't Ask Again holds in a later session", async () => {
    await removeFolder(dir);
    await waitFor(() => projectAt(api, dir) === undefined);
    await api.resetFontOffers(false);
    const asked = api.prompter.asked.length;
    await addFolder(dir);
    await waitFor(() => projectAt(api, dir) !== undefined);
    await api.idle();
    assert.deepEqual(api.prompter.asked.slice(asked), []);
  });
});
