import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  copyFixture,
  getApi,
  projectAt,
  type InspectorState,
  read,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

suite('Inspector', () => {
  let api: TestApi;
  let dir: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const scene = (n: number) => read(file('draft', `scene-${n}.md`));
  const state = (): InspectorState => api.inspector.state();
  /** Waits until the inspector shows exactly the scribbles `ids`. */
  const showing = async (...ids: string[]) => {
    await waitFor(
      () =>
        state().kind === 'scribbles' &&
        JSON.stringify(state().ids) === JSON.stringify(ids),
    );
    return state();
  };
  const post = async (message: Record<string, unknown>) => {
    const current = state();
    await api.inspector.post({
      projectKey: current.projectKey,
      ids: current.ids,
      ...message,
    });
    await api.idle();
  };

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('metadata');
    await addFolder(dir);
    await vscode.commands.executeCommand('scribbler.inspector.focus');
    await waitFor(() => api.inspector.resolved());
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('shows the selected scribble with inherited values', async () => {
    await api.select(dir, 'sc1');
    const shown = await showing('sc1');
    assert.equal(shown.title, 'Scene 1');
    assert.equal(shown.titleEditable, true);
    assert.equal(shown.synopsis, 'Anna wakes up.');
    assert.equal(shown.status?.value, '');
    assert.equal(shown.status?.options[0]?.label, 'Inherit (Draft)');
    assert.equal(shown.status?.note, 'Inherited from Chapter 1');
    assert.equal(shown.status?.icon, 'edit');
    assert.equal(shown.label?.value, '');
    assert.equal(shown.label?.color, 'charts.red');
    assert.deepEqual(
      shown.label?.options.map((option) => option.value),
      ['', 'none', 'anna', 'ben'],
    );
    assert.equal(shown.include?.options[0]?.label, 'Inherit (included)');
    assert.equal(shown.target, undefined);
    assert.equal(shown.words, '6');
    assert.equal(shown.totalWords, undefined);
  });

  test('edits status, label, include, synopsis and target', async () => {
    await api.select(dir, 'sc1');
    await showing('sc1');

    await post({ type: 'setMeta', field: 'status', value: 'final' });
    assert.match(scene(1), /status: final/);
    assert.equal(state().status?.value, 'final');
    assert.equal(state().status?.note, undefined);

    await post({ type: 'setMeta', field: 'label', value: 'none' });
    assert.match(scene(1), /label: none/);
    assert.equal(state().label?.color, undefined);

    // The New Label button adds a label to the project and applies it.
    api.prompter.queue('POV Cleo', 'charts.green');
    await post({ type: 'newLabel' });
    assert.equal(api.prompter.pending(), 0);
    assert.match(read(file('scribbler.yaml')), /POV Cleo/);
    const cleo = state().label?.value ?? '';
    assert.ok(!['', 'none', 'anna', 'ben', '$new'].includes(cleo));
    assert.match(scene(1), new RegExp(`label: ${cleo}`));
    assert.equal(state().label?.color, 'charts.green');

    await post({ type: 'setMeta', field: 'include', value: 'exclude' });
    assert.match(scene(1), /include: false/);
    assert.equal(state().include?.note, 'Excluded from export');

    await post({ type: 'setMeta', field: 'include', value: null });
    assert.doesNotMatch(scene(1), /include/);

    await post({ type: 'setMeta', field: 'synopsis', value: 'She leaves.' });
    assert.match(scene(1), /synopsis: She leaves\./);
    assert.equal(state().synopsis, 'She leaves.');

    await post({ type: 'setMeta', field: 'target', value: 600 });
    assert.match(scene(1), /target: 600/);
    assert.deepEqual(state().progress, {
      text: '6 / 600 words (1%)',
      fraction: 0.01,
    });

    await post({ type: 'setMeta', field: 'status', value: null });
    assert.doesNotMatch(scene(1), /status/);
    assert.equal(state().status?.value, '');
  });

  test('committing the title renames the scribble', async () => {
    await api.select(dir, 'sc3');
    await showing('sc3');
    await post({ type: 'setTitle', id: 'sc3', title: 'Ben Arrives' });
    assert.equal(fs.existsSync(file('draft', 'scene-3.md')), false);
    assert.equal(
      read(file('draft', 'ben-arrives.md')),
      '# Ben Arrives\n\nBen arrives.\n',
    );
    await waitFor(() => state().title === 'Ben Arrives');
  });

  test('a scribble with children shows the words including them', async () => {
    await api.select(dir, 'ch1');
    const shown = await showing('ch1');
    assert.equal(shown.words, '4');
    assert.equal(shown.totalWords, '17');
  });

  test('with several scribbles: shared values, Mixed, edits apply to all', async () => {
    await api.select(dir, 'sc1');
    await showing('sc1');
    // The list command acts only once the list has the keyboard focus; it
    // does nothing before that, so trying again cannot extend twice.
    for (let attempt = 0; api.selection().length < 2; attempt++) {
      await vscode.commands.executeCommand('list.expandSelectionDown');
      try {
        await waitFor(() => api.selection().length === 2, 1000);
      } catch (error) {
        if (attempt >= 4) {
          throw error;
        }
      }
    }
    const shown = await showing('sc1', 'sc2');
    assert.equal(shown.title, '2 scribbles');
    assert.equal(shown.titleEditable, false);
    // Scene 1 has a synopsis, Scene 2 has none.
    assert.equal(shown.synopsis, null);
    assert.equal(shown.label?.value, null);
    assert.equal(shown.words, '13');
    assert.ok(
      shown.warnings?.some((warning) =>
        /Scene 2: names status 'wip'/.test(warning),
      ),
    );

    await post({ type: 'setMeta', field: 'status', value: 'revised' });
    assert.match(scene(1), /status: revised/);
    assert.match(scene(2), /status: revised/);
    assert.equal(state().status?.value, 'revised');

    await post({ type: 'setMeta', field: 'target', value: 100 });
    assert.equal(state().target, 100);
    assert.equal(state().progress?.text, '13 / 200 words (6%)');
  });

  test('says which selected scribbles it leaves out: a missing file', async () => {
    const away = file('scene-2.away');
    fs.renameSync(file('draft', 'scene-2.md'), away);
    const sc2Exists = async (exists: boolean) =>
      waitFor(async () => {
        await api.idle();
        return (
          projectAt(api, dir)?.sections[0]?.children[0]?.children.find(
            (node) => node.id === 'sc2',
          )?.exists === exists
        );
      });
    try {
      await sc2Exists(false);
      api.selectMany([
        [dir, 'sc1'],
        [dir, 'sc2'],
      ]);
      const shown = await showing('sc1');
      // One scribble left of two: not a plain single selection.
      assert.equal(shown.title, '1 of 2 scribbles');
      assert.equal(shown.titleEditable, false);
      assert.equal(shown.disabled, undefined);
      assert.equal(
        shown.warnings?.[0],
        '1 of the 2 selected scribbles is left out: its file is missing.',
      );
    } finally {
      fs.renameSync(away, file('draft', 'scene-2.md'));
      await sc2Exists(true);
    }
  });

  test('a selection across projects changes nothing and says why', async () => {
    const basic = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '';
    const before = scene(1);
    api.selectMany([
      [dir, 'sc1'],
      [basic, 'calm'],
    ]);
    const shown = await showing('sc1');
    assert.equal(shown.title, '1 of 2 scribbles');
    assert.equal(shown.titleEditable, false);
    assert.equal(
      shown.disabled,
      'The selection spans 2 projects. Select scribbles of one project to change their metadata here.',
    );
    assert.equal(
      shown.warnings?.[0],
      '1 of the 2 selected scribbles is left out: it belongs to another project.',
    );
    const dropped = api.inspector.dropped().length;
    await post({ type: 'setMeta', field: 'status', value: 'final' });
    assert.equal(scene(1), before);
    assert.match(
      api.inspector.dropped()[dropped] ?? '',
      /^the Inspector changes nothing now: The selection spans 2 projects/,
    );
  });

  test('with no scribble selected: the project overview', async () => {
    await api.select(dir, 'draft');
    await waitFor(() => state().kind === 'project');
    assert.equal(state().title, 'Metadata');
    // The draft only: the 4 words of notes/ideas.md don't count.
    assert.equal(state().words, '26');
    assert.deepEqual(state().counted, ['Draft']);
    assert.equal(state().projectTarget, undefined);

    await api.inspector.post({
      type: 'setProjectTarget',
      projectKey: state().projectKey,
      target: 'project',
      value: 1000,
    });
    assert.match(
      read(file('scribbler.yaml')),
      /^targets: \{ project: 1000 \}$/m,
    );
    assert.equal(state().projectTarget, 1000);
    assert.equal(state().projectProgress?.text, '26 / 1,000 words (2%)');
  });

  test('changes made elsewhere show up right away', async () => {
    await api.select(dir, 'ch2');
    await showing('ch2');
    api.prompter.queue('final');
    await vscode.commands.executeCommand('scribbler.setStatus');
    await waitFor(() => state().status?.value === 'final');

    fs.writeFileSync(
      file('draft', 'chapter-2.md'),
      '---\nsynopsis: Typed by hand.\n---\n\n# Chapter 2\n\nLater that year.\n',
    );
    await waitFor(() => state().synopsis === 'Typed by hand.');
    assert.equal(state().status?.value, '');
  });

  test('synopsis typing is written after a pause, or when the view closes', async () => {
    await vscode.commands.executeCommand('scribbler.inspector.focus');
    await api.select(dir, 'sc2');
    const shown = await showing('sc2');
    const draft = (value: string) =>
      api.inspector.post({
        type: 'draftSynopsis',
        projectKey: shown.projectKey,
        ids: ['sc2'],
        value,
      });

    api.inspector.setSynopsisDelay(50);
    await draft('She');
    await draft('She runs.');
    await waitFor(() => /^synopsis: She runs\.$/m.test(scene(2)));

    // A pause longer than the test: only closing the view writes it.
    api.inspector.setSynopsisDelay(60_000);
    try {
      await draft('She runs home.');
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.match(scene(2), /^synopsis: She runs\.$/m);
      await vscode.commands.executeCommand('workbench.action.closeSidebar');
      await waitFor(() => /^synopsis: She runs home\.$/m.test(scene(2)));
      await api.idle();
    } finally {
      api.inspector.setSynopsisDelay(600);
    }
  });

  test('drops messages it does not expect, without writing', async () => {
    await api.select(dir, 'sc1');
    const shown = await showing('sc1');
    const before = scene(1);
    const count = api.inspector.dropped().length;
    const base = { projectKey: shown.projectKey, ids: ['sc1'] };
    await api.inspector.post({
      ...base,
      type: 'setMeta',
      field: 'status',
      value: 'wip',
    });
    await api.inspector.post({ ...base, type: 'setMeta', field: 'title' });
    await api.inspector.post({
      ...base,
      type: 'setMeta',
      field: 'target',
      value: 2.5,
    });
    await api.inspector.post({ type: 'runCommand', command: 'rm' });
    assert.deepEqual(api.inspector.dropped().slice(count), [
      'setMeta: invalid status "wip"',
      'setMeta: unknown field "title"',
      'setMeta: invalid target 2.5',
      'unknown type "runCommand"',
    ]);
    await api.idle();
    assert.equal(scene(1), before);
  });

  test('with the outline hidden: the active editor, also for commands', async () => {
    await api.select(dir, 'sc1');
    await showing('sc1');
    const before = scene(1);
    await vscode.commands.executeCommand('workbench.action.closeSidebar');
    await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'scene-2.md')),
    );
    await showing('sc2');

    api.prompter.queue('revised');
    await vscode.commands.executeCommand('scribbler.setStatus');
    assert.match(scene(2), /^status: revised$/m);
    assert.equal(scene(1), before);
    await closeAllEditors();
  });

  test('a scribble removed from the outline drops out of the selection', async () => {
    await api.select(dir, 'sc3');
    await showing('sc3');
    // A new id: sc3 is gone, its file listed as sc9.
    const manifest = file('scribbler.yaml');
    const text = read(manifest);
    assert.match(text, /id: sc3,/);
    fs.writeFileSync(manifest, text.replace('id: sc3,', 'id: sc9,'));
    await waitFor(() => api.selection().every((key) => !key.endsWith('|sc3')));
    await waitFor(() => state().kind === 'project');
  });
});
