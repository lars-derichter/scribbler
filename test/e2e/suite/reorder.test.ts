import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  copyFixture,
  getApi,
  type PlainNode,
  type PlainProject,
  projectAt,
  read,
  removeFolder,
  type TestApi,
} from '../helpers';

suite('Reordering', () => {
  let api: TestApi;
  let dir: string;

  const project = (): PlainProject => {
    const found = projectAt(api, dir);
    assert.ok(found, 'project not loaded');
    return found;
  };
  const shape = (nodes: PlainNode[]): string =>
    nodes
      .map((node) =>
        node.children.length > 0
          ? `${node.id}(${shape(node.children)})`
          : node.id,
      )
      .join(' ');
  /** `draft: open(stor) calm | notes: char | trash:` */
  const outline = () =>
    project()
      .sections.map((section) =>
        `${section.id}: ${shape(section.children)}`.trimEnd(),
      )
      .join(' | ');
  const element = (id: string) => api.element(dir, id);
  const file = (...parts: string[]) => path.join(dir, ...parts);
  const run = (command: string, ...args: unknown[]) =>
    vscode.commands.executeCommand(`scribbles.${command}`, ...args);

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('basic');
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    await removeFolder(dir);
  });

  test('Move Up and Move Down', async () => {
    await run('moveDown', element('open'));
    assert.equal(outline(), 'draft: calm open(stor) | notes: char | trash:');
    await run('moveDown', element('open'));
    assert.equal(outline(), 'draft: calm open(stor) | notes: char | trash:');
    await run('moveUp', element('open'));
    assert.equal(outline(), 'draft: open(stor) calm | notes: char | trash:');
  });

  test('Indent and Outdent', async () => {
    await run('indent', element('calm'));
    assert.equal(outline(), 'draft: open(stor calm) | notes: char | trash:');
    await run('indent', element('stor'));
    assert.equal(outline(), 'draft: open(stor calm) | notes: char | trash:');
    await run('outdent', element('calm'));
    assert.equal(outline(), 'draft: open(stor) calm | notes: char | trash:');
  });

  test('reordering acts on the whole selection', async () => {
    await run('moveDown', element('open'), [element('open'), element('char')]);
    assert.equal(outline(), 'draft: calm open(stor) | notes: char | trash:');
    await run('moveUp', element('open'), [element('open')]);
  });

  test('dropping on a scribble places before it', async () => {
    await api.drop(element('open'), [element('calm')]);
    assert.equal(outline(), 'draft: calm open(stor) | notes: char | trash:');
    await api.drop(element('stor'), [element('calm')]);
    assert.equal(outline(), 'draft: open(calm stor) | notes: char | trash:');
    await api.drop(element('calm'), [element('open')]);
    assert.equal(outline(), 'draft: open(calm stor) | notes: char | trash:');
  });

  test('dropping on a section appends and moves the file', async () => {
    await api.drop(element('draft'), [element('char')]);
    assert.equal(outline(), 'draft: open(calm stor) char | notes: | trash:');
    assert.ok(fs.existsSync(file('draft', 'characters.md')));
    assert.equal(fs.existsSync(file('notes', 'characters.md')), false);
  });

  test('dropping into and out of the Trash trashes and restores', async () => {
    await api.drop(element('trash'), [element('calm')]);
    assert.equal(outline(), 'draft: open(stor) char | notes: | trash: calm');
    assert.ok(fs.existsSync(file('trash', 'calm.md')));
    assert.match(read(file('scribbles.yaml')), /trashedFrom/);

    await api.drop(element('char'), [element('calm')]);
    assert.equal(outline(), 'draft: open(stor) calm char | notes: | trash:');
    assert.ok(fs.existsSync(file('draft', 'calm.md')));
    assert.doesNotMatch(read(file('scribbles.yaml')), /trashedFrom/);
  });

  test('dropping files from the Explorer adds them', async () => {
    fs.writeFileSync(file('loose.md'), '# Loose\n');
    const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'scribbles-drop-'));
    fs.writeFileSync(path.join(elsewhere, 'calm.md'), '# Another Calm\n');
    fs.writeFileSync(path.join(elsewhere, 'list.txt'), 'not markdown\n');

    await api.drop(element('notes'), [vscode.Uri.file(file('loose.md'))]);
    const notes = () => project().sections[1]?.children ?? [];
    assert.deepEqual(
      notes().map((node) => [node.file, node.title]),
      [['loose.md', 'Loose']],
    );
    assert.equal(fs.existsSync(file('loose.md')), false, 'moved, not copied');

    await api.drop(element('draft'), [
      vscode.Uri.file(path.join(elsewhere, 'calm.md')),
      vscode.Uri.file(path.join(elsewhere, 'list.txt')),
    ]);
    const draft = project().sections[0]?.children ?? [];
    assert.equal(draft.at(-1)?.file, 'calm-2.md');
    assert.equal(read(file('draft', 'calm-2.md')), '# Another Calm\n');
    assert.ok(
      fs.existsSync(path.join(elsewhere, 'calm.md')),
      'copied, not moved',
    );
    assert.match(
      api.messages.at(-1)?.text ?? '',
      /Skipped 1 file that is not markdown/,
    );

    // A file the section lists already, under another case or twice, is
    // not added again.
    const count = (project().sections[0]?.children ?? []).length;
    const upper = vscode.Uri.file(file('draft', 'CALM-2.md'));
    await api.drop(element('draft'), [upper, upper]);
    assert.equal((project().sections[0]?.children ?? []).length, count);

    const before = api.messages.length;
    await api.drop(element('draft'), [
      vscode.Uri.file(path.join(elsewhere, 'list.txt')),
    ]);
    assert.match(api.messages[before]?.text ?? '', /Only markdown/);
  });
});
