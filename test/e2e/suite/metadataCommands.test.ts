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
  projectAt,
  read,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

suite('Metadata commands', () => {
  let api: TestApi;
  let dir: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const scene = (n: number) => read(file('draft', `scene-${n}.md`));
  const element = (id: string) => api.element(dir, id);
  const run = (command: string, ...args: unknown[]) =>
    vscode.commands.executeCommand(`scribbler.${command}`, ...args);
  /** Runs a command on `ids` as a context menu on a multi-selection does. */
  const runOn = (command: string, ...ids: string[]) => {
    const elements = ids.map(element);
    return run(command, elements[0], elements);
  };
  const node = async (id: string) => {
    await api.idle();
    const found = await findNode(api, dir, id);
    assert.ok(found, `no outline node ${id}`);
    return found;
  };
  const lastPick = () => api.prompter.picks[api.prompter.picks.length - 1];
  const lastMessage = () => api.messages[api.messages.length - 1]?.text;

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('metadata');
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  teardown(() => {
    assert.equal(api.prompter.pending(), 0, 'unused test answers');
  });

  test('Set Status offers every status and Inherit', async () => {
    api.prompter.queue('final');
    await runOn('setStatus', 'sc1');
    const pick = lastPick();
    assert.equal(pick?.title, 'Set Status');
    assert.deepEqual(
      pick?.choices.map((choice) => [choice.label, choice.icon]),
      [
        ['Inherit (currently: Draft from Chapter 1)', 'type-hierarchy-super'],
        ['To do', 'circle-outline'],
        ['Draft', 'edit'],
        ['Revised', 'check'],
        ['Final', 'pass-filled'],
      ],
    );
    assert.equal(pick?.choices[0]?.current, true);
    assert.equal(
      scene(1),
      '---\nsynopsis: Anna wakes up.\nstatus: final\n---\n\n# Scene 1\n\nAnna wakes up early.\n',
    );
    assert.equal((await node('sc1')).icon, 'pass-filled');
  });

  test('Set Status applies to every selected scribble', async () => {
    api.prompter.queue('revised');
    await runOn('setStatus', 'sc1', 'sc3');
    assert.match(scene(1), /status: revised/);
    assert.equal(
      scene(3),
      '---\nstatus: revised\n---\n# Scene 3\n\nBen arrives.\n',
    );
    assert.equal((await node('sc3')).icon, 'check');
    assert.match((await node('sc3')).tooltip ?? '', /Status: Revised {2}\n/);
  });

  test('Inherit removes the key', async () => {
    api.prompter.queue('$inherit');
    await runOn('setStatus', 'sc1', 'sc3');
    assert.equal(lastPick()?.choices[4]?.description, undefined);
    assert.equal(lastPick()?.choices[3]?.description, 'current');
    assert.doesNotMatch(scene(1), /status/);
    assert.equal(scene(3), '# Scene 3\n\nBen arrives.\n');
    assert.equal((await node('sc1')).icon, 'edit');
  });

  test('Set Label sets a label and No label clears the inherited one', async () => {
    api.prompter.queue('ben');
    await runOn('setLabel', 'sc1');
    assert.deepEqual(
      lastPick()?.choices.map((choice) => [choice.id, choice.color]),
      [
        ['$inherit', undefined],
        ['none', undefined],
        ['anna', 'charts.red'],
        ['ben', 'charts.blue'],
        ['$new', undefined],
      ],
    );
    assert.match(scene(1), /label: ben/);
    assert.equal((await node('sc1')).iconColor, 'charts.blue');

    api.prompter.queue('none');
    await runOn('setLabel', 'sc1');
    assert.match(scene(1), /label: none/);
    const cleared = await node('sc1');
    assert.equal(cleared.iconColor, undefined);
    assert.doesNotMatch(cleared.tooltip ?? '', /Label:/);
  });

  test('Toggle Include excludes, and includes again by removing the key', async () => {
    await runOn('toggleInclude', 'ch1');
    assert.match(read(file('draft', 'chapter-1.md')), /include: false/);
    assert.equal((await node('sc2')).iconColor, 'disabledForeground');

    await runOn('toggleInclude', 'ch1');
    assert.doesNotMatch(read(file('draft', 'chapter-1.md')), /include/);
    assert.notEqual((await node('sc2')).iconColor, 'disabledForeground');
  });

  test('Toggle Include excludes a mixed selection first', async () => {
    await runOn('toggleInclude', 'sc1', 'idea');
    assert.match(scene(1), /include: false/);
    assert.equal(
      read(file('notes', 'ideas.md')),
      '# Ideas\n\nA storm, maybe.\n',
    );

    // Both excluded now: including writes include: true where the section
    // excludes by default.
    await runOn('toggleInclude', 'sc1', 'idea');
    assert.doesNotMatch(scene(1), /include/);
    assert.match(read(file('notes', 'ideas.md')), /^---\ninclude: true\n---\n/);
  });

  test('Toggle Include explains an exclusion by an ancestor', async () => {
    await runOn('toggleInclude', 'sc3');
    assert.match(scene(3), /include: true/);
    assert.equal(
      lastMessage(),
      'Scene 3 stays out of exports because Chapter 2 above it is excluded.',
    );
  });

  test('Edit Synopsis writes and removes the synopsis', async () => {
    api.prompter.queue('Anna finds the letter.');
    await runOn('editSynopsis', 'sc1');
    assert.match(scene(1), /synopsis: Anna finds the letter\./);
    assert.match(
      (await node('sc1')).tooltip ?? '',
      /> Anna finds the letter\./,
    );

    api.prompter.queue('');
    await runOn('editSynopsis', 'sc1');
    assert.doesNotMatch(scene(1), /synopsis/);
  });

  test('Set Word Target accepts separators and applies to all', async () => {
    api.prompter.queue('1,500');
    await runOn('setTarget', 'sc1', 'sc3');
    assert.match(scene(1), /target: 1500/);
    assert.match(scene(3), /target: 1500/);

    api.prompter.queue('');
    await runOn('setTarget', 'sc3');
    assert.doesNotMatch(scene(3), /target/);

    // A separator outside a thousands position is an error, not 25.
    api.prompter.queue('2.5');
    await assert.rejects(
      async () => runOn('setTarget', 'sc3'),
      /Invalid input '2\.5': Enter a whole number of words/,
    );
    assert.doesNotMatch(scene(3), /target/);
  });

  test('a file that cannot be written does not stop the others', async () => {
    const before = scene(3);
    // POSIX: a read-only folder, since a file is written by renaming a new
    // one over it. Windows ignores a folder's read-only flag but won't
    // rename over a read-only file (Scribbler tries again for 2 s first).
    const locked =
      process.platform === 'win32' ? file('notes', 'ideas.md') : file('notes');
    const mode = fs.statSync(locked).mode & 0o777;
    fs.chmodSync(locked, mode & ~0o222);
    try {
      api.prompter.queue('final');
      await runOn('setStatus', 'sc3', 'idea');
    } finally {
      fs.chmodSync(locked, mode);
    }
    assert.equal(lastMessage(), 'Changed 1 of 2 scribbles; 1 failed: ideas.md');
    assert.match(scene(3), /^status: final$/m);
    assert.doesNotMatch(read(file('notes', 'ideas.md')), /status/);
    // The outline shows what was written.
    assert.equal((await node('sc3')).icon, 'pass-filled');
    fs.writeFileSync(file('draft', 'scene-3.md'), before);
    await api.idle();
  });

  test('a dirty editor stays dirty, with the change applied', async () => {
    const uri = vscode.Uri.file(file('draft', 'scene-2.md'));
    const editor = await vscode.window.showTextDocument(uri);
    await editor.edit((edit) =>
      edit.insert(new vscode.Position(6, 0), 'Unsaved words here.\n'),
    );
    api.prompter.queue('final');
    await runOn('setStatus', 'sc2');

    assert.equal(editor.document.isDirty, true);
    assert.equal(
      editor.document.getText(),
      '---\nstatus: final\n---\n\n# Scene 2\n\nUnsaved words here.\nShe walks to the harbour.\n',
    );
    // The file on disk is untouched; the outline shows the unsaved status.
    assert.match(read(file('draft', 'scene-2.md')), /status: wip/);
    assert.equal((await node('sc2')).icon, 'pass-filled');

    await vscode.commands.executeCommand('workbench.action.files.revert');
    await closeAllEditors();
    await api.idle();
    await waitFor(async () => (await node('sc2')).icon === 'edit');
  });

  test('a clean editor is saved after the change', async () => {
    const uri = vscode.Uri.file(file('draft', 'scene-3.md'));
    const editor = await vscode.window.showTextDocument(uri);
    api.prompter.queue('anna');
    await runOn('setLabel', 'sc3');
    assert.equal(editor.document.isDirty, false);
    assert.match(scene(3), /^---\ninclude: true\nlabel: anna\n---\n/);
    await closeAllEditors();
  });

  test('malformed front matter is refused and left alone', async () => {
    const broken = '---\nstatus: [draft\n---\n# Scene 1\n';
    fs.writeFileSync(file('draft', 'scene-1.md'), broken);
    await api.idle();
    api.prompter.queue('final');
    await runOn('setStatus', 'sc1');
    assert.equal(scene(1), broken);
    assert.match(lastMessage() ?? '', /scene-1\.md is not valid YAML/);
    assert.equal(api.messages[api.messages.length - 1]?.level, 'warning');
  });

  test('front matter without a closing fence is refused', async () => {
    const unclosed = '---\nstatus: draft\n\n# Scene 1\n\nText.\n';
    fs.writeFileSync(file('draft', 'scene-1.md'), unclosed);
    await api.idle();
    api.prompter.queue('final');
    await runOn('setStatus', 'sc1');
    assert.equal(scene(1), unclosed);
    assert.match(lastMessage() ?? '', /scene-1\.md has no closing --- line/);
  });

  test('a file that is not UTF-8 is refused and left alone', async () => {
    // "Café" in Latin-1: the 0xe9 byte is not valid UTF-8.
    const latin1 = Buffer.concat([
      Buffer.from('---\nstatus: draft\n---\n\n# Scene 1\n\nCaf'),
      Buffer.from([0xe9]),
      Buffer.from('.\n'),
    ]);
    const path1 = file('draft', 'scene-1.md');
    fs.writeFileSync(path1, latin1);
    await api.idle();

    api.prompter.queue('final');
    await runOn('setStatus', 'sc1');
    assert.deepEqual(fs.readFileSync(path1), latin1);
    assert.equal(
      lastMessage(),
      "scene-1.md is not UTF-8; Scribbler won't rewrite it. Convert it to UTF-8 first.",
    );

    // Opened in an editor as UTF-8 (lossy), it is still refused.
    await vscode.window.showTextDocument(vscode.Uri.file(path1));
    api.prompter.queue('final');
    await runOn('setStatus', 'sc1');
    assert.deepEqual(fs.readFileSync(path1), latin1);
    assert.match(lastMessage() ?? '', /scene-1\.md is not UTF-8/);

    // Rename rewrites the title the same way.
    api.prompter.queue('Scene One');
    await run('renameScribble', element('sc1'));
    assert.deepEqual(fs.readFileSync(path1), latin1);
    assert.match(lastMessage() ?? '', /scene-1\.md is not UTF-8/);
    await closeAllEditors();
  });

  test('a byte order mark stays', async () => {
    const path1 = file('draft', 'scene-1.md');
    fs.writeFileSync(path1, '\uFEFF---\nstatus: draft\n---\n\n# Scene 1\n');
    const manifest = file('scribbler.yaml');
    fs.writeFileSync(manifest, `\uFEFF${read(manifest)}`);
    await api.idle();

    api.prompter.queue('final');
    await runOn('setStatus', 'sc1');
    assert.equal(
      fs.readFileSync(path1, 'utf8'),
      '\uFEFF---\nstatus: final\n---\n\n# Scene 1\n',
    );

    api.prompter.queue('Scene One');
    await run('renameScribble', element('sc1'));
    assert.match(read(manifest), /^\uFEFF/);
    await closeAllEditors();
  });

  test('New Label adds a label with the picked colour', async () => {
    api.prompter.queue('POV Carl', 'charts.green');
    await run('newLabel', element('sc3'));
    const colours = lastPick();
    assert.equal(colours?.choices.length, 6);
    // The first unused colour is suggested.
    assert.equal(
      colours?.choices.find((choice) => choice.current)?.id,
      'charts.orange',
    );
    assert.match(
      read(file('scribbler.yaml')),
      /- \{ id: pov-carl, label: POV Carl, color: charts\.green \}/,
    );
  });

  test('Set Label can create the label it sets', async () => {
    api.prompter.queue('$new', 'Dana', 'charts.purple');
    await runOn('setLabel', 'sc3');
    assert.match(read(file('scribbler.yaml')), /id: dana, label: Dana/);
    assert.match(scene(3), /label: dana/);
    assert.equal((await node('sc3')).iconColor, 'disabledForeground');
  });

  test('a label with the id new is a label, not New Label…', async () => {
    api.prompter.queue('New', 'charts.yellow');
    await run('newLabel', element('sc3'));
    assert.match(read(file('scribbler.yaml')), /id: new, label: New/);
    api.prompter.queue('new');
    await runOn('setLabel', 'sc3');
    assert.match(scene(3), /^label: new$/m);
  });

  test('Edit Statuses and Labels opens the manifest at statuses', async () => {
    await run('editStatusesAndLabels', element('sc1'));
    await waitFor(
      () =>
        vscode.window.activeTextEditor?.document.uri.fsPath ===
        file('scribbler.yaml'),
    );
    assert.equal(vscode.window.activeTextEditor?.selection.active.line, 5);
    await closeAllEditors();
  });
});

