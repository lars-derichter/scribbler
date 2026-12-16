import * as assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  copyFixture,
  findPandoc,
  getApi,
  read,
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

  test('the Inspector lists the scribbles linking here and opens them', async () => {
    await vscode.commands.executeCommand('scribbler.inspector.focus');
    await waitFor(() => api.inspector.resolved());
    await api.select(dir, 'open');
    await waitFor(() => api.inspector.state().ids?.join() === 'open');
    assert.deepEqual(api.inspector.state().linkedFrom, [
      { id: 'stor', title: 'The Storm', place: 'Draft › Opening' },
      { id: 'char', title: 'Characters', place: 'Notes' },
    ]);
    const projectKey = vscode.Uri.file(dir).toString();
    await api.inspector.post({ type: 'openScribble', projectKey, id: 'char' });
    await waitFor(() =>
      Boolean(
        vscode.window.activeTextEditor?.document.uri.path.endsWith(
          '/notes/characters.md',
        ),
      ),
    );
    // Only scribbles of the project open.
    await api.inspector.post({ type: 'openScribble', projectKey, id: 'nope' });
    assert.equal(
      api.inspector.dropped().at(-1),
      'openScribble: no scribble "nope"',
    );
    await closeAllEditors();

    // Several scribbles selected: no list.
    api.selectMany([
      [dir, 'open'],
      [dir, 'calm'],
    ]);
    await waitFor(() => api.inspector.state().ids?.length === 2);
    assert.equal(api.inspector.state().linkedFrom, undefined);
  });

  test('an export links to headings, and they work through pandoc', async function () {
    await api.select(dir, 'open');
    api.prompter.queue('preset:Book');
    await vscode.commands.executeCommand('scribbler.export');
    assert.equal(api.prompter.pending(), 0, 'unused answers');
    const output = file('exports', 'book.md');
    const markdown = read(output);
    assert.match(markdown, /^# Opening \{#opening\}$/m);
    assert.match(markdown, /^## The Storm \{#the-storm\}$/m);
    assert.match(
      markdown,
      /before \[The Storm\]\(#the-storm\) and long before\n\[the calm\]\(#calm\)\./,
    );
    assert.match(markdown, /After \[the storm\]\(#the-storm\) it was quiet/);
    // Unknown, ambiguous and trashed targets are plain text; code stays.
    assert.match(markdown, /Not Nowhere, not Twin, not\nCut\./);
    assert.match(markdown, /`\[\[Opening\]\]` is code/);

    const pandoc = findPandoc();
    if (!pandoc) {
      console.log('      pandoc is not installed: skipping the HTML check');
      this.skip();
    }
    const html = execFileSync(pandoc, [output, '-t', 'html'], {
      encoding: 'utf8',
    });
    const ids = new Set(
      [...html.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]),
    );
    const anchors = [...html.matchAll(/ href="#([^"]+)"/g)].map(
      (match) => match[1],
    );
    assert.deepEqual(anchors, ['the-storm', 'calm', 'opening', 'the-storm']);
    for (const anchor of anchors) {
      assert.ok(ids.has(anchor), `no heading with id ${anchor}:\n${html}`);
    }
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
    // Picked inside a title, the title is replaced up to `]]` or `|`.
    await editor.edit((edit) =>
      edit.insert(new vscode.Position(4, 21), ' [[The Storm]] [[Calm|shown]]'),
    );
    const inside = await complete(editor, new vscode.Position(4, 28));
    const within = inside.find((item) => label(item) === 'The Storm');
    assert.equal(within?.insertText, 'The Storm');
    assert.deepEqual(
      within?.range,
      new vscode.Range(4, 24, 4, 33),
      'from after [[ to before ]]',
    );
    const shown = await complete(editor, new vscode.Position(4, 39));
    assert.deepEqual(
      shown.find((item) => label(item) === 'Calm')?.range,
      new vscode.Range(4, 38, 4, 42),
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
      // No titles after [[, and no warnings once the text has been checked.
      const { document } = editor;
      await editor.edit((edit) =>
        edit.insert(new vscode.Position(6, 0), 'See [[Nowhere]] and [['),
      );
      assert.deepEqual(await complete(editor, new vscode.Position(6, 22)), []);
      await waitFor(() => {
        const check = api.links.checked(document.uri);
        return check?.shown === true && check.version === document.version;
      });
      assert.deepEqual(warnings(document.uri), []);
      await vscode.commands.executeCommand('workbench.action.files.revert');
    } finally {
      await config.update(
        'wikilinks.enabled',
        undefined,
        vscode.ConfigurationTarget.Global,
      );
      await closeAllEditors();
    }
  });

  const warnings = (uri: vscode.Uri) =>
    vscode.languages
      .getDiagnostics(uri)
      .filter((diagnostic) => diagnostic.source === 'Scribbler')
      .map((diagnostic) => [
        diagnostic.range.start.line,
        diagnostic.range.start.character,
        diagnostic.code as string,
        diagnostic.severity,
      ]);

  async function quickFixes(
    uri: vscode.Uri,
    line: number,
    character: number,
  ): Promise<vscode.CodeAction[]> {
    const position = new vscode.Position(line, character);
    const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>(
      'vscode.executeCodeActionProvider',
      uri,
      new vscode.Range(position, position),
    );
    return actions.filter((action) =>
      action.command?.command.startsWith('scribbler.'),
    );
  }

  async function run(action: vscode.CodeAction | undefined): Promise<void> {
    assert.ok(action?.command, 'no such quick fix');
    await vscode.commands.executeCommand(
      action.command.command,
      ...((action.command.arguments ?? []) as unknown[]),
    );
    await api.idle();
  }

  test('unknown, ambiguous and trashed targets get warnings', async () => {
    const editor = await open('draft', 'calm.md');
    const { uri } = editor.document;
    const warning = vscode.DiagnosticSeverity.Warning;
    await waitFor(() => warnings(uri).length === 3);
    assert.deepEqual(warnings(uri), [
      [2, 48, 'unknown-link-target', warning],
      [2, 65, 'ambiguous-link-target', warning],
      [3, 0, 'trashed-link-target', warning],
    ]);
    const messages = vscode.languages
      .getDiagnostics(uri)
      .map((diagnostic) => diagnostic.message);
    assert.deepEqual(messages, [
      "No scribble is called 'Nowhere'.",
      "2 scribbles are called 'Twin' (Draft, Notes), so the link cannot tell which one it means. Rename one of them.",
      "'Cut' is in the Trash. Restore it, or link to another scribble.",
    ]);
    // Not in a scribble in the Trash, though it links to Nowhere.
    const { document } = await open('trash', 'cut.md');
    await waitFor(() => {
      const check = api.links.checked(document.uri);
      return check?.shown === true && check.version === document.version;
    });
    assert.deepEqual(warnings(document.uri), []);
  });

  test('only a document in an editor tab gets warnings', async () => {
    await closeAllEditors();
    // Opened without a tab, as a link update opens the files it changes.
    const document = await vscode.workspace.openTextDocument(
      file('draft', 'calm.md'),
    );
    await waitFor(() => {
      const check = api.links.checked(document.uri);
      return check?.shown === false && check.version === document.version;
    });
    assert.deepEqual(warnings(document.uri), []);
    await vscode.window.showTextDocument(document, { preview: false });
    await waitFor(() => warnings(document.uri).length === 3);
    // The last tab closes, the document stays open: the warnings go.
    await closeAllEditors();
    await waitFor(() => warnings(document.uri).length === 0);
    assert.equal(document.isClosed, false);
  });

  test('warnings follow titles changed elsewhere', async () => {
    const { uri } = (await open('draft', 'calm.md')).document;
    await waitFor(() => warnings(uri).length === 3);
    fs.writeFileSync(file('notes', 'twin.md'), '# Twin Two\n\nThe other.\n');
    await waitFor(() => warnings(uri).length === 2);
    assert.ok(
      warnings(uri).every(([, , code]) => code !== 'ambiguous-link-target'),
    );
    fs.writeFileSync(file('notes', 'twin.md'), '# Twin\n\nThe other one.\n');
    await waitFor(() => warnings(uri).length === 3);
  });

  test('an ambiguous link offers to rename each candidate', async () => {
    const { uri } = (await open('draft', 'calm.md')).document;
    await waitFor(() => warnings(uri).length === 3);
    const fixes = await quickFixes(uri, 2, 67);
    assert.deepEqual(
      fixes.map((fix) => fix.title),
      ["Rename 'Twin' in Draft…", "Rename 'Twin' in Notes…"],
    );
    api.prompter.queue('Twin of the Notes');
    await run(fixes[1]);
    assert.equal(api.prompter.pending(), 0);
    await waitFor(() => fs.existsSync(file('notes', 'twin-of-the-notes.md')));
    await waitFor(() => warnings(uri).length === 2);
  });

  test('Create Scribble makes a sibling of the scribble with the link', async () => {
    const { uri } = (await open('draft', 'calm.md')).document;
    await waitFor(() =>
      warnings(uri).some(([, , code]) => code === 'unknown-link-target'),
    );
    const fixes = await quickFixes(uri, 2, 50);
    assert.deepEqual(
      fixes.map((fix) => fix.title),
      ["Create Scribble 'Nowhere'"],
    );
    await run(fixes[0]);
    await waitFor(() => fs.existsSync(file('draft', 'nowhere.md')));
    const draft = api
      .projects()
      .find((project) => project.folder === vscode.Uri.file(dir).fsPath)
      ?.sections.find((section) => section.id === 'draft');
    assert.deepEqual(
      draft?.children.map((node) => node.file),
      ['opening.md', 'calm.md', 'nowhere.md', 'twin.md'],
    );
    assert.match(
      fs.readFileSync(file('draft', 'nowhere.md'), 'utf8'),
      /^# Nowhere\n/,
    );
    await waitFor(() =>
      warnings(uri).every(([, , code]) => code !== 'unknown-link-target'),
    );
  });

  test('a Scroll gets warnings too', async () => {
    const element = api.element(dir, 'draft');
    const scroll = await vscode.commands.executeCommand<vscode.Uri>(
      'scribbler.openScroll',
      element,
      [element],
    );
    await waitFor(() =>
      warnings(scroll).some(([, , code]) => code === 'trashed-link-target'),
    );
    await closeAllEditors();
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

  test('ids reach pandoc past attribute blocks and its own ids', async function () {
    const pandoc = findPandoc();
    if (!pandoc) {
      console.log('      pandoc is not installed: skipping the HTML check');
      this.skip();
    }
    fs.writeFileSync(
      file('draft', 'calm.md'),
      '# Calm {.unnumbered}\n\nQuiet.\n',
    );
    // Pandoc gives the subheading the id the-storm.
    fs.writeFileSync(
      file('draft', 'opening.md'),
      '# Opening\n\nSee [[Calm {.unnumbered}|the calm]] and [[The Storm]].\n\n## The Storm!\n\nWind.\n',
    );
    await waitFor(() => api.links.backlinks(dir, 'calm').join() === 'open', {
      explain: () => api.links.targets(dir, 'open'),
    });
    api.prompter.queue('preset:Book');
    await vscode.commands.executeCommand('scribbler.export');
    assert.equal(api.prompter.pending(), 0, 'unused answers');
    const output = file('exports', 'book.md');
    const markdown = read(output);
    assert.match(markdown, /^# Calm \{\.unnumbered #calm\}$/m);
    assert.match(markdown, /^## The Storm \{#the-storm-2\}$/m);
    const html = execFileSync(pandoc, [output, '-t', 'html'], {
      encoding: 'utf8',
    });
    assert.match(html, /<h1 class="unnumbered" id="calm">Calm<\/h1>/);
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]);
    assert.equal(new Set(ids).size, ids.length, `an id twice:\n${html}`);
    const anchors = [...html.matchAll(/ href="#([^"]+)"/g)].map(
      (match) => match[1],
    );
    assert.deepEqual(anchors, ['calm', 'the-storm-2', 'opening']);
    for (const anchor of anchors) {
      assert.ok(ids.includes(anchor), `no heading with id ${anchor}:\n${html}`);
    }
  });
});
