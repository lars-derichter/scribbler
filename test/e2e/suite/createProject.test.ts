import * as assert from 'node:assert/strict';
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
  waitFor,
} from '../helpers';

suite('Create project', () => {
  let api: TestApi;
  let dir: string;

  suiteSetup(async () => {
    api = await getApi();
    dir = emptyFolder('novel');
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('cancelling the title writes nothing', async () => {
    api.prompter.queue(undefined);
    await vscode.commands.executeCommand('scribbler.createProject');
    assert.equal(fs.existsSync(path.join(dir, 'scribbler.yaml')), false);
    assert.equal(projectAt(api, dir), undefined);
  });

  test('creates the manifest, the sections and a first scribble', async () => {
    api.prompter.queue('My Novel', 'Skip');
    await vscode.commands.executeCommand('scribbler.createProject');

    const manifest = read(path.join(dir, 'scribbler.yaml'));
    assert.match(manifest, /^title: My Novel$/m);
    for (const folder of ['draft', 'notes', 'trash']) {
      assert.ok(fs.statSync(path.join(dir, folder)).isDirectory(), folder);
    }
    assert.equal(
      read(path.join(dir, 'draft', 'untitled.md')),
      '# Untitled\n\n',
    );

    const project = projectAt(api, dir);
    assert.ok(project);
    assert.equal(project.title, 'My Novel');
    assert.deepEqual(
      project.sections.map((section) => section.id),
      ['draft', 'notes', 'trash'],
    );
    const [first] = project.sections[0]?.children ?? [];
    assert.equal(first?.file, 'untitled.md');
    assert.equal(first?.title, 'Untitled');

    await waitFor(
      () =>
        vscode.window.activeTextEditor?.document.uri.fsPath ===
        path.join(dir, 'draft', 'untitled.md'),
    );
    assert.equal(vscode.window.activeTextEditor?.selection.active.line, 2);
  });

  test('Skip writes no writing setup', () => {
    assert.equal(fs.existsSync(path.join(dir, '.vscode')), false);
    assert.equal(fs.existsSync(path.join(dir, 'cspell.json')), false);
    assert.equal(fs.existsSync(path.join(dir, '.markdownlint.jsonc')), false);
  });

  test('writes the wrap width to .editorconfig and turns on proseWrap', () => {
    assert.match(read(path.join(dir, 'scribbler.yaml')), /^wrap: 76$/m);
    const editorConfig = read(path.join(dir, '.editorconfig'));
    assert.match(editorConfig, /^\[\*\.md\]\nmax_line_length = 76\n$/m);
    assert.doesNotMatch(editorConfig, /^root\s*=/m);
    // No Prettier config up the temp folder's tree, so the project gets one.
    assert.match(read(path.join(dir, '.prettierrc')), /^proseWrap: always$/m);
  });

  test('does not create a second project', async () => {
    const before = api.messages.length;
    await vscode.commands.executeCommand('scribbler.createProject');
    assert.match(
      api.messages[before]?.text ?? '',
      /Every workspace folder already has a Scribbler project/,
    );
  });
});

suite('Create project under a Prettier config', () => {
  let api: TestApi;
  let dir: string;

  suiteSetup(async () => {
    api = await getApi();
    dir = emptyFolder('essay');
    // Prettier would use this config for the project's markdown.
    fs.writeFileSync(
      path.join(path.dirname(dir), '.prettierrc.json'),
      '{ "singleQuote": true }\n',
    );
    fs.writeFileSync(
      path.join(dir, '.editorconfig'),
      '[*]\nindent_size = 2\n\n[*.md]\ntrim_trailing_whitespace = false\n',
    );
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('keeps the config, says why the width does nothing, and adds the width to .editorconfig', async () => {
    const before = api.messages.length;
    api.prompter.queue('Essay', 'Skip');
    await vscode.commands.executeCommand('scribbler.createProject');
    await waitFor(() => projectAt(api, dir) !== undefined);

    assert.equal(fs.existsSync(path.join(dir, '.prettierrc')), false);
    assert.equal(
      read(path.join(dir, '.editorconfig')),
      '[*]\nindent_size = 2\n\n[*.md]\ntrim_trailing_whitespace = false\nmax_line_length = 76\n',
    );
    const note = api.messages
      .slice(before)
      .find((message) => /proseWrap/.test(message.text));
    assert.ok(note, 'a note about proseWrap');
    assert.match(
      note.text,
      /\.prettierrc\.json, which doesn't set proseWrap: always/,
    );
    assert.deepEqual(note.actions, ['Open File']);
    assert.equal(api.prompter.pending(), 0);
  });
});

suite('Create project with the writing setup', () => {
  let api: TestApi;
  let dir: string;

  suiteSetup(async () => {
    api = await getApi();
    dir = emptyFolder('poems');
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('Set Up runs the setup before the first scribble opens', async () => {
    api.prompter.queue(
      'Poems',
      'Set Up…',
      'keep', // typeface
      '20',
      ['typography'],
      'en-GB',
      [], // no recommendations
    );
    await vscode.commands.executeCommand('scribbler.createProject');
    await waitFor(
      () =>
        vscode.window.activeTextEditor?.document.uri.fsPath ===
        path.join(dir, 'draft', 'untitled.md'),
    );
    assert.equal(api.prompter.pending(), 0);
    assert.equal(
      vscode.workspace
        .getConfiguration(undefined, {
          uri: vscode.Uri.file(dir),
          languageId: 'markdown',
        })
        .inspect('editor.fontSize')?.workspaceFolderLanguageValue,
      20,
    );
    assert.match(read(path.join(dir, 'cspell.json')), /"language": "en-GB"/);
    assert.equal(
      fs.existsSync(path.join(dir, '.vscode', 'extensions.json')),
      false,
    );
  });
});
