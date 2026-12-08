import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  copyFixture,
  emptyFolder,
  getApi,
  golden,
  type PlainNode,
  type PlainProject,
  projectAt,
  read,
  relativeTo,
  removeFolder,
  skipWithoutLinks,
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
        files[relativeTo(root, full)] = Buffer.from(
          `-> ${fs.readlinkSync(full)}`,
        );
      } else if (entry.isDirectory()) {
        visit(full);
      } else {
        files[relativeTo(root, full)] = fs.readFileSync(full);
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
    await vscode.commands.executeCommand('scribbler.outline.focus');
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
    await vscode.commands.executeCommand('scribbler.importMarkdown');
    await api.idle();
    assert.equal(api.prompter.pending(), 0);

    const preview =
      'Import 7 files into Draft as 1 scribble with 7 nested scribbles. 3 files will be skipped.';
    // After Show Plan a notification asks; no move or copy question.
    assert.deepEqual(api.prompter.asked.slice(asked), [
      'Pick the section to import into',
      'Import Markdown into Draft',
      preview,
      'Import 7 files into Draft?',
    ]);
    const plan = vscode.workspace.textDocuments.find(
      (document) => document.uri.scheme === 'scribbler-import',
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
      'scribbler.importMarkdownHere',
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
      'scribbler.importMarkdownHere',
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

  test('leaves other Scribbler projects alone', async () => {
    const inbox = file('inbox2');
    const nested = path.join(inbox, 'nested');
    fs.mkdirSync(path.join(nested, 'draft'), { recursive: true });
    fs.writeFileSync(path.join(nested, 'scribbler.yaml'), 'version: 1\n');
    fs.writeFileSync(path.join(nested, 'draft', 'a.md'), '# A\n');
    fs.writeFileSync(path.join(inbox, 'note.md'), 'Note.\n');
    const untouched = snapshot(nested);
    try {
      api.prompter.queue(
        [vscode.Uri.file(inbox)],
        'move',
        'Show Plan',
        'Import',
      );
      await vscode.commands.executeCommand(
        'scribbler.importMarkdownHere',
        api.element(dir, 'draft'),
      );
      await api.idle();
      const plan = vscode.workspace.textDocuments.find(
        (document) => document.uri.scheme === 'scribbler-import',
      );
      assert.match(
        plan?.getText() ?? '',
        /^- inbox2\/nested\/: another Scribbler project \(it has its own scribbler\.yaml\)$/m,
      );
      assert.equal(read(file('draft', 'note.md')), '# Note\n\nNote.\n');
      assert.deepEqual(snapshot(nested), untouched);
      await api.pressMessageButton('Undo');
      await api.idle();

      for (const [pick, message] of [
        [
          nested,
          /^nested is another Scribbler project \(it has its own scribbler\.yaml\)\. Scribbler doesn't import one project into another; Scribbler changed nothing\.$/,
        ],
        [
          path.join(nested, 'draft'),
          /^draft is inside another Scribbler project \(.*nested has its own scribbler\.yaml\)\./,
        ],
      ] as const) {
        api.prompter.queue([vscode.Uri.file(pick)]);
        await vscode.commands.executeCommand(
          'scribbler.importMarkdownHere',
          api.element(dir, 'draft'),
        );
        assert.match(lastMessage()?.text ?? '', message);
      }
      assert.deepEqual(snapshot(nested), untouched);
    } finally {
      fs.rmSync(inbox, { recursive: true, force: true });
    }
  });

  test('says so when there is nothing to import', async () => {
    api.prompter.queue([vscode.Uri.file(path.join(notes, 'ideas'))]);
    await vscode.commands.executeCommand(
      'scribbler.importMarkdownHere',
      api.element(dir, 'draft'),
    );
    assert.deepEqual(lastMessage(), {
      level: 'warning',
      text: 'There is nothing to import: what you picked holds no markdown files that Scribbler can read.',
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
        'scribbler.importMarkdownHere',
        api.element(dir, 'draft'),
      );
      assert.match(
        lastMessage()?.text ?? '',
        /wiki\.md has unsaved changes\. Save it, then import again; Scribbler changed nothing\.$/,
      );
      assert.equal(section('draft').length, 2);
    } finally {
      await vscode.commands.executeCommand(
        'workbench.action.revertAndCloseActiveEditor',
      );
    }
  });

  test('refuses a file with unsaved changes under another spelling', async function () {
    skipWithoutLinks(this);
    // The editor holds the file through a link to the notes folder, as in
    // a workspace folder opened through a link; the pick is its real path.
    const link = path.join(path.dirname(notes), 'notes-link');
    fs.symlinkSync(notes, link, 'dir');
    const editor = await vscode.window.showTextDocument(
      vscode.Uri.file(path.join(link, 'wiki.md')),
    );
    await editor.edit((edit) => edit.insert(new vscode.Position(0, 0), 'x'));
    try {
      api.prompter.queue([
        vscode.Uri.file(path.join(fs.realpathSync(notes), 'wiki.md')),
      ]);
      await vscode.commands.executeCommand(
        'scribbler.importMarkdownHere',
        api.element(dir, 'draft'),
      );
      assert.match(
        lastMessage()?.text ?? '',
        /wiki\.md has unsaved changes\. Save it, then import again; Scribbler changed nothing\.$/,
      );
      assert.equal(section('draft').length, 2);
    } finally {
      await vscode.commands.executeCommand(
        'workbench.action.revertAndCloseActiveEditor',
      );
      fs.rmSync(link, { force: true });
    }
  });

  test('a pick through a link loop is refused in words', async function () {
    skipWithoutLinks(this);
    const elsewhere = emptyFolder('looping');
    const loop = path.join(elsewhere, 'loop');
    fs.symlinkSync('loop', loop, 'dir');
    api.prompter.queue([vscode.Uri.file(path.join(loop, 'note.md'))]);
    await vscode.commands.executeCommand(
      'scribbler.importMarkdownHere',
      api.element(dir, 'draft'),
    );
    // The picked path is shown as the system writes it: \ on Windows.
    assert.match(
      lastMessage()?.text ?? '',
      /^Scribbler can't follow .*loop[\\/]note\.md: it goes through links that lead in a loop\. Choose another path, then try again\.$/,
    );
    assert.equal(section('draft').length, 2);
  });

  test('refuses to copy a file that changed since it was read', async () => {
    const elsewhere = emptyFolder('changing');
    const note = path.join(elsewhere, 'note.md');
    fs.writeFileSync(note, '# Note\n\nAs read.\n');
    api.prompter.queue([vscode.Uri.file(elsewhere)], () => {
      fs.writeFileSync(note, '# Note\n\nChanged while the preview was open.\n');
      return 'Import';
    });
    await vscode.commands.executeCommand(
      'scribbler.importMarkdownHere',
      api.element(dir, 'draft'),
    );
    assert.match(
      lastMessage()?.text ?? '',
      /note\.md changed since Scribbler read it\. Import again; Scribbler changed nothing\.$/,
    );
    assert.equal(section('draft').length, 2);
    assert.equal(fs.existsSync(file('draft', 'note.md')), false);
  });

  test('asks again in a notification after Show Plan', async () => {
    const elsewhere = emptyFolder('offered');
    const note = path.join(elsewhere, 'note.md');
    fs.writeFileSync(note, '# Note\n\nAs read.\n');
    const pick = vscode.Uri.file(elsewhere);
    // Closing the notification cancels.
    api.prompter.queue([pick], 'Show Plan', undefined);
    await vscode.commands.executeCommand(
      'scribbler.importMarkdownHere',
      api.element(dir, 'draft'),
    );
    assert.equal(section('draft').length, 2);
    assert.equal(
      api.prompter.asked[api.prompter.asked.length - 1],
      'Import 1 file into Draft?',
    );
    // The notification leaves time to change a file: the import refuses.
    api.prompter.queue([pick], 'Show Plan', () => {
      fs.writeFileSync(note, '# Note\n\nChanged while the plan was open.\n');
      return 'Import';
    });
    await vscode.commands.executeCommand(
      'scribbler.importMarkdownHere',
      api.element(dir, 'draft'),
    );
    assert.match(
      lastMessage()?.text ?? '',
      /note\.md changed since Scribbler read it\. Import again; Scribbler changed nothing\.$/,
    );
    assert.equal(section('draft').length, 2);
    await closeAllEditors();
  });

  test('refuses a copy of a source edited but not saved after Show Plan', async () => {
    const elsewhere = emptyFolder('edited');
    const note = path.join(elsewhere, 'note.md');
    fs.writeFileSync(note, '# Note\n\nAs read.\n');
    const uri = vscode.Uri.file(note);
    api.prompter.queue([vscode.Uri.file(elsewhere)], 'Show Plan', async () => {
      const editor = await vscode.window.showTextDocument(uri);
      await editor.edit((edit) =>
        edit.insert(new vscode.Position(2, 0), 'Typed after the plan.\n'),
      );
      return 'Import';
    });
    try {
      await vscode.commands.executeCommand(
        'scribbler.importMarkdownHere',
        api.element(dir, 'draft'),
      );
      assert.match(
        lastMessage()?.text ?? '',
        /note\.md has unsaved changes\. Save it, then import again; Scribbler changed nothing\.$/,
      );
      assert.equal(section('draft').length, 2);
      assert.equal(fs.existsSync(file('draft', 'note.md')), false);
    } finally {
      const document = vscode.workspace.textDocuments.find(
        (candidate) => candidate.uri.fsPath === uri.fsPath,
      );
      if (document) {
        await vscode.window.showTextDocument(document);
        await vscode.commands.executeCommand(
          'workbench.action.revertAndCloseActiveEditor',
        );
      }
      await closeAllEditors();
    }
  });

  test('asks again when the plan changed while it was shown', async () => {
    const elsewhere = emptyFolder('taken');
    const idea = path.join(elsewhere, 'idea.md');
    fs.writeFileSync(idea, '# Idea\n\nMine.\n');
    api.prompter.queue(
      [vscode.Uri.file(idea)],
      'Show Plan',
      () => {
        // Another program takes the planned name while the plan is open.
        fs.writeFileSync(file('draft', 'idea.md'), '# Taken\n');
        return 'Import';
      },
      'Import',
    );
    try {
      await vscode.commands.executeCommand(
        'scribbler.importMarkdownHere',
        api.element(dir, 'draft'),
      );
      await api.idle();
      assert.equal(api.prompter.pending(), 0);
      assert.match(
        api.prompter.details.at(-1) ?? '',
        /^The plan changed since you saw it: check it again\. Scribbler writes new files/,
      );
      assert.equal(read(file('draft', 'idea.md')), '# Taken\n');
      const added = section('draft').slice(2);
      assert.deepEqual(
        added.map((node) => node.title),
        ['Idea'],
      );
      assert.notEqual(added[0]?.file, 'idea.md');
      assert.equal(
        read(file('draft', added[0]?.file ?? '')),
        '# Idea\n\nMine.\n',
      );
      await api.pressMessageButton('Undo');
      await api.idle();
    } finally {
      fs.rmSync(file('draft', 'idea.md'), { force: true });
    }
    assert.equal(section('draft').length, 2);
  });

  test('copies instead of moving when the source joined a section meanwhile', async () => {
    const inbox = file('inbox2');
    fs.mkdirSync(inbox);
    const note = path.join(inbox, 'loose.md');
    fs.writeFileSync(note, '# Loose\n\nText.\n');
    const manifest = file('scribbler.yaml');
    const before = read(manifest);
    api.prompter.queue(
      [vscode.Uri.file(note)],
      'move',
      'Show Plan',
      async () => {
        // The writer makes the source's folder a section meanwhile.
        fs.writeFileSync(
          manifest,
          before.replace(
            '  - { id: trash,',
            '  - { id: box, title: Box, folder: inbox2, children: [] }\n  - { id: trash,',
          ),
        );
        await api.idle();
        return 'Import';
      },
      'Import',
    );
    try {
      await vscode.commands.executeCommand(
        'scribbler.importMarkdownHere',
        api.element(dir, 'draft'),
      );
      await api.idle();
      assert.equal(api.prompter.pending(), 0);
      assert.match(
        api.prompter.details.at(-1) ?? '',
        /^The plan changed since you saw it: check it again\. Scribbler writes new files .* leaves the originals unchanged/,
      );
      assert.equal(read(note), '# Loose\n\nText.\n', 'the source stays');
      const added = section('draft').slice(2);
      assert.deepEqual(
        added.map((node) => [node.title, node.file]),
        [['Loose', 'loose.md']],
      );
      await api.pressMessageButton('Undo');
      await api.idle();
    } finally {
      fs.writeFileSync(manifest, before);
      await api.idle();
      fs.rmSync(inbox, { recursive: true, force: true });
    }
    assert.equal(section('draft').length, 2);
  });

  test('reads a hidden folder that was picked', async () => {
    const hidden = emptyFolder('.notes');
    fs.writeFileSync(path.join(hidden, 'idea.md'), '# Idea\n');
    fs.mkdirSync(path.join(hidden, '.obsidian'));
    fs.writeFileSync(path.join(hidden, '.obsidian', 'x.md'), '# X\n');
    api.prompter.queue([vscode.Uri.file(hidden)], 'Import');
    await vscode.commands.executeCommand(
      'scribbler.importMarkdownHere',
      api.element(dir, 'draft'),
    );
    await api.idle();
    const added = section('draft').slice(2);
    assert.deepEqual(
      added.map((node) => [node.title, node.children.map((c) => c.title)]),
      [['Notes', ['Idea']]],
    );
    await api.pressMessageButton('Undo');
    await api.idle();
    assert.equal(section('draft').length, 2);
  });

  test('stops before reading past a limit', async () => {
    api.importLimits({ files: 2 });
    try {
      api.prompter.queue([vscode.Uri.file(notes)]);
      await vscode.commands.executeCommand(
        'scribbler.importMarkdownHere',
        api.element(dir, 'draft'),
      );
    } finally {
      api.importLimits(undefined);
    }
    assert.deepEqual(lastMessage(), {
      level: 'warning',
      text: 'What you picked holds more than 2 markdown files. Import fewer at a time; Scribbler changed nothing.',
    });
    assert.equal(section('draft').length, 2);
  });

  test('cancelling the preview writes nothing', async () => {
    const before = snapshot(dir);
    api.prompter.queue([vscode.Uri.file(notes)], undefined);
    await vscode.commands.executeCommand(
      'scribbler.importMarkdownHere',
      api.element(dir, 'draft'),
    );
    await api.idle();
    assert.deepEqual(snapshot(dir), before);
  });
});

