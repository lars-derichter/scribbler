import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  copyFixture,
  fsPathOf,
  getApi,
  type OutlineNode,
  removeFolder,
  removeTree,
  type TestApi,
  waitFor,
} from '../helpers';

suite('Exports view', () => {
  let api: TestApi;
  let dir: string;
  /** What a click would have opened outside VS Code. */
  let opened: string[];

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const run = (command: string, ...args: unknown[]) =>
    vscode.commands.executeCommand(`scribbler.${command}`, ...args);
  /** The files listed for this project, whatever other projects are open. */
  const files = (): OutlineNode[] =>
    api.exports
      .tree()
      .flatMap((node) => (node.kind === 'project' ? node.children : [node]))
      .filter((node) => node.id.includes(vscode.Uri.file(dir).toString()));
  const names = () => files().map((node) => node.label);
  const listed = (...expected: string[]) =>
    waitFor(() => names().join() === expected.join(), {
      explain: () => `The view lists ${names().join(', ')}`,
    });
  const element = (name: string) =>
    api.exports.element(files().find((node) => node.label === name)?.id ?? '');
  /** A file in exports/, written `age` seconds ago. */
  const write = (name: string, age: number) => {
    const target = file('exports', name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, name);
    const time = Date.now() / 1000 - age;
    fs.utimesSync(target, time, time);
  };

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('export');
    await addFolder(dir);
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  setup(() => {
    opened = [];
    api.exports.openers({
      external: (uri) => {
        opened.push(uri.fsPath);
        return Promise.resolve(true);
      },
    });
    api.messages.length = 0;
  });

  teardown(async () => {
    api.exports.openers(undefined);
    await closeAllEditors();
    await removeTree(file('exports'));
    await listed();
  });

  test('lists the files in exports/, newest first, as they come and go', async () => {
    write('old.md', 300);
    write('novel.docx', 10);
    write('drafts/novel.pdf', 100);
    write('.novel.x1.scribbler-tmp.docx', 0);
    write('~$vel.docx', 0);
    await listed('novel.docx', 'novel.pdf', 'old.md');
    const [docx, pdf, markdown] = files();
    assert.equal(docx?.icon, 'file-text');
    assert.equal(docx?.contextValue, 'export docx');
    assert.match(docx?.ariaLabel ?? '', /^novel\.docx, Word document, /);
    assert.match(pdf?.description ?? '', /^drafts\/ · /);
    assert.equal(markdown?.contextValue, 'export markdown');

    // Written again, it is the newest; deleted elsewhere, it goes.
    write('old.md', 0);
    await listed('old.md', 'novel.docx', 'novel.pdf');
    fs.rmSync(file('exports', 'novel.docx'));
    await listed('old.md', 'novel.pdf');
  });

  test('an export shows up, and its message selects it there', async () => {
    await api.select(dir, 'draft');
    api.prompter.queue('preset:Manuscript');
    await run('export');
    await api.pressMessageButton('Show in Exports View');
    assert.deepEqual(names(), ['manuscript.md']);
    await waitFor(() => api.exports.selection().length === 1);
    assert.deepEqual(api.exports.selection(), [files()[0]?.id]);
  });

  test('a click opens markdown here and the rest in its own program', async () => {
    write('novel.md', 10);
    write('novel.docx', 0);
    await listed('novel.docx', 'novel.md');
    assert.equal(files()[0]?.command, 'scribbler.openExport');
    await run('openExport', element('novel.md'));
    assert.equal(
      vscode.window.activeTextEditor?.document.uri.fsPath,
      fsPathOf(file('exports', 'novel.md')),
    );
    assert.deepEqual(opened, []);
    await run('openExport', element('novel.docx'));
    assert.deepEqual(opened, [fsPathOf(file('exports', 'novel.docx'))]);

    api.exports.openers({ external: () => Promise.resolve(false) });
    await run('openExport', element('novel.docx'));
    const message = api.messages.at(-1);
    assert.match(message?.text ?? '', /^No program opened novel\.docx\./);
    assert.deepEqual(message?.actions, ['Show in Folder']);
  });

  test('Open in Word opens documents in Word', async () => {
    const inWord: string[] = [];
    api.exports.openers({
      word: (uri) => {
        inWord.push(uri.fsPath);
        return Promise.resolve();
      },
    });
    write('novel.md', 10);
    write('novel.docx', 0);
    await listed('novel.docx', 'novel.md');
    const novel = fsPathOf(file('exports', 'novel.docx'));
    // From the view, from the Explorer (with a selection), from the palette.
    await run('openInWord', element('novel.docx'));
    assert.deepEqual(inWord.splice(0), [novel]);
    const uris = ['novel.docx', 'novel.md'].map((name) =>
      vscode.Uri.file(file('exports', name)),
    );
    await run('openInWord', uris[0], uris);
    assert.deepEqual(inWord.splice(0), [novel]);
    await vscode.window.showTextDocument(uris[1] as vscode.Uri);
    api.prompter.queue('novel.docx');
    await run('openInWord');
    assert.deepEqual(
      api.prompter.picks.at(-1)?.choices.map(({ id }) => id),
      ['novel.docx'],
    );
    assert.deepEqual(inWord.splice(0), [novel]);

    // Without Word it says so, and offers what there is.
    api.exports.openers(undefined);
    await run('openInWord', element('novel.docx'));
    const message = api.messages.at(-1);
    assert.equal(
      message?.text,
      'Scribbler did not find Microsoft Word on this computer.',
    );
    assert.deepEqual(message?.actions, ['Open']);
  });

  test('from the palette it asks which export', async () => {
    await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'the-boat.md')),
    );
    await run('openExport');
    assert.match(
      api.messages.at(-1)?.text ?? '',
      /^There are no exports in The Lighthouse/,
    );
    write('drafts/novel.docx', 0);
    api.prompter.queue('drafts/novel.docx');
    await run('openExport');
    assert.equal(api.prompter.pending(), 0);
    assert.equal(api.prompter.picks.at(-1)?.title, 'Open Export');
    assert.deepEqual(opened, [
      fsPathOf(file('exports', 'drafts', 'novel.docx')),
    ]);
  });
});
