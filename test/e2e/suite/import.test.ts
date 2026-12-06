import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  copyFixture,
  getApi,
  golden,
  type PlainNode,
  type PlainProject,
  projectAt,
  read,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

/** Every file below `root` with its bytes, by relative path. */
function snapshot(root: string): Record<string, Buffer> {
  const files: Record<string, Buffer> = {};
  const visit = (folder: string) => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isSymbolicLink()) {
        files[path.relative(root, full)] = Buffer.from(
          `-> ${fs.readlinkSync(full)}`,
        );
      } else if (entry.isDirectory()) {
        visit(full);
      } else {
        files[path.relative(root, full)] = fs.readFileSync(full);
      }
    }
  };
  visit(root);
  return files;
}

function tabOpen(fsPath: string): boolean {
  return vscode.window.tabGroups.all
    .flatMap((group) => group.tabs)
    .some(
      (tab) =>
        tab.input instanceof vscode.TabInputText &&
        tab.input.uri.fsPath === fsPath,
    );
}

suite('Import markdown', () => {
  let api: TestApi;
  let dir: string;
  let notes: string;

  const project = (): PlainProject => {
    const found = projectAt(api, dir);
    assert.ok(found, 'project not loaded');
    return found;
  };
  const section = (id: string): PlainNode[] =>
    project().sections.find((candidate) => candidate.id === id)?.children ?? [];
  const file = (...parts: string[]) => path.join(dir, ...parts);
  const lastMessage = () => api.messages[api.messages.length - 1];
  /** A subtree as `file "text"` lines, indented by depth. */
  const dump = (nodes: PlainNode[], depth = 0): string =>
    nodes
      .map(
        (node) =>
          `${'  '.repeat(depth)}${node.file} ${JSON.stringify(read(file('draft', node.file)))}\n${dump(node.children, depth + 1)}`,
      )
      .join('');

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('basic');
    await addFolder(dir);
    notes = copyFixture('import-notes');
    // Bytes git and prettier would not keep as they are: made here.
    fs.writeFileSync(
      path.join(notes, 'crlf-note.md'),
      'Line one.\r\nLine two.\r\n',
    );
    fs.writeFileSync(
      path.join(notes, 'latin1.md'),
      Buffer.from([0x23, 0x20, 0x43, 0x61, 0x66, 0xe9, 0x0a]),
    );
    const elsewhere = path.join(path.dirname(notes), 'elsewhere');
    fs.mkdirSync(elsewhere);
    fs.writeFileSync(path.join(elsewhere, 'secret.md'), '# Secret\n');
    fs.symlinkSync(elsewhere, path.join(notes, 'linked'), 'dir');
    // The new scribbles are selected only while the outline is visible.
    await vscode.commands.executeCommand('scribbles.outline.focus');
    await waitFor(() => api.outlineVisible());
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  setup(() => {
    assert.equal(api.prompter.pending(), 0, 'answers left from a test');
  });

  test('copies a folder of notes into a section, after a preview', async () => {
    const sources = snapshot(notes);
    const before = snapshot(dir);
    // The project of the active editor is the one the palette uses.
    await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'opening.md')),
    );
    const asked = api.prompter.asked.length;
    api.prompter.queue(
      'draft',
      [vscode.Uri.file(notes)],
      'Show Plan',
      'Import',
    );
    await vscode.commands.executeCommand('scribbles.importMarkdown');
    await api.idle();
    assert.equal(api.prompter.pending(), 0);

    const preview =
      'Import 7 files into Draft as 1 scribble with 7 children. 3 files will be skipped.';
    // The preview comes back after Show Plan; no move or copy question.
    assert.deepEqual(api.prompter.asked.slice(asked), [
      'Pick the section to import into',
      'Import Markdown into Draft',
      preview,
      preview,
    ]);
    const plan = vscode.workspace.textDocuments.find(
      (document) => document.uri.scheme === 'scribbles-import',
    );
    assert.ok(plan, 'Show Plan opened no document');
    assert.equal(plan.getText(), golden('import-plan.txt'));

    const imported = section('draft').slice(2);
    assert.deepEqual(
      section('draft')
        .slice(0, 2)
        .map((node) => node.file),
      ['opening.md', 'calm.md'],
    );
    assert.equal(dump(imported), golden('import-copy.txt'));
    assert.deepEqual(snapshot(notes), sources, 'the originals changed');
    assert.deepEqual(
      Object.keys(snapshot(dir))
        .filter((name) => !(name in before))
        .sort(),
      [
        'draft/aftermath.md',
        'draft/calm-2.md',
        'draft/chapter-one.md',
        'draft/crlf-note.md',
        'draft/import-notes.md',
        'draft/interlude.md',
        'draft/the-storm-2.md',
        'draft/wiki.md',
      ],
    );

    assert.deepEqual(lastMessage(), {
      level: 'info',
      text: 'Imported 8 scribbles into Draft.',
      actions: ['Undo', 'Show Details'],
    });
    const first = imported[0]?.id ?? '';
    await waitFor(() =>
      api.selection().some((key) => key.endsWith(`|scribble|${first}`)),
    );

    // Undo puts every byte back and deletes the new files.
    await api.pressMessageButton('Undo');
    await api.idle();
    assert.deepEqual(snapshot(dir), before);
    assert.deepEqual(snapshot(notes), sources);
    assert.equal(section('draft').length, 2);
    assert.match(
      api.messages[api.messages.length - 1]?.text ?? '',
      /^Undid the import into Draft$/,
    );
  });

  test('imports a file as the last child of a scribble', async () => {
    api.prompter.queue(
      [vscode.Uri.file(path.join(notes, 'calm.md'))],
      'Import',
    );
    await vscode.commands.executeCommand(
      'scribbles.importMarkdownHere',
      api.element(dir, 'calm'),
    );
    await api.idle();
    const calm = section('draft').find((node) => node.id === 'calm');
    assert.deepEqual(
      calm?.children.map((node) => [node.file, node.title]),
      [['calm-2.md', 'Calm']],
    );
    assert.equal(read(file('draft', 'calm-2.md')), '# Calm\n\nAnother calm.\n');
    assert.deepEqual(lastMessage(), {
      level: 'info',
      text: "Imported 1 scribble into 'Calm'.",
      actions: ['Undo'],
    });
    await api.pressMessageButton('Undo');
    await api.idle();
    assert.equal(fs.existsSync(file('draft', 'calm-2.md')), false);
  });

  test('moves notes that are in the project folder, editors along', async () => {
    const inbox = file('inbox');
    fs.mkdirSync(inbox);
    fs.writeFileSync(path.join(inbox, '01-first.md'), 'First text.\n');
    fs.writeFileSync(path.join(inbox, 'second.md'), '# Second\n\nText.\n');
    await vscode.window.showTextDocument(
      vscode.Uri.file(path.join(inbox, 'second.md')),
      { preview: false },
    );
    const before = snapshot(dir);

    api.prompter.queue([vscode.Uri.file(inbox)], 'move', 'Import');
    await vscode.commands.executeCommand(
      'scribbles.importMarkdownHere',
      api.element(dir, 'draft'),
    );
    await api.idle();
    const pick = api.prompter.picks[api.prompter.picks.length - 1];
    assert.deepEqual(
      pick?.choices.map((choice) => choice.label),
      ['Move into the project (keeps git history)', 'Copy'],
    );

    assert.equal(fs.existsSync(path.join(inbox, '01-first.md')), false);
    assert.equal(fs.existsSync(path.join(inbox, 'second.md')), false);
    assert.ok(fs.statSync(inbox).isDirectory(), 'the folder stays');
    assert.equal(read(file('draft', 'inbox.md')), '# Inbox\n\n');
    assert.equal(read(file('draft', 'first.md')), '# First\n\nFirst text.\n');
    assert.equal(read(file('draft', 'second.md')), '# Second\n\nText.\n');
    const [inboxNode] = section('draft').slice(2);
    assert.deepEqual(
      inboxNode?.children.map((node) => node.file),
      ['first.md', 'second.md'],
    );
    await waitFor(
      () =>
        tabOpen(file('draft', 'second.md')) &&
        !tabOpen(path.join(inbox, 'second.md')),
    );

    await api.pressMessageButton('Undo');
    await api.idle();
    assert.deepEqual(snapshot(dir), before);
    await waitFor(
      () =>
        tabOpen(path.join(inbox, 'second.md')) &&
        !tabOpen(file('draft', 'second.md')),
    );
    await closeAllEditors();
  });

  test('says so when there is nothing to import', async () => {
    api.prompter.queue([vscode.Uri.file(path.join(notes, 'ideas'))]);
    await vscode.commands.executeCommand(
      'scribbles.importMarkdownHere',
      api.element(dir, 'draft'),
    );
    assert.deepEqual(lastMessage(), {
      level: 'warning',
      text: 'There is nothing to import: what you picked holds no markdown files that Scribbles can read.',
      actions: ['Show Details'],
    });
  });

  test('refuses files with unsaved changes', async () => {
    const wiki = vscode.Uri.file(path.join(notes, 'wiki.md'));
    const editor = await vscode.window.showTextDocument(wiki);
    await editor.edit((edit) => edit.insert(new vscode.Position(0, 0), 'x'));
    try {
      api.prompter.queue([wiki]);
      await vscode.commands.executeCommand(
        'scribbles.importMarkdownHere',
        api.element(dir, 'draft'),
      );
      assert.match(
        lastMessage()?.text ?? '',
        /wiki\.md has unsaved changes\. Save it, then import again; Scribbles changed nothing\.$/,
      );
      assert.equal(section('draft').length, 2);
    } finally {
      await vscode.commands.executeCommand(
        'workbench.action.revertAndCloseActiveEditor',
      );
    }
  });

  test('stops before reading past a limit', async () => {
    api.importLimits({ files: 2 });
    try {
      api.prompter.queue([vscode.Uri.file(notes)]);
      await vscode.commands.executeCommand(
        'scribbles.importMarkdownHere',
        api.element(dir, 'draft'),
      );
    } finally {
      api.importLimits(undefined);
    }
    assert.deepEqual(lastMessage(), {
      level: 'warning',
      text: 'What you picked holds more than 2 markdown files. Import fewer at a time; Scribbles changed nothing.',
    });
    assert.equal(section('draft').length, 2);
  });

  test('cancelling the preview writes nothing', async () => {
    const before = snapshot(dir);
    api.prompter.queue([vscode.Uri.file(notes)], undefined);
    await vscode.commands.executeCommand(
      'scribbles.importMarkdownHere',
      api.element(dir, 'draft'),
    );
    await api.idle();
    assert.deepEqual(snapshot(dir), before);
  });
});
