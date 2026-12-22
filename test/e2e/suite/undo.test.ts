import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  copyFixture,
  getApi,
  type PlainNode,
  type PlainProject,
  projectAt,
  read,
  relativeTo,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

suite('Undo split and merge', () => {
  let api: TestApi;
  let dir: string;
  let key: string;

  const project = (): PlainProject => {
    const found = projectAt(api, dir);
    assert.ok(found, 'project not loaded');
    return found;
  };
  const section = (id: string): PlainNode[] =>
    project().sections.find((candidate) => candidate.id === id)?.children ?? [];
  const shape = (nodes: PlainNode[]): string =>
    nodes
      .map((node) =>
        node.children.length > 0
          ? `${node.file}(${shape(node.children)})`
          : node.file,
      )
      .join(' ');
  const file = (...parts: string[]) => path.join(dir, ...parts);
  const element = (id: string) => api.element(dir, id);
  const run = (command: string, ...args: unknown[]) =>
    vscode.commands.executeCommand(`scribbler.${command}`, ...args);
  const undo = () => run('undoSplitOrMerge', key);
  const lastMessage = () => api.messages[api.messages.length - 1];

  /** Every file of the project with its bytes. */
  function snapshot(): Record<string, Buffer> {
    const files: Record<string, Buffer> = {};
    const visit = (folder: string) => {
      for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        const full = path.join(folder, entry.name);
        if (entry.isDirectory()) {
          visit(full);
        } else {
          files[relativeTo(dir, full)] = fs.readFileSync(full);
        }
      }
    };
    visit(dir);
    return files;
  }

  async function openAt(relative: string, marker: string): Promise<void> {
    const editor = await vscode.window.showTextDocument(
      vscode.Uri.file(file(...relative.split('/'))),
      { preview: false },
    );
    const offset = editor.document.getText().indexOf(marker);
    assert.ok(offset >= 0, `${marker} not in ${relative}`);
    const position = editor.document.positionAt(offset);
    editor.selection = new vscode.Selection(position, position);
  }

  const tabOpen = (fsPath: string) =>
    vscode.window.tabGroups.all
      .flatMap((group) => group.tabs)
      .some(
        (tab) =>
          tab.input instanceof vscode.TabInputText &&
          tab.input.uri.fsPath === fsPath,
      );

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('split');
    key = vscode.Uri.file(dir).toString();
    // A file with a byte order mark and CRLF line endings, to check that
    // split and undo keep both.
    const calm = file('draft', 'calm.md');
    fs.writeFileSync(
      calm,
      '﻿' + fs.readFileSync(calm, 'utf8').replace(/\n/g, '\r\n'),
    );
    await addFolder(dir);
    await vscode.commands.executeCommand('scribbler.outline.focus');
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('says when there is nothing to undo', async () => {
    // The palette doesn't offer it.
    assert.equal(api.canUndo(), false);
    await undo();
    assert.equal(
      lastMessage()?.text,
      'There is no split, merge, import or review to undo in this project.',
    );
  });

  test('undoes a split at cursor byte for byte, BOM and CRLF included', async () => {
    const before = snapshot();
    await openAt('draft/calm.md', 'Then the gulls');
    api.prompter.queue('Gulls');
    await run('splitAtCursor');
    assert.equal(
      read(file('draft', 'calm.md')),
      '﻿# Calm\r\n\r\nThe sea was flat. Nobody spoke.\r\n',
    );
    assert.equal(
      read(file('draft', 'gulls.md')),
      '# Gulls\r\n\r\nThen the gulls came back.\r\n',
    );
    await waitFor(() => tabOpen(file('draft', 'gulls.md')));

    await undo();
    assert.deepEqual(snapshot(), before);
    assert.equal(lastMessage()?.text, "Undid the split of 'Calm'");
    assert.equal(
      shape(section('draft')),
      'the-storm.md(aftermath.md) calm.md long.md',
    );
    await waitFor(() => !tabOpen(file('draft', 'gulls.md')));

    await undo();
    assert.match(
      lastMessage()?.text ?? '',
      /no split, merge, import or review to undo/,
    );
  });

  test('undoes a split by headings', async () => {
    const before = snapshot();
    api.prompter.queue('2', 'children');
    await run('splitByHeadings', element('long'));
    assert.equal(section('draft')[2]?.children.length, 3);

    await undo();
    assert.deepEqual(snapshot(), before);
    assert.equal(
      shape(section('draft')),
      'the-storm.md(aftermath.md) calm.md long.md',
    );
  });

  test('undoes a merge across sections', async () => {
    const before = snapshot();
    api.prompter.queue('keep');
    await run('mergeScribbles', element('idea'), [
      element('idea'),
      element('stor'),
    ]);
    assert.equal(shape(section('trash')), 'ideas.md');
    assert.ok(fs.existsSync(file('draft', 'more-ideas.md')));
    assert.equal(api.canUndo(), true);

    await undo();
    assert.deepEqual(snapshot(), before);
    assert.equal(lastMessage()?.text, "Undid the merge into 'The Storm'");
    assert.equal(api.canUndo(), false);
    assert.equal(
      shape(section('notes')),
      'ideas.md(more-ideas.md) characters.md',
    );
    assert.equal(shape(section('trash')), '');
  });

  test('refuses after a later change, and changes nothing', async () => {
    await openAt('draft/the-storm.md', '## Morning');
    await run('splitAtCursor');
    assert.ok(fs.existsSync(file('draft', 'morning.md')));
    fs.writeFileSync(file('draft', 'morning.md'), '# Morning\n\nChanged.\n');
    await api.idle();
    const changed = snapshot();

    await undo();
    assert.equal(
      lastMessage()?.text,
      "Cannot undo the split of 'The Storm': draft/morning.md changed since. Scribbler changed nothing; undo those changes by hand if you need the old text back.",
    );
    assert.deepEqual(snapshot(), changed);
  });

  test('refuses while a touched file has unsaved changes', async () => {
    const editor = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'the-storm.md')),
    );
    await editor.edit((edit) =>
      edit.insert(new vscode.Position(0, 0), 'unsaved'),
    );
    await undo();
    assert.match(
      lastMessage()?.text ?? '',
      /'The Storm' has unsaved changes\. Save or revert it, then undo again; Scribbler changed nothing\./,
    );
    assert.deepEqual(lastMessage()?.actions, ['Save']);
    await vscode.commands.executeCommand('workbench.action.files.revert');
    assert.equal(editor.document.isDirty, false);
  });

  test('the Undo button of an older operation refuses', async () => {
    await run('undoSplitOrMerge', key, 0);
    assert.equal(
      lastMessage()?.text,
      'That split can no longer be undone: a later split, merge, import or review took its place.',
    );
  });
});
