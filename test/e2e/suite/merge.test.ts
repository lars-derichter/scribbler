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
  type TestApi,
  waitFor,
} from '../helpers';

suite('Merge', () => {
  let api: TestApi;
  let dir: string;
  let other: string;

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
  /** Runs Merge Scribbles as the context menu would, on these elements. */
  const merge = (...elements: unknown[]) =>
    vscode.commands.executeCommand(
      'scribbler.mergeScribbles',
      elements[0],
      elements,
    );
  const lastMessage = () => api.messages[api.messages.length - 1];

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('split');
    other = copyFixture('basic');
    await addFolder(dir);
    await addFolder(other);
    await vscode.commands.executeCommand('scribbler.outline.focus');
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(other);
    await removeFolder(dir);
  });

  test('Merge Scribbles refuses selections it cannot merge', async () => {
    const manifest = read(file('scribbler.yaml'));
    await merge(element('calm'));
    assert.equal(
      lastMessage()?.text,
      'Select two or more scribbles in the outline to merge.',
    );
    await merge(element('calm'), element('draft'));
    assert.equal(
      lastMessage()?.text,
      'Select two or more scribbles in the outline to merge.',
    );
    await merge(element('calm'), api.element(other, 'calm'));
    assert.match(lastMessage()?.text ?? '', /belong to different projects/);

    fs.writeFileSync(file('draft', 'loose.md'), '# Loose\n');
    await waitFor(
      () => project().sections[0]?.files.includes('loose.md') === true,
    );
    await api.idle();
    await merge(element('calm'), api.unlistedFile(dir, 'draft', 'loose.md'));
    assert.match(lastMessage()?.text ?? '', /Unlisted files cannot be merged/);
    fs.rmSync(file('draft', 'loose.md'));

    await vscode.commands.executeCommand(
      'scribbler.moveToTrash',
      element('char'),
    );
    await merge(element('calm'), element('char'));
    assert.equal(
      lastMessage()?.text,
      "'Characters' is in the Trash. Scribbles in the Trash cannot be merged; restore it first.",
    );
    await vscode.commands.executeCommand(
      'scribbler.restoreFromTrash',
      element('char'),
    );
    assert.equal(read(file('scribbler.yaml')), manifest);
  });

  test('Merge Scribbles keeps titles and moves children to the target', async () => {
    const ideas = read(file('notes', 'ideas.md'));
    api.prompter.queue('keep');
    await merge(element('idea'), element('stor'));

    assert.equal(
      api.prompter.picks.at(-1)?.title,
      "Merge 1 scribble into 'The Storm'",
    );
    assert.equal(
      read(file('draft', 'the-storm.md')),
      '---\nstatus: draft\nlabel: anna\nsynopsis: The storm hits.\ntarget: 1000\n---\n\n# The Storm\n\nWind. Rain. More wind.\n\nThe boat rocked all night.\n\n## Morning\n\nThe sea was flat again.\n\n## Ideas\n\nA lighthouse.\n\n### Maybe\n\nA dog.\n',
    );
    assert.equal(
      shape(section('draft')),
      'the-storm.md(aftermath.md more-ideas.md) calm.md long.md',
    );
    assert.equal(shape(section('notes')), 'characters.md');
    assert.equal(shape(section('trash')), 'ideas.md');
    assert.equal(read(file('trash', 'ideas.md')), ideas);
    assert.equal(fs.existsSync(file('notes', 'more-ideas.md')), false);
    assert.ok(fs.existsSync(file('draft', 'more-ideas.md')));
    assert.match(read(file('scribbler.yaml')), /trashedFrom/);
    assert.equal(lastMessage()?.text, "Merged 1 scribble into 'The Storm'");
    assert.equal(api.prompter.pending(), 0);
  });

  test('Merge Scribbles discards titles and saves unsaved changes first', async () => {
    const editor = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'calm.md')),
    );
    await editor.edit((edit) =>
      edit.insert(
        editor.document.positionAt(editor.document.getText().length),
        '\nUnsaved line.\n',
      ),
    );
    assert.ok(editor.document.isDirty);
    api.prompter.queue('discard');
    await merge(element('long'), element('calm'));

    assert.equal(editor.document.isDirty, false);
    assert.equal(
      read(file('draft', 'calm.md')),
      '# Calm\n\nThe sea was flat. Nobody spoke.\n\nThen the gulls came back.\n\nUnsaved line.\n\nIntro text.\n\n## First Part\n\nOne.\n\n```\n## fenced, not a heading\n```\n\n### Detail\n\nDeep.\n\n## Second Part\n\nTwo.\n\nThird Part\n----------\n\nThree.\n',
    );
    assert.equal(
      shape(section('draft')),
      'the-storm.md(aftermath.md more-ideas.md) calm.md',
    );
    assert.equal(shape(section('trash')), 'ideas.md long.md');
    await waitFor(() =>
      editor.document.getText().endsWith('Third Part\n----------\n\nThree.\n'),
    );
  });
  /** Selects "the-storm.md" and the scribble after it, as the user would. */
  async function selectTwo(): Promise<void> {
    await api.select(dir, 'stor');
    await waitFor(() => api.selection().length === 1);
    // The list command acts only once the list has the keyboard focus.
    for (let attempt = 0; api.selection().length < 2; attempt++) {
      await vscode.commands.executeCommand('list.expandSelectionDown');
      try {
        await waitFor(() => api.selection().length === 2, 1000);
      } catch (error) {
        if (attempt >= 4) {
          throw error;
        }
      }
    }
  }

  test('the selection flags and palette Merge count a visible selection only', async () => {
    await api.select(dir, 'stor');
    await waitFor(() => api.selection().length === 1);
    assert.equal(api.selectionFlags().multipleScribbles, false);
    await selectTwo();
    assert.equal(api.selectionFlags().multipleScribbles, true);

    // A selection in a hidden view is no target for the palette.
    const before = shape(section('draft'));
    await vscode.commands.executeCommand('workbench.action.closeSidebar');
    try {
      await waitFor(() => !api.selectionFlags().multipleScribbles);
      await vscode.commands.executeCommand('scribbler.mergeScribbles');
      assert.equal(
        lastMessage()?.text,
        'The Scribbler view is closed. Open it and select the scribbles to merge there.',
      );
      assert.equal(shape(section('draft')), before);
    } finally {
      await vscode.commands.executeCommand('scribbler.outline.focus');
    }
    await waitFor(() => api.outlineVisible());
    // VS Code may drop the selection while it renders the view again (it
    // then reports the change, and the flags follow it); the flags must
    // count a visible selection again, so make one if it is gone.
    if (api.selection().length < 2) {
      console.log(
        'The outline selection was dropped on reopening; selecting again.',
      );
      await selectTwo();
    }
    await waitFor(() => api.selectionFlags().multipleScribbles === true);
  });

  test('selecting a new scribble afterwards never reopens a hidden view', async () => {
    await vscode.commands.executeCommand('scribbler.outline.focus');
    await waitFor(() => api.outlineVisible());
    // The view does not know the scribble yet, as right after a split: the
    // select retries until it shows up.
    const pending = api.selectQuietly(dir, 'late');
    await vscode.commands.executeCommand('workbench.action.closeSidebar');
    await waitFor(() => !api.outlineVisible());
    fs.writeFileSync(file('draft', 'late.md'), '# Late\n');
    const manifest = file('scribbler.yaml');
    fs.writeFileSync(
      manifest,
      read(manifest).replace(
        '  - id: notes',
        '      - { id: late, file: late.md }\n  - id: notes',
      ),
    );
    await waitFor(() => section('draft').some((node) => node.id === 'late'));
    await pending;
    assert.equal(api.outlineVisible(), false);
    await vscode.commands.executeCommand('scribbler.outline.focus');
  });

  test('Merge Scribbles names the target by the title it just saved', async () => {
    const editor = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'calm.md')),
    );
    await editor.edit((edit) =>
      edit.replace(new vscode.Range(0, 2, 0, 6), 'Still'),
    );
    assert.ok(editor.document.isDirty);
    api.prompter.queue('keep');
    await merge(element('calm'), element('late'));
    // Saving renamed the file to match its new title.
    assert.ok(fs.existsSync(file('draft', 'still.md')));
    assert.equal(lastMessage()?.text, "Merged 1 scribble into 'Still'");
  });
});
