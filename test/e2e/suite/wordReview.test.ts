import * as assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  copyFixture,
  findPandoc,
  getApi,
  type OutlineNode,
  read,
  removeFolder,
  rewriteZip,
  type TestApi,
  waitFor,
  zipText,
} from '../helpers';

const ED = 'author="Ed" date="2026-12-09T10:00:00Z"';
const ANNA = 'author="Anna" date="2026-12-09T11:00:00Z"';

/**
 * What the fake editor does to the exported markdown before pandoc makes
 * the reviewed Word file of it: tracked changes and comments as pandoc's
 * spans (no space at a span's edge, which pandoc 3.7 drops), a comment
 * with a reply on the same words, and one edit made without tracking.
 */
const EDITS: [string, string][] = [
  ['The night was dark', `The night was [very]{.insertion ${ED}} dark`],
  [
    'The keeper climbed the stairs.',
    `The keeper [climbed]{.deletion ${ED}}[walked up]{.insertion ${ED}} the stairs.`,
  ],
  [
    'She saw the light[^1]',
    `She saw [Which light?]{.comment-start id="1" ${ED}}[The lighthouse.]{.comment-start id="2" ${ANNA}}the light[]{.comment-end id="1"}[]{.comment-end id="2"}[^1]`,
  ],
  ['The sea lay still', 'The sea lay calm'],
  ['Boats came slowly home', `Boats came [slowly]{.deletion ${ED}} home`],
];

