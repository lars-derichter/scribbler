import * as assert from 'node:assert/strict';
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

suite('Sections in the word count', () => {
  let api: TestApi;
  let dir: string;

  const run = (command: string, ...args: unknown[]) =>
    vscode.commands.executeCommand(`scribbler.${command}`, ...args);
  const element = (id: string) => api.element(dir, id);
  const manifest = () => read(path.join(dir, 'scribbler.yaml'));
  const lastMessage = () => api.messages.at(-1)?.text ?? '';
  const contextValue = async (id: string) =>
    (await findNode(api, dir, id))?.contextValue;
  /** The project's word count, as the Inspector shows it. */
  const projectWords = async (): Promise<string | undefined> => {
    await api.select(dir, 'draft');
    const state = api.inspector.state();
    return state.kind === 'project' ? state.words : undefined;
  };
  const totalIs = (words: string) =>
    waitFor(async () => (await projectWords()) === words);

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('metadata');
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('without inWordCount only the Draft counts', async () => {
    assert.doesNotMatch(manifest(), /inWordCount/);
    await totalIs('26');
    assert.equal(await contextValue('draft'), 'section counted');
    assert.equal(await contextValue('notes'), 'section');
    assert.equal(await contextValue('trash'), 'section trash');
    assert.match(
      (await findNode(api, dir, 'draft'))?.tooltip ?? '',
      /in the word count/,
    );
  });

  test('Add Section to Word Count adds a section', async () => {
    await run('addSectionToWordCount', element('notes'));
    await api.idle();
    assert.match(manifest(), /^inWordCount: \[draft, notes\]$/m);
    assert.equal(lastMessage(), "Added 'Notes' to the word count");
    await totalIs('30');
    assert.deepEqual(api.inspector.state().counted, ['Draft', 'Notes']);
    await waitFor(
      async () => (await contextValue('notes')) === 'section counted',
    );
  });

  test('from the palette, Remove Section from Word Count asks which section', async () => {
    await api.select(dir, 'sc1');
    api.prompter.queue('draft');
    await run('removeSectionFromWordCount');
    await api.idle();
    assert.equal(api.prompter.pending(), 0);
    assert.deepEqual(
      api.prompter.picks.at(-1)?.choices.map((choice) => choice.label),
      ['Draft', 'Notes'],
    );
    assert.match(manifest(), /^inWordCount: \[notes\]$/m);
    await totalIs('4');
    await waitFor(async () => (await contextValue('draft')) === 'section');
  });

  test('the Trash never counts', async () => {
    await run('addSectionToWordCount', element('trash'));
    assert.equal(lastMessage(), 'The words in the Trash never count.');
    assert.match(manifest(), /^inWordCount: \[notes\]$/m);
  });

  test('Delete Section takes the section out of the word count', async () => {
    api.prompter.queue('Ideas');
    await run('addSection', element('notes'));
    await api.idle();
    await run('addSectionToWordCount', element('ideas'));
    await api.idle();
    assert.match(manifest(), /^inWordCount: \[notes, ideas\]$/m);
    await run('deleteSection', element('ideas'));
    await api.idle();
    assert.doesNotMatch(manifest(), /^ {2}- id: ideas/m);
    assert.match(manifest(), /^inWordCount: \[notes\]$/m);
  });
});
