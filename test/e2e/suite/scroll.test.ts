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
  read,
  relativeTo,
  removeFolder,
  type TestApi,
  upperDrive,
  waitFor,
} from '../helpers';

const BOM = '﻿';
const HARBOUR_DISK = `${BOM}# The Harbour\r\n\r\nBoats rocked in the harbour.\r\n`;

suite('The Scroll', () => {
  let api: TestApi;
  let dir: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const element = (id: string) => api.element(dir, id);
  const lastMessage = () => api.messages[api.messages.length - 1];
  /**
   * What the Scroll's file system saw and did, and what the view holds:
   * for a wait that times out (the Windows runner's watcher differs).
   */
  const scrollState = (editor: vscode.TextEditor) => ({
    activity: api.scroll.activity(editor.document.uri),
    dirty: editor.document.isDirty,
    text: editor.document.getText(),
    log: api.log().slice(-10),
  });

  /** Opens the elements in a Scroll, as the context menu would. */
  async function open(...ids: string[]): Promise<vscode.TextEditor> {
    const elements = ids.map(element);
    const uri = await vscode.commands.executeCommand<vscode.Uri | undefined>(
      'scribbler.openScroll',
      elements[0],
      elements,
    );
    assert.ok(uri, 'no Scroll opened');
    const editor = vscode.window.activeTextEditor;
    assert.equal(editor?.document.uri.toString(), uri.toString());
    return editor;
  }

  /** Every file of the project with its bytes and mtime. */
  function snapshot(): Record<string, { text: string; mtime: number }> {
    const files: Record<string, { text: string; mtime: number }> = {};
    const visit = (folder: string) => {
      for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        const full = path.join(folder, entry.name);
        if (entry.isDirectory()) {
          visit(full);
        } else {
          files[relativeTo(dir, full)] = {
            text: fs.readFileSync(full, 'latin1'),
            mtime: fs.statSync(full).mtimeMs,
          };
        }
      }
    };
    visit(dir);
    return files;
  }

  async function replace(
    editor: vscode.TextEditor,
    from: string,
    to: string,
  ): Promise<void> {
    const text = editor.document.getText();
    const offset = text.indexOf(from);
    assert.ok(offset >= 0, `${from} not in the view:\n${text}`);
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

  /** Writes the view's text through the file system, as Overwrite does. */
  const overwrite = async (editor: vscode.TextEditor): Promise<void> => {
    await vscode.workspace.fs.writeFile(
      editor.document.uri,
      new TextEncoder().encode(editor.document.getText()),
    );
  };

  async function revert(editor: vscode.TextEditor): Promise<void> {
    await vscode.commands.executeCommand(
      'scribbler.revertScroll',
      editor.document.uri,
    );
    await waitFor(() => !editor.document.isDirty);
  }

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('composite');
    // A byte order mark and CRLF line endings, which a save must keep.
    fs.writeFileSync(file('draft', 'the-harbour.md'), HARBOUR_DISK);
    await addFolder(dir);
    await vscode.commands.executeCommand('scribbler.outline.focus');
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  teardown(async () => {
    // A failed test may leave a view with unsaved changes: revert it, so
    // the next test reads the files again.
    for (const document of vscode.workspace.textDocuments) {
      if (document.isDirty) {
        await vscode.window.showTextDocument(document);
        await vscode.commands.executeCommand('workbench.action.files.revert');
      }
    }
    await closeAllEditors();
  });

  test('opens a chapter with its scenes as one text', async () => {
    const editor = await open('ch01');
    const { document } = editor;
    assert.equal(document.getText(), golden('composite-chapter.md'));
    assert.equal(document.languageId, 'markdown');
    assert.equal(document.uri.scheme, 'scribbler-scroll');
    assert.equal(path.posix.basename(document.uri.path), 'Chapter One.md');
    assert.equal(document.isDirty, false);
  });

  test('draws each marker with its title, metadata and a hover', async () => {
    const editor = await open('ch01');
    const { uri } = editor.document;
    const lines = editor.document.getText().split('\n');
    const lineOf = (id: string) => lines.indexOf(`<!-- scribble:${id} -->`);
    await waitFor(() => api.scroll.markers(uri).length === 4);
    const markers = api.scroll.markers(uri);
    assert.deepEqual(
      markers.map(({ line, id }) => [line, id]),
      ['ch01', 'harb', 'stor', 'cut1'].map((id) => [lineOf(id), id]),
    );
    assert.deepEqual(markers[0], {
      line: 0,
      id: 'ch01',
      text: 'Chapter One · Draft',
      color: 'editorCodeLens.foreground',
    });
    assert.deepEqual(markers[3], {
      line: lineOf('cut1'),
      id: 'cut1',
      text: 'Cut Scene · Draft · excluded from export',
      color: 'disabledForeground',
    });

    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      uri,
      new vscode.Position(lineOf('stor'), 3),
    );
    const hover = hovers
      .flatMap((candidate) => candidate.contents)
      .map((content) =>
        content instanceof vscode.MarkdownString ? content.value : '',
      )
      .join('\n');
    assert.match(hover, /\*\*The Storm\*\*/);
    assert.match(hover, /draft\/the-storm\.md/);
    assert.match(
      hover,
      /\[Open scribble\]\(command:scribbler\.openScribbleAt\?/,
    );

    assert.deepEqual(
      api.scroll.folding(uri).map((range) => range.start),
      ['ch01', 'harb', 'stor', 'cut1'].map(lineOf),
    );
    assert.equal(api.scroll.folding(uri)[0]?.end, lineOf('harb') - 1);

    // The hover's link.
    await vscode.commands.executeCommand(
      'scribbler.openScribbleAt',
      vscode.Uri.file(dir).toString(),
      'stor',
    );
    assert.equal(
      vscode.window.activeTextEditor?.document.uri.fsPath,
      vscode.Uri.file(file('draft', 'the-storm.md')).fsPath,
    );
  });

  test('opens a multi-selection in outline order, without the Trash', async () => {
    const editor = await open('char', 'ch02', 'stor');
    const ids = [
      ...editor.document.getText().matchAll(/<!-- scribble:(\w+) -->/g),
    ].map((match) => match[1]);
    assert.deepEqual(ids, ['stor', 'ch02', 'char']);
    assert.equal(
      path.posix.basename(editor.document.uri.path),
      '3 scribbles.md',
    );
    await vscode.commands.executeCommand(
      'scribbler.openScroll',
      element('trash'),
    );
    assert.match(lastMessage()?.text ?? '', /leaves out the Trash/);
  });

  test('from the palette: the active scribble, else the Draft section', async () => {
    const markers = () =>
      [
        ...(vscode.window.activeTextEditor?.document.getText() ?? '').matchAll(
          /<!-- scribble:(\w+) -->/g,
        ),
      ].map((match) => match[1]);
    await vscode.commands.executeCommand('workbench.action.closeSidebar');
    try {
      await vscode.window.showTextDocument(
        vscode.Uri.file(file('draft', 'chapter-two.md')),
      );
      let uri = await vscode.commands.executeCommand<vscode.Uri | undefined>(
        'scribbler.openScroll',
      );
      assert.ok(uri, 'no Scroll opened');
      assert.deepEqual(markers(), ['ch02']);

      await vscode.window.showTextDocument(
        vscode.Uri.file(file('scribbler.yaml')),
      );
      uri = await vscode.commands.executeCommand<vscode.Uri | undefined>(
        'scribbler.openScroll',
      );
      assert.ok(uri, 'no Scroll opened');
      assert.equal(path.posix.basename(uri.path), 'Draft.md');
      assert.deepEqual(markers(), ['ch01', 'harb', 'stor', 'cut1', 'ch02']);
    } finally {
      await closeAllEditors();
      await vscode.commands.executeCommand('scribbler.outline.focus');
    }
  });

  test('an unedited save writes nothing', async () => {
    const editor = await open('ch01');
    const before = snapshot();
    // Dirty, with the same text: VS Code saves it through the provider.
    const end = editor.document.positionAt(editor.document.getText().length);
    await editor.edit((edit) => edit.insert(end, 'x'));
    await editor.edit((edit) =>
      edit.delete(new vscode.Range(end, end.translate(0, 1))),
    );
    assert.ok(editor.document.isDirty);
    assert.ok(await editor.document.save());
    await api.idle();
    assert.deepEqual(snapshot(), before);
  });

  test('saves only the changed scribble, with its front matter, BOM and CRLF', async () => {
    const editor = await open('ch01');
    const before = snapshot();
    await replace(editor, 'Boats rocked', 'Boats rocked hard');
    await replace(editor, 'It began at sea.', 'It began at sea, at night.');
    assert.ok(await editor.document.save());
    await api.idle();
    assert.equal(
      read(file('draft', 'the-harbour.md')),
      HARBOUR_DISK.replace('Boats rocked', 'Boats rocked hard'),
    );
    assert.equal(
      read(file('draft', 'chapter-one.md')),
      '---\nstatus: draft\nsynopsis: The voyage begins.\n---\n\n# Chapter One\n\nIt began at sea, at night.\n',
    );
    const after = snapshot();
    for (const name of ['the-storm.md', 'cut-scene.md', 'chapter-two.md']) {
      const key = path.join('draft', name);
      assert.deepEqual(after[key], before[key], `${name} changed`);
    }
    assert.deepEqual(after['scribbler.yaml'], before['scribbler.yaml']);
    // Saved twice in a row: the second save starts from the first one.
    await replace(editor, 'hard', 'harder');
    assert.ok(await editor.document.save());
    assert.equal(
      read(file('draft', 'the-harbour.md')),
      HARBOUR_DISK.replace('Boats rocked', 'Boats rocked harder'),
    );
    assert.equal(editor.document.isDirty, false);
  });

  test('a removed marker refuses the save and changes nothing', async () => {
    const editor = await open('ch01');
    const before = snapshot();
    await replace(editor, '<!-- scribble:stor -->\n', '');
    await replace(editor, 'The mast held.', 'The mast broke.');
    assert.equal(await editor.document.save(), false);
    assert.match(
      lastMessage()?.text ?? '',
      /^Scribbler saved nothing\. Line \d+: The marker for 'The Storm' was removed\./,
    );
    assert.deepEqual(lastMessage()?.actions, ['Show Problem', 'Revert Scroll']);
    assert.deepEqual(snapshot(), before);
    await api.pressMessageButton('Revert Scroll');
    await waitFor(() => !editor.document.isDirty);
    assert.match(editor.document.getText(), /<!-- scribble:stor -->/);
  });

  /** The Scribbler diagnostics of a view, once they say `messages`. */
  async function diagnostics(
    uri: vscode.Uri,
    ...messages: string[]
  ): Promise<vscode.Diagnostic[]> {
    const ours = () =>
      vscode.languages
        .getDiagnostics(uri)
        .filter((diagnostic) => diagnostic.source === 'Scribbler');
    await waitFor(
      () =>
        JSON.stringify(ours().map((diagnostic) => diagnostic.message)) ===
        JSON.stringify(messages),
    );
    return ours();
  }

  async function quickFixes(
    uri: vscode.Uri,
    range: vscode.Range,
  ): Promise<vscode.CodeAction[]> {
    const all = await vscode.commands.executeCommand<vscode.CodeAction[]>(
      'vscode.executeCodeActionProvider',
      uri,
      range,
      vscode.CodeActionKind.QuickFix.value,
    );
    // Without the chat's own actions (Fix, Explain).
    return all.filter(
      (action) =>
        action.title === 'Restore marker' || action.title === 'Revert Scroll',
    );
  }

  test('a removed marker is flagged at once and Restore marker puts it back', async () => {
    const editor = await open('ch01');
    const { uri } = editor.document;
    const opened = editor.document.getText();
    const before = snapshot();
    await replace(editor, '<!-- scribble:stor -->\n', '');
    const [diagnostic] = await diagnostics(
      uri,
      "The marker for 'The Storm' was removed. Restore it to save this view.",
    );
    assert.ok(diagnostic);
    assert.equal(diagnostic.severity, vscode.DiagnosticSeverity.Error);
    assert.equal(
      editor.document.lineAt(diagnostic.range.start.line).text,
      '<!-- scribble:cut1 -->',
    );
    assert.equal(await editor.document.save(), false);
    assert.deepEqual(snapshot(), before);

    const fixes = await quickFixes(uri, diagnostic.range);
    assert.deepEqual(
      fixes.map((fix) => fix.title),
      ['Restore marker', 'Revert Scroll'],
    );
    const restore = fixes[0]?.edit;
    assert.ok(restore);
    assert.ok(await vscode.workspace.applyEdit(restore));
    assert.equal(editor.document.getText(), opened);
    await diagnostics(uri);
    assert.ok(await editor.document.save());
    assert.deepEqual(snapshot(), before);
  });

  test('a changed marker is restored in place', async () => {
    const editor = await open('ch01');
    const { uri } = editor.document;
    const opened = editor.document.getText();
    await replace(editor, '<!-- scribble:harb -->', '<!-- scribble:hab -->');
    const [diagnostic] = await diagnostics(
      uri,
      "The marker for 'The Harbour' was changed. Restore it to save this view.",
    );
    assert.ok(diagnostic);
    const [fix] = await quickFixes(uri, diagnostic.range);
    assert.equal(fix?.title, 'Restore marker');
    assert.ok(fix?.edit && (await vscode.workspace.applyEdit(fix.edit)));
    assert.equal(editor.document.getText(), opened);
    await diagnostics(uri);
    await revert(editor);
  });

  test('a marker-like line typed in the text is flagged, with Revert only', async () => {
    const editor = await open('ch01');
    const { uri } = editor.document;
    await replace(editor, 'Boats rocked', '<!-- scribble\nBoats rocked');
    const [diagnostic] = await diagnostics(
      uri,
      'This line looks like a Scroll marker but is not one. Remove it or restore the marker to save this view.',
    );
    assert.ok(diagnostic);
    assert.equal(
      editor.document.lineAt(diagnostic.range.start.line).text,
      '<!-- scribble',
    );
    const fixes = await quickFixes(uri, diagnostic.range);
    assert.deepEqual(
      fixes.map((fix) => fix.title),
      ['Revert Scroll'],
    );
    const command = fixes[0]?.command;
    assert.equal(command?.command, 'scribbler.revertScroll');
    assert.equal(
      (command?.arguments?.[0] as vscode.Uri | undefined)?.toString(),
      uri.toString(),
    );
    await vscode.commands.executeCommand(command.command, uri);
    await waitFor(() => !editor.document.isDirty);
    await diagnostics(uri);
  });

  test('without a known base, a save keeps the text and offers a way out', async () => {
    const editor = await open('ch01');
    const before = snapshot();
    await replace(editor, 'The mast held.', 'The mast held, just.');
    // As after a restart that restored unsaved text (hot exit).
    api.scroll.forgetBase(editor.document.uri);
    const unsaved = editor.document.getText();
    assert.equal(await editor.document.save(), false);
    assert.match(
      lastMessage()?.text ?? '',
      /^This Scroll has unsaved changes from before VS Code restarted/,
    );
    assert.deepEqual(lastMessage()?.actions, [
      'Copy to New Editor',
      'Compare',
      'Revert Scroll',
    ]);
    assert.deepEqual(snapshot(), before);
    await api.pressMessageButton('Copy to New Editor');
    const copy = vscode.window.activeTextEditor?.document;
    assert.equal(copy?.isUntitled, true);
    assert.equal(copy?.languageId, 'markdown');
    assert.equal(copy?.getText(), unsaved);
    await vscode.commands.executeCommand(
      'workbench.action.revertAndCloseActiveEditor',
    );
    await revert(editor);
    // Read again: saving works as before.
    const again = await vscode.window.showTextDocument(editor.document);
    await replace(again, 'The mast held.', 'The mast held fast.');
    assert.ok(await again.document.save());
    assert.match(read(file('draft', 'the-storm.md')), /The mast held fast\./);
  });

  test('a clean view reloads when a file changes on disk', async () => {
    const editor = await open('ch01');
    fs.writeFileSync(
      file('draft', 'the-storm.md'),
      '# The Storm\n\nHail hit the deck.\n\nThe mast held.\n',
    );
    await waitFor(() =>
      editor.document.getText().includes('Hail hit the deck.'),
    );
    assert.equal(editor.document.isDirty, false);
  });

  test('a change outside the view reads nothing', async () => {
    const editor = await open('ch01');
    const activity = () => api.scroll.activity(editor.document.uri);
    const storm = file('draft', 'the-storm.md');
    const kept = read(storm);
    // VS Code reads a view it opens more than once; what counts here is
    // whether Scribbler tells it the view changed.
    await waitFor(() => !activity().pending, {
      explain: () => scrollState(editor),
    });
    const before = activity();
    // Export output, and the files of scribbles the view doesn't hold, as
    // the file watcher reports them: handled at once, nothing queued.
    for (const parts of [
      ['exports', 'manuscript.md'],
      ['draft', 'chapter-two.md'],
      ['notes', 'characters.md'],
    ]) {
      api.scroll.diskChanged(vscode.Uri.file(file(...parts)));
    }
    const after = activity();
    assert.equal(after.pending, false);
    assert.deepEqual(after.refreshed, before.refreshed);
    assert.equal(after.changes, before.changes);
    try {
      // A scribble of the view still refreshes it, through the real
      // watcher: VS Code is told, and reads it again.
      fs.writeFileSync(storm, '# The Storm\n\nRain on the deck.\n');
      await waitFor(() => activity().changes > after.changes, {
        explain: () => scrollState(editor),
      });
      await waitFor(
        () => editor.document.getText().includes('Rain on the deck.'),
        { explain: () => scrollState(editor) },
      );
      assert.ok(activity().reads > after.reads);
    } finally {
      fs.writeFileSync(storm, kept);
      await waitFor(
        () => !editor.document.getText().includes('Rain on the deck.'),
        { explain: () => scrollState(editor) },
      );
    }
  });

  test('refuses a scribble changed in the view and on disk', async () => {
    const editor = await open('ch01');
    await replace(editor, 'The mast held.', 'The mast creaked.');
    const onDisk = '# The Storm\n\nSnow hit the deck.\n\nThe mast held.\n';
    fs.writeFileSync(file('draft', 'the-storm.md'), onDisk);
    await api.idle();
    // VS Code sees the view changed on disk and refuses on its own.
    assert.equal(await editor.document.save(), false);
    // Overwrite: Scribbler refuses the conflict.
    await assert.rejects(overwrite(editor));
    assert.match(
      lastMessage()?.text ?? '',
      /^'The Storm' changed on disk since the Scroll showed it, and you changed it here too, so Scribbler saved nothing\./,
    );
    assert.deepEqual(lastMessage()?.actions, [
      'Compare',
      "Open 'The Storm'",
      'Revert Scroll',
    ]);
    assert.equal(read(file('draft', 'the-storm.md')), onDisk);
    await revert(editor);
    assert.match(editor.document.getText(), /Snow hit the deck/);
  });

  test('never writes over a file that changed on disk when its scribble did not change', async () => {
    const editor = await open('ch01');
    await replace(editor, 'Nobody reads this.', 'Nobody reads this, ever.');
    const onDisk = '# The Storm\n\nSleet hit the deck.\n\nThe mast held.\n';
    fs.writeFileSync(file('draft', 'the-storm.md'), onDisk);
    await api.idle();
    await overwrite(editor);
    await api.idle();
    assert.equal(read(file('draft', 'the-storm.md')), onDisk);
    assert.match(
      read(file('draft', 'cut-scene.md')),
      /Nobody reads this, ever/,
    );
    await revert(editor);
    assert.match(editor.document.getText(), /Sleet hit the deck/);
  });

  test('refuses while a changed scribble has unsaved changes elsewhere', async () => {
    const storm = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'the-storm.md')),
      { preview: false },
    );
    await storm.edit((edit) =>
      edit.insert(new vscode.Position(2, 0), 'Unsaved. '),
    );
    const editor = await open('ch01');
    assert.match(
      lastMessage()?.text ?? '',
      /shows the saved text of 'The Storm'\. It has unsaved changes/,
    );
    const before = snapshot();
    await replace(editor, 'The mast held.', 'The mast cracked.');
    assert.equal(await editor.document.save(), false);
    assert.equal(
      lastMessage()?.text,
      "Save or revert 'The Storm' first: it has unsaved changes in another editor. Scribbler saved nothing.",
    );
    assert.deepEqual(snapshot(), before);
    await revert(editor);
    await vscode.window.showTextDocument(storm.document);
    await vscode.commands.executeCommand('workbench.action.files.revert');
  });

  test('refuses when a scribble of the view went to the Trash', async () => {
    const editor = await open('ch01');
    await replace(editor, 'Boats rocked', 'Boats bobbed');
    const harbour = read(file('draft', 'the-harbour.md'));
    await vscode.commands.executeCommand(
      'scribbler.moveToTrash',
      element('cut1'),
    );
    await api.idle();
    await assert.rejects(overwrite(editor));
    assert.match(
      lastMessage()?.text ?? '',
      /^'Cut Scene' was moved to the Trash since the Scroll showed it, so Scribbler saved nothing\./,
    );
    assert.equal(read(file('draft', 'the-harbour.md')), harbour);
    await vscode.commands.executeCommand(
      'scribbler.restoreFromTrash',
      element('cut1'),
    );
    await api.idle();
    await revert(editor);
    assert.match(editor.document.getText(), /<!-- scribble:cut1 -->/);
  });

  test('a new title renames the file, unless autoRenameFiles is off', async () => {
    const editor = await open('ch01');
    await replace(editor, '# The Storm', '# The Gale');
    assert.ok(await editor.document.save());
    await api.idle();
    await waitFor(() => fs.existsSync(file('draft', 'the-gale.md')));
    assert.ok(!fs.existsSync(file('draft', 'the-storm.md')));
    assert.match(read(file('scribbler.yaml')), /file: the-gale\.md/);
    assert.match(read(file('draft', 'the-gale.md')), /^# The Gale\n/);

    const config = vscode.workspace.getConfiguration('scribbler');
    await config.update(
      'autoRenameFiles',
      false,
      vscode.ConfigurationTarget.Global,
    );
    try {
      await replace(editor, '# The Gale', '# The Squall');
      assert.ok(await editor.document.save());
      await api.idle();
      assert.match(read(file('draft', 'the-gale.md')), /^# The Squall\n/);
      assert.ok(!fs.existsSync(file('draft', 'the-squall.md')));
    } finally {
      await config.update(
        'autoRenameFiles',
        undefined,
        vscode.ConfigurationTarget.Global,
      );
    }
    // Back to the fixture's name, through the view again.
    await replace(editor, '# The Squall', '# The Storm');
    assert.ok(await editor.document.save());
    await api.idle();
    // The name fits neither old title, so it stays: rename by hand.
    assert.ok(fs.existsSync(file('draft', 'the-gale.md')));
  });

  test('a save makes the Undo of an earlier split refuse', async () => {
    const chapter = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'chapter-two.md')),
      { preview: false },
    );
    const offset = chapter.document.getText().indexOf('Then the gulls');
    const position = chapter.document.positionAt(offset);
    chapter.selection = new vscode.Selection(position, position);
    api.prompter.queue('Gulls');
    await vscode.commands.executeCommand('scribbler.splitAtCursor');
    assert.equal(api.prompter.pending(), 0);
    await api.idle();
    assert.ok(fs.existsSync(file('draft', 'gulls.md')));

    const editor = await open('ch02');
    await replace(editor, 'Calm again.', 'Calm again, for now.');
    assert.ok(
      await editor.document.save(),
      JSON.stringify(scrollState(editor), null, 1),
    );
    await api.idle();
    const before = snapshot();
    await vscode.commands.executeCommand(
      'scribbler.undoSplitOrMerge',
      vscode.Uri.file(dir).toString(),
    );
    assert.match(
      lastMessage()?.text ?? '',
      /^Cannot undo the split of 'Chapter Two': draft\/chapter-two\.md changed since\./,
    );
    assert.deepEqual(snapshot(), before);
  });

  /** Puts the cursor on the first line of the view holding `text`. */
  function cursorAt(
    editor: vscode.TextEditor,
    text: string,
    character = 0,
  ): void {
    const line = editor.document
      .getText()
      .split('\n')
      .findIndex((candidate) => candidate.includes(text));
    assert.ok(line >= 0, `${text} not in the view`);
    const position = new vscode.Position(line, character);
    editor.selection = new vscode.Selection(position, position);
  }

  /** The 0-based line of a file of the draft that holds `text`. */
  const fileLine = (name: string, text: string) =>
    read(file('draft', name))
      .split(/\r?\n/)
      .findIndex((line) => line.includes(text));

  /** The active editor's file and cursor. */
  function landed(): [string | undefined, number, number] {
    const active = vscode.window.activeTextEditor;
    return [
      active && path.basename(active.document.uri.fsPath),
      active?.selection.active.line ?? -1,
      active?.selection.active.character ?? -1,
    ];
  }

  test('Open Scribble at Cursor lands at the same place in the file', async () => {
    const editor = await open('ch01');
    const { document } = editor;
    const at = async (text: string, character: number) => {
      const view = await vscode.window.showTextDocument(document);
      cursorAt(view, text, character);
      await vscode.commands.executeCommand('scribbler.openScribbleAtCursor');
      return landed();
    };
    // Below front matter.
    assert.deepEqual(await at('It began at sea', 3), [
      'chapter-one.md',
      fileLine('chapter-one.md', 'It began at sea'),
      3,
    ]);
    // A byte order mark and CRLF.
    assert.deepEqual(await at('Boats rocked', 6), [
      'the-harbour.md',
      fileLine('the-harbour.md', 'Boats rocked'),
      6,
    ]);
    // On a marker: where the scribble's text starts, below its front
    // matter (a blank line here).
    assert.deepEqual(await at('<!-- scribble:cut1 -->', 5), [
      'cut-scene.md',
      fileLine('cut-scene.md', '# Cut Scene') - 1,
      0,
    ]);
  });

  test('a split in the Scroll opens the scribble, and the view shows the result', async () => {
    const editor = await open('ch01');
    const { document } = editor;
    const markers = () =>
      [...document.getText().matchAll(/^<!-- scribble:\S+ -->$/gm)].length;
    assert.equal(markers(), 4);
    cursorAt(editor, 'The mast held');
    await vscode.commands.executeCommand('scribbler.splitAtCursor');
    assert.equal(
      lastMessage()?.text,
      'Split in the scribble itself; the Scroll shows it again after the split.',
    );
    const [name, line, character] = landed();
    assert.equal(name, 'the-gale.md');
    assert.equal(line, fileLine('the-gale.md', 'The mast held'));
    assert.equal(character, 0);
    assert.equal(document.isDirty, false);
    assert.equal(markers(), 4, 'split in the Scroll');

    // Split in the scribble: the view reloads with the new scribble.
    api.prompter.queue('The Mast');
    await vscode.commands.executeCommand('scribbler.splitAtCursor');
    await api.idle();
    await waitFor(() => markers() === 5, {
      explain: () => scrollState(editor),
    });
    assert.match(document.getText(), /# The Mast\n\nThe mast held/);
    assert.equal(document.isDirty, false);
  });

  test('the status bar counts the whole view as you type', async () => {
    const editor = await open('ch01');
    const bar = () => api.statusBar();
    const count = () => Number(/(\d+) words/.exec(bar().text)?.[1] ?? NaN);
    const explain = () => ({ bar: bar(), ...scrollState(editor) });
    await waitFor(() => bar().visible && !Number.isNaN(count()), { explain });
    assert.match(bar().tooltip, /\*\*Chapter One \(Scroll\)\*\*: /);
    const before = count();
    assert.ok(before > 10, `${before} words`);
    await replace(
      editor,
      'Nobody reads this',
      'Nobody reads this, ever, at all',
    );
    await waitFor(() => count() === before + 3, { explain });
    await revert(editor);
    await waitFor(() => count() === before, { explain });
  });

  test('the outline follows the scribble under the cursor, not edits', async () => {
    const editor = await open('ch01');
    const selected = (id: string) =>
      api.selection().length === 1 &&
      api.selection()[0]?.endsWith(`|${id}`) === true;
    await waitFor(() => selected('ch01'));
    cursorAt(editor, 'Boats rocked');
    await waitFor(() => selected('harb'));
    cursorAt(editor, 'Nobody reads this');
    await waitFor(() => selected('cut1'));

    // An edit that leaves the cursor in another scribble moves nothing.
    await replace(editor, '<!-- scribble:cut1 -->\n', '');
    await new Promise((resolve) => setTimeout(resolve, 600));
    assert.ok(selected('cut1'), api.selection().join(', '));
    await revert(editor);

    // Off: the outline stays.
    const config = vscode.workspace.getConfiguration('scribbler.outline');
    await config.update(
      'followActiveEditor',
      false,
      vscode.ConfigurationTarget.Global,
    );
    try {
      const view = await vscode.window.showTextDocument(editor.document);
      cursorAt(view, 'It began at sea');
      await new Promise((resolve) => setTimeout(resolve, 600));
      assert.ok(selected('cut1'), api.selection().join(', '));
    } finally {
      await config.update(
        'followActiveEditor',
        undefined,
        vscode.ConfigurationTarget.Global,
      );
    }
  });

  test('an undo across a save is saved, never lost', async () => {
    const editor = await open('ch01');
    const scene = () => read(file('draft', 'cut-scene.md'));
    await replace(editor, 'Nobody reads this', 'Nobody reads this, truly');
    assert.ok(await editor.document.save());
    await api.idle();
    assert.match(scene(), /Nobody reads this, truly/);
    // Undo back to the text from before the save, then save that.
    await vscode.window.showTextDocument(editor.document);
    await vscode.commands.executeCommand('undo');
    await waitFor(() => !editor.document.getText().includes(', truly'));
    assert.ok(editor.document.isDirty);
    assert.ok(await editor.document.save());
    await api.idle();
    assert.doesNotMatch(scene(), /truly/);
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.doesNotMatch(editor.document.getText(), /truly/);
  });

  test('a line break typed at the end of a scribble is saved and stays', async () => {
    // A file without a final line break.
    const name = file('draft', 'chapter-one.md');
    fs.writeFileSync(name, read(name).replace(/\n+$/, ''));
    const editor = await open('ch01');
    await waitFor(
      () => !/\n\n<!-- scribble:harb/.test(editor.document.getText()),
    );
    const marker = editor.document.getText().indexOf('\n<!-- scribble:harb');
    assert.ok(marker > 0);
    // Enter at the end of the scribble's last line.
    const end = editor.document.positionAt(marker);
    assert.ok(await editor.edit((edit) => edit.insert(end, '\n')));
    const typed = editor.document.getText();
    assert.ok(await editor.document.save());
    await api.idle();
    assert.match(read(name), /[^\n]\n$/);
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal(editor.document.getText(), typed);
    assert.equal(editor.document.isDirty, false);
  });

  test('a title auto-saved after a delay renames the file on the next save', async () => {
    const files = vscode.workspace.getConfiguration('files');
    const editor = await open('ch01');
    await files.update(
      'autoSave',
      'afterDelay',
      vscode.ConfigurationTarget.Global,
    );
    await files.update('autoSaveDelay', 200, vscode.ConfigurationTarget.Global);
    try {
      await replace(editor, '# The Harbour', '# The Port');
      await waitFor(() => !editor.document.isDirty);
      await api.idle();
      // Half typed, as far as Scribbler knows: no rename yet.
      assert.match(read(file('draft', 'the-harbour.md')), /# The Port/);
      assert.ok(!fs.existsSync(file('draft', 'the-port.md')));
    } finally {
      await files.update(
        'autoSave',
        undefined,
        vscode.ConfigurationTarget.Global,
      );
      await files.update(
        'autoSaveDelay',
        undefined,
        vscode.ConfigurationTarget.Global,
      );
    }
    // A save the writer asks for renames it, though it changes another
    // scribble.
    const view = await vscode.window.showTextDocument(editor.document);
    await replace(view, 'Nobody reads this', 'Nobody reads this, still');
    assert.ok(await view.document.save());
    await api.idle();
    await waitFor(() => fs.existsSync(file('draft', 'the-port.md')));
    assert.ok(!fs.existsSync(file('draft', 'the-harbour.md')));
    assert.match(read(file('scribbler.yaml')), /file: the-port\.md/);
  });

  test('a save that moves a marker says which text moved where', async () => {
    const editor = await open('ch01');
    const lines = editor.document.getText().split('\n');
    const marker = lines.indexOf('<!-- scribble:cut1 -->');
    const moved = lines[marker - 2] ?? '';
    assert.ok(moved.trim() !== '', 'a text line two above the marker');
    // Alt+Up twice on the marker line.
    const position = new vscode.Position(marker, 0);
    editor.selection = new vscode.Selection(position, position);
    await vscode.commands.executeCommand('editor.action.moveLinesUpAction');
    await vscode.commands.executeCommand('editor.action.moveLinesUpAction');
    assert.equal(
      editor.document.lineAt(marker - 2).text,
      '<!-- scribble:cut1 -->',
    );
    assert.ok(await editor.document.save());
    await api.idle();
    assert.match(
      lastMessage()?.text ?? '',
      /^Moved text from '.+' to 'Cut [Ss]cene'\.$/,
    );
    assert.ok(read(file('draft', 'cut-scene.md')).includes(moved));
    // Undo puts it back.
    await vscode.commands.executeCommand('undo');
    await vscode.commands.executeCommand('undo');
    assert.ok(await editor.document.save());
    await api.idle();
    assert.ok(!read(file('draft', 'cut-scene.md')).includes(moved));
  });

  test('a view no tab or document holds is forgotten', async () => {
    const editor = await open('ch02');
    const { uri } = editor.document;
    // The same view under another name, read without an editor.
    const unseen = uri.with({ path: uri.path.replace(/\.md$/, ' (2).md') });
    await vscode.workspace.fs.readFile(unseen);
    assert.ok(api.scroll.knows(uri));
    assert.ok(api.scroll.knows(unseen));
    api.scroll.forgetClosed();
    // In a tab: kept, and saves as before.
    assert.ok(api.scroll.knows(uri));
    assert.equal(api.scroll.knows(unseen), false);
    await replace(editor, '# Chapter Two', '# Chapter Two\n\nStill known.');
    assert.ok(await editor.document.save());
    assert.match(read(file('draft', 'chapter-two.md')), /Still known\./);
  });
});

// A workspace folder can be spelled with an upper-case drive letter
// (`C:\Novel` in a .code-workspace file) while VS Code reports changes on
// disk with `c:`. The Scroll still follows them.
suite('The Scroll of a folder spelled with an upper-case drive letter', () => {
  let api: TestApi;
  let dir: string;

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('composite');
    await addFolder(upperDrive(dir));
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('follows a change on disk', async () => {
    const element = api.element(dir, 'ch01');
    const uri = await vscode.commands.executeCommand<vscode.Uri | undefined>(
      'scribbler.openScroll',
      element,
      [element],
    );
    assert.ok(uri, 'no Scroll opened');
    const editor = vscode.window.activeTextEditor;
    assert.equal(editor?.document.uri.toString(), uri.toString());
    fs.writeFileSync(
      path.join(dir, 'draft', 'the-storm.md'),
      '# The Storm\n\nFog on the deck.\n',
    );
    await waitFor(
      () => editor.document.getText().includes('Fog on the deck.'),
      {
        explain: () => ({
          folders: vscode.workspace.workspaceFolders?.map((f) => f.uri.path),
          activity: api.scroll.activity(editor.document.uri),
          text: editor.document.getText(),
        }),
      },
    );
  });
});
