import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  copyFixture,
  documentState,
  getApi,
  inStepWithDisk,
  read,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

suite('Links follow renamed scribbles', () => {
  let api: TestApi;
  let dir: string;
  const file = (...parts: string[]) => path.join(dir, ...parts);
  const lastMessage = () => api.messages[api.messages.length - 1];

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('links');
    await addFolder(dir);
    await vscode.commands.executeCommand('scribbler.outline.focus');
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  setup(() => {
    assert.equal(api.prompter.pending(), 0, 'answers left from a test');
  });

  async function open(...parts: string[]): Promise<vscode.TextEditor> {
    const document = await vscode.workspace.openTextDocument(file(...parts));
    return vscode.window.showTextDocument(document, { preview: false });
  }

  async function openScroll(id: string): Promise<vscode.TextEditor> {
    const element = api.element(dir, id);
    const uri = await vscode.commands.executeCommand<vscode.Uri>(
      'scribbler.openScroll',
      element,
      [element],
    );
    const editor = vscode.window.activeTextEditor;
    assert.equal(editor?.document.uri.toString(), uri.toString());
    return editor;
  }

  async function replace(
    editor: vscode.TextEditor,
    from: string,
    to: string,
  ): Promise<void> {
    const text = editor.document.getText();
    const offset = text.indexOf(from);
    assert.ok(offset >= 0, `${from} not in:\n${text}`);
    assert.ok(
      await editor.edit((edit) =>
        edit.replace(
          new vscode.Range(
            editor.document.positionAt(offset),
            editor.document.positionAt(offset + from.length),
          ),
          to,
        ),
      ),
    );
  }

  test('Rename Scribble rewrites links, keeps unsaved edits, and Undo puts them back', async () => {
    // A scribble that links to The Storm has unsaved changes of its own.
    const calm = await open('draft', 'calm.md');
    await replace(calm, 'it was quiet', 'it was very quiet');
    api.prompter.queue('The Tempest');
    await vscode.commands.executeCommand(
      'scribbler.renameScribble',
      api.element(dir, 'stor'),
    );
    await api.idle();
    assert.ok(fs.existsSync(file('draft', 'the-tempest.md')));
    assert.deepEqual(lastMessage(), {
      level: 'info',
      text: 'Updated 2 links in 2 scribbles.',
      actions: ['Undo'],
    });
    assert.match(
      read(file('draft', 'opening.md')),
      /before \[\[The Tempest\]\] and/,
    );
    // The unsaved editor got the edit and keeps its own; the file waits.
    assert.ok(calm.document.isDirty);
    assert.match(
      calm.document.getText(),
      /After \[\[The Tempest\|the storm\]\] it was very quiet/,
    );
    assert.match(
      read(file('draft', 'calm.md')),
      /\[\[the storm\|the storm\]\]/,
    );

    await api.pressMessageButton('Undo');
    await api.idle();
    assert.match(
      read(file('draft', 'opening.md')),
      /before \[\[The Storm\]\] and/,
    );
    assert.match(
      calm.document.getText(),
      /After \[\[the storm\|the storm\]\] it was very quiet/,
    );
    assert.equal(lastMessage()?.text, 'Put back 2 links in 2 scribbles.');
    await vscode.commands.executeCommand('workbench.action.files.revert');
    await closeAllEditors();
    // The renamed scribble's links to others still work: rename back.
    api.prompter.queue('The Storm');
    await vscode.commands.executeCommand(
      'scribbler.renameScribble',
      api.element(dir, 'stor'),
    );
    await api.idle();
    assert.ok(fs.existsSync(file('draft', 'the-storm.md')));
  });

  test('typing between planning and applying moves no edit onto other text', async () => {
    const calm = await open('draft', 'calm.md');
    const typeAtLineStart = async (words: string) => {
      const edit = new vscode.WorkspaceEdit();
      edit.insert(calm.document.uri, new vscode.Position(2, 0), words);
      assert.ok(await vscode.workspace.applyEdit(edit));
    };
    api.linkHook(() => typeAtLineStart('Long '));
    try {
      api.prompter.queue('The Tempest');
      await vscode.commands.executeCommand(
        'scribbler.renameScribble',
        api.element(dir, 'stor'),
      );
      await api.idle();
      assert.match(
        calm.document.getText(),
        /^Long After \[\[The Tempest\|the storm\]\] it was quiet/m,
      );
      // Undo plans again on the text it finds, too.
      api.linkHook(() => typeAtLineStart('So '));
      await api.pressMessageButton('Undo');
      await api.idle();
      assert.match(
        calm.document.getText(),
        /^So Long After \[\[the storm\|the storm\]\] it was quiet/m,
      );
    } finally {
      api.linkHook(undefined);
    }
    await vscode.commands.executeCommand('workbench.action.files.revert');
    await closeAllEditors();
    api.prompter.queue('The Storm');
    await vscode.commands.executeCommand(
      'scribbler.renameScribble',
      api.element(dir, 'stor'),
    );
    await api.idle();
    assert.ok(fs.existsSync(file('draft', 'the-storm.md')));
  });

  test('a link written on disk just before a rename follows it', async () => {
    const twin = file('draft', 'twin.md');
    const before = read(twin);
    // Written by another program, and renamed at once: the watcher has not
    // told Scribbler about the link yet.
    fs.writeFileSync(twin, `${before.trimEnd()}\n\nSee [[The Storm]].\n`);
    try {
      api.prompter.queue('The Tempest');
      await vscode.commands.executeCommand(
        'scribbler.renameScribble',
        api.element(dir, 'stor'),
      );
      await api.idle();
      assert.match(read(twin), /See \[\[The Tempest\]\]\./);
    } finally {
      api.prompter.queue('The Storm');
      await vscode.commands.executeCommand(
        'scribbler.renameScribble',
        api.element(dir, 'stor'),
      );
      await api.idle();
      fs.writeFileSync(twin, before);
      await api.idle();
    }
    assert.ok(fs.existsSync(file('draft', 'the-storm.md')));
  });

  test('a title typed in the heading and saved rewrites links', async () => {
    const editor = await open('draft', 'opening.md');
    await replace(editor, '# Opening', '# The Opening');
    assert.ok(await editor.document.save());
    await waitFor(() =>
      /\[\[The Opening\]\]/.test(read(file('notes', 'characters.md'))),
    );
    await api.idle();
    assert.match(
      read(file('draft', 'the-storm.md')),
      /in the \[\[The Opening\]\]/,
    );
    // Code is left alone.
    assert.match(read(file('draft', 'calm.md')), /`\[\[Opening\]\]` is code/);
    // The relative link to the renamed file follows it, fragment kept.
    assert.match(
      read(file('notes', 'characters.md')),
      /\[the start\]\(\.\.\/draft\/the-opening\.md#opening\)/,
    );
    assert.equal(lastMessage()?.text, 'Updated 3 links in 2 scribbles.');
    await closeAllEditors();
  });

  test('a rename in the Inspector rewrites links', async () => {
    await api.select(dir, 'calm');
    await vscode.commands.executeCommand('scribbler.inspector.focus');
    await waitFor(() => api.inspector.state().ids?.join() === 'calm');
    await api.inspector.post({
      type: 'setTitle',
      projectKey: vscode.Uri.file(dir).toString(),
      id: 'calm',
      title: 'Stillness',
    });
    await api.idle();
    assert.match(
      read(file('draft', 'the-opening.md')),
      /\[\[Stillness\|the calm\]\]/,
    );
    // The file is renamed too, and the relative link to it follows.
    assert.match(
      read(file('draft', 'the-storm.md')),
      /\[the calm\]\(stillness\.md#after\)/,
    );
    assert.equal(lastMessage()?.text, 'Updated 2 links in 2 scribbles.');
  });

  test('a rename in the Scroll rewrites links, in the Scroll too', async () => {
    const scroll = await openScroll('draft');
    await replace(scroll, '# The Storm', '# The Gale');
    assert.ok(await scroll.document.save());
    const opening = file('draft', 'the-opening.md');
    const explain = () => ({
      scroll: {
        dirty: scroll.document.isDirty,
        version: scroll.document.version,
        text: scroll.document.getText(),
      },
      opening: documentState(opening),
      stillness: documentState(file('draft', 'stillness.md')),
      messages: api.messages.slice(-3).map((message) => message.text),
    });
    await waitFor(() => /\[\[The Gale\]\]/.test(read(opening)), { explain });
    await api.idle();
    assert.match(
      read(file('draft', 'stillness.md')),
      /\[\[The Gale\|the storm\]\]/,
    );
    // The Scroll is clean, so it reads the files again.
    await waitFor(
      () =>
        !scroll.document.isDirty &&
        scroll.document.getText().includes('before [[The Gale]] and'),
      { explain },
    );
    await closeAllEditors();
  });

  test('links that were ambiguous stay, and a shared new title is reported', async () => {
    const twin = fs.readFileSync(file('draft', 'stillness.md'), 'utf8');
    assert.match(twin, /not \[\[Twin\]\]/);
    const shown = api.messages.length;
    api.prompter.queue('The Gale');
    await vscode.commands.executeCommand(
      'scribbler.renameScribble',
      api.element(dir, 'twd'),
    );
    await api.idle();
    assert.match(read(file('draft', 'stillness.md')), /not \[\[Twin\]\]/);
    // Nothing linked to the draft Twin alone, so nothing to report.
    assert.equal(api.messages.length, shown);

    // Back, then rename Stillness to a title The Gale has too.
    api.prompter.queue('Twin');
    await vscode.commands.executeCommand(
      'scribbler.renameScribble',
      api.element(dir, 'twd'),
    );
    await api.idle();
    api.prompter.queue('The Gale');
    await vscode.commands.executeCommand(
      'scribbler.renameScribble',
      api.element(dir, 'calm'),
    );
    await api.idle();
    assert.equal(
      lastMessage()?.text,
      "Updated 2 links in 2 scribbles. 'The Gale' is also the title of another scribble, so links to it are ambiguous.",
    );
    api.prompter.queue('Stillness');
    await vscode.commands.executeCommand(
      'scribbler.renameScribble',
      api.element(dir, 'calm'),
    );
    await api.idle();
  });

  test('a Scroll with unsaved changes keeps its scribbles as they are', async () => {
    const notes = await openScroll('notes');
    await replace(notes, 'The other one.', 'The other one, edited.');
    assert.ok(notes.document.isDirty);
    api.prompter.queue('Prologue');
    await vscode.commands.executeCommand(
      'scribbler.renameScribble',
      api.element(dir, 'open'),
    );
    await api.idle();
    assert.equal(
      lastMessage()?.text,
      "Updated 1 link in 1 scribble. Links in 'Characters' were left as they are: a Scroll with unsaved changes shows it.",
    );
    assert.match(read(file('notes', 'characters.md')), /\[\[The Opening\]\]/);
    assert.match(read(file('draft', 'the-gale.md')), /\[\[Prologue\]\]/);
    await vscode.commands.executeCommand(
      'scribbler.revertScroll',
      notes.document.uri,
    );
    await waitFor(() => !notes.document.isDirty);
    await closeAllEditors();
  });

  test('a clean open Scroll shows the rewritten links', async () => {
    const notes = await openScroll('notes');
    await waitFor(() => notes.document.getText().includes('[[The Opening]]'), {
      explain: () => notes.document.getText(),
    });
    fs.writeFileSync(
      file('notes', 'characters.md'),
      '# Characters\n\nAnna opens the [[Prologue]].\n',
    );
    await waitFor(() => api.links.targets(dir, 'char').includes('prologue'));
    api.prompter.queue('Overture');
    await vscode.commands.executeCommand(
      'scribbler.renameScribble',
      api.element(dir, 'open'),
    );
    await api.idle();
    await waitFor(() => notes.document.getText().includes('[[Overture]]'), {
      explain: () => [
        notes.document.getText(),
        read(file('notes', 'characters.md')),
        api.messages.slice(-2).map((m) => m.text),
        vscode.workspace.textDocuments
          .filter((d) => d.isDirty)
          .map((d) => d.uri.toString()),
      ],
    });
    assert.equal(notes.document.isDirty, false);
    await closeAllEditors();
  });

  test('Undo leaves a Scroll with unsaved changes as it is', async () => {
    api.prompter.queue('Introit');
    await vscode.commands.executeCommand(
      'scribbler.renameScribble',
      api.element(dir, 'open'),
    );
    await api.idle();
    assert.equal(lastMessage()?.text, 'Updated 2 links in 2 scribbles.');
    const notes = await openScroll('notes');
    await waitFor(() => notes.document.getText().includes('[[Introit]]'));
    await replace(notes, 'Anna opens', 'Anna, edited, opens');
    assert.ok(notes.document.isDirty);
    await api.pressMessageButton('Undo');
    await api.idle();
    assert.equal(
      lastMessage()?.text,
      "Put back 1 link in 1 scribble. Links in 'Characters' were left as they are: a Scroll with unsaved changes shows it.",
    );
    assert.match(read(file('notes', 'characters.md')), /\[\[Introit\]\]/);
    assert.match(read(file('draft', 'the-gale.md')), /\[\[Overture\]\]/);
    await vscode.commands.executeCommand(
      'scribbler.revertScroll',
      notes.document.uri,
    );
    await waitFor(() => !notes.document.isDirty);
    await closeAllEditors();
    api.prompter.queue('Overture');
    await vscode.commands.executeCommand(
      'scribbler.renameScribble',
      api.element(dir, 'open'),
    );
    await api.idle();
    assert.match(read(file('notes', 'characters.md')), /\[\[Overture\]\]/);
  });

  test('links to merged scribbles lead to the one they went into', async () => {
    fs.writeFileSync(
      file('notes', 'characters.md'),
      '# Characters\n\nSee [[Stillness]] and [[Overture]].\n',
    );
    await waitFor(() => api.links.targets(dir, 'char').includes('stillness'));
    api.selectMany([
      [dir, 'open'],
      [dir, 'calm'],
    ]);
    api.prompter.queue('keep');
    await vscode.commands.executeCommand('scribbler.mergeScribbles');
    await api.idle();
    await waitFor(() =>
      /See \[\[Overture\]\] and \[\[Overture\]\]/.test(
        read(file('notes', 'characters.md')),
      ),
    );
    // The merge can still be undone.
    await api.pressMessageButton('Undo');
    await api.idle();
    assert.ok(
      api.messages.some((message) =>
        message.text.startsWith('Undid the merge'),
      ),
      JSON.stringify(api.messages.slice(-3)),
    );
  });
});

suite('Relative links follow moved files', () => {
  let api: TestApi;
  let dir: string;
  const file = (...parts: string[]) => path.join(dir, ...parts);
  const element = (id: string) => api.element(dir, id);
  /** The texts of the messages shown since `from`. */
  const shownSince = (from: number) =>
    api.messages.slice(from).map((message) => message.text);
  const run = (command: string, id: string) =>
    vscode.commands.executeCommand(`scribbler.${command}`, element(id), [
      element(id),
    ]);

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('links');
    await addFolder(dir);
    await vscode.commands.executeCommand('scribbler.outline.focus');
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('a move to another section fixes links in the moved files and to them', async () => {
    const shown = api.messages.length;
    // Opening moves with its child, The Storm.
    await api.drop(element('notes'), [element('open')]);
    await api.idle();
    assert.ok(fs.existsSync(file('notes', 'the-storm.md')));
    assert.match(
      read(file('notes', 'the-storm.md')),
      /\[the calm\]\(\.\.\/draft\/calm\.md#after\)/,
    );
    assert.match(
      read(file('notes', 'characters.md')),
      /\[the start\]\(opening\.md#opening\)/,
    );
    // A destination that still works is left as written.
    assert.match(
      read(file('notes', 'opening.md')),
      /!\[Map\]\(\.\.\/notes\/img\/map\.png\)/,
    );
    assert.deepEqual(shownSince(shown), ['Updated 2 links in 2 scribbles.']);

    await api.drop(element('draft'), [element('open')]);
    await api.idle();
    // Back in draft/, ../draft/calm.md works again as it is: it stays.
    assert.match(
      read(file('draft', 'the-storm.md')),
      /\[the calm\]\(\.\.\/draft\/calm\.md#after\)/,
    );
    assert.match(
      read(file('notes', 'characters.md')),
      /\[the start\]\(\.\.\/draft\/opening\.md#opening\)/,
    );
  });

  test('to the Trash and back, links to the file follow it', async () => {
    let shown = api.messages.length;
    await run('moveToTrash', 'calm');
    await api.idle();
    assert.ok(fs.existsSync(file('trash', 'calm.md')));
    assert.match(
      read(file('draft', 'the-storm.md')),
      /\[the calm\]\(\.\.\/trash\/calm\.md#after\)/,
    );
    assert.ok(
      shownSince(shown).includes('Updated 1 link in 1 scribble.'),
      shownSince(shown).join('\n'),
    );

    shown = api.messages.length;
    await run('restoreFromTrash', 'calm');
    await api.idle();
    assert.ok(fs.existsSync(file('draft', 'calm.md')));
    assert.match(
      read(file('draft', 'the-storm.md')),
      /\[the calm\]\(calm\.md#after\)/,
    );
    assert.ok(
      shownSince(shown).includes('Updated 1 link in 1 scribble.'),
      shownSince(shown).join('\n'),
    );
  });

  test('a link in another case follows where file names ignore case', async () => {
    const characters = file('notes', 'characters.md');
    const before = read(characters);
    fs.writeFileSync(
      characters,
      '# Characters\n\nSee [c](../draft/Calm.md).\n',
    );
    // Link upkeep reads a loaded document before the disk: wait until
    // VS Code holds no older copy.
    await waitFor(
      () => read(characters).includes('Calm.md') && inStepWithDisk(characters),
      { explain: () => documentState(characters) },
    );
    const state = documentState(characters);
    await run('moveToTrash', 'calm');
    await api.idle();
    // Linux file systems tell case apart: there the link led nowhere.
    const folds = process.platform !== 'linux';
    assert.match(
      read(characters),
      folds
        ? /\[c\]\(\.\.\/trash\/calm\.md\)/
        : /\[c\]\(\.\.\/draft\/Calm\.md\)/,
      JSON.stringify({ before: state, after: documentState(characters) }),
    );
    await run('restoreFromTrash', 'calm');
    await api.idle();
    assert.match(
      read(characters),
      folds
        ? /\[c\]\(\.\.\/draft\/calm\.md\)/
        : /\[c\]\(\.\.\/draft\/Calm\.md\)/,
    );
    fs.writeFileSync(characters, before);
    await waitFor(
      () => read(characters) === before && inStepWithDisk(characters),
      { explain: () => documentState(characters) },
    );
  });

  test('a link that cannot be told apart is left and reported', async () => {
    const storm = file('draft', 'the-storm.md');
    fs.writeFileSync(
      storm,
      '# The Storm\n\nSee [the calm](calm.md#after), not `[x](calm.md#after)`.\n',
    );
    await waitFor(() => api.links.targets(dir, 'stor').length === 0);
    await api.idle();
    const shown = api.messages.length;
    await run('moveToTrash', 'calm');
    await api.idle();
    assert.ok(
      shownSince(shown).some((text) =>
        text.includes(
          "1 link in 'The Storm' could not be told apart in the text (in a table, split over lines, or the same link also in code), so it was left as written: check it.",
        ),
      ),
      shownSince(shown).join('\n'),
    );
    assert.match(read(storm), /See \[the calm\]\(calm\.md#after\)/);
    await run('restoreFromTrash', 'calm');
    await api.idle();
  });

  test('links stay, and say why, when the new title cannot be linked', async () => {
    const shown = api.messages.length;
    api.prompter.queue('Storm | Night');
    await vscode.commands.executeCommand(
      'scribbler.renameScribble',
      element('stor'),
    );
    await api.idle();
    assert.deepEqual(shownSince(shown), [
      "2 links to 'The Storm' were left as they are: a link cannot hold the new title 'Storm | Night' (|, [[ and ]] end a link). Rename the scribble without them to link to it.",
    ]);
    assert.match(read(file('draft', 'opening.md')), /\[\[The Storm\]\]/);
    api.prompter.queue('The Storm');
    await vscode.commands.executeCommand(
      'scribbler.renameScribble',
      element('stor'),
    );
    await api.idle();
  });

  test('a file that cannot be saved is named, with a button to open it', async () => {
    // The other link to Calm, in a file that can be saved.
    const characters = file('notes', 'characters.md');
    fs.writeFileSync(
      characters,
      '# Characters\n\nSee [c](../draft/calm.md).\n',
    );
    // A file no editor has loaded yet: VS Code then honours its mode, on
    // Windows through the read-only attribute.
    const twin = file('notes', 'twin.md');
    fs.writeFileSync(twin, '# Twin\n\nSee [c](../draft/calm.md).\n');
    const states = () => [documentState(characters), documentState(twin)];
    // Link upkeep reads a loaded document before the disk: wait until
    // VS Code holds no older copy of either.
    await waitFor(
      () =>
        read(twin).includes('calm.md') &&
        read(characters).includes('calm.md') &&
        inStepWithDisk(twin) &&
        inStepWithDisk(characters),
      { explain: states },
    );
    fs.chmodSync(twin, 0o444);
    try {
      const shown = api.messages.length;
      // What link upkeep reads: a loaded document before the disk.
      const before = states();
      await run('moveToTrash', 'calm');
      await api.idle();
      const report = api.messages
        .slice(shown)
        .find((message) => message.text.startsWith('Updated '));
      assert.match(
        report?.text ?? '',
        /^Updated 2 links in 2 scribbles\. .* Could not save 'Twin': the change is in its editor, unsaved\.$/,
        JSON.stringify(
          { before, after: states(), shown: shownSince(shown) },
          null,
          1,
        ),
      );
      assert.deepEqual(report?.actions, ['Undo', "Open 'Twin'"]);
      await api.pressMessageButton("Open 'Twin'");
      await waitFor(() =>
        Boolean(
          vscode.window.activeTextEditor?.document.uri.path.endsWith(
            '/notes/twin.md',
          ),
        ),
      );
      assert.ok(vscode.window.activeTextEditor?.document.isDirty);
      await vscode.commands.executeCommand('workbench.action.files.revert');
    } finally {
      fs.chmodSync(twin, 0o644);
    }
    await closeAllEditors();
    await run('restoreFromTrash', 'calm');
    await api.idle();
  });
});

suite('Links after a delayed auto-save', () => {
  let api: TestApi;
  let dir: string;
  const file = (...parts: string[]) => path.join(dir, ...parts);
  const files = vscode.workspace.getConfiguration('files');
  const scribbler = vscode.workspace.getConfiguration('scribbler');
  const global = vscode.ConfigurationTarget.Global;

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('links');
    await addFolder(dir);
    await scribbler.update('autoRenameFiles', false, global);
  });

  suiteTeardown(async () => {
    await files.update('autoSave', undefined, global);
    await files.update('autoSaveDelay', undefined, global);
    await scribbler.update('autoRenameFiles', undefined, global);
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('links follow on the next save you make, also after reopening', async () => {
    const uri = vscode.Uri.file(file('draft', 'calm.md'));
    let document = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(document, { preview: false });
    await files.update('autoSave', 'afterDelay', global);
    await files.update('autoSaveDelay', 100, global);
    const edit = new vscode.WorkspaceEdit();
    edit.replace(uri, new vscode.Range(0, 2, 0, 6), 'Quiet');
    assert.ok(await vscode.workspace.applyEdit(edit));
    await waitFor(() => !document.isDirty);
    await api.idle();
    // The title may be half typed: links wait.
    assert.match(read(file('draft', 'opening.md')), /\[\[calm\|the calm\]\]/);
    await files.update('autoSave', 'off', global);

    // Closed and opened again before that save: VS Code keeps a closed
    // document for a while, but a new language closes and opens it.
    document = await vscode.languages.setTextDocumentLanguage(
      document,
      'plaintext',
    );
    document = await vscode.languages.setTextDocumentLanguage(
      document,
      'markdown',
    );
    await vscode.window.showTextDocument(document, { preview: false });
    const more = new vscode.WorkspaceEdit();
    more.insert(uri, new vscode.Position(4, 0), 'Still.\n');
    assert.ok(await vscode.workspace.applyEdit(more));
    assert.ok(await document.save());
    await waitFor(() =>
      /\[\[Quiet\|the calm\]\]/.test(read(file('draft', 'opening.md'))),
    );
    // The file keeps its name: autoRenameFiles is off.
    assert.ok(fs.existsSync(file('draft', 'calm.md')));
  });
});

suite('Links after a merge', () => {
  let api: TestApi;
  let dir: string;
  const file = (...parts: string[]) => path.join(dir, ...parts);
  const shownSince = (from: number) =>
    api.messages.slice(from).map((message) => message.text);

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('links');
    await addFolder(dir);
    await vscode.commands.executeCommand('scribbler.outline.focus');
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  setup(() => {
    assert.equal(api.prompter.pending(), 0, 'answers left from a test');
  });

  async function merge(ids: string[]): Promise<void> {
    api.selectMany(ids.map((id) => [dir, id]));
    api.prompter.queue('keep');
    await vscode.commands.executeCommand('scribbler.mergeScribbles');
    await api.idle();
  }

  /** Writes the files, and waits until VS Code holds no older copy. */
  async function write(files: Record<string, string>): Promise<void> {
    const paths = Object.keys(files).map((name) => file(name));
    for (const [name, text] of Object.entries(files)) {
      fs.writeFileSync(file(name), text);
    }
    await waitFor(
      () =>
        Object.entries(files).every(
          ([name, text]) => read(file(name)) === text,
        ) && paths.every(inStepWithDisk),
      { explain: () => paths.map(documentState) },
    );
    await api.idle();
  }

  test('Undo of the merge puts back the links that followed it', async () => {
    await write({
      'notes/characters.md':
        '# Characters\n\nSee [[Calm]] and [the calm](../draft/calm.md#after).\n',
      'draft/calm.md': '# Calm\n\nAfter [the storm](the-storm.md).\n',
    });
    await waitFor(() => api.links.targets(dir, 'char').includes('calm'));
    const names = [
      'notes/characters.md',
      'draft/the-storm.md',
      'draft/opening.md',
      'draft/calm.md',
    ];
    const before = names.map((name) => read(file(name)));

    await merge(['open', 'calm']);
    assert.ok(fs.existsSync(file('trash', 'calm.md')));
    assert.equal(
      read(file('notes', 'characters.md')),
      '# Characters\n\nSee [[Opening]] and [the calm](../trash/calm.md#after).\n',
    );
    assert.match(
      read(file('trash', 'calm.md')),
      /\[the storm\]\(\.\.\/draft\/the-storm\.md\)/,
    );

    const shown = api.messages.length;
    await api.pressMessageButton('Undo');
    await api.idle();
    // The merged file is back, and so are the links in it, in the files
    // that link to it, and in the scribble it went into.
    assert.deepEqual(
      names.map((name) => read(file(name))),
      before,
    );
    assert.ok(
      shownSince(shown).includes('Put back 4 links in 3 scribbles.'),
      shownSince(shown).join('\n'),
    );
  });

  test("the links message's Undo first, then the merge's", async () => {
    const names = [
      'notes/characters.md',
      'draft/the-storm.md',
      'draft/opening.md',
      'draft/calm.md',
    ];
    const before = names.map((name) => read(file(name)));

    await merge(['open', 'calm']);
    assert.match(read(file('notes', 'characters.md')), /\[\[Opening\]\]/);
    // The links go back on their own; the merge still undoes.
    await api.pressMessageButton('Undo', 'Updated ');
    await api.idle();
    assert.match(read(file('notes', 'characters.md')), /\[\[Calm\]\]/);
    const shown = api.messages.length;
    await api.pressMessageButton('Undo', 'Merged ');
    await api.idle();
    assert.ok(
      shownSince(shown).includes("Undid the merge into 'Opening'"),
      shownSince(shown).join('\n'),
    );
    assert.deepEqual(
      names.map((name) => read(file(name))),
      before,
    );
  });

  test('merged text from another folder keeps its relative links working', async () => {
    const twin = '# Twin\n\nOne of two.\n';
    const other =
      '# Twin\n\nThe other one, by the [map](img/map.png) and [Anna](characters.md#anna).\n';
    await write({ 'draft/twin.md': twin, 'notes/twin.md': other });

    await merge(['twd', 'twn']);
    assert.equal(
      read(file('draft', 'twin.md')),
      '# Twin\n\nOne of two.\n\n## Twin\n\nThe other one, by the [map](../notes/img/map.png) and [Anna](../notes/characters.md#anna).\n',
    );

    await api.pressMessageButton('Undo');
    await api.idle();
    assert.equal(read(file('draft', 'twin.md')), twin);
    assert.equal(read(file('notes', 'twin.md')), other);
  });
});

// A closed file is read from disk; another program can change it before
// the edit lands. Its own copy of the project: no editor has its files open.
suite('Links in a file changed on disk during an update', () => {
  let api: TestApi;
  let dir: string;
  const file = (...parts: string[]) => path.join(dir, ...parts);

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('links');
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    api.linkHook(undefined);
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('the edit is planned again on the text now on disk', async () => {
    const opening = file('draft', 'opening.md');
    const original = read(opening);
    api.linkHook(() => {
      fs.writeFileSync(opening, `Written elsewhere.\n${original}`);
      return Promise.resolve();
    });
    try {
      api.prompter.queue('The Tempest');
      await vscode.commands.executeCommand(
        'scribbler.renameScribble',
        api.element(dir, 'stor'),
      );
      await api.idle();
    } finally {
      api.linkHook(undefined);
    }
    assert.equal(
      read(opening),
      `Written elsewhere.\n${original.replace('[[The Storm]]', '[[The Tempest]]')}`,
    );
    await api.pressMessageButton('Undo');
    await api.idle();
    assert.equal(read(opening), `Written elsewhere.\n${original}`);
  });
});