suite('Import a markdown folder as a new project', () => {
  let api: TestApi;
  const added: string[] = [];

  async function freshFolder(
    name: string,
    files: Record<string, string> = {},
  ): Promise<string> {
    const dir = emptyFolder(name);
    for (const [relative, text] of Object.entries(files)) {
      const target = path.join(dir, ...relative.split('/'));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, text);
    }
    await addFolder(dir);
    added.push(dir);
    return dir;
  }

  const draft = (dir: string): PlainNode[] =>
    projectAt(api, dir)?.sections.find((section) => section.id === 'draft')
      ?.children ?? [];
  const shape = (nodes: PlainNode[]): string =>
    nodes
      .map((node) =>
        node.children.length > 0
          ? `${node.file}(${shape(node.children)})`
          : node.file,
      )
      .join(' ');

  suiteSetup(async () => {
    api = await getApi();
    await vscode.commands.executeCommand('scribbler.outline.focus');
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    for (const dir of added) {
      await removeFolder(dir);
    }
  });

  test('turns the notes in a workspace folder into a project, moving them', async () => {
    const dir = await freshFolder('my-notes', {
      '01-start.md': 'Start.\n',
      'part/index.md': '# Part\n\nAbout.\n',
      'part/scene.md': '# Scene\n',
      'cover.png': 'not a picture\n',
      'notes/old.md': '# Old\n',
    });
    const asked = api.prompter.asked.length;
    api.prompter.queue([vscode.Uri.file(dir)], 'My Notes', 'move', 'Import');
    await vscode.commands.executeCommand('scribbler.importMarkdownFolder');
    await api.idle();
    assert.equal(api.prompter.pending(), 0);
    assert.deepEqual(api.prompter.asked.slice(asked), [
      'Import Markdown Folder',
      'Title of the project',
      'These files are in the project folder already',
      'Move 3 files into Draft as 2 scribbles with 1 nested scribble. 1 file will be skipped.',
    ]);

    const project = projectAt(api, dir);
    assert.equal(project?.title, 'My Notes');
    assert.equal(shape(draft(dir)), 'start.md part.md(scene.md)');
    const file = (...parts: string[]) => path.join(dir, ...parts);
    assert.equal(read(file('draft', 'start.md')), '# Start\n\nStart.\n');
    assert.equal(read(file('draft', 'part.md')), '# Part\n\nAbout.\n');
    assert.equal(read(file('draft', 'scene.md')), '# Scene\n');
    for (const moved of ['01-start.md', 'part/index.md', 'part/scene.md']) {
      assert.equal(fs.existsSync(file(moved)), false, moved);
    }
    assert.ok(fs.statSync(file('part')).isDirectory());
    // No empty first scribble; files that were not imported stay put.
    assert.equal(fs.existsSync(file('draft', 'untitled.md')), false);
    assert.equal(read(file('cover.png')), 'not a picture\n');
    assert.equal(read(file('notes', 'old.md')), '# Old\n');
    assert.deepEqual(
      project?.sections.find((section) => section.id === 'notes')?.files,
      ['old.md'],
    );
    assert.deepEqual(api.messages[api.messages.length - 1], {
      level: 'info',
      text: 'Imported 3 scribbles into Draft.',
      actions: ['Undo', 'Show Details'],
    });
  });

  test('copies a folder from elsewhere; cancelling first writes nothing', async () => {
    const dir = await freshFolder('fresh');
    const notes = copyFixture('import-notes');
    const sources = snapshot(notes);

    api.prompter.queue([vscode.Uri.file(notes)], 'Fresh', undefined);
    await vscode.commands.executeCommand('scribbler.importMarkdownFolder');
    assert.deepEqual(fs.readdirSync(dir), []);
    assert.equal(projectAt(api, dir), undefined);

    api.prompter.queue([vscode.Uri.file(notes)], 'Fresh', 'Import');
    await vscode.commands.executeCommand('scribbler.importMarkdownFolder');
    await api.idle();
    assert.equal(api.prompter.pending(), 0);
    assert.equal(
      shape(draft(dir)),
      'chapter-one.md(the-storm.md aftermath.md) interlude.md calm.md wiki.md',
    );
    assert.deepEqual(snapshot(notes), sources);
  });
});
