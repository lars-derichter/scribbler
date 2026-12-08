import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  copyFixture,
  getApi,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

suite('Wikilinks', () => {
  let api: TestApi;
  let dir: string;
  const file = (...parts: string[]) => path.join(dir, ...parts);

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('links');
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('the model knows what each scribble links to and from', () => {
    assert.deepEqual(api.links.targets(dir, 'open'), ['calm', 'the storm']);
    assert.deepEqual(api.links.targets(dir, 'calm'), [
      'cut',
      'nowhere',
      'the storm',
      'twin',
    ]);
    assert.deepEqual(api.links.backlinks(dir, 'open'), ['stor', 'char']);
    assert.deepEqual(api.links.backlinks(dir, 'stor'), ['open', 'calm']);
    // A trashed target still has its backlinks; ambiguous ones have none.
    assert.deepEqual(api.links.backlinks(dir, 'cut'), ['calm']);
    assert.deepEqual(api.links.backlinks(dir, 'twd'), []);
  });

  test('unsaved text changes the links as a words-only change', async () => {
    const document = await vscode.workspace.openTextDocument(
      file('draft', 'twin.md'),
    );
    await vscode.window.showTextDocument(document);
    await api.idle();
    const before = api.changes();
    const edit = new vscode.WorkspaceEdit();
    edit.insert(document.uri, new vscode.Position(2, 0), 'See [[Calm]].\n');
    assert.ok(await vscode.workspace.applyEdit(edit));
    await waitFor(() => api.links.targets(dir, 'twd').includes('calm'));
    await api.idle();
    assert.deepEqual(api.links.backlinks(dir, 'calm'), ['open', 'twd']);
    assert.equal(api.changes().all, before.all);
    await vscode.commands.executeCommand('workbench.action.files.revert');
    await waitFor(() => api.links.targets(dir, 'twd').length === 0);
  });

  /** Opens a project file in an editor. */
  async function open(...parts: string[]): Promise<vscode.TextEditor> {
    const document = await vscode.workspace.openTextDocument(file(...parts));
    return vscode.window.showTextDocument(document, { preview: false });
  }

  async function complete(
    editor: vscode.TextEditor,
    position: vscode.Position,
  ): Promise<vscode.CompletionItem[]> {
    const list = await vscode.commands.executeCommand<vscode.CompletionList>(
      'vscode.executeCompletionItemProvider',
      editor.document.uri,
      position,
      '[',
    );
    // Only Scribbler's titles: VS Code adds words of the document.
    return list.items.filter(
      (item) => item.kind === vscode.CompletionItemKind.Reference,
    );
  }

  const label = (item: vscode.CompletionItem) =>
    typeof item.label === 'string' ? item.label : item.label.label;

  test('completion after [[ offers the titles outside the Trash', async () => {
    const editor = await open('draft', 'twin.md');
    await editor.edit((edit) =>
      edit.insert(new vscode.Position(3, 0), '\nGo to [[th]] and [[St'),
    );
    const items = await complete(editor, new vscode.Position(4, 10));
    assert.deepEqual(items.map(label).sort(), [
      'Calm',
      'Characters',
      'Opening',
      'The Storm',
      'Twin',
      'Twin',
    ]);
    const storm = items.find((item) => label(item) === 'The Storm');
    assert.equal(storm?.detail, 'Draft › Opening');
    // Brackets the editor closed stay; open ones get closed.
    assert.equal(storm?.insertText, 'The Storm');
    assert.deepEqual(
      (storm?.range as vscode.Range).start,
      new vscode.Position(4, 8),
    );
    const open2 = await complete(editor, new vscode.Position(4, 21));
    assert.equal(
      open2.find((item) => label(item) === 'The Storm')?.insertText,
      'The Storm]]',
    );
    // Not after a single bracket, an embed or in code.
    await editor.edit((edit) =>
      edit.insert(new vscode.Position(5, 0), '\n[x ![[\n\n```\n[[\n```\n'),
    );
    assert.deepEqual(await complete(editor, new vscode.Position(5, 2)), []);
    assert.deepEqual(await complete(editor, new vscode.Position(5, 6)), []);
    assert.deepEqual(await complete(editor, new vscode.Position(8, 2)), []);
    await vscode.commands.executeCommand('workbench.action.files.revert');
  });

  test('a link opens its target and a hover describes it', async () => {
    const editor = await open('draft', 'calm.md');
    const links = await vscode.commands.executeCommand<vscode.DocumentLink[]>(
      'vscode.executeLinkProvider',
      editor.document.uri,
    );
    // The Storm and the trashed Cut; not Nowhere, Twin or the code span.
    assert.deepEqual(
      links.map((link) => [
        link.range.start.line,
        link.range.start.character,
        path.basename(link.target?.fsPath ?? ''),
      ]),
      [
        [2, 6, 'the-storm.md'],
        [3, 0, 'cut.md'],
      ],
    );

    const hover = async (line: number, character: number) => {
      const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
        'vscode.executeHoverProvider',
        editor.document.uri,
        new vscode.Position(line, character),
      );
      return hovers
        .flatMap((item) => item.contents)
        .map((content) =>
          content instanceof vscode.MarkdownString ? content.value : '',
        )
        .join('\n');
    };
    const storm = await hover(2, 10);
    assert.match(storm, /\*\*The Storm\*\* \(Draft › Opening\)/);
    assert.match(storm, /Status: To do · \d+ words/);
    assert.match(await hover(3, 1), /\*\*Cut\*\* \(in the Trash\)/);
    assert.match(
      await hover(2, 68),
      /2 scribbles are called 'Twin': Draft, Notes\. Rename one of them/,
    );
    assert.match(
      await hover(2, 52),
      /No scribble in this project is called 'Nowhere'\./,
    );
  });

  test('links work in the Scroll too', async () => {
    const element = api.element(dir, 'draft');
    const uri = await vscode.commands.executeCommand<vscode.Uri>(
      'scribbler.openScroll',
      element,
      [element],
    );
    const links = await vscode.commands.executeCommand<vscode.DocumentLink[]>(
      'vscode.executeLinkProvider',
      uri,
    );
    assert.deepEqual(
      links
        .filter((link) => link.target?.scheme === 'file')
        .map((link) => path.basename(link.target?.fsPath ?? ''))
        .sort(),
      ['calm.md', 'cut.md', 'opening.md', 'the-storm.md', 'the-storm.md'],
    );
    await closeAllEditors();
  });

  test('the setting turns the editor features off', async () => {
    const config = vscode.workspace.getConfiguration('scribbler');
    await config.update(
      'wikilinks.enabled',
      false,
      vscode.ConfigurationTarget.Global,
    );
    try {
      const editor = await open('draft', 'calm.md');
      const links = await vscode.commands.executeCommand<vscode.DocumentLink[]>(
        'vscode.executeLinkProvider',
        editor.document.uri,
      );
      assert.deepEqual(links, []);
      const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
        'vscode.executeHoverProvider',
        editor.document.uri,
        new vscode.Position(2, 10),
      );
      assert.deepEqual(hovers, []);
    } finally {
      await config.update(
        'wikilinks.enabled',
        undefined,
        vscode.ConfigurationTarget.Global,
      );
      await closeAllEditors();
    }
  });

  test('a title changed on disk changes where links lead', async () => {
    fs.writeFileSync(file('draft', 'calm.md'), '# Calm Sea\n\nQuiet.\n');
    await waitFor(() => api.links.backlinks(dir, 'calm').length === 0);
    fs.writeFileSync(
      file('notes', 'characters.md'),
      '# Characters\n\nSee [[calm  sea]].\n',
    );
    await waitFor(() => api.links.backlinks(dir, 'calm').join() === 'char', {
      explain: () => api.links.targets(dir, 'char'),
    });
  });
});
