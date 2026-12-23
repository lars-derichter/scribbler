import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  copyFixture,
  EXTENSION_ID,
  getApi,
  removeFolder,
  type TestApi,
} from '../helpers';

suite('Comment and suggest changes', () => {
  let api: TestApi;
  let dir: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const line = (editor: vscode.TextEditor, n: number) =>
    editor.document.lineAt(n).text;

  /** Opens a scribble with the selection from `start` to `end` on line 2. */
  async function open(
    name: string,
    start: number,
    end = start,
  ): Promise<vscode.TextEditor> {
    const editor = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', name)),
    );
    editor.selection = new vscode.Selection(2, start, 2, end);
    return editor;
  }

  async function run(command: string, ...answers: unknown[]): Promise<void> {
    api.prompter.queue(...answers);
    await vscode.commands.executeCommand(command);
    assert.equal(api.prompter.pending(), 0);
  }

  const lastMessage = () => api.messages.at(-1)?.text ?? '';

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('review');
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  teardown(async () => {
    if (vscode.window.activeTextEditor?.document.isDirty) {
      await vscode.commands.executeCommand('workbench.action.files.revert');
    }
  });

  test('Add Comment at the cursor, and Undo takes it back', async () => {
    // "Nothing to review in this scene."
    const editor = await open('plain.md', 7);
    await run('scribbler.addComment', '  Really?  ');
    assert.equal(
      line(editor, 2),
      'Nothing{>>Really?<<} to review in this scene.',
    );
    assert.deepEqual(editor.selection.active, new vscode.Position(2, 20));
    await vscode.commands.executeCommand('undo');
    assert.equal(line(editor, 2), 'Nothing to review in this scene.');
  });

  test('Add Comment on a selection highlights it', async () => {
    const editor = await open('plain.md', 11, 17);
    await run('scribbler.addComment', 'Which kind?');
    assert.equal(
      line(editor, 2),
      'Nothing to {==review==}{>>Which kind?<<} in this scene.',
    );
  });

  test('the review commands have shortcuts in scribbles and the Scroll', () => {
    const extension = vscode.extensions.getExtension(EXTENSION_ID);
    const keys: Record<string, string> = {
      'scribbler.addComment': 'm',
      'scribbler.suggestInsertion': 'a',
      'scribbler.suggestDeletion': 'backspace',
      'scribbler.suggestReplacement': 'x',
      'scribbler.acceptChange': 'y',
      'scribbler.rejectChange': 'j',
    };
    const bindings = (
      extension?.packageJSON as {
        contributes: { keybindings: { command: string }[] };
      }
    ).contributes.keybindings.filter((binding) => binding.command in keys);
    assert.deepEqual(
      bindings,
      Object.entries(keys).map(([command, key]) => ({
        command,
        key: `ctrl+alt+${key}`,
        mac: `cmd+alt+${key}`,
        // On Windows Ctrl+Alt is AltGr on many keyboards, which types.
        ...(key === 'backspace' ? {} : { win: `alt+${key}` }),
        when: 'editorTextFocus && (scribbler.activeEditorIsScribble || resourceScheme == scribbler-scroll) && !editorReadonly',
      })),
    );
  });

  test('Suggest Insertion at the cursor', async () => {
    const editor = await open('plain.md', 18, 26);
    await run('scribbler.suggestInsertion', 'at all ');
    // At the cursor, the selection's active end.
    assert.equal(
      line(editor, 2),
      'Nothing to review in this {++at all ++}scene.',
    );
  });

  test('Suggest Deletion of a selection', async () => {
    const editor = await open('plain.md', 18, 25);
    await run('scribbler.suggestDeletion');
    assert.equal(line(editor, 2), 'Nothing to review {--in this--} scene.');
  });

  test('Suggest Deletion leaves a list marker out of the selection', async () => {
    const editor = await open('plain.md', 0);
    await editor.edit((edit) =>
      edit.replace(new vscode.Range(2, 0, 2, 100), '- salt\n- pepper'),
    );
    // The whole line, as a triple click selects it.
    editor.selection = new vscode.Selection(2, 0, 3, 0);
    await run('scribbler.suggestDeletion');
    assert.equal(line(editor, 2), '- {--salt--}');
    assert.equal(line(editor, 3), '- pepper');

    editor.selection = new vscode.Selection(3, 0, 3, 2);
    await run('scribbler.suggestDeletion');
    assert.equal(
      lastMessage(),
      'The selection holds only list, quote or heading markers. Select the text to suggest deleting.',
    );
    assert.equal(line(editor, 3), '- pepper');
  });

  test('Suggest Replacement of a selection', async () => {
    const editor = await open('plain.md', 26, 31);
    await run('scribbler.suggestReplacement', 'chapter');
    assert.equal(
      line(editor, 2),
      'Nothing to review in this {~~scene~>chapter~~}.',
    );
    const [asked] = api.prompter.asked.slice(-1);
    assert.equal(asked, 'The text to put in place of the selected text');
  });

  test('deletion and replacement need a selection', async () => {
    await open('plain.md', 4);
    await run('scribbler.suggestDeletion');
    assert.equal(lastMessage(), 'Select the text to suggest deleting.');
    await run('scribbler.suggestReplacement');
    assert.equal(lastMessage(), 'Select the text to suggest replacing.');
  });

  test('a mark is refused in another mark, before asking', async () => {
    // "The night was {++very ++}dark and {--quite --}cold."
    const editor = await open('opening.md', 17);
    const asked = api.prompter.asked.length;
    await run('scribbler.addComment');
    assert.equal(api.prompter.asked.length, asked);
    assert.match(lastMessage(), /in or across a CriticMarkup mark/);
    editor.selection = new vscode.Selection(2, 4, 2, 20);
    await run('scribbler.suggestDeletion');
    assert.match(lastMessage(), /in or across a CriticMarkup mark/);
    assert.equal(editor.document.isDirty, false);
  });

  test('a mark is refused in the front matter or in code', async () => {
    const editor = await open('plain.md', 0);
    await editor.edit((edit) =>
      edit.insert(new vscode.Position(0, 0), '---\nstatus: draft\n---\n'),
    );
    editor.selection = new vscode.Selection(1, 2, 1, 2);
    await run('scribbler.suggestInsertion');
    assert.match(lastMessage(), /A mark cannot go there/);
    await editor.edit((edit) =>
      edit.insert(new vscode.Position(5, 0), '`code` '),
    );
    editor.selection = new vscode.Selection(5, 2, 5, 2);
    await run('scribbler.addComment');
    assert.match(lastMessage(), /A mark cannot go there/);
  });

  test('typed text that holds mark characters is refused', async () => {
    await open('plain.md', 7);
    // The prompter refuses an answer that fails the box's validation.
    api.prompter.queue('a ++} b');
    await assert.rejects(
      Promise.resolve(
        vscode.commands.executeCommand('scribbler.suggestInsertion'),
      ),
      /can't hold \+\+\}/,
    );
  });

  test('the commands work in the Scroll', async () => {
    const element = api.element(dir, 'calm');
    const uri = await vscode.commands.executeCommand<vscode.Uri>(
      'scribbler.openScroll',
      element,
      [element],
    );
    const editor = vscode.window.activeTextEditor;
    assert.equal(editor?.document.uri.toString(), uri.toString());
    // Line 3 of the Scroll: "The sea lay still.{>>Add a scene here<<}".
    editor.selection = new vscode.Selection(3, 8, 3, 11);
    await run('scribbler.suggestReplacement', 'was');
    editor.selection = new vscode.Selection(3, 0, 3, 3);
    await run('scribbler.suggestDeletion');
    editor.selection = new vscode.Selection(3, 0, 3, 0);
    await run('scribbler.suggestInsertion', 'And ');
    editor.selection = new vscode.Selection(1, 2, 1, 6);
    await run('scribbler.addComment', 'Better title?');
    assert.equal(line(editor, 1), '# {==Calm==}{>>Better title?<<}');
    assert.equal(
      line(editor, 3),
      '{++And ++}{--The--} sea {~~lay~>was~~} still.{>>Add a scene here<<}',
    );
    // The marker line cannot take one.
    editor.selection = new vscode.Selection(0, 3, 0, 3);
    await run('scribbler.addComment');
    assert.match(lastMessage(), /A mark cannot go there/);
  });
});
