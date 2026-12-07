import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  copyFixture,
  findNode,
  getApi,
  projectAt,
  read,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

// With followActiveEditor off, the outline can sit on one scribble while the
// writer works in another. A palette command acts where the writer was last.
suite('Palette commands follow the surface used last', () => {
  let api: TestApi;
  let dir: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const scene = (n: number) => read(file('draft', `scene-${n}.md`));
  const follow = (value: boolean | undefined) =>
    vscode.workspace
      .getConfiguration('scribbler.outline')
      .update('followActiveEditor', value, vscode.ConfigurationTarget.Global);
  /** Set Status from the palette: no argument. */
  const setStatus = async (status: string) => {
    api.prompter.queue(status);
    await vscode.commands.executeCommand('scribbler.setStatus');
    await api.idle();
  };
  const openScene = async (n: number) => {
    const editor = await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', `scene-${n}.md`)),
    );
    // A click in the text, as the writer would.
    editor.selection = new vscode.Selection(0, 0, 0, 0);
    await waitFor(
      () =>
        vscode.window.activeTextEditor?.document.uri.fsPath ===
        vscode.Uri.file(file('draft', `scene-${n}.md`)).fsPath,
    );
  };

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('metadata');
    await addFolder(dir);
    await follow(false);
    await vscode.commands.executeCommand('scribbler.outline.focus');
    await waitFor(() => api.outlineVisible());
    // The outline knows the new project before a reveal can find it, and
    // shows its sections before a nested scribble can be revealed.
    await waitFor(async () => (await findNode(api, dir, 'sc3')) !== undefined);
    await vscode.commands.executeCommand('scribbler.refreshOutline');
    await api.idle();
    await api.select(dir, 'draft');
  });

  suiteTeardown(async () => {
    await follow(undefined);
    await closeAllEditors();
    await removeFolder(dir);
  });

  teardown(() => {
    assert.equal(api.prompter.pending(), 0, 'unused test answers');
  });

  test('the editor used after the outline is the target, then the outline again', async () => {
    await api.select(dir, 'sc1');
    assert.ok(api.outlineVisible());
    await openScene(2);
    assert.equal(api.selectionFlags().any, false);
    await setStatus('final');
    assert.match(scene(2), /^status: final$/m);
    assert.doesNotMatch(scene(1), /status: final/);

    // Back in the outline, on another scribble: it is the target, though
    // the editor still shows scene 2.
    await api.select(dir, 'sc3');
    assert.equal(api.selectionFlags().scribble, true);
    await setStatus('revised');
    assert.match(scene(3), /^status: revised$/m);
    assert.match(scene(2), /^status: final$/m);
  });

  test('a click on the scribble the outline sits on makes it the target', async () => {
    await api.select(dir, 'sc1');
    await openScene(2);
    // What a click on the selected item runs.
    await vscode.commands.executeCommand(
      'scribbler.openScribble',
      api.element(dir, 'sc1'),
    );
    await setStatus('draft');
    assert.match(scene(1), /^status: draft$/m);
    assert.match(scene(2), /^status: final$/m);
  });

  test("the outline's toolbar acts on the outline", async () => {
    await api.select(dir, 'sc1');
    await openScene(3);
    // What the toolbar's + runs: a view/title command gets no argument.
    api.prompter.queue('From the Toolbar');
    await vscode.commands.executeCommand('scribbler.outline.newScribble');
    await api.idle();
    const children = (id: string) =>
      projectAt(api, dir)
        ?.sections.find((section) => section.id === 'draft')
        ?.children.find((node) => node.id === id)
        ?.children.map((node) => node.file);
    assert.deepEqual(children('ch1'), [
      'scene-1.md',
      'from-the-toolbar.md',
      'scene-2.md',
    ]);
    assert.deepEqual(children('ch2'), ['scene-3.md']);
  });

  test('the outline keys keep acting on the outline', async () => {
    await api.select(dir, 'sc3');
    await openScene(2);
    api.prompter.queue('todo');
    await vscode.commands.executeCommand('scribbler.setStatus', 'outlineKey');
    await api.idle();
    assert.match(scene(3), /^status: todo$/m);
    assert.match(scene(2), /^status: final$/m);
  });
});
