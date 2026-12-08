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

const QUESTION =
  'The text holds 5 suggested changes and 2 comments. What should the export make of them?';

suite('Export CriticMarkup', () => {
  let api: TestApi;
  let dir: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const run = (command: string, ...args: unknown[]) =>
    vscode.commands.executeCommand(`scribbler.${command}`, ...args);
  /** Export… with these answers queued; checks that all were used. */
  const exportWith = async (...answers: unknown[]) => {
    // Export… acts on the project of the active editor: the test
    // workspace holds another project.
    await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'plain.md')),
    );
    api.prompter.queue(...answers);
    await run('export');
    assert.equal(
      api.prompter.pending(),
      0,
      `unused answers; asked ${JSON.stringify(asked())}, last message ${JSON.stringify(api.messages.at(-1))}`,
    );
  };
  const manifest = () => read(file('scribbler.yaml'));
  const book = () => read(file('build', 'book.md'));
  /** The questions asked since the test began. */
  let askedBefore = 0;
  const asked = () => api.prompter.asked.slice(askedBefore);

  suiteSetup(async () => {
    api = await getApi();
  });

  // Every test gets a project of its own: some change its manifest.
  setup(async () => {
    dir = copyFixture('review');
    await addFolder(dir);
    askedBefore = api.prompter.asked.length;
  });

  teardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('a preset without critic asks, and Keep the marks keeps them', async () => {
    await exportWith('preset:Book', 'keep', 'once');
    const question = api.prompter.picks.at(-2);
    assert.equal(question?.title, "Export 'Book'");
    assert.deepEqual(
      question?.choices.map((choice) => [choice.id, choice.label]),
      [
        ['accept', 'Accept all changes'],
        ['reject', 'Reject all changes'],
        ['keep', 'Keep the marks'],
      ],
    );
    assert.equal(asked()[1], QUESTION);
    assert.match(book(), /The night was \{\+\+very \+\+\}dark/);
    // Only 'Book accepted' sets it.
    assert.equal(manifest().match(/critic:/g)?.length, 1);
    assert.ok(
      api
        .log()
        .includes(
          'info: Kept 5 suggested changes and 2 comments as CriticMarkup',
        ),
    );

    // Only this time: the next export asks again.
    await exportWith('preset:Book', 'reject', 'once');
    assert.match(book(), /The night was dark and quite cold\./);
    assert.match(book(), /A line to cut here and there\./);
    assert.doesNotMatch(book(), /\{>>|\{==/);
  });

  test('Accept all changes, saved in the preset, is not asked again', async () => {
    await exportWith('preset:Book', 'accept', 'save');
    assert.match(book(), /The night was very dark and cold\./);
    assert.match(book(), /She saw the light at last\./);
    assert.match(
      manifest(),
      / {2}- name: Book\n {4}select: \[draft\]\n {4}output: build\/book\.md\n {4}critic: accept\n/,
    );
    await api.idle();
    fs.rmSync(file('build'), { recursive: true, force: true });
    await exportWith('preset:Book');
    assert.match(book(), /The night was very dark and cold\./);
  });

  test('cancelling either question cancels the export', async () => {
    await exportWith('preset:Book', undefined);
    assert.equal(fs.existsSync(file('build', 'book.md')), false);
    await exportWith('preset:Book', 'accept', undefined);
    assert.equal(fs.existsSync(file('build', 'book.md')), false);
    // Only 'Book accepted' sets it.
    assert.equal(manifest().match(/critic:/g)?.length, 1);
  });

  test('a preset that sets critic asks nothing, and says what it did', async () => {
    await exportWith('preset:Book accepted');
    assert.match(
      read(file('build', 'accepted.md')),
      /The night was very dark and cold\./,
    );
    assert.ok(
      api
        .log()
        .includes('info: Accepted 5 suggested changes and left out 2 comments'),
    );
  });

  test('an export without marks asks nothing', async () => {
    await exportWith('preset:Plain');
    assert.match(read(file('build', 'plain.md')), /Nothing to review/);
    assert.equal(asked().length, 1);
  });

  test('an export without a preset asks, without offering to save', async () => {
    const output = vscode.Uri.file(file('out', 'calm.md'));
    api.prompter.queue(output, 'reject');
    await run('exportSelection', api.element(dir, 'calm'), [
      api.element(dir, 'calm'),
    ]);
    assert.equal(api.prompter.pending(), 0);
    assert.equal(api.prompter.picks.at(-1)?.title, 'Export Selection');
    const text = read(output.fsPath);
    assert.match(text, /The sea lay still\.\n/);
    assert.match(text, /A line to cut here and there\./);
    assert.doesNotMatch(manifest(), /Selection/);
  });
});
