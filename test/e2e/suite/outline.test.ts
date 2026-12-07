import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  copyFixture,
  getApi,
  type OutlineNode,
  removeFolder,
  type TestApi,
  waitFor,
} from '../helpers';

function byLabel(nodes: OutlineNode[], label: string): OutlineNode {
  const node = nodes.find((candidate) => candidate.label === label);
  assert.ok(
    node,
    `No outline node '${label}' in ${nodes.map((n) => n.label).join(', ')}`,
  );
  return node;
}

suite('Outline', () => {
  let api: TestApi;

  suiteSetup(async () => {
    api = await getApi();
    await api.idle();
  });

  test('shows the sections of a single project at the root', async () => {
    const root = await api.outline();
    assert.deepEqual(
      root.map((node) => [node.kind, node.label, node.icon, node.collapsible]),
      [
        ['section', 'Draft', 'folder', 'expanded'],
        ['section', 'Notes', 'folder', 'expanded'],
        ['section', 'Trash', 'trash', 'collapsed'],
      ],
    );
  });

  test('shows scribbles with title, file and word count', async () => {
    const draft = byLabel(await api.outline(), 'Draft');
    assert.deepEqual(
      draft.children.map((node) => node.label),
      ['Opening', 'Calm'],
    );
    const opening = byLabel(draft.children, 'Opening');
    assert.equal(opening.icon, 'circle-outline');
    assert.equal(opening.collapsible, 'expanded');
    assert.equal(opening.description, '8 words · 14 total');
    assert.equal(opening.contextValue, 'scribble');
    assert.ok(opening.resourceUri?.endsWith(path.join('draft', 'opening.md')));
    assert.match(opening.tooltip ?? '', /Opening/);
    assert.match(opening.tooltip ?? '', /8 words/);
    assert.match(opening.tooltip ?? '', /draft\/opening\.md$/);
    assert.deepEqual(
      opening.children.map((node) => [node.label, node.collapsible]),
      [['The Storm', 'none']],
    );
  });

  suite('with a second project', () => {
    let dir: string;

    suiteSetup(async () => {
      dir = copyFixture('basic');
      await addFolder(dir);
      await waitFor(async () => (await api.outline()).length === 2);
    });

    suiteTeardown(async () => {
      await removeFolder(dir);
    });

    test('shows one node per project', async () => {
      const root = await api.outline();
      assert.deepEqual(
        root.map((node) => [node.kind, node.label, node.icon]),
        [
          ['project', 'Basic', 'book'],
          ['project', 'Basic', 'book'],
        ],
      );
      assert.deepEqual(
        root[1]?.children.map((node) => node.label),
        ['Draft', 'Notes', 'Trash'],
      );
    });

    test('formats word counts and hides zero', async () => {
      const words = Array.from({ length: 1234 }, () => 'word').join(' ');
      fs.writeFileSync(path.join(dir, 'draft', 'calm.md'), `${words}\n`);
      fs.writeFileSync(path.join(dir, 'draft', 'the-storm.md'), '');
      await vscode.commands.executeCommand('scribbler.refreshOutline');

      const draft = byLabel((await api.outline())[1]?.children ?? [], 'Draft');
      // Without a heading the title comes from the file name.
      const calm = byLabel(draft.children, 'Calm');
      assert.equal(calm.description, '1,234 words');
      const storm = byLabel(
        byLabel(draft.children, 'Opening').children,
        'The storm',
      );
      assert.equal(storm.description, undefined);
    });
  });
});
