import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  copyFixture,
  getApi,
  type OutlineNode,
  type PlainNode,
  type PlainProject,
  projectAt,
  read,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

suite('Watching files', () => {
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
  const draft = () => shape(project().sections[0]?.children ?? []);
  const element = (id: string) => api.element(dir, id);
  const file = (...parts: string[]) => path.join(dir, ...parts);
  const run = (command: string, ...args: unknown[]) =>
    vscode.commands.executeCommand(`scribbler.${command}`, ...args);
  /** The outline nodes of this project (the second top-level node). */
  const tree = async (): Promise<OutlineNode[]> => {
    const root = await api.outline();
    const node = root.find(
      (candidate) =>
        candidate.children.some((child) =>
          child.resourceUri?.startsWith(dir),
        ) || candidate.id.includes(vscode.Uri.file(dir).toString()),
    );
    return node?.children ?? [];
  };
  const find = (
    nodes: OutlineNode[],
    test: (node: OutlineNode) => boolean,
  ): OutlineNode | undefined => {
    for (const node of nodes) {
      if (test(node)) {
        return node;
      }
      const inner = find(node.children, test);
      if (inner) {
        return inner;
      }
    }
    return undefined;
  };

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('basic');
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    await removeFolder(dir);
  });

  test('an external edit of the manifest updates the outline', async () => {
    const manifest = read(file('scribbler.yaml'));
    const swapped = manifest.replace(
      /( {6}- id: open[\s\S]*?the-storm\.md \}\n)( {6}- \{ id: calm, file: calm\.md \}\n)/,
      '$2$1',
    );
    assert.notEqual(swapped, manifest);
    fs.writeFileSync(file('scribbler.yaml'), swapped);
    await waitFor(() => draft() === 'calm open(stor)');
  });

  test('an edited file updates its title and word count', async () => {
    fs.writeFileSync(
      file('draft', 'calm.md'),
      '# Dead Calm\n\nNo wind at all today.\n',
    );
    await waitFor(
      () => project().sections[0]?.children[0]?.title === 'Dead Calm',
    );
    assert.equal(project().sections[0]?.children[0]?.words, 7);
  });

  test('a missing file shows a warning and can be located', async () => {
    fs.rmSync(file('draft', 'calm.md'));
    await waitFor(() => project().sections[0]?.children[0]?.exists === false);
    const missing = find(await tree(), (node) => node.id === 'calm');
    assert.equal(missing?.icon, 'warning');
    assert.equal(missing?.description, 'missing');
    assert.equal(missing?.contextValue, 'scribble missing');
    assert.match(missing?.tooltip ?? '', /is missing/);

    const elsewhere = fs.mkdtempSync(
      path.join(os.tmpdir(), 'scribbler-locate-'),
    );
    fs.writeFileSync(path.join(elsewhere, 'found.md'), '# Found\n');
    api.prompter.queue(vscode.Uri.file(path.join(elsewhere, 'found.md')));
    await run('locateFile', element('calm'));
    const calm = project().sections[0]?.children[0];
    assert.equal(calm?.file, 'found.md');
    assert.equal(calm?.exists, true);
    assert.equal(read(file('draft', 'found.md')), '# Found\n');
  });

  test('Remove from Project keeps the children', async () => {
    fs.rmSync(file('draft', 'opening.md'));
    await waitFor(() => project().sections[0]?.children[1]?.exists === false);
    await run('removeFromOutline', element('open'));
    assert.equal(draft(), 'calm stor');
    const message = api.messages.at(-1);
    assert.equal(message?.level, 'info');
    assert.equal(
      message?.text,
      "Removed 'Opening' from the project. If its file turns up again, it shows under Unlisted files.",
    );
    assert.ok(fs.existsSync(file('draft', 'the-storm.md')));
  });

  test('unlisted files appear and can be added', async () => {
    fs.writeFileSync(file('draft', 'new-idea.md'), '# New Idea\n');
    fs.writeFileSync(file('draft', 'image.png'), '');
    await waitFor(
      async () => !!find(await tree(), (node) => node.kind === 'unlisted'),
    );
    const group = find(await tree(), (node) => node.kind === 'unlisted');
    assert.equal(group?.label, 'Unlisted files');
    assert.deepEqual(
      group?.children.map((node) => [node.label, node.contextValue]),
      [['new-idea.md', 'unlistedFile']],
    );

    await run('addToOutline', api.unlistedFile(dir, 'draft', 'new-idea.md'));
    const last = project().sections[0]?.children.at(-1);
    assert.equal(last?.file, 'new-idea.md');
    assert.equal(last?.title, 'New Idea');
    assert.equal(
      find(await tree(), (node) => node.kind === 'unlisted'),
      undefined,
    );
  });

  test('a broken manifest keeps the last good outline and shows a problem', async () => {
    const good = read(file('scribbler.yaml'));
    const before = draft();
    const manifestUri = vscode.Uri.file(file('scribbler.yaml'));
    fs.writeFileSync(file('scribbler.yaml'), `${good}sections: [\n`);
    await waitFor(() => project().errors.length > 0);
    assert.equal(draft(), before);
    const diagnostics = vscode.languages.getDiagnostics(manifestUri);
    assert.ok(diagnostics.length > 0);
    assert.ok(
      diagnostics.every((diagnostic) => diagnostic.source === 'Scribbler'),
    );
    assert.match(
      api.messages.at(-1)?.text ?? '',
      /scribbler\.yaml in basic has an error \(line \d+\)/,
    );
    const [first] = await tree();
    assert.equal(first?.kind, 'error');
    assert.equal(first?.command, 'scribbler.openManifest');

    await run('openManifest', element('draft'));
    const editor = vscode.window.activeTextEditor;
    assert.equal(editor?.document.uri.fsPath, manifestUri.fsPath);
    assert.equal(
      editor?.selection.active.line,
      (project().errors[0]?.line ?? 1) - 1,
    );
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');

    // Edits wait until the manifest is fixed.
    await run('moveDown', element('calm'));
    assert.match(
      api.messages.at(-1)?.text ?? '',
      /Fix the errors in scribbler\.yaml first/,
    );

    fs.writeFileSync(file('scribbler.yaml'), good);
    await waitFor(() => project().errors.length === 0);
    assert.equal(vscode.languages.getDiagnostics(manifestUri).length, 0);
  });

  test('the project stays loaded while its manifest is rewritten', async () => {
    let lost = 0;
    const sampler = setInterval(() => {
      if (projectAt(api, dir) === undefined) {
        lost++;
      }
    }, 2);
    try {
      for (let i = 0; i < 20; i++) {
        await run(i % 2 === 0 ? 'moveDown' : 'moveUp', element('calm'));
      }
      await api.idle();
    } finally {
      clearInterval(sampler);
    }
    assert.equal(
      lost,
      0,
      'the project disappeared while the manifest was rewritten',
    );
  });

  test('the project goes and comes with its manifest', async () => {
    const good = read(file('scribbler.yaml'));
    fs.rmSync(file('scribbler.yaml'));
    await waitFor(() => projectAt(api, dir) === undefined);
    fs.writeFileSync(file('scribbler.yaml'), good);
    await waitFor(() => projectAt(api, dir) !== undefined);
  });
});
