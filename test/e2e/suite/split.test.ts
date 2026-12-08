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
  relativeTo,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

suite('Split', () => {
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
  const file = (...parts: string[]) => path.join(dir, ...parts);
  const run = (command: string, ...args: unknown[]) =>
    vscode.commands.executeCommand(`scribbler.${command}`, ...args);
  const lastMessage = () => api.messages[api.messages.length - 1];

  /** Opens a file with the cursor in front of the first `marker`. */
  async function openAt(
    relative: string,
    marker: string,
  ): Promise<vscode.TextEditor> {
    const editor = await vscode.window.showTextDocument(
      vscode.Uri.file(file(...relative.split('/'))),
      { preview: false },
    );
    const offset = editor.document.getText().indexOf(marker);
    assert.ok(offset >= 0, `${marker} not in ${relative}`);
    const position = editor.document.positionAt(offset);
    editor.selection = new vscode.Selection(position, position);
    return editor;
  }

  /** Every file of the project with its text, to check nothing changed. */
  function snapshot(): Record<string, string> {
    const files: Record<string, string> = {};
    const visit = (folder: string) => {
      for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        const full = path.join(folder, entry.name);
        if (entry.isDirectory()) {
          visit(full);
        } else {
          files[relativeTo(dir, full)] = fs.readFileSync(full, 'utf8');
        }
      }
    };
    visit(dir);
    return files;
  }

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('split');
    await addFolder(dir);
    await vscode.commands.executeCommand('scribbler.outline.focus');
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('Split at Cursor refuses a cursor in the front matter, the title or at the end', async () => {
    const before = snapshot();
    await openAt('draft/the-storm.md', 'label: anna');
    await run('splitAtCursor');
    assert.match(lastMessage()?.text ?? '', /cursor is in the front matter/);

    await openAt('draft/the-storm.md', 'Storm\n');
    await run('splitAtCursor');
    assert.match(lastMessage()?.text ?? '', /cursor is in the title/);

    const editor = await openAt('draft/calm.md', '# Calm');
    const end = editor.document.positionAt(editor.document.getText().length);
    editor.selection = new vscode.Selection(end, end);
    await run('splitAtCursor');
    assert.match(lastMessage()?.text ?? '', /no text after the cursor/);
    assert.equal(lastMessage()?.level, 'warning');
    assert.deepEqual(snapshot(), before);
  });

  test('Split at Cursor makes a sibling from a heading, with copied metadata', async () => {
    await openAt('draft/the-storm.md', '## Morning');
    await run('splitAtCursor');

    assert.equal(
      read(file('draft', 'the-storm.md')),
      '---\nstatus: draft\nlabel: anna\nsynopsis: The storm hits.\ntarget: 1000\n---\n\n# The Storm\n\nWind. Rain. More wind.\n\nThe boat rocked all night.\n',
    );
    assert.equal(
      read(file('draft', 'morning.md')),
      '---\nstatus: draft\nlabel: anna\n---\n\n# Morning\n\nThe sea was flat again.\n',
    );
    assert.equal(
      shape(section('draft')),
      'the-storm.md(aftermath.md) morning.md calm.md long.md',
    );
    assert.equal(lastMessage()?.text, "Split 'The Storm' into 2 scribbles");
    assert.equal(api.prompter.pending(), 0);

    await waitFor(
      () =>
        vscode.window.activeTextEditor?.document.uri.fsPath ===
        file('draft', 'morning.md'),
    );
    assert.equal(vscode.window.activeTextEditor?.selection.active.line, 7);
    const id = section('draft')[1]?.id ?? '';
    await waitFor(() => api.selection().some((key) => key.endsWith(`|${id}`)));
  });

  test('Split at Cursor asks for a title when no heading follows', async () => {
    await openAt('draft/calm.md', 'Then the gulls');
    api.prompter.queue('Gulls');
    await run('splitAtCursor');

    assert.equal(
      read(file('draft', 'calm.md')),
      '# Calm\n\nThe sea was flat. Nobody spoke.\n',
    );
    assert.equal(
      read(file('draft', 'gulls.md')),
      '# Gulls\n\nThen the gulls came back.\n',
    );
    assert.equal(
      shape(section('draft')),
      'the-storm.md(aftermath.md) morning.md calm.md gulls.md long.md',
    );
    assert.equal(api.prompter.pending(), 0);
    await waitFor(
      () =>
        vscode.window.activeTextEditor?.document.uri.fsPath ===
        file('draft', 'gulls.md'),
    );
    assert.equal(vscode.window.activeTextEditor?.selection.active.line, 2);
  });

  test('Split at Cursor changes nothing when the title prompt is cancelled', async () => {
    const before = snapshot();
    await openAt('draft/calm.md', 'Nobody');
    api.prompter.queue(undefined);
    await run('splitAtCursor');
    assert.deepEqual(snapshot(), before);
  });

  test('Split at Cursor saves unsaved changes first', async () => {
    const editor = await openAt('draft/calm.md', 'Nobody');
    await editor.edit((edit) =>
      edit.insert(
        editor.document.positionAt(editor.document.getText().length),
        '\nUnsaved words here.\n',
      ),
    );
    assert.ok(editor.document.isDirty);
    const offset = editor.document.getText().indexOf('Unsaved');
    const position = editor.document.positionAt(offset);
    editor.selection = new vscode.Selection(position, position);
    api.prompter.queue('Unsaved');
    await run('splitAtCursor');

    assert.equal(editor.document.isDirty, false);
    assert.equal(
      read(file('draft', 'calm.md')),
      '# Calm\n\nThe sea was flat. Nobody spoke.\n',
    );
    assert.equal(
      read(file('draft', 'unsaved.md')),
      '# Unsaved\n\nUnsaved words here.\n',
    );
  });

  /** Opens a file and selects the first `marker`. */
  async function select(relative: string, marker: string): Promise<void> {
    const editor = await openAt(relative, marker);
    const start = editor.selection.start;
    editor.selection = new vscode.Selection(
      start,
      start.translate(0, marker.length),
    );
  }

  test('Split with Selection as Title takes a heading line as the title', async () => {
    await select('notes/ideas.md', 'Maybe');
    await run('splitWithSelectionAsTitle');

    assert.equal(
      read(file('notes', 'ideas.md')),
      '---\nstatus: todo\n---\n\n# Ideas\n\nA lighthouse.\n',
    );
    assert.equal(
      read(file('notes', 'maybe.md')),
      '---\nstatus: todo\n---\n\n# Maybe\n\nA dog.\n',
    );
    assert.equal(
      shape(section('notes')),
      'ideas.md(more-ideas.md) maybe.md characters.md',
    );
    assert.equal(api.prompter.pending(), 0);
    await waitFor(
      () =>
        vscode.window.activeTextEditor?.document.uri.fsPath ===
        file('notes', 'maybe.md'),
    );
  });

  test('Split with Selection as Title keeps a plain line as the first line', async () => {
    await select('draft/aftermath.md', 'masts');
    await run('splitWithSelectionAsTitle');

    assert.equal(read(file('draft', 'aftermath.md')), '# Aftermath\n');
    assert.equal(read(file('draft', 'masts.md')), '# masts\n\nBroken masts.\n');
    assert.equal(
      shape(section('draft')).split(' ')[0],
      'the-storm.md(aftermath.md',
    );
    assert.match(shape(section('draft')), /aftermath\.md masts\.md\)/);
    await waitFor(
      () =>
        vscode.window.activeTextEditor?.document.uri.fsPath ===
        file('draft', 'masts.md'),
    );
    assert.equal(vscode.window.activeTextEditor?.selection.active.line, 2);
  });

  test('Split with Selection as Title refuses a selection over several lines or on the title', async () => {
    const before = snapshot();
    const editor = await openAt('draft/calm.md', 'The sea');
    editor.selection = new vscode.Selection(
      editor.selection.start,
      editor.document.positionAt(editor.document.getText().indexOf('gulls')),
    );
    await run('splitWithSelectionAsTitle');
    assert.match(lastMessage()?.text ?? '', /on one line/);

    await select('draft/calm.md', 'Calm');
    await run('splitWithSelectionAsTitle');
    assert.match(lastMessage()?.text ?? '', /selection is in the title/);
    assert.deepEqual(snapshot(), before);
  });

  test('Split by Headings makes children, one per heading', async () => {
    api.prompter.queue('2', 'children');
    await run('splitByHeadings', api.element(dir, 'long'));

    const [levels, places] = api.prompter.picks.slice(-2);
    assert.deepEqual(
      levels?.choices.map((choice) => choice.label),
      ['Level 2 · 3 headings', 'Level 3 · 1 heading'],
    );
    assert.deepEqual(
      places?.choices.map((choice) => choice.label),
      ['As children of Long Chapter', 'As siblings after Long Chapter'],
    );
    assert.equal(
      read(file('draft', 'long.md')),
      '# Long Chapter\n\nIntro text.\n',
    );
    assert.equal(
      read(file('draft', 'first-part.md')),
      '# First Part\n\nOne.\n\n```\n## fenced, not a heading\n```\n\n## Detail\n\nDeep.\n',
    );
    assert.equal(
      read(file('draft', 'second-part.md')),
      '# Second Part\n\nTwo.\n',
    );
    assert.equal(
      read(file('draft', 'third-part.md')),
      '# Third Part\n\nThree.\n',
    );
    assert.match(
      shape(section('draft')),
      / long\.md\(first-part\.md second-part\.md third-part\.md\)$/,
    );
    assert.equal(lastMessage()?.text, "Split 'Long Chapter' into 4 scribbles");
    assert.equal(api.prompter.pending(), 0);
  });

  test('Split by Headings makes siblings, from the editor', async () => {
    const uri = vscode.Uri.file(file('draft', 'first-part.md'));
    api.prompter.queue('2', 'siblings');
    await run('splitByHeadings', uri);

    assert.equal(
      read(file('draft', 'first-part.md')),
      '# First Part\n\nOne.\n\n```\n## fenced, not a heading\n```\n',
    );
    assert.equal(read(file('draft', 'detail.md')), '# Detail\n\nDeep.\n');
    assert.match(
      shape(section('draft')),
      / long\.md\(first-part\.md detail\.md second-part\.md third-part\.md\)$/,
    );
  });

  test('Split by Headings refuses a scribble without headings', async () => {
    const before = snapshot();
    await run('splitByHeadings', api.element(dir, 'calm'));
    assert.equal(
      lastMessage()?.text,
      "'Calm' has no headings below its title to split at.",
    );
    assert.deepEqual(snapshot(), before);
  });

  test('a failed split that cannot be rolled back keeps the new file', async () => {
    const before = snapshot();
    await openAt('draft/calm.md', 'Nobody');
    api.prompter.queue('Nobody');
    // The manifest cannot be written, and calm.md only once: the split
    // writes it, its rollback cannot.
    let calmWrites = 0;
    api.failWrites(
      (written) =>
        written.endsWith('scribbler.yaml') ||
        (written.endsWith('calm.md') && ++calmWrites > 1),
    );
    try {
      await run('splitAtCursor');
    } finally {
      api.failWrites(undefined);
    }

    assert.equal(
      read(file('draft', 'calm.md')),
      '# Calm\n\nThe sea was flat.\n',
    );
    assert.equal(
      read(file('draft', 'nobody.md')),
      '# Nobody\n\nNobody spoke.\n',
    );
    assert.equal(read(file('scribbler.yaml')), before['scribbler.yaml']);
    assert.equal(
      lastMessage()?.text,
      'Scribbler could not finish this change (Could not write scribbler.yaml) and could not undo all of it: draft/calm.md keeps its new text; the new file draft/nobody.md stays, so no text is lost: it holds the rest of the text. Check these files before you go on; the outline was not changed.',
    );
    assert.equal(lastMessage()?.level, 'error');
  });

  test('splits a file with mixed line endings, keeping its bytes', async () => {
    await closeAllEditors();
    // VS Code shows this with CRLF throughout and does not mark it changed.
    const calm = file('draft', 'calm.md');
    fs.writeFileSync(calm, '# Calm\r\n\r\nFirst.\nSecond.\r\nThird.\nEnd.\r');
    await api.idle();
    const document = await vscode.workspace.openTextDocument(calm);
    await waitFor(() => document.getText().includes('Second.'));
    const editor = await openAt('draft/calm.md', 'Second');
    assert.equal(editor.document.isDirty, false);
    api.prompter.queue('Second');
    await run('splitAtCursor');
    assert.equal(read(calm), '# Calm\r\n\r\nFirst.\r\n');
    assert.equal(
      read(file('draft', 'second.md')),
      '# Second\r\n\r\nSecond.\r\nThird.\nEnd.\r\n',
    );

    const second = await openAt('draft/second.md', 'Third');
    second.selection = new vscode.Selection(
      second.selection.active,
      second.selection.active.translate(0, 'Third'.length),
    );
    await run('splitWithSelectionAsTitle');
    assert.equal(
      read(file('draft', 'second.md')),
      '# Second\r\n\r\nSecond.\r\n',
    );
    assert.equal(
      read(file('draft', 'third.md')),
      '# Third\r\n\r\nThird.\nEnd.\r\n',
    );
  });

  test('Split with Selection as Title takes a whole-line selection', async () => {
    await closeAllEditors();
    const second = file('draft', 'second.md');
    fs.writeFileSync(second, '# Second\n\nIntro.\n\n## Part Two\n\nMore.\n');
    await api.idle();
    const document = await vscode.workspace.openTextDocument(second);
    await waitFor(() => document.getText().includes('Part Two'));
    const editor = await openAt('draft/second.md', '## Part Two');
    // Cmd+L selects the line up to the start of the next one.
    await vscode.commands.executeCommand('expandLineSelection');
    assert.equal(editor.selection.end.character, 0);
    assert.equal(editor.selection.end.line, editor.selection.start.line + 1);
    await run('splitWithSelectionAsTitle');
    assert.equal(read(second), '# Second\n\nIntro.\n');
    assert.equal(read(file('draft', 'part-two.md')), '# Part Two\n\nMore.\n');
  });

  test('Split at Cursor names the scribble by the title it just saved', async () => {
    const editor = await openAt('draft/part-two.md', 'Part Two');
    await editor.edit((edit) =>
      edit.replace(
        new vscode.Range(
          editor.selection.active,
          editor.selection.active.translate(0, 'Part'.length),
        ),
        'Act',
      ),
    );
    assert.ok(editor.document.isDirty);
    const more = editor.document.positionAt(
      editor.document.getText().indexOf('More'),
    );
    editor.selection = new vscode.Selection(more, more);
    api.prompter.queue('More');
    await run('splitAtCursor');
    // Saving renamed the file to match its new title.
    assert.equal(read(file('draft', 'act-two.md')), '# Act Two\n');
    assert.equal(read(file('draft', 'more.md')), '# More\n\nMore.\n');
    assert.ok(
      api.messages.some(
        (message) => message.text === "Split 'Act Two' into 2 scribbles",
      ),
      api.messages.map((message) => message.text).join('\n'),
    );
  });

  test('Split by Headings says when the file changed on disk meanwhile', async () => {
    const more = file('draft', 'more.md');
    fs.writeFileSync(more, '# More\n\n## A\n\na\n\n## B\n\nb\n');
    await api.idle();
    const id = section('draft').find((node) => node.file === 'more.md')?.id;
    assert.ok(id);
    const before = snapshot();
    api.prompter.queue(() => {
      fs.writeFileSync(more, '# More\n\n## A\n\nchanged\n\n## B\n\nb\n');
      before['draft/more.md'] = read(more);
      return '2';
    }, 'children');
    await run('splitByHeadings', api.element(dir, id));
    assert.equal(
      lastMessage()?.text,
      'more.md changed on disk in the meantime. Try again; Scribbler changed nothing.',
    );
    assert.deepEqual(snapshot(), before);
  });

  // Last: switches the project to frontmatter title mode.
  test('Split at Cursor in frontmatter mode moves an opening heading into the title', async () => {
    await closeAllEditors();
    const manifest = file('scribbler.yaml');
    fs.writeFileSync(
      manifest,
      read(manifest).replace('titleMode: heading', 'titleMode: frontmatter'),
    );
    const second = file('draft', 'second.md');
    fs.writeFileSync(
      second,
      '---\ntitle: Second FM\n---\n\nIntro.\n\n## Part Three\n\nMore.\n\n## Coda\n\nEnd.\n',
    );
    await api.idle();
    await waitFor(() =>
      section('draft').some((node) => node.title === 'Second FM'),
    );
    const document = await vscode.workspace.openTextDocument(second);
    await waitFor(() => document.getText().includes('Coda'));

    await openAt('draft/second.md', '## Coda');
    // Another title than the heading's: the heading stays as text.
    api.prompter.queue('Finale');
    await run('splitAtCursor');
    assert.equal(
      read(file('draft', 'finale.md')),
      '---\ntitle: Finale\n---\n\n## Coda\n\nEnd.\n',
    );

    await openAt('draft/second.md', '## Part Three');
    api.prompter.queue('Part Three');
    await run('splitAtCursor');
    assert.equal(
      read(file('draft', 'part-three.md')),
      '---\ntitle: Part Three\n---\n\nMore.\n',
    );
    assert.equal(read(second), '---\ntitle: Second FM\n---\n\nIntro.\n');
  });
});
