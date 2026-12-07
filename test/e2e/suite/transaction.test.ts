import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  copyFixture,
  getApi,
  read,
  removeFolder,
  type TestApi,
} from '../helpers';

suite('Outline edits and changes on disk meanwhile', () => {
  let api: TestApi;
  let dir: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const lastMessage = () => api.messages[api.messages.length - 1];
  const long = '# Long Chapter\n\nIntro text.\n\n## First Part\n\nOne.\n';
  /** Splits long.md at its level 2 headings into children. */
  const split = async () => {
    api.prompter.queue('2', 'children');
    await vscode.commands.executeCommand(
      'scribbler.splitByHeadings',
      api.element(dir, 'long'),
    );
    assert.equal(api.prompter.pending(), 0);
    await api.idle();
  };

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('split');
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    api.failWrites(undefined);
    await closeAllEditors();
    await removeFolder(dir);
  });

  setup(async () => {
    fs.writeFileSync(file('draft', 'long.md'), long);
    await api.idle();
  });

  test('scribbler.yaml changed during the edit is not overwritten', async () => {
    const manifest = file('scribbler.yaml');
    const changed = `${read(manifest)}# Written by another window.\n`;
    // While the split writes long.md, another program writes the manifest.
    api.failWrites((written) => {
      if (written.endsWith('long.md')) {
        fs.writeFileSync(manifest, changed);
      }
      return false;
    });
    try {
      await split();
    } finally {
      api.failWrites(undefined);
    }
    assert.equal(read(manifest), changed);
    assert.equal(read(file('draft', 'long.md')), long);
    assert.equal(fs.existsSync(file('draft', 'first-part.md')), false);
    assert.equal(
      lastMessage()?.text,
      'scribbler.yaml changed on disk in the meantime. Try again; Scribbler changed nothing.',
    );
  });

  test('a rollback leaves a file alone that changed after the edit wrote it', async () => {
    const manifest = file('scribbler.yaml');
    const before = read(manifest);
    const newer = '# Long Chapter\n\nWritten in another editor.\n';
    // The manifest cannot be written; just before that, another program
    // writes long.md, which the split has rewritten already.
    api.failWrites((written) => {
      if (written.endsWith('scribbler.yaml')) {
        fs.writeFileSync(file('draft', 'long.md'), newer);
        return true;
      }
      return false;
    });
    try {
      await split();
    } finally {
      api.failWrites(undefined);
    }
    assert.equal(read(file('draft', 'long.md')), newer);
    assert.equal(read(manifest), before);
    assert.equal(
      read(file('draft', 'first-part.md')),
      '# First Part\n\nOne.\n',
    );
    assert.equal(
      lastMessage()?.text,
      'Scribbler could not finish this change (Could not write scribbler.yaml) and could not undo all of it: draft/long.md changed after Scribbler wrote it, so Scribbler left it as it is; the new file draft/first-part.md stays, so no text is lost: it holds the rest of the text. Check these files before you go on; the outline was not changed.',
    );
  });

  test('a new file another program creates at the same moment is not overwritten', async () => {
    // The test before leaves its new file behind, as it should.
    fs.rmSync(file('draft', 'first-part.md'), { force: true });
    await api.idle();
    const theirs = '# Theirs\n\nWritten by another program.\n';
    // Right before the split creates first-part.md, another program does.
    api.failWrites((written) => {
      if (written.endsWith('first-part.md')) {
        fs.writeFileSync(file('draft', 'first-part.md'), theirs);
      }
      return false;
    });
    try {
      await split();
    } finally {
      api.failWrites(undefined);
    }
    assert.equal(read(file('draft', 'first-part.md')), theirs);
    assert.equal(read(file('draft', 'long.md')), long);
    assert.match(
      lastMessage()?.text ?? '',
      /first-part\.md appeared on disk while Scribbler was creating it, so Scribbler left it as it is\. Try again\.$/,
    );
    fs.rmSync(file('draft', 'first-part.md'));
  });
});
