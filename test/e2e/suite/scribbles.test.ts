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
  removeFolder,
  skipOnWindows,
  type TestApi,
  waitFor,
} from '../helpers';

suite('Scribble commands', () => {
  let api: TestApi;
  let dir: string;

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
  const element = (id: string) => api.element(dir, id);
  const file = (...parts: string[]) => path.join(dir, ...parts);
  const run = (command: string, ...args: unknown[]) =>
    vscode.commands.executeCommand(`scribbler.${command}`, ...args);
  const lastMessage = () => api.messages[api.messages.length - 1]?.text;

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('basic');
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('New Scribble inserts a sibling after the selected scribble', async () => {
    await vscode.commands.executeCommand('scribbler.outline.focus');
    api.prompter.queue('Second Calm');
    await run('newScribble', element('calm'));
    assert.equal(
      shape(section('draft')),
      'opening.md(the-storm.md) calm.md second-calm.md',
    );
    assert.equal(read(file('draft', 'second-calm.md')), '# Second Calm\n\n');
    await waitFor(
      () =>
        vscode.window.activeTextEditor?.document.uri.fsPath ===
        file('draft', 'second-calm.md'),
    );
    assert.equal(vscode.window.activeTextEditor?.selection.active.line, 2);
    const id = section('draft')[2]?.id ?? '';
    await waitFor(() => api.selection().some((key) => key.endsWith(`|${id}`)));
  });

  test('New Scribble on a section appends to it', async () => {
    api.prompter.queue('Places');
    await run('newScribble', element('notes'));
    assert.equal(shape(section('notes')), 'characters.md places.md');
  });

  test('New Scribble picks a free file name', async () => {
    api.prompter.queue('Calm');
    await run('newScribble', element('draft'));
    assert.equal(
      shape(section('draft')),
      'opening.md(the-storm.md) calm.md second-calm.md calm-2.md',
    );
  });

  test('New Child Scribble adds a last child', async () => {
    api.prompter.queue('After the Storm');
    await run('newChildScribble', element('open'));
    assert.equal(
      shape(section('draft')),
      'opening.md(the-storm.md after-the-storm.md) calm.md second-calm.md calm-2.md',
    );
  });

  test('Rename changes the title and the file name; the editor follows', async () => {
    await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'the-storm.md')),
    );
    api.prompter.queue('The Big Storm');
    await run('renameScribble', element('stor'));

    assert.equal(fs.existsSync(file('draft', 'the-storm.md')), false);
    assert.equal(
      read(file('draft', 'the-big-storm.md')),
      '# The Big Storm\n\nWind. Rain. More wind.\n',
    );
    assert.equal(section('draft')[0]?.children[0]?.file, 'the-big-storm.md');
    assert.equal(section('draft')[0]?.children[0]?.title, 'The Big Storm');
    assert.match(read(file('scribbler.yaml')), /the-big-storm\.md/);
    await waitFor(
      () =>
        vscode.window.activeTextEditor?.document.uri.fsPath ===
        file('draft', 'the-big-storm.md'),
    );
  });

  test('Rename puts the title below front matter that ends the file', async () => {
    await closeAllEditors();
    const storm = file('draft', 'the-big-storm.md');
    const text = read(storm);
    fs.writeFileSync(storm, '---\nstatus: draft\n---');
    await api.idle();
    api.prompter.queue('The Big Storm');
    await run('renameScribble', element('stor'));
    assert.equal(read(storm), '---\nstatus: draft\n---\n# The Big Storm\n');
    fs.writeFileSync(storm, text);
    await api.idle();
  });

  test('Rename stops when the title cannot be saved', async function () {
    skipOnWindows(this, 'chmod does not make a file read-only on Windows');
    await closeAllEditors();
    const storm = file('draft', 'the-big-storm.md');
    const text = read(storm);
    fs.chmodSync(storm, 0o444);
    try {
      api.prompter.queue('Storm Two');
      await run('renameScribble', element('stor'));
      assert.equal(read(storm), text);
      assert.equal(fs.existsSync(file('draft', 'storm-two.md')), false);
      assert.equal(
        lastMessage(),
        'Could not save the-big-storm.md, so Scribbler did not rename it. The new title is in the editor, unsaved: save it, then rename again.',
      );
    } finally {
      fs.chmodSync(storm, 0o644);
      const document = vscode.workspace.textDocuments.find(
        (candidate) => candidate.uri.fsPath === storm,
      );
      if (document) {
        await vscode.window.showTextDocument(document);
        await vscode.commands.executeCommand(
          'workbench.action.revertAndCloseActiveEditor',
        );
      }
      await api.idle();
    }
  });

  test('Rename says when the title changed but the file name did not', async () => {
    await closeAllEditors();
    const storm = file('draft', 'the-big-storm.md');
    const text = read(storm);
    api.failWrites((written) => written.endsWith('scribbler.yaml'));
    try {
      api.prompter.queue('Storm Two');
      await run('renameScribble', element('stor'));
    } finally {
      api.failWrites(undefined);
    }
    assert.match(read(storm), /^# Storm Two\n/);
    assert.equal(fs.existsSync(file('draft', 'storm-two.md')), false);
    assert.equal(
      lastMessage(),
      "The title changed to 'Storm Two', but the file name did not: Could not write scribbler.yaml. Rename the scribble again to retry the file name.",
    );
    fs.writeFileSync(storm, text);
    await api.idle();
  });

  test('Rename keeps unsaved changes unsaved and moves them along', async () => {
    const editor = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'calm.md')),
    );
    await editor.edit((edit) =>
      edit.insert(new vscode.Position(3, 0), 'Unsaved.\n'),
    );
    api.prompter.queue('Quiet');
    await run('renameScribble', element('calm'));

    assert.equal(fs.existsSync(file('draft', 'calm.md')), false);
    assert.equal(
      read(file('draft', 'quiet.md')),
      '# Calm\n\nThe sea was flat.\n',
    );
    await waitFor(
      () =>
        vscode.window.activeTextEditor?.document.uri.fsPath ===
        file('draft', 'quiet.md'),
    );
    const document = vscode.window.activeTextEditor?.document;
    assert.equal(document?.isDirty, true);
    assert.equal(
      document?.getText(),
      '# Quiet\n\nThe sea was flat.\nUnsaved.\n',
    );
    await document?.save();
    await waitFor(() => section('draft')[1]?.title === 'Quiet');
  });

  test('Saving a changed title renames the file', async () => {
    const editor = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'second-calm.md')),
    );
    await editor.edit((edit) =>
      edit.replace(new vscode.Range(0, 2, 0, 13), 'Dead Calm'),
    );
    await editor.document.save();
    await waitFor(() => fs.existsSync(file('draft', 'dead-calm.md')));
    assert.equal(fs.existsSync(file('draft', 'second-calm.md')), false);
    await waitFor(() => section('draft')[2]?.file === 'dead-calm.md');
    await waitFor(
      () =>
        vscode.window.activeTextEditor?.document.uri.fsPath ===
        file('draft', 'dead-calm.md'),
    );
  });

  test('Saving does not rename when autoRenameFiles is off', async () => {
    const config = vscode.workspace.getConfiguration('scribbler');
    await config.update(
      'autoRenameFiles',
      false,
      vscode.ConfigurationTarget.Global,
    );
    try {
      const editor = await vscode.window.showTextDocument(
        vscode.Uri.file(file('draft', 'dead-calm.md')),
      );
      await editor.edit((edit) =>
        edit.replace(new vscode.Range(0, 2, 0, 11), 'Flat Calm'),
      );
      await editor.document.save();
      await waitFor(() => section('draft')[2]?.title === 'Flat Calm');
      await api.idle();
      assert.equal(fs.existsSync(file('draft', 'dead-calm.md')), true);
      assert.equal(fs.existsSync(file('draft', 'flat-calm.md')), false);
    } finally {
      await config.update(
        'autoRenameFiles',
        undefined,
        vscode.ConfigurationTarget.Global,
      );
    }
  });

  test('Rename changes nothing while the manifest has errors', async () => {
    const good = read(file('scribbler.yaml'));
    fs.writeFileSync(file('scribbler.yaml'), `${good}sections: [\n`);
    await waitFor(() => project().errors.length > 0);
    try {
      const calm2 = section('draft').at(-1);
      assert.equal(calm2?.file, 'calm-2.md');
      const before = read(file('draft', 'calm-2.md'));
      api.prompter.queue('Third Calm');
      await run('renameScribble', element(calm2.id));
      assert.match(
        lastMessage() ?? '',
        /Fix the errors in scribbler\.yaml first/,
      );
      assert.equal(read(file('draft', 'calm-2.md')), before);
    } finally {
      fs.writeFileSync(file('scribbler.yaml'), good);
      await waitFor(() => project().errors.length === 0);
    }
  });

  test('a rename after save that fails is retried on the next save', async () => {
    const good = read(file('scribbler.yaml'));
    const calm2 = vscode.Uri.file(file('draft', 'calm-2.md'));
    const document = await vscode.workspace.openTextDocument(calm2);
    await vscode.window.showTextDocument(document, { preview: false });
    // Edits through the document: an editor object can go stale.
    const change = async (range: vscode.Range, text: string) => {
      const edit = new vscode.WorkspaceEdit();
      edit.replace(document.uri, range, text);
      assert.ok(await vscode.workspace.applyEdit(edit));
      assert.ok(await document.save());
    };
    const warnings = () =>
      api.messages.filter((message) =>
        message.text.includes('could not rename'),
      ).length;
    const before = warnings();
    fs.writeFileSync(file('scribbler.yaml'), `${good}sections: [\n`);
    await waitFor(() => project().errors.length > 0);
    try {
      await change(new vscode.Range(0, 2, 0, 6), 'Stormy Calm');
      await waitFor(() => warnings() === before + 1);
      assert.match(
        api.messages.findLast((m) => m.text.includes('could not rename'))
          ?.text ?? '',
        /Fix the errors in scribbler\.yaml first/,
      );
      await change(new vscode.Range(1, 0, 1, 0), '\n');
      await api.idle();
      assert.equal(warnings(), before + 1, 'the same problem shows once');
      assert.ok(fs.existsSync(file('draft', 'calm-2.md')));
    } finally {
      fs.writeFileSync(file('scribbler.yaml'), good);
      await waitFor(() => project().errors.length === 0);
    }
    // The title did not change since the last save, but the rename is due.
    await change(new vscode.Range(1, 0, 1, 0), '\n');
    await waitFor(() => fs.existsSync(file('draft', 'stormy-calm.md')));
    assert.equal(fs.existsSync(file('draft', 'calm-2.md')), false);
    await closeAllEditors();
  });

  test('Move to Trash moves scribbles with their children', async () => {
    await closeAllEditors();
    await run('moveToTrash', element('open'));
    assert.equal(
      shape(section('trash')),
      'opening.md(the-big-storm.md after-the-storm.md)',
    );
    assert.ok(fs.existsSync(file('trash', 'opening.md')));
    assert.ok(fs.existsSync(file('trash', 'the-big-storm.md')));
    assert.equal(fs.existsSync(file('draft', 'opening.md')), false);
    assert.equal(lastMessage(), 'Moved 1 scribble to Trash');

    const quiet = section('draft')[0]?.id ?? '';
    const places = section('notes')[1]?.id ?? '';
    await run('moveToTrash', element(quiet), [element(quiet), element(places)]);
    assert.equal(lastMessage(), 'Moved 2 scribbles to Trash');
    assert.equal(shape(section('notes')), 'characters.md');
  });

  test('Restore puts a scribble back where it was', async () => {
    await run('restoreFromTrash', element('open'));
    assert.equal(
      shape(section('draft')),
      'opening.md(the-big-storm.md after-the-storm.md) dead-calm.md stormy-calm.md',
    );
    assert.ok(fs.existsSync(file('draft', 'the-big-storm.md')));
    assert.equal(lastMessage(), 'Restored 1 scribble from Trash');
  });

  test('the Delete key deletes permanently in the Trash', async () => {
    const quiet = section('trash')[0];
    assert.equal(quiet?.file, 'quiet.md');
    // Delete and Cmd+Backspace run Delete Permanently while only trashed
    // scribbles are selected (package.json keybindings), Move to Trash
    // otherwise.
    await api.select(dir, quiet.id);
    await waitFor(() => api.selectionFlags().inTrash === true);
    await api.select(dir, section('draft')[0]?.id ?? '');
    await waitFor(() => api.selectionFlags().inTrash === false);

    await run('moveToTrash', element(quiet.id));
    assert.match(lastMessage() ?? '', /in the Trash already/);
  });

  test('Delete Permanently asks first and deletes the file', async () => {
    const quiet = section('trash')[0];
    assert.equal(quiet?.file, 'quiet.md');
    api.prompter.queue(false);
    await run('deletePermanently', element(quiet.id));
    assert.ok(fs.existsSync(file('trash', 'quiet.md')));

    api.prompter.queue(true);
    await run('deletePermanently', element(quiet.id));
    assert.equal(fs.existsSync(file('trash', 'quiet.md')), false);
    assert.equal(shape(section('trash')), 'places.md');
    assert.match(
      api.prompter.asked.at(-1) ?? '',
      /Delete 1 scribble permanently/,
    ); // No save points in this project: nothing keeps the file.
    assert.equal(
      api.prompter.details.at(-1),
      'This deletes its file from disk. This project keeps no history yet, so Scribbler keeps no copy. You cannot undo this.',
    );
  });

  test('Empty Trash deletes everything in the Trash', async () => {
    await run('moveToTrash', element('open'));
    api.prompter.queue(true);
    await run('emptyTrash', element('trash'));
    assert.match(
      api.prompter.asked.at(-1) ?? '',
      /Delete 4 scribbles permanently/,
    );
    assert.equal(section('trash').length, 0);
    assert.deepEqual(
      fs.readdirSync(file('trash')).filter((name) => name.endsWith('.md')),
      [],
    );
    await run('emptyTrash', element('trash'));
    assert.equal(lastMessage(), 'The Trash is empty');
  });

  test('from the palette with the outline hidden, Move to Trash takes the active scribble', async () => {
    const [first, second] = section('draft');
    assert.ok(first && second);
    await api.select(dir, first.id);
    await waitFor(() => api.selectionFlags().liveScribble === true);
    await vscode.commands.executeCommand('workbench.action.closeSidebar');
    // A selection nobody can see offers no palette command.
    await waitFor(() => api.selectionFlags().liveScribble === false);
    await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', second.file)),
    );

    await run('moveToTrash');
    assert.deepEqual(
      section('trash').map((node) => node.id),
      [second.id],
    );
    assert.equal(section('draft')[0]?.id, first.id);
    await closeAllEditors();
  });

  test('a section selected in the outline keeps palette commands off the editor', async () => {
    await vscode.commands.executeCommand('scribbler.outline.focus');
    await waitFor(() => api.outlineVisible());
    const [open] = section('draft');
    assert.ok(open);
    await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', open.file)),
      { preserveFocus: true },
    );
    await api.select(dir, 'draft');
    await waitFor(() => api.selectionFlags().section === true);
    // What the palette's when clauses read: something is selected, so the
    // active editor's scribble does not count.
    assert.equal(api.selectionFlags().any, true);
    assert.equal(api.editorFlags().isScribble, true);

    const text = read(file('draft', open.file));
    const manifest = read(file('scribbler.yaml'));
    await run('setStatus');
    assert.equal(read(file('draft', open.file)), text);
    assert.match(lastMessage() ?? '', /^Select scribbles in the outline/);
    await run('indent');
    assert.equal(read(file('scribbler.yaml')), manifest);
    assert.equal(api.prompter.pending(), 0);
    await closeAllEditors();
  });

  test('with nothing selected, a trashed scribble in the editor can be restored from the palette', async () => {
    const [victim] = section('draft');
    assert.ok(victim);
    await run('moveToTrash', element(victim.id));
    await vscode.commands.executeCommand('workbench.action.closeSidebar');
    await waitFor(() => api.selectionFlags().any === false);
    await vscode.window.showTextDocument(
      vscode.Uri.file(file('trash', victim.file)),
    );
    await waitFor(() => api.editorFlags().inTrash === true);

    await run('restoreFromTrash');
    assert.ok(section('draft').some((node) => node.id === victim.id));
    await waitFor(() => api.editorFlags().inTrash === false);
    await closeAllEditors();
    await vscode.commands.executeCommand('scribbler.outline.focus');
  });

  test('the outline keys act on nothing when nothing is selected, never on the editor', async () => {
    const settings = vscode.workspace.getConfiguration('scribbler.outline');
    await settings.update(
      'followActiveEditor',
      false,
      vscode.ConfigurationTarget.Global,
    );
    try {
      await vscode.commands.executeCommand('scribbler.outline.focus');
      await waitFor(() => api.outlineVisible());
      const [trashed] = section('notes');
      const [open] = section('draft');
      assert.ok(trashed && open);
      await run('moveToTrash', element(trashed.id));
      await api.select(dir, trashed.id);
      await waitFor(() => api.selectionFlags().inTrash === true);
      await vscode.window.showTextDocument(
        vscode.Uri.file(file('draft', open.file)),
        { preserveFocus: true },
      );

      // Delete in the Trash: the deleted scribble leaves the selection empty.
      api.prompter.queue(true);
      await run('deletePermanently', 'outlineKey');
      assert.equal(api.prompter.pending(), 0);
      await waitFor(() => api.selection().length === 0);

      // A second key press must not reach the scribble in the editor.
      const manifest = read(file('scribbler.yaml'));
      for (const command of [
        'moveToTrash',
        'deletePermanently',
        'renameScribble',
        'moveUp',
        'moveDown',
        'indent',
        'outdent',
        'newChildScribble',
      ]) {
        await run(command, 'outlineKey');
        assert.equal(read(file('scribbler.yaml')), manifest, command);
        assert.match(lastMessage() ?? '', /^Select /, command);
      }
      assert.equal(api.prompter.pending(), 0);
    } finally {
      await settings.update(
        'followActiveEditor',
        undefined,
        vscode.ConfigurationTarget.Global,
      );
      await closeAllEditors();
    }
  });
});
