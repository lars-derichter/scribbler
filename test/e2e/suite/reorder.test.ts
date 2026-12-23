import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  copyFixture,
  EXTENSION_ID,
  getApi,
  type PlainNode,
  type PlainProject,
  projectAt,
  read,
  removeFolder,
  skipWithoutLinks,
  type TestApi,
  upperDrive,
} from '../helpers';

suite('Reordering', () => {
  let api: TestApi;
  let dir: string;

  const project = (): PlainProject => {
    const found = projectAt(api, dir);
    assert.ok(found, 'project not loaded');
    return found;
  };
  const shape = (nodes: PlainNode[]): string =>
    nodes
      .map((node) =>
        node.children.length > 0
          ? `${node.id}(${shape(node.children)})`
          : node.id,
      )
      .join(' ');
  /** `draft: open(stor) calm | notes: char | trash:` */
  const outline = () =>
    project()
      .sections.map((section) =>
        `${section.id}: ${shape(section.children)}`.trimEnd(),
      )
      .join(' | ');
  const element = (id: string) => api.element(dir, id);
  const file = (...parts: string[]) => path.join(dir, ...parts);
  const run = (command: string, ...args: unknown[]) =>
    vscode.commands.executeCommand(`scribbler.${command}`, ...args);

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('basic');
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    await removeFolder(dir);
  });

  test('Move Up and Move Down', async () => {
    await run('moveDown', element('open'));
    assert.equal(outline(), 'draft: calm open(stor) | notes: char | trash:');
    await run('moveDown', element('open'));
    assert.equal(outline(), 'draft: calm open(stor) | notes: char | trash:');
    await run('moveUp', element('open'));
    assert.equal(outline(), 'draft: open(stor) calm | notes: char | trash:');
  });

  test('Indent and Outdent', async () => {
    await run('indent', element('calm'));
    assert.equal(outline(), 'draft: open(stor calm) | notes: char | trash:');
    await run('indent', element('stor'));
    assert.equal(outline(), 'draft: open(stor calm) | notes: char | trash:');
    await run('outdent', element('calm'));
    assert.equal(outline(), 'draft: open(stor) calm | notes: char | trash:');
  });

  test('reordering acts on the whole selection', async () => {
    await run('moveDown', element('open'), [element('open'), element('char')]);
    assert.equal(outline(), 'draft: calm open(stor) | notes: char | trash:');
    await run('moveUp', element('open'), [element('open')]);
  });

  test('the move keys work in the outline and in a scribble', () => {
    const extension = vscode.extensions.getExtension(EXTENSION_ID);
    const keys: Record<string, string> = {
      'scribbler.moveUp': 'up',
      'scribbler.moveDown': 'down',
      'scribbler.indent': 'right',
      'scribbler.outdent': 'left',
    };
    const inOutline = 'focusedView == scribbler.outline && !inputFocus';
    const bindings = (
      extension?.packageJSON as {
        contributes: { keybindings: { command: string }[] };
      }
    ).contributes.keybindings.filter((binding) => binding.command in keys);
    assert.deepEqual(
      bindings,
      Object.entries(keys).flatMap(([command, key]) => [
        { command, key: `alt+${key}`, when: inOutline, args: 'outlineKey' },
        {
          command,
          key: `ctrl+alt+${key}`,
          mac: `cmd+alt+${key}`,
          when: inOutline,
          args: 'outlineKey',
        },
        {
          command,
          key: `ctrl+alt+${key}`,
          mac: `cmd+alt+${key}`,
          when: 'editorTextFocus && scribbler.activeEditorIsScribble',
          args: 'editorKey',
        },
      ]),
    );
  });

  test('the editor keys move the open scribble, not the selection', async () => {
    assert.equal(outline(), 'draft: open(stor) calm | notes: char | trash:');
    await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'calm.md')),
    );
    // After the editor: the outline follows the active editor.
    await api.select(dir, 'open');
    try {
      await run('moveUp', 'editorKey');
      assert.equal(outline(), 'draft: calm open(stor) | notes: char | trash:');
      await run('moveDown', 'editorKey');
      assert.equal(outline(), 'draft: open(stor) calm | notes: char | trash:');
      await run('indent', 'editorKey');
      assert.equal(outline(), 'draft: open(stor calm) | notes: char | trash:');
      await run('outdent', 'editorKey');
      assert.equal(outline(), 'draft: open(stor) calm | notes: char | trash:');
    } finally {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    }
  });

  test('dropping on a scribble places before it', async () => {
    await api.drop(element('open'), [element('calm')]);
    assert.equal(outline(), 'draft: calm open(stor) | notes: char | trash:');
    await api.drop(element('stor'), [element('calm')]);
    assert.equal(outline(), 'draft: open(calm stor) | notes: char | trash:');
    await api.drop(element('calm'), [element('open')]);
    assert.equal(outline(), 'draft: open(calm stor) | notes: char | trash:');
  });

  test('dropping on a section appends and moves the file', async () => {
    await api.drop(element('draft'), [element('char')]);
    assert.equal(outline(), 'draft: open(calm stor) char | notes: | trash:');
    assert.ok(fs.existsSync(file('draft', 'characters.md')));
    assert.equal(fs.existsSync(file('notes', 'characters.md')), false);
  });

  test('dropping into and out of the Trash trashes and restores', async () => {
    await api.drop(element('trash'), [element('calm')]);
    assert.equal(outline(), 'draft: open(stor) char | notes: | trash: calm');
    assert.ok(fs.existsSync(file('trash', 'calm.md')));
    assert.match(read(file('scribbler.yaml')), /trashedFrom/);

    await api.drop(element('char'), [element('calm')]);
    assert.equal(outline(), 'draft: open(stor) calm char | notes: | trash:');
    assert.ok(fs.existsSync(file('draft', 'calm.md')));
    assert.doesNotMatch(read(file('scribbler.yaml')), /trashedFrom/);
  });

  test('dragging scribbles to another project is refused', async () => {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    assert.ok(root && root !== dir, 'no second project');
    const before = outline();
    await api.drop(element('draft'), [api.element(root, 'calm')]);
    const message = api.messages.at(-1);
    assert.equal(message?.level, 'warning');
    assert.equal(
      message?.text,
      'Scribbles can only be moved within their own project. Copy the files in the Explorer instead.',
    );
    assert.equal(outline(), before);
  });

  test('dropping files from the Explorer adds them', async () => {
    fs.writeFileSync(file('loose.md'), '# Loose\n');
    const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'scribbler-drop-'));
    fs.writeFileSync(path.join(elsewhere, 'calm.md'), '# Another Calm\n');
    fs.writeFileSync(path.join(elsewhere, 'list.txt'), 'not markdown\n');

    // The drive letter as os.tmpdir() writes it (C:), not as the workspace
    // folder's URI has it (c:): still the project folder, so a move.
    await api.drop(element('notes'), [
      vscode.Uri.file(upperDrive(file('loose.md'))),
    ]);
    const notes = () => project().sections[1]?.children ?? [];
    assert.deepEqual(
      notes().map((node) => [node.file, node.title]),
      [['loose.md', 'Loose']],
    );
    assert.equal(fs.existsSync(file('loose.md')), false, 'moved, not copied');

    await api.drop(element('draft'), [
      vscode.Uri.file(path.join(elsewhere, 'calm.md')),
      vscode.Uri.file(path.join(elsewhere, 'list.txt')),
    ]);
    const draft = project().sections[0]?.children ?? [];
    assert.equal(draft.at(-1)?.file, 'calm-2.md');
    assert.equal(read(file('draft', 'calm-2.md')), '# Another Calm\n');
    assert.ok(
      fs.existsSync(path.join(elsewhere, 'calm.md')),
      'copied, not moved',
    );
    assert.match(
      api.messages.at(-1)?.text ?? '',
      /Skipped 1 file that is not markdown/,
    );

    // Copies keep every byte: a BOM, CRLF and text that is not UTF-8.
    const bytes = Buffer.from([0xef, 0xbb, 0xbf, 0x23, 0x20, 0xe9, 0x0d, 0x0a]);
    fs.writeFileSync(path.join(elsewhere, 'latin.md'), bytes);
    await api.drop(element('notes'), [
      vscode.Uri.file(path.join(elsewhere, 'latin.md')),
    ]);
    assert.deepEqual(fs.readFileSync(file('notes', 'latin.md')), bytes);

    // A file with unsaved changes is not copied.
    fs.writeFileSync(path.join(elsewhere, 'dirty.md'), '# Dirty\n');
    const dirty = await vscode.window.showTextDocument(
      vscode.Uri.file(path.join(elsewhere, 'dirty.md')),
    );
    await dirty.edit((edit) =>
      edit.insert(new vscode.Position(1, 0), 'More.\n'),
    );
    await api.drop(element('notes'), [dirty.document.uri]);
    assert.match(
      api.messages.at(-1)?.text ?? '',
      /dirty\.md has unsaved changes/,
    );
    assert.equal(fs.existsSync(file('notes', 'dirty.md')), false);
    await vscode.commands.executeCommand(
      'workbench.action.revertAndCloseActiveEditor',
    );

    // A file the section lists already, under another case or twice, is
    // not added again.
    const count = (project().sections[0]?.children ?? []).length;
    const upper = vscode.Uri.file(file('draft', 'CALM-2.md'));
    await api.drop(element('draft'), [upper, upper]);
    assert.equal((project().sections[0]?.children ?? []).length, count);

    const before = api.messages.length;
    await api.drop(element('draft'), [
      vscode.Uri.file(path.join(elsewhere, 'list.txt')),
    ]);
    assert.match(api.messages[before]?.text ?? '', /Only markdown/);

    // A hidden file (a leading dot, as macOS's ._ files) can't be listed.
    fs.writeFileSync(path.join(elsewhere, '._calm.md'), 'resource fork\n');
    fs.writeFileSync(path.join(elsewhere, 'quiet.md'), '# Quiet\n');
    await api.drop(element('notes'), [
      vscode.Uri.file(path.join(elsewhere, '._calm.md')),
      vscode.Uri.file(path.join(elsewhere, 'quiet.md')),
    ]);
    assert.deepEqual(
      notes()
        .map((node) => node.file)
        .filter((name) => name.includes('calm') || name.includes('quiet')),
      ['quiet.md'],
    );
    assert.match(api.messages.at(-1)?.text ?? '', /Skipped 1 hidden file/);
    const hiddenOnly = api.messages.length;
    await api.drop(element('notes'), [
      vscode.Uri.file(path.join(elsewhere, '._calm.md')),
    ]);
    assert.match(
      api.messages[hiddenOnly]?.text ?? '',
      /starts with a dot is hidden/,
    );
    assert.equal(fs.existsSync(file('notes', '._calm.md')), false);
  });

  test('a file dropped through another name of the project folder moves', async function () {
    skipWithoutLinks(this);
    // A link elsewhere to the project folder: the spelling says outside,
    // the real folder says inside, as with a short 8.3 name on Windows.
    fs.writeFileSync(file('aside.md'), '# Aside\n');
    const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'scribbler-drop-'));
    const alias = path.join(elsewhere, 'novel');
    fs.symlinkSync(dir, alias, 'dir');
    try {
      await api.drop(element('notes'), [
        vscode.Uri.file(path.join(alias, 'aside.md')),
      ]);
      const notes = project().sections[1]?.children ?? [];
      assert.equal(notes.at(-1)?.file, 'aside.md');
      assert.equal(read(file('notes', 'aside.md')), '# Aside\n');
      assert.equal(fs.existsSync(file('aside.md')), false, 'moved, not copied');
    } finally {
      fs.rmSync(elsewhere, { recursive: true, force: true });
    }
  });
});
