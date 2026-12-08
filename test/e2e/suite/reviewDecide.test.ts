import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  copyFixture,
  getApi,
  read,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

suite('Accept and reject changes', () => {
  let api: TestApi;
  let dir: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const lastMessage = () => api.messages.at(-1);

  async function open(name: string): Promise<vscode.TextEditor> {
    return vscode.window.showTextDocument(vscode.Uri.file(file('draft', name)));
  }

  function at(
    editor: vscode.TextEditor,
    line: number,
    from: number,
    to = from,
  ) {
    editor.selection = new vscode.Selection(line, from, line, to);
  }

  suiteSetup(async () => {
    api = await getApi();
  });

  // Every test gets a project of its own: they change its files.
  setup(async () => {
    dir = copyFixture('review');
    await addFolder(dir);
  });

  teardown(async () => {
    api.review.hook(undefined);
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('Accept Change and Reject Change at the cursor', async () => {
    // "The night was {++very ++}dark and {--quite --}cold."
    const editor = await open('opening.md');
    at(editor, 2, 17);
    await vscode.commands.executeCommand('scribbler.acceptChange');
    assert.equal(
      editor.document.lineAt(2).text,
      'The night was very dark and {--quite --}cold.',
    );
    at(editor, 2, 30);
    await vscode.commands.executeCommand('scribbler.rejectChange');
    assert.equal(
      editor.document.lineAt(2).text,
      'The night was very dark and quite cold.',
    );
    // One edit each: Undo takes back the last.
    await vscode.commands.executeCommand('undo');
    assert.equal(
      editor.document.lineAt(2).text,
      'The night was very dark and {--quite --}cold.',
    );
    // Nothing at the cursor.
    at(editor, 2, 2);
    await vscode.commands.executeCommand('scribbler.acceptChange');
    assert.equal(
      lastMessage()?.text,
      'There is no suggested change at the cursor.',
    );
  });

  test('Resolve Comment at the cursor keeps the highlighted text', async () => {
    // "She saw {==the light==}{>>@Ed: Which light?<<} at last."
    const editor = await open('the-storm.md');
    at(editor, 4, 12);
    await vscode.commands.executeCommand('scribbler.acceptChange');
    assert.equal(
      lastMessage()?.text,
      'The mark at the cursor is a comment: resolve it.',
    );
    await vscode.commands.executeCommand('scribbler.resolveComment');
    assert.equal(editor.document.lineAt(4).text, 'She saw the light at last.');
    // A change is not a comment.
    at(editor, 2, 6);
    await vscode.commands.executeCommand('scribbler.resolveComment');
    assert.equal(
      lastMessage()?.text,
      'The mark at the cursor is a suggested change: accept or reject it.',
    );
  });

  test('code actions on a mark', async () => {
    const editor = await open('calm.md');
    const titles = async (line: number, character: number) => {
      const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>(
        'vscode.executeCodeActionProvider',
        editor.document.uri,
        new vscode.Range(line, character, line, character),
      );
      return actions;
    };
    // "The sea lay still.{>>Add a scene here<<}"
    const onComment = await titles(2, 25);
    assert.deepEqual(
      onComment.map((action) => action.title),
      ['Resolve Comment'],
    );
    // "A line {--to cut--} here and {++one to add++} there."
    const onDeletion = await titles(4, 10);
    assert.deepEqual(
      onDeletion.map((action) => action.title),
      ['Accept Change', 'Reject Change'],
    );
    assert.deepEqual(await titles(4, 2), []);
    const reject = onDeletion[1]?.command;
    assert.ok(reject);
    await vscode.commands.executeCommand(
      reject.command,
      ...((reject.arguments ?? []) as unknown[]),
    );
    assert.equal(
      editor.document.lineAt(4).text,
      'A line to cut here and {++one to add++} there.',
    );
    const resolve = onComment[0]?.command;
    assert.ok(resolve);
    await vscode.commands.executeCommand(
      resolve.command,
      ...((resolve.arguments ?? []) as unknown[]),
    );
    assert.equal(editor.document.lineAt(2).text, 'The sea lay still.');
  });

  test('Accept All on a selection, then on the whole scribble', async () => {
    const editor = await open('calm.md');
    // The selection touches only the deletion.
    at(editor, 4, 9, 12);
    await vscode.commands.executeCommand('scribbler.acceptAllChanges');
    assert.equal(
      editor.document.getText(),
      '# Calm\n\nThe sea lay still.{>>Add a scene here<<}\n\nA line here and {++one to add++} there.\n',
    );
    assert.equal(lastMessage()?.text, 'Accepted 1 change in the selection');
    at(editor, 0, 0);
    await vscode.commands.executeCommand('scribbler.rejectAllChanges');
    assert.equal(
      editor.document.getText(),
      '# Calm\n\nThe sea lay still.{>>Add a scene here<<}\n\nA line here and there.\n',
    );
    await vscode.commands.executeCommand('scribbler.rejectAllChanges');
    assert.equal(
      lastMessage()?.text,
      'There are no suggested changes to reject.',
    );
    await vscode.commands.executeCommand('scribbler.resolveAllComments');
    assert.equal(
      editor.document.getText(),
      '# Calm\n\nThe sea lay still.\n\nA line here and there.\n',
    );
    assert.equal(editor.document.isDirty, true);
  });

  test('the commands work in the Scroll', async () => {
    const element = api.element(dir, 'open');
    const uri = await vscode.commands.executeCommand<vscode.Uri>(
      'scribbler.openScroll',
      element,
      [element],
    );
    const editor = vscode.window.activeTextEditor;
    assert.equal(editor?.document.uri.toString(), uri.toString());
    const text = () => editor.document.getText();
    // Line 3: "The night was {++very ++}dark and {--quite --}cold."
    at(editor, 3, 17);
    await vscode.commands.executeCommand('scribbler.rejectChange');
    assert.match(text(), /The night was dark and \{--quite --\}cold\./);
    at(editor, 0, 0);
    await vscode.commands.executeCommand('scribbler.acceptAllChanges');
    assert.match(text(), /The night was dark and cold\./);
    assert.match(text(), /The gale rose over the bay\./);
    assert.match(text(), /\{==the light==\}/);
    await vscode.commands.executeCommand('scribbler.resolveAllComments');
    assert.match(text(), /She saw the light at last\./);
    await vscode.commands.executeCommand('workbench.action.files.save');
    await waitFor(() =>
      read(file('draft', 'the-storm.md')).includes('She saw the light'),
    );
    assert.equal(
      read(file('draft', 'opening.md')),
      '# Opening\n\nThe night was dark and cold.\n',
    );
  });

  test('Accept All on several scribbles from the outline, with Undo', async () => {
    const before = {
      opening: read(file('draft', 'opening.md')),
      storm: read(file('draft', 'the-storm.md')),
      calm: read(file('draft', 'calm.md')),
    };
    // Unsaved edits in one of them: Scribbler asks to save first.
    const editor = await open('calm.md');
    await editor.edit((edit) =>
      edit.insert(new vscode.Position(4, 0), 'Typed. '),
    );
    const elements = [
      api.element(dir, 'open'),
      api.element(dir, 'stor'),
      api.element(dir, 'calm'),
    ];
    await vscode.commands.executeCommand(
      'scribbler.acceptAllChanges',
      elements[0],
      elements,
    );
    assert.equal(
      lastMessage()?.text,
      "'Calm' has unsaved changes. Save it, then try again; Scribbler changed nothing.",
    );
    assert.deepEqual(lastMessage()?.actions, ['Save']);
    assert.equal(read(file('draft', 'opening.md')), before.opening);
    await api.pressMessageButton('Save');
    assert.equal(editor.document.isDirty, false);

    await vscode.commands.executeCommand(
      'scribbler.acceptAllChanges',
      elements[0],
      elements,
    );
    assert.equal(lastMessage()?.text, 'Accepted 5 changes in 3 scribbles.');
    assert.equal(
      read(file('draft', 'opening.md')),
      '# Opening\n\nThe night was very dark and cold.\n',
    );
    assert.equal(
      read(file('draft', 'calm.md')),
      '# Calm\n\nThe sea lay still.{>>Add a scene here<<}\n\nTyped. A line here and one to add there.\n',
    );
    assert.match(read(file('draft', 'the-storm.md')), /The gale rose/);
    // The open editor follows the file.
    await waitFor(() => editor.document.getText().includes('one to add there'));
    await api.idle();

    await api.pressMessageButton('Undo');
    assert.equal(read(file('draft', 'opening.md')), before.opening);
    assert.equal(read(file('draft', 'the-storm.md')), before.storm);
    assert.equal(
      read(file('draft', 'calm.md')),
      before.calm.replace('A line', 'Typed. A line'),
    );
    assert.equal(
      lastMessage()?.text,
      'Undid accepting the changes in 3 scribbles',
    );
  });

  test('a section from the outline reviews all its scribbles', async () => {
    const section = api.element(dir, 'draft');
    await vscode.commands.executeCommand(
      'scribbler.resolveAllComments',
      section,
      [section],
    );
    assert.equal(lastMessage()?.text, 'Resolved 2 comments in 2 scribbles.');
    assert.match(read(file('draft', 'the-storm.md')), /She saw the light at/);
    // Changes stay.
    assert.match(read(file('draft', 'calm.md')), /\{--to cut--\}/);
    await vscode.commands.executeCommand(
      'scribbler.resolveAllComments',
      section,
      [section],
    );
    assert.equal(
      lastMessage()?.text,
      'There are no comments to resolve in 4 scribbles.',
    );
  });

  test('text typed between planning and writing is not damaged', async () => {
    const before = read(file('draft', 'calm.md'));
    const opening = read(file('draft', 'opening.md'));
    const editor = await open('calm.md');
    api.review.hook(async () => {
      await editor.edit((edit) =>
        edit.insert(new vscode.Position(0, 0), 'Typed meanwhile. '),
      );
    });
    const elements = [api.element(dir, 'open'), api.element(dir, 'calm')];
    await vscode.commands.executeCommand(
      'scribbler.acceptAllChanges',
      elements[0],
      elements,
    );
    assert.match(lastMessage()?.text ?? '', /has unsaved changes/);
    assert.equal(editor.document.lineAt(0).text, 'Typed meanwhile. # Calm');
    assert.equal(read(file('draft', 'calm.md')), before);
    assert.equal(read(file('draft', 'opening.md')), opening);
  });
});