suite('Import Reviewed Word File', () => {
  let api: TestApi;
  let dir: string;
  let pandoc: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const draft = (name: string) => read(file('draft', name));
  /** Runs the command on this project: one of its scribbles shown. */
  const run = async () => {
    const active = vscode.window.activeTextEditor?.document.uri.fsPath ?? '';
    if (!active.startsWith(file('draft'))) {
      await vscode.window.showTextDocument(
        vscode.Uri.file(file('draft', 'harbour.md')),
      );
    }
    await vscode.commands.executeCommand('scribbler.importReviewedWord');
  };
  const exportWith = async (preset: string) => {
    await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'calm.md')),
    );
    api.prompter.queue(`preset:${preset}`);
    await vscode.commands.executeCommand('scribbler.export');
    assert.equal(api.prompter.pending(), 0);
    await closeAllEditors();
  };
  /** A Word file made by pandoc from `markdown`, in the project's build. */
  const docx = (name: string, markdown: string): vscode.Uri => {
    const source = file('exports', `${name}.md`);
    const target = file('exports', `${name}.docx`);
    fs.writeFileSync(source, markdown);
    execFileSync(pandoc, [source, '-o', target]);
    return vscode.Uri.file(target);
  };
  /** The editor's review of the Editor export. */
  const reviewed = (): vscode.Uri => {
    let markdown = read(file('exports', 'editor.md'));
    for (const [from, to] of EDITS) {
      assert.ok(markdown.includes(from), `not exported: ${from}`);
      markdown = markdown.replace(from, to);
    }
    return docx('reviewed', markdown);
  };
  const recordName = () =>
    fs
      .readdirSync(file('.scribbler', 'exports'))
      .find((name) => name.endsWith('-editor.json')) ?? '';
  const snapshot = () =>
    Object.fromEntries(
      ['opening.md', 'the-storm.md', 'calm.md', 'harbour.md'].map((name) => [
        name,
        draft(name),
      ]),
    );

  suiteSetup(async function () {
    const found = findPandoc();
    if (!found) {
      console.log('      pandoc is not installed: skipping reading back');
      this.skip();
    }
    pandoc = found;
    api = await getApi();
    await vscode.workspace
      .getConfiguration('scribbler')
      .update('pandoc.path', pandoc, vscode.ConfigurationTarget.Global);
  });

  suiteTeardown(async () => {
    await vscode.workspace
      .getConfiguration('scribbler')
      .update('pandoc.path', undefined, vscode.ConfigurationTarget.Global);
  });

  setup(async () => {
    dir = copyFixture('reread');
    await addFolder(dir);
    await api.idle();
  });

  teardown(async () => {
    api.review.hook(undefined);
    api.review.planHook(undefined);
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('reads tracked changes, comments and untracked edits back as marks', async () => {
    await exportWith('Editor');
    const before = snapshot();
    const uri = reviewed();
    api.prompter.queue(uri, recordName());
    await run();
    assert.equal(api.prompter.pending(), 0);
    // The record it was made from is picked and marked as the best match.
    const pick = api.prompter.picks.at(-1);
    assert.deepEqual(
      pick?.choices.filter((choice) => choice.current).map((c) => c.id),
      [recordName()],
    );
    assert.equal(
      draft('opening.md'),
      '# Opening\n\nThe night was {++very ++}dark and cold over the harbour.\n\nThe keeper {~~climbed~>walked up~~} the stairs.\n',
    );
    assert.equal(
      draft('the-storm.md'),
      before['the-storm.md']?.replace(
        'She saw the light[^1]',
        'She saw {==the light==}{>>@Ed: Which light?<<}{>>@Anna: The lighthouse.<<}[^1]',
      ),
    );
    assert.equal(
      draft('calm.md'),
      before['calm.md']?.replace(
        'The sea lay still',
        'The sea lay {~~still~>calm~~}',
      ),
    );
    // The deletion overlaps the insertion harbour.md has: listed only.
    assert.equal(draft('harbour.md'), before['harbour.md']);
    const done = api.messages.at(-1);
    assert.equal(
      done?.text,
      'Added 3 changes and 2 comments to 3 scribbles. 1 could not be placed: the report lists it.',
    );
    assert.deepEqual(done?.actions, ['Undo', 'Open Report']);
    // The Review view shows them, the first scribble that got any selected.
    const [selected] = api.review.selection();
    assert.equal(selected?.split('|').at(-1), 'open');
    // Something was not placed, so the report opened by itself.
    const report = api.wordReview().report ?? '';
    assert.match(report, /# The review of reviewed\.docx/);
    assert.match(report, /1 change made without tracking/);
    assert.match(report, /By Ed, Anna/);
    assert.match(report, /### Harbour \(draft\/harbour\.md\)/);
    assert.match(report, /\*\*Deletion\*\* by Ed: "slowly"/);
    assert.match(report, /overlaps a suggested change or comment/);
    await api.pressMessageButton('Undo');
    await waitFor(() => draft('opening.md') === before['opening.md']);
    assert.deepEqual(snapshot(), before);
  });

  test('a comment resolved in Word is left out', async () => {
    await exportWith('Editor');
    const before = snapshot();
    const uri = reviewed();
    // Word marks a resolved comment in commentsExtended.xml, by the paraId
    // of its last paragraph; pandoc reads it as an open one.
    let paras = 0;
    const comments = zipText(uri.fsPath, 'word/comments.xml')
      .replace(/<w:comments /, '<w:comments xmlns:w14="w14" ')
      .replace(/<w:p>/g, () => `<w:p w14:paraId="0000000${++paras}">`);
    assert.equal(paras, 2);
    rewriteZip(uri.fsPath, {
      'word/comments.xml': comments,
      'word/commentsExtended.xml':
        '<?xml version="1.0" encoding="UTF-8"?><w15:commentsEx xmlns:w15="w15"><w15:commentEx w15:paraId="00000001" w15:done="1"/><w15:commentEx w15:paraId="00000002" w15:done="0"/></w15:commentsEx>',
    });
    api.prompter.queue(uri, recordName());
    await run();
    assert.equal(
      draft('the-storm.md'),
      before['the-storm.md']?.replace(
        'She saw the light[^1]',
        'She saw {==the light==}{>>@Anna: The lighthouse.<<}[^1]',
      ),
    );
    assert.equal(
      api.messages.at(-1)?.text,
      'Added 3 changes and 1 comment to 3 scribbles. 1 could not be placed: the report lists it. 1 comment resolved in Word was left out.',
    );
  });

  test('run on the exported file itself, it asks for no file and no export', async () => {
    await exportWith('Editor');
    // An editor who reviews the document where the export put it.
    const uri = vscode.Uri.file(file('exports', 'editor.docx'));
    fs.copyFileSync(reviewed().fsPath, uri.fsPath);
    const listed = (): OutlineNode | undefined =>
      api.exports
        .tree()
        .flatMap((node) => [node, ...node.children])
        .find(
          ({ id, label }) =>
            label === 'editor.docx' &&
            id.includes(vscode.Uri.file(dir).toString()),
        );
    await waitFor(() => listed() !== undefined);
    const element = api.exports.element(listed()?.id ?? '');
    const picks = api.prompter.picks.length;
    // From the Exports view, then from the Explorer.
    for (const arg of [element, uri]) {
      await vscode.commands.executeCommand('scribbler.importReviewedWord', arg);
      assert.equal(api.prompter.pending(), 0);
      assert.match(draft('opening.md'), /The night was \{\+\+very \+\+\}dark/);
      await api.pressMessageButton('Undo');
      await waitFor(() => !draft('opening.md').includes('{++'));
    }
    assert.equal(api.prompter.picks.length, picks);
  });

  test('run on another copy, it still asks which export it was', async () => {
    await exportWith('Editor');
    api.prompter.queue(recordName());
    await vscode.commands.executeCommand(
      'scribbler.importReviewedWord',
      reviewed(),
    );
    assert.equal(api.prompter.pending(), 0);
    assert.equal(api.prompter.picks.at(-1)?.title, 'Import Reviewed Word File');
    assert.match(draft('opening.md'), /\{\+\+very \+\+\}/);

    // The exported file with other text in it: no export is taken for it.
    const uri = vscode.Uri.file(file('exports', 'editor.docx'));
    const other = docx('other', '# Other\n\nNothing of this was exported.\n');
    fs.copyFileSync(other.fsPath, uri.fsPath);
    const picks = api.prompter.picks.length;
    api.prompter.queue(undefined);
    await vscode.commands.executeCommand('scribbler.importReviewedWord', uri);
    assert.equal(api.prompter.picks.length, picks + 1);
  });

  test('an export asks before it replaces a document someone changed', async () => {
    const target = file('exports', 'editor.docx');
    const bytes = () => fs.readFileSync(target);
    const recordCount = () =>
      fs.readdirSync(file('.scribbler', 'exports')).length;
    const asked = () =>
      api.prompter.asked.filter((text) =>
        text.startsWith('exports/editor.docx was changed since'),
      ).length;
    const before = asked();
    await exportWith('Editor');
    // As the export wrote it: no question.
    await exportWith('Editor');
    assert.equal(asked(), before);
    assert.equal(recordCount(), 2);

    fs.copyFileSync(reviewed().fsPath, target);
    const edited = bytes();
    const exportOver = async (...answers: unknown[]) => {
      await vscode.window.showTextDocument(
        vscode.Uri.file(file('draft', 'calm.md')),
      );
      api.prompter.queue('preset:Editor', ...answers);
      await vscode.commands.executeCommand('scribbler.export');
      assert.equal(api.prompter.pending(), 0);
    };
    // Cancelled: nothing is written, the markdown neither.
    fs.writeFileSync(file('exports', 'editor.md'), 'before');
    await exportOver(undefined);
    assert.equal(asked(), before + 1);
    assert.ok(bytes().equals(edited));
    assert.equal(read(file('exports', 'editor.md')), 'before');
    assert.equal(recordCount(), 2);

    // Its review first: it goes into the scribbles, the document stays.
    await exportOver('Import Review First');
    assert.match(draft('opening.md'), /The night was \{\+\+very \+\+\}dark/);
    assert.ok(bytes().equals(edited));

    // Imported, it still asks, without offering the import again.
    await exportOver('Replace');
    assert.equal(asked(), before + 3);
    assert.match(
      api.prompter.details.at(-1) ?? '',
      /^Its review was imported already\./,
    );
    assert.ok(!bytes().equals(edited));
    assert.equal(recordCount(), 3);
    await exportWith('Editor');
    assert.equal(asked(), before + 3);
  });

  test('the same file read back again is noticed, and adds nothing twice', async () => {
    await exportWith('Editor');
    const uri = reviewed();
    api.prompter.queue(uri, recordName());
    await run();
    const once = snapshot();
    const record = JSON.parse(
      read(file('.scribbler', 'exports', recordName())),
    ) as { readBack?: string[] };
    assert.equal(record.readBack?.length, 1);
    api.prompter.queue(uri, recordName(), 'Read Back Again');
    await run();
    assert.equal(api.prompter.pending(), 0);
    assert.match(
      api.prompter.asked.at(-1) ?? '',
      /^reviewed\.docx was read back against this export before\./,
    );
    assert.match(
      api.messages.at(-1)?.text ?? '',
      /^There is nothing to add from reviewed\.docx.* insertions or comments are in the scribbles already/,
    );
    assert.deepEqual(snapshot(), once);
  });

  test('a record pruned while its document is read is not written again', async () => {
    await exportWith('Editor');
    const name = recordName();
    api.review.hook(() => {
      fs.rmSync(file('.scribbler', 'exports', name));
      return Promise.resolve();
    });
    api.prompter.queue(reviewed(), name);
    await run();
    assert.match(draft('opening.md'), /\{\+\+very \+\+\}/);
    assert.deepEqual(fs.readdirSync(file('.scribbler', 'exports')), []);
  });

  test('Undo forgets the file was read back', async () => {
    await exportWith('Editor');
    const uri = reviewed();
    const name = recordName();
    const readBack = () =>
      (
        JSON.parse(read(file('.scribbler', 'exports', name))) as {
          readBack?: string[];
        }
      ).readBack ?? [];
    api.prompter.queue(uri, name);
    await run();
    assert.equal(readBack().length, 1);
    await api.pressMessageButton('Undo');
    await waitFor(() => readBack().length === 0);
    // Read again: no question about reading it before.
    const asked = api.prompter.asked.length;
    api.prompter.queue(uri, name);
    await run();
    assert.equal(api.prompter.pending(), 0);
    assert.ok(
      api.prompter.asked
        .slice(asked)
        .every(
          (text) => !text.includes('read back against this export before'),
        ),
    );
    assert.equal(readBack().length, 1);
  });

  test('scores the records quickly, and only the best ones in full', async () => {
    await exportWith('Editor word');
    await exportWith('Editor');
    await exportWith('Editor');
    api.prompter.queue(reviewed(), undefined);
    await run();
    const details = (api.prompter.picks.at(-1)?.choices ?? []).map(
      (choice) => choice.detail ?? '',
    );
    assert.equal(details.length, 3);
    // Two scored in full, the best of them marked; one only estimated.
    assert.equal(details.filter((d) => d.startsWith('about ')).length, 1);
    assert.equal(details.filter((d) => d.endsWith('(best match)')).length, 1);
    assert.ok(
      !details.find((d) => d.endsWith('(best match)'))?.startsWith('about'),
    );
  });

  test('places what is still there in scribbles changed or renamed since', async () => {
    await exportWith('Editor');
    const uri = reviewed();
    // After the export: one sentence rewritten, calm.md renamed.
    fs.writeFileSync(
      file('draft', 'opening.md'),
      '# Opening\n\nThe night was dark and cold over the harbour.\n\nThe keeper went up the stairs.\n',
    );
    fs.renameSync(file('draft', 'calm.md'), file('draft', 'calm-sea.md'));
    fs.writeFileSync(
      file('scribbler.yaml'),
      read(file('scribbler.yaml')).replace(
        '{ id: calm, file: calm.md }',
        '{ id: calm, file: calm-sea.md }',
      ),
    );
    await waitFor(async () => {
      await api.idle();
      return api
        .projects()
        .some((project) =>
          project.sections.some((section) =>
            section.files.includes('calm-sea.md'),
          ),
        );
    });
    api.prompter.queue(uri, recordName());
    await run();
    assert.equal(
      draft('opening.md'),
      '# Opening\n\nThe night was {++very ++}dark and cold over the harbour.\n\nThe keeper went up the stairs.\n',
    );
    assert.match(draft('calm-sea.md'), /The sea lay \{~~still~>calm~~\}/);
    await api.pressMessageButton('Open Report');
    const report = api.wordReview().report ?? '';
    assert.match(report, /\*\*Substitution\*\* by Ed: "climbed → walked up"/);
    assert.match(report, /The text around it changed since the export\./);
  });

  test('changes to a scribble moved to the Trash since go in the report', async () => {
    await exportWith('Editor');
    const uri = reviewed();
    await vscode.commands.executeCommand(
      'scribbler.moveToTrash',
      api.element(dir, 'calm'),
    );
    await api.idle();
    const trashed = read(file('trash', 'calm.md'));
    api.prompter.queue(uri, recordName());
    await run();
    assert.equal(read(file('trash', 'calm.md')), trashed);
    assert.match(draft('opening.md'), /\{\+\+very \+\+\}dark/);
    await api.pressMessageButton('Open Report');
    const report = api.wordReview().report ?? '';
    assert.match(report, /### Calm \(trash\/calm\.md\)/);
    assert.match(report, /The scribble is in the Trash\./);
  });

  test('says when the document is still open in Word', async () => {
    await exportWith('Editor');
    const uri = reviewed();
    api.prompter.queue(uri, recordName());
    await run();
    assert.doesNotMatch(api.messages.at(-1)?.text ?? '', /open in Word/);
    // What Word keeps next to an open document with a long name.
    fs.writeFileSync(file('exports', '~$viewed.docx'), '');
    const open =
      / reviewed\.docx seems to be open in Word: only saved changes and posted comments were read\.$/;
    api.prompter.queue(uri, recordName(), 'Read Back Again');
    await run();
    assert.equal(api.prompter.pending(), 0);
    assert.match(api.prompter.details.at(-1) ?? '', open);
    assert.match(api.messages.at(-1)?.text ?? '', open);
  });

  test('a Word export coming back unchanged adds nothing', async () => {
    await exportWith('Editor word');
    const before = snapshot();
    const name = fs
      .readdirSync(file('.scribbler', 'exports'))
      .find((entry) => entry.endsWith('-word.json'));
    api.prompter.queue(vscode.Uri.file(file('exports', 'word.docx')), name);
    await run();
    assert.equal(api.prompter.pending(), 0);
    assert.match(
      api.messages.at(-1)?.text ?? '',
      /^There is nothing to add from word\.docx/,
    );
    assert.deepEqual(snapshot(), before);
  });

  test('unsaved edits are saved first, and text typed while it reads is safe', async () => {
    await exportWith('Editor');
    const uri = reviewed();
    const before = snapshot();
    const opening = vscode.Uri.file(file('draft', 'opening.md'));
    const editor = await vscode.window.showTextDocument(opening);
    // As typing does, whatever has the focus.
    const typeAtEnd = async (text: string) => {
      const { document } = editor;
      const edit = new vscode.WorkspaceEdit();
      edit.insert(
        document.uri,
        document.positionAt(document.getText().length),
        text,
      );
      assert.ok(await vscode.workspace.applyEdit(edit));
    };
    await typeAtEnd('Typed before.\n');
    api.prompter.queue(uri, recordName());
    await run();
    const refused = api.messages.at(-1);
    assert.match(refused?.text ?? '', /'Opening' has unsaved changes/);
    assert.deepEqual(refused?.actions, ['Save']);
    assert.deepEqual(snapshot(), before);
    await api.pressMessageButton('Save');
    await waitFor(() => !editor.document.isDirty);
    const saved = draft('opening.md');
    // Typed before it writes: it then writes nothing.
    api.review.hook(() => typeAtEnd('Typed after.\n'));
    api.prompter.queue(uri, recordName());
    await run();
    assert.match(api.messages.at(-1)?.text ?? '', /unsaved changes/);
    assert.equal(draft('opening.md'), saved);
    assert.ok(editor.document.getText().endsWith('Typed after.\n'));
    await vscode.window.showTextDocument(editor.document);
    await vscode.commands.executeCommand('workbench.action.files.revert');
    await waitFor(() => !editor.document.isDirty);
    // Changed on disk before it writes: the same.
    api.review.hook(() => {
      fs.writeFileSync(file('draft', 'opening.md'), `${saved}On disk.\n`);
      return Promise.resolve();
    });
    api.prompter.queue(uri, recordName());
    await run();
    assert.match(
      api.messages.at(-1)?.text ?? '',
      /'Opening' changed while Scribbler was reading the Word file, so Scribbler changed nothing/,
    );
    assert.equal(draft('opening.md'), `${saved}On disk.\n`);
    assert.equal(draft('calm.md'), before['calm.md']);
  });

  test('without a record of a Word export it says what to do first', async () => {
    await run();
    assert.match(
      api.messages.at(-1)?.text ?? '',
      /^Scribbler can only read a Word file back after it exported it/,
    );
    assert.equal(api.prompter.pending(), 0);
  });

  test('records of a newer Scribbler are named as such', async () => {
    const folder = file('.scribbler', 'exports');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(
      path.join(folder, '2026-12-09T10-00-00Z-editor.json'),
      JSON.stringify({ version: 999, time: '2026-12-09T10:00:00Z' }),
    );
    await run();
    assert.match(
      api.messages.at(-1)?.text ?? '',
      /^The record of Word exports in this project was written by a newer version of Scribbler/,
    );
  });

  test('cancelling at any step changes nothing', async () => {
    await exportWith('Editor');
    const uri = reviewed();
    const before = snapshot();
    const count = api.messages.length;
    // The file dialog, the record.
    api.prompter.queue(undefined);
    await run();
    api.prompter.queue(uri, undefined);
    await run();
    // Another document: it asks before reading it back.
    const other = docx(
      'other',
      '# Something else\n\nNothing here was ever exported by this project.\n',
    );
    api.prompter.queue(other, recordName(), undefined);
    await run();
    assert.match(api.prompter.asked.at(-1) ?? '', /^Only \d+% of the words/);
    assert.equal(api.prompter.pending(), 0);
    assert.deepEqual(snapshot(), before);
    assert.equal(api.messages.length, count);
  });

  test('Cancel stops the planning between its steps', async () => {
    await exportWith('Editor');
    const uri = reviewed();
    const before = snapshot();
    const count = api.messages.length;
    const steps: string[] = [];
    api.review.planHook((step) => {
      steps.push(step);
      return step === 'Lining up scribble 2 of 4';
    });
    api.prompter.queue(uri, recordName());
    await run();
    assert.deepEqual(steps, [
      'Reading the export',
      'Lining up the words with the export',
      'Comparing the document with the export',
      'Lining up scribble 1 of 4',
      'Lining up scribble 2 of 4',
    ]);
    assert.deepEqual(snapshot(), before);
    assert.equal(api.messages.length, count);
    // Cancelled while placing, too.
    steps.length = 0;
    api.review.planHook((step) => {
      steps.push(step);
      return step === 'Placing scribble 3 of 4';
    });
    api.prompter.queue(uri, recordName());
    await run();
    assert.equal(steps.at(-1), 'Placing scribble 3 of 4');
    assert.ok(
      steps.includes('Sorting the changes and comments into the scribbles'),
    );
    assert.deepEqual(snapshot(), before);
    assert.equal(api.messages.length, count);
  });

  test('a code block changed in Word goes in the report', async () => {
    const calm = file('draft', 'calm.md');
    fs.writeFileSync(
      calm,
      read(calm).replace(
        '## Morning',
        '```\nlet tide = low;\n```\n\n## Morning',
      ),
    );
    await api.idle();
    await exportWith('Editor');
    const before = snapshot();
    const markdown = read(file('exports', 'editor.md'));
    assert.ok(markdown.includes('let tide = low;'), 'no code exported');
    api.prompter.queue(
      docx('reviewed', markdown.replace('tide = low', 'tide = high')),
      recordName(),
    );
    await run();
    assert.equal(api.prompter.pending(), 0);
    assert.deepEqual(snapshot(), before);
    assert.match(
      api.messages.at(-1)?.text ?? '',
      /^There is nothing to add from reviewed\.docx/,
    );
    const report = api.wordReview().report ?? '';
    assert.match(report, /### Calm \(draft\/calm\.md\)/);
    assert.ok(
      report.includes('**Substitution**: "let tide = low; → let tide = high;"'),
      report,
    );
    assert.match(report, /can't put a mark in code/);
  });

  test('tracked changes in a Word code block are counted, as pandoc drops them', async () => {
    const calm = file('draft', 'calm.md');
    fs.writeFileSync(
      calm,
      read(calm).replace(
        '## Morning',
        '```\nlet tide = low;\n```\n\n## Morning',
      ),
    );
    await api.idle();
    await exportWith('Editor');
    const uri = reviewed();
    // The editor changes `low` to `high` in the code, tracked.
    const xml = zipText(uri.fsPath, 'word/document.xml');
    const run =
      /<w:r>(<w:rPr><w:rStyle w:val="VerbatimChar" \/><\/w:rPr>)<w:t xml:space="preserve">let tide = low;<\/w:t><\/w:r>/;
    const found = run.exec(xml);
    assert.ok(found, 'no code run');
    const style = found[1] ?? '';
    const tracked = (tag: string, text: string, id: number) =>
      `<w:${tag} w:id="${id}" ${ED}><w:r>${style}<w:${tag === 'del' ? 'delText' : 't'}>${text}</w:${tag === 'del' ? 'delText' : 't'}></w:r></w:${tag}>`;
    rewriteZip(uri.fsPath, {
      'word/document.xml': xml.replace(
        run,
        `<w:r>${style}<w:t xml:space="preserve">let tide = </w:t></w:r>${tracked('del', 'low', 901)}${tracked('ins', 'high', 902)}<w:r>${style}<w:t>;</w:t></w:r>`,
      ),
    });
    api.prompter.queue(uri, recordName());
    await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'harbour.md')),
    );
    await vscode.commands.executeCommand('scribbler.importReviewedWord');
    assert.equal(api.prompter.pending(), 0);
    assert.match(
      api.messages.at(-1)?.text ?? '',
      / 2 tracked changes or comments inside code blocks could not be read: pandoc leaves them out\. Look for them in the Word file\.$/,
    );
    assert.match(
      api.wordReview().report ?? '',
      /2 tracked changes or comments inside code blocks could not be read/,
    );
  });
});

suite('Import Reviewed Word File: what pandoc renders', () => {
  let api: TestApi;
  let dir: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);

  suiteSetup(async function () {
    const pandoc = findPandoc();
    if (!pandoc) {
      console.log('      pandoc is not installed: skipping reading back');
      this.skip();
    }
    api = await getApi();
    await vscode.workspace
      .getConfiguration('scribbler')
      .update('pandoc.path', pandoc, vscode.ConfigurationTarget.Global);
  });

  suiteTeardown(async () => {
    await vscode.workspace
      .getConfiguration('scribbler')
      .update('pandoc.path', undefined, vscode.ConfigurationTarget.Global);
  });

  setup(async () => {
    dir = copyFixture('rendered');
    await addFolder(dir);
    await api.idle();
  });

  teardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('citations, a bibliography, captions and numbers add nothing', async () => {
    const opening = vscode.Uri.file(file('draft', 'opening.md'));
    await vscode.window.showTextDocument(opening);
    api.prompter.queue('preset:Rendered');
    await vscode.commands.executeCommand('scribbler.export');
    assert.equal(api.prompter.pending(), 0);
    const docx = file('exports', 'rendered.docx');
    assert.ok(fs.existsSync(docx), 'pandoc wrote no Word file');
    const before = [read(opening.fsPath), read(file('draft', 'harbour.md'))];
    const name = fs.readdirSync(file('.scribbler', 'exports')).at(0);
    api.prompter.queue(vscode.Uri.file(docx), name);
    await vscode.commands.executeCommand('scribbler.importReviewedWord');
    assert.equal(api.prompter.pending(), 0);
    assert.match(
      api.messages.at(-1)?.text ?? '',
      /^There is nothing to add from rendered\.docx/,
    );
    assert.deepEqual(
      [read(opening.fsPath), read(file('draft', 'harbour.md'))],
      before,
    );
  });
});
