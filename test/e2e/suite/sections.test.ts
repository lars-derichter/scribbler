import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  copyFixture,
  type OutlineNode,
  getApi,
  type PlainProject,
  projectAt,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

suite('Sections', () => {
  let api: TestApi;
  let dir: string;

  const project = (): PlainProject => {
    const found = projectAt(api, dir);
    assert.ok(found, 'project not loaded');
    return found;
  };
  const sections = () =>
    project().sections.map(
      (section) => `${section.id}:${section.title}:${section.folder}`,
    );
  const element = (id: string) => api.element(dir, id);
  const file = (...parts: string[]) => path.join(dir, ...parts);
  const run = (command: string, ...args: unknown[]) =>
    vscode.commands.executeCommand(`scribbler.${command}`, ...args);
  const lastMessage = () => api.messages.at(-1)?.text ?? '';

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('basic');
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    await removeFolder(dir);
  });

  test('Add Section adds a section and its folder before the Trash', async () => {
    api.prompter.queue('Research');
    await run('addSection', element('notes'));
    assert.deepEqual(sections(), [
      'draft:Draft:draft',
      'notes:Notes:notes',
      'research:Research:research',
      'trash:Trash:trash',
    ]);
    assert.ok(fs.statSync(file('research')).isDirectory());
  });

  test('Add Section picks a free folder name', async () => {
    fs.mkdirSync(file('ideas'));
    api.prompter.queue('Ideas');
    await run('addSection', element('notes'));
    assert.ok(sections().includes('ideas:Ideas:ideas-2'));
    assert.ok(fs.statSync(file('ideas-2')).isDirectory());
  });

  test('Rename Section changes the title, not the folder', async () => {
    api.prompter.queue('Sources');
    await run('renameSection', element('research'));
    assert.ok(sections().includes('research:Sources:research'));

    // F2 runs Rename Scribble, which hands sections to Rename Section.
    api.prompter.queue('Background');
    await run('renameScribble', element('research'));
    assert.ok(sections().includes('research:Background:research'));

    await run('renameSection', element('trash'));
    assert.equal(lastMessage(), 'The Trash cannot be renamed.');
  });

  test('Move Section Up and Down keep the Trash in place', async () => {
    await run('moveSectionUp', element('research'));
    assert.deepEqual(
      project().sections.map((section) => section.id),
      ['draft', 'research', 'notes', 'ideas', 'trash'],
    );
    await run('moveDown', element('research'));
    await run('moveSectionDown', element('ideas'));
    assert.deepEqual(
      project().sections.map((section) => section.id),
      ['draft', 'notes', 'research', 'ideas', 'trash'],
    );
    await run('moveSectionUp', element('trash'));
    assert.match(lastMessage(), /The Trash stays/);
  });

  test('an unlisted .markdown file shows and keeps its section', async () => {
    fs.writeFileSync(file('ideas-2', 'stray.markdown'), '# Stray\n');
    // Under Unlisted files of the section, as an unlisted file.
    const key = `${vscode.Uri.file(dir).toString()}|unlisted|ideas|stray.markdown`;
    const found = (nodes: OutlineNode[]): OutlineNode | undefined =>
      nodes.find((node) => node.id === key) ??
      nodes.map((node) => found(node.children)).find(Boolean);
    await waitFor(
      async () => found(await api.outline())?.kind === 'unlistedFile',
    );
    await run('deleteSection', element('ideas'));
    assert.match(lastMessage(), /still holds markdown files/);
    assert.ok(sections().includes('ideas:Ideas:ideas-2'));
    fs.rmSync(file('ideas-2', 'stray.markdown'));
    await api.idle();
  });

  test('Delete Section only deletes empty sections', async () => {
    await run('deleteSection', element('draft'));
    assert.match(lastMessage(), /Draft still holds scribbles/);

    fs.writeFileSync(file('research', 'stray.md'), '# Stray\n');
    await run('deleteSection', element('research'));
    assert.match(lastMessage(), /still holds markdown files/);

    await run('deleteSection', element('ideas'));
    assert.equal(
      sections().some((section) => section.startsWith('ideas:')),
      false,
    );
    assert.equal(fs.existsSync(file('ideas-2')), false);

    await run('deleteSection', element('trash'));
    assert.equal(lastMessage(), 'The Trash cannot be deleted.');
  });

  test('sections cannot go to the Trash', async () => {
    await run('moveToTrash', element('notes'));
    assert.match(lastMessage(), /Sections cannot be moved to the Trash/);
  });
});
