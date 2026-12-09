import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  copyFixture,
  getApi,
  type OutlineNode,
  read,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

suite('Review view', () => {
  let api: TestApi;
  let dir: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const projectKey = () => vscode.Uri.file(dir).toString();
  const groupKey = (id: string) => `review|${projectKey()}|${id}`;
  const lastMessage = () => api.messages.at(-1);

  /** This project's groups, whether or not other projects are open. */
  function groups(): OutlineNode[] {
    const tree = api.review.tree();
    const project = tree.find(
      (node) => node.kind === 'project' && node.id === `review|${projectKey()}`,
    );
    return project ? project.children : tree;
  }

  function group(id: string): OutlineNode | undefined {
    return groups().find((node) => node.id === groupKey(id));
  }

  /** What a group shows: label, description, context value, then items. */
  function shown(id: string): unknown {
    const node = group(id);
    return (
      node && [
        node.label,
        node.description,
        node.contextValue,
        node.children.map((item) => [
          item.label,
          item.description,
          item.icon,
          item.contextValue,
        ]),
      ]
    );
  }

  function element(key: string): unknown {
    const found = api.review.element(key);
    assert.ok(found, `no Review element ${key}`);
    return found;
  }

  const item = (id: string, index: number) =>
    element(`${groupKey(id)}|${index}`);

  suiteSetup(async () => {
    api = await getApi();
  });

  // Every test gets a project of its own: they change its files.
  setup(async () => {
    dir = copyFixture('review');
    await addFolder(dir);
    await waitFor(() => group('open') !== undefined);
  });

  teardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('lists open marks per scribble in outline order, not the Trash', () => {
    assert.deepEqual(
      groups().map((node) => node.id),
      ['open', 'stor', 'calm', 'char'].map(groupKey),
    );
    assert.deepEqual(shown('open'), [
      'Opening',
      '2 changes',
      'reviewScribble changes',
      [
        ['very', 'Insertion', 'diff-added', 'reviewChange'],
        ['quite', 'Deletion', 'diff-removed', 'reviewChange'],
      ],
    ]);
    assert.deepEqual(shown('stor'), [
      'The Storm',
      '1 change · 1 comment',
      'reviewScribble changes comments',
      [
        ['wind → gale', 'Replacement', 'diff-modified', 'reviewChange'],
        [
          'Which light?',
          "Comment by Ed on 'the light'",
          'symbol-color',
          'reviewComment',
        ],
      ],
    ]);
    assert.deepEqual(shown('calm'), [
      'Calm',
      '2 changes · 1 comment',
      'reviewScribble changes comments',
      [
        ['Add a scene here', 'Comment', 'comment', 'reviewComment'],
        ['to cut', 'Deletion', 'diff-removed', 'reviewChange'],
        ['one to add', 'Insertion', 'diff-added', 'reviewChange'],
      ],
    ]);
    const light = group('stor')?.children[1];
    assert.equal(light?.command, 'scribbler.openMark');
    assert.equal(
      light?.ariaLabel,
      "Which light?, Comment by Ed on 'the light', line 5",
    );
    assert.match(light?.tooltip ?? '', /Ed: Which light\?/);
  });

  test('redraws only when what it shows changed', async () => {
    const editor = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'calm.md')),
    );
    const before = { refreshes: api.review.refreshes(), ...api.changes() };
    await editor.edit((edit) =>
      edit.insert(new vscode.Position(2, 0), 'Waves. '),
    );
    // The comment on this line moves along, but no line or text changes.
    await waitFor(() => api.changes().words > before.words);
    await api.idle();
    assert.equal(api.review.refreshes(), before.refreshes);

    await editor.edit((edit) =>
      edit.insert(new vscode.Position(2, 0), '{++Wind.++} '),
    );
    await waitFor(() => group('calm')?.children.length === 4);
    assert.equal(api.review.refreshes(), before.refreshes + 1);
    await vscode.commands.executeCommand('workbench.action.files.revert');
  });

  test('a click opens the scribble with the mark selected', async () => {
    await vscode.commands.executeCommand('scribbler.openMark', item('stor', 1));
    const editor = vscode.window.activeTextEditor;
    assert.equal(
      path.basename(editor?.document.uri.fsPath ?? ''),
      'the-storm.md',
    );
    assert.equal(
      editor?.document.getText(editor.selection),
      '{==the light==}{>>@Ed: Which light?<<}',
    );

    // An unsaved mark before the others: the view follows it, and so does
    // a click.
    const opening = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'opening.md')),
    );
    await opening.edit((edit) =>
      edit.insert(new vscode.Position(2, 0), '{++Then. ++}'),
    );
    await waitFor(() => group('open')?.children.length === 3);
    assert.equal(group('open')?.children[0]?.label, 'Then.');
    await vscode.commands.executeCommand('scribbler.openMark', item('open', 2));
    const active = vscode.window.activeTextEditor;
    assert.equal(active?.document.getText(active.selection), '{--quite --}');
  });

  test('Accept, Reject and Resolve on an item', async () => {
    await vscode.commands.executeCommand(
      'scribbler.acceptChange',
      item('open', 0),
    );
    // Saved, as it was before: Accept All on it is not refused later.
    assert.equal(
      read(file('draft', 'opening.md')),
      '# Opening\n\nThe night was very dark and {--quite --}cold.\n',
    );
    await waitFor(() => group('open')?.children.length === 1);
    await vscode.commands.executeCommand(
      'scribbler.rejectChange',
      item('open', 0),
    );
    assert.equal(
      read(file('draft', 'opening.md')),
      '# Opening\n\nThe night was very dark and quite cold.\n',
    );
    await waitFor(() => group('open') === undefined);
    assert.equal(vscode.window.activeTextEditor?.document.isDirty, false);

    // A comment is resolved, not accepted.
    await vscode.commands.executeCommand(
      'scribbler.acceptChange',
      item('stor', 1),
    );
    assert.equal(lastMessage()?.text, 'The mark is a comment: resolve it.');
    await vscode.commands.executeCommand(
      'scribbler.resolveComment',
      item('stor', 1),
    );
    assert.match(
      read(file('draft', 'the-storm.md')),
      /She saw the light at last\./,
    );

    // Unsaved changes stay unsaved: the writer saves them.
    const calm = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'calm.md')),
    );
    await calm.edit((edit) => edit.insert(new vscode.Position(0, 6), ' sea'));
    await vscode.commands.executeCommand(
      'scribbler.resolveComment',
      item('calm', 0),
    );
    assert.equal(calm.document.isDirty, true);
    assert.equal(calm.document.lineAt(2).text, 'The sea lay still.');
    assert.match(read(file('draft', 'calm.md')), /Add a scene here/);
  });

  test('an item shown by a Scroll with unsaved changes is refused', async () => {
    const calm = api.element(dir, 'calm');
    await vscode.commands.executeCommand('scribbler.openScroll', calm, [calm]);
    const scroll = vscode.window.activeTextEditor;
    assert.ok(scroll);
    const at = scroll.document.getText().indexOf('here and');
    await scroll.edit((edit) =>
      edit.insert(scroll.document.positionAt(at), 'over '),
    );
    const before = read(file('draft', 'calm.md'));
    await vscode.commands.executeCommand(
      'scribbler.rejectChange',
      item('calm', 1),
    );
    assert.equal(
      lastMessage()?.text,
      "A Scroll with unsaved changes shows 'Calm'. Save or revert the Scroll, then try again; Scribbler changed nothing.",
    );
    assert.equal(read(file('draft', 'calm.md')), before);
    assert.ok(
      !vscode.workspace.textDocuments.some(
        (document) => document.isDirty && document.uri.scheme === 'file',
      ),
    );
    await vscode.window.showTextDocument(scroll.document);
    await vscode.commands.executeCommand('workbench.action.files.revert');
  });

  test('a mark that is gone changes nothing', async () => {
    const stale = item('open', 1);
    const editor = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'opening.md')),
    );
    await editor.edit((edit) =>
      edit.replace(new vscode.Range(2, 0, 2, 100), 'All new.'),
    );
    await waitFor(() => group('open') === undefined);
    await vscode.commands.executeCommand('scribbler.rejectChange', stale);
    assert.equal(
      lastMessage()?.text,
      'That mark is no longer there, so Scribbler changed nothing.',
    );
    assert.equal(editor.document.lineAt(2).text, 'All new.');
  });

  test('a mark found again by its place in the list must hold the same text', async () => {
    const editor = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'opening.md')),
    );
    // Run before the view catches up with the edit: the item still stands
    // for `{--quite --}`, now somewhere else, and its place in the list
    // holds a deletion of other text.
    await editor.edit((edit) =>
      edit.replace(
        new vscode.Range(2, 0, 2, 100),
        'It was {++very ++}dark and {--bitter --}cold.',
      ),
    );
    await vscode.commands.executeCommand(
      'scribbler.acceptChange',
      item('open', 1),
    );
    assert.equal(
      lastMessage()?.text,
      "That mark is no longer in 'Opening', so Scribbler changed nothing.",
    );
    assert.equal(
      editor.document.lineAt(2).text,
      'It was {++very ++}dark and {--bitter --}cold.',
    );

    // The same text somewhere else is the same mark.
    await editor.edit((edit) =>
      edit.replace(
        new vscode.Range(2, 0, 2, 100),
        'Then {++very ++}dark and {--quite --}cold.',
      ),
    );
    await api.idle();
    await editor.edit((edit) =>
      edit.replace(
        new vscode.Range(2, 0, 2, 100),
        'So {++very ++}dark and {--quite --}cold.',
      ),
    );
    await vscode.commands.executeCommand(
      'scribbler.acceptChange',
      item('open', 1),
    );
    assert.equal(
      editor.document.lineAt(2).text,
      'So {++very ++}dark and cold.',
    );
  });

  test('Accept All, Reject All and Resolve All on a group', async () => {
    await vscode.commands.executeCommand(
      'scribbler.rejectAllChanges',
      element(groupKey('calm')),
    );
    assert.equal(lastMessage()?.text, "Rejected 2 changes in 'Calm'.");
    assert.equal(
      read(file('draft', 'calm.md')),
      '# Calm\n\nThe sea lay still.{>>Add a scene here<<}\n\nA line to cut here and there.\n',
    );
    await waitFor(
      () => group('calm')?.contextValue === 'reviewScribble comments',
    );
    await vscode.commands.executeCommand(
      'scribbler.resolveAllComments',
      element(groupKey('calm')),
    );
    await waitFor(() => group('calm') === undefined);
    assert.equal(
      read(file('draft', 'calm.md')),
      '# Calm\n\nThe sea lay still.\n\nA line to cut here and there.\n',
    );
    await api.pressMessageButton('Undo');
    await waitFor(() => group('calm') !== undefined);
    assert.match(read(file('draft', 'calm.md')), /Add a scene here/);

    await vscode.commands.executeCommand(
      'scribbler.acceptAllChanges',
      element(groupKey('stor')),
    );
    assert.equal(
      read(file('draft', 'the-storm.md')),
      '# The Storm\n\nThe gale rose over the bay.\n\nShe saw {==the light==}{>>@Ed: Which light?<<} at last.\n',
    );
  });
});