suite('Front matter YAML that cannot be converted', () => {
  let api: TestApi;
  let dir: string;
  const broken = '---\ntitle: *Storm*\n---\n\n# Scene 2\n\nThe harbour.\n';

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('metadata');
    // An italic title written the markdown way: YAML reads it as an alias.
    fs.writeFileSync(path.join(dir, 'draft', 'scene-2.md'), broken);
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  teardown(() => {
    assert.equal(api.prompter.pending(), 0, 'unused test answers');
  });

  test('the project loads with the scribble and its siblings', async () => {
    await api.idle();
    const project = projectAt(api, dir);
    assert.ok(project, 'project did not load');
    assert.deepEqual(project.errors, []);
    for (const [id, title] of [
      ['sc1', 'Scene 1'],
      ['sc2', 'Scene 2'],
      ['sc3', 'Scene 3'],
    ] as const) {
      const node = await findNode(api, dir, id);
      assert.equal(node?.label, title);
    }
  });

  test('a metadata edit is refused like other invalid front matter', async () => {
    api.prompter.queue('final');
    const element = api.element(dir, 'sc2');
    await vscode.commands.executeCommand('scribbler.setStatus', element, [
      element,
    ]);
    assert.equal(read(path.join(dir, 'draft', 'scene-2.md')), broken);
    const last = api.messages[api.messages.length - 1];
    assert.equal(last?.level, 'warning');
    assert.match(last?.text ?? '', /scene-2\.md is not valid YAML/);
    assert.match(last?.text ?? '', /starts with \*.*Put quotes around/);
  });
});
