import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  copyFixture,
  findNode,
  getApi,
  read,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

suite('Metadata in the outline', () => {
  let api: TestApi;
  let dir: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const node = async (id: string) => {
    const found = await findNode(api, dir, id);
    assert.ok(found, `no outline node ${id}`);
    return found;
  };
  const warnings = (relative: string) =>
    vscode.languages
      .getDiagnostics(vscode.Uri.file(file(relative)))
      .filter((diagnostic) => diagnostic.source === 'Scribbler');
  const runAction = async (action: vscode.CodeAction | undefined) => {
    assert.ok(action?.command);
    const args: unknown[] = action.command.arguments ?? [];
    await vscode.commands.executeCommand(action.command.command, ...args);
  };
  /** The quick fixes offered for the first Scribbler warning in a file. */
  const quickFixes = async (relative: string) => {
    const uri = vscode.Uri.file(file(relative));
    const [warning] = warnings(relative);
    assert.ok(warning);
    // The provider command needs the document loaded.
    await vscode.workspace.openTextDocument(uri);
    return (
      (await vscode.commands.executeCommand<vscode.CodeAction[]>(
        'vscode.executeCodeActionProvider',
        uri,
        new vscode.Range(warning.range.start, warning.range.start),
      )) ?? []
    );
  };

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('metadata');
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('the icon is the status, tinted with the label colour', async () => {
    const chapter = await node('ch1');
    assert.equal(chapter.icon, 'edit');
    assert.equal(chapter.iconColor, 'charts.red');
    // Inherited from Chapter 1.
    const scene = await node('sc1');
    assert.equal(scene.icon, 'edit');
    assert.equal(scene.iconColor, 'charts.red');
    assert.match(scene.ariaLabel ?? '', /, status Draft, label [^,]+, \d/);
  });

  test('without a label the icon keeps the default colour', async () => {
    const scene = await node('sc3');
    assert.equal(scene.icon, 'circle-outline');
    assert.notEqual(scene.iconColor, 'charts.red');
  });

  test('excluded scribbles are dimmed and say so', async () => {
    const chapter = await node('ch2');
    assert.equal(chapter.iconColor, 'disabledForeground');
    assert.match(chapter.description ?? '', / · excluded$/);
    assert.match(chapter.tooltip ?? '', /Excluded from export(?! by)/);

    const scene = await node('sc3');
    assert.equal(scene.iconColor, 'disabledForeground');
    assert.match(scene.description ?? '', /^4 words · excluded$/);
    // The colour shows nowhere here: a screen reader hears it all.
    assert.match(scene.ariaLabel ?? '', /^.+, 4 words, excluded from export$/);
    assert.match(scene.tooltip ?? '', /Excluded from export by \*Chapter 2\*/);

    const idea = await node('idea');
    assert.match(
      idea.tooltip ?? '',
      /Excluded from export by the section defaults/,
    );
  });

  test('the tooltip shows synopsis, status, label and their sources', async () => {
    const tooltip = (await node('sc1')).tooltip ?? '';
    assert.match(tooltip, /^\*\*Scene 1\*\*/);
    assert.match(tooltip, /> Anna wakes up\./);
    assert.match(tooltip, /Status: Draft, inherited from \*Chapter 1\*/);
    assert.match(tooltip, /Label: POV Anna, inherited from \*Chapter 1\*/);
    assert.match(tooltip, /6 words/);
    assert.match((await node('ch1')).tooltip ?? '', /Status: Draft {2}\n/);
    assert.match(
      (await node('sc3')).tooltip ?? '',
      /Status: To do, from the project defaults/,
    );
  });

  test('an unknown status falls back, with a hint and a warning', async () => {
    const scene = await node('sc2');
    assert.equal(scene.icon, 'edit');
    assert.match(scene.tooltip ?? '', /\$\(warning\).*Unknown status 'wip'/);
    await waitFor(() => warnings('draft/scene-2.md').length === 1);
    const [warning] = warnings('draft/scene-2.md');
    assert.equal(warning?.severity, vscode.DiagnosticSeverity.Warning);
    assert.equal(warning?.range.start.line, 1);
  });

  test('the quick fix adds the status to the project', async () => {
    const actions = await quickFixes('draft/scene-2.md');
    const titles = actions.map((action) => action.title);
    assert.ok(titles.includes("Add status 'wip' to the project"));
    assert.ok(titles.includes("Remove status 'wip' from this scribble"));
    const add = actions.find((action) => action.title.startsWith('Add'));
    await runAction(add);
    assert.match(
      read(file('scribbler.yaml')),
      /- \{ id: wip, label: wip, icon: circle-outline \}/,
    );
    await api.idle();
    await waitFor(() => warnings('draft/scene-2.md').length === 0);
    assert.equal((await node('sc2')).icon, 'circle-outline');
  });

  test('the other quick fix removes the unknown key', async () => {
    fs.writeFileSync(
      file('draft', 'scene-2.md'),
      '---\nlabel: carl\n---\n\n# Scene 2\n\nShe walks to the harbour.\n',
    );
    await waitFor(() => warnings('draft/scene-2.md').length === 1);
    const actions = await quickFixes('draft/scene-2.md');
    const remove = actions.find(
      (action) => action.title === "Remove label 'carl' from this scribble",
    );
    await runAction(remove);
    assert.equal(
      read(file('draft', 'scene-2.md')),
      '\n# Scene 2\n\nShe walks to the harbour.\n',
    );
    await waitFor(() => warnings('draft/scene-2.md').length === 0);
  });
});
