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
  read,
  removeFolder,
  type TestApi,
  waitFor,
  zipText,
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
  const book = () => read(file('exports', 'book.md'));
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

  const setting = (key: string, value: string | boolean | undefined) =>
    vscode.workspace
      .getConfiguration('scribbler')
      .update(key, value, vscode.ConfigurationTarget.Global);

  test('a preset without critic asks, and Keep the marks keeps them', async () => {
    const compiles = api.compiles();
    await exportWith('preset:Book', 'keep', 'once');
    // The compile that counted the marks was the export.
    assert.equal(api.compiles() - compiles, 1);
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

    // Only this time: the next export asks again, and compiles again for
    // the answer.
    const again = api.compiles();
    await exportWith('preset:Book', 'reject', 'once');
    assert.equal(api.compiles() - again, 2);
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
      / {2}- name: Book\n {4}select: \[draft\]\n {4}output: exports\/book\.md\n {4}critic: accept\n/,
    );
    await api.idle();
    fs.rmSync(file('exports'), { recursive: true, force: true });
    await exportWith('preset:Book');
    assert.match(book(), /The night was very dark and cold\./);
  });

  test('cancelling either question cancels the export', async () => {
    await exportWith('preset:Book', undefined);
    assert.equal(fs.existsSync(file('exports', 'book.md')), false);
    await exportWith('preset:Book', 'accept', undefined);
    assert.equal(fs.existsSync(file('exports', 'book.md')), false);
    // Only 'Book accepted' sets it.
    assert.equal(manifest().match(/critic:/g)?.length, 1);
  });

  test('a preset that sets critic asks nothing, and says what it did', async () => {
    await exportWith('preset:Book accepted');
    assert.match(
      read(file('exports', 'accepted.md')),
      /The night was very dark and cold\./,
    );
    assert.ok(
      api
        .log()
        .includes('info: Accepted 5 suggested changes and left out 2 comments'),
    );
  });

  test('an export without marks asks nothing', async () => {
    const compiles = api.compiles();
    await exportWith('preset:Plain');
    assert.equal(api.compiles() - compiles, 1);
    assert.match(read(file('exports', 'plain.md')), /Nothing to review/);
    assert.equal(asked().length, 1);
  });

  test('an export without a preset asks, without offering to save', async () => {
    api.prompter.queue('markdown', 'calm', 'reject');
    await run('exportSelection', api.element(dir, 'calm'), [
      api.element(dir, 'calm'),
    ]);
    assert.equal(api.prompter.pending(), 0);
    assert.equal(api.prompter.picks.at(-1)?.title, 'Export Selection');
    const text = read(file('exports', 'calm.md'));
    assert.match(text, /The sea lay still\.\n/);
    assert.match(text, /A line to cut here and there\./);
    assert.doesNotMatch(manifest(), /Selection/);
  });

  test('marks kept in markdown are asked about again for a Word preset', async () => {
    api.prompter.queue('markdown', 'calm', 'keep');
    await run('exportSelection', api.element(dir, 'calm'), [
      api.element(dir, 'calm'),
    ]);
    api.prompter.queue('Calm in Word', 'docx');
    await api.pressMessageButton('Save as Preset…');
    await waitFor(() => manifest().includes('Calm in Word'));
    assert.equal(api.prompter.pending(), 0);
    assert.doesNotMatch(manifest(), /critic: keep/);
  });

  test('critic: word needs a pandoc step that writes a .docx', async () => {
    fs.writeFileSync(
      file('scribbler.yaml'),
      manifest().replace(
        'output: exports/book.md\n',
        'output: exports/book.md\n    critic: word\n',
      ),
    );
    await waitFor(() =>
      (api.projects().find((p) => p.folder === dir)?.errors ?? []).some(
        (error) =>
          error.message ===
          "Export preset 'Book' has critic: word, which needs a pandoc step that writes a .docx file, such as pandoc: { args: [-o, exports/book.docx] }",
      ),
    );
    await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'plain.md')),
    );
    api.prompter.queue('preset:Book');
    await run('export');
    assert.equal(
      api.messages.at(-1)?.text,
      'Fix the errors in scribbler.yaml first, then export again.',
    );
    assert.equal(fs.existsSync(file('exports', 'book.md')), false);
  });

  test('Word tracked changes read back with pandoc', async function () {
    const pandoc = findPandoc();
    if (!pandoc) {
      console.log('      pandoc is not installed: skipping the Word test');
      this.skip();
    }
    await setting('pandoc.path', pandoc);
    await setting('review.author', 'Tester');
    // A link and citations in marks: a span's brackets must not read as
    // a wikilink, and the link stays a link.
    fs.writeFileSync(
      file('draft', 'plain.md'),
      '# Plain\n\nSee {++[[Calm]]++}, as {++[@key]++} and {~~[@a]~>[@b]~~} say.\n',
    );
    await api.idle();
    try {
      await exportWith('preset:Book docx', 'word', 'once');
      const choices = api.prompter.picks.at(-2)?.choices.map((c) => c.id);
      // Not 'keep': Word would show the marks' braces as text.
      assert.deepEqual(choices, ['word', 'accept', 'reject']);
      assert.ok(
        api
          .log()
          .includes(
            'info: Made Word tracked changes and comments of 8 suggested changes and 2 comments',
          ),
      );
      const text = execFileSync(
        pandoc,
        [
          file('exports', 'book.docx'),
          '-t',
          'markdown',
          '--track-changes=all',
          '--wrap=none',
        ],
        { encoding: 'utf8' },
      );
      // How pandoc prints what it reads back differs between versions
      // (3.7 says id, 3.14 comment-id; 3.7 drops spaces at the edges of a
      // span), so this only checks the spans, their authors and text.
      const by = (author: string) =>
        `author="${author}" date="\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\dZ"`;
      const id = '(?:comment-)?id="\\d+"';
      for (const pattern of [
        `The night was \\[very ?\\]\\{\\.insertion ${by('Tester')}\\} ?dark`,
        `\\[quite ?\\]\\{\\.deletion ${by('Tester')}\\} ?cold`,
        `The \\[wind\\]\\{\\.deletion ${by('Tester')}\\}\\[gale\\]\\{\\.insertion ${by('Tester')}\\}`,
        `\\[Which light\\?\\]\\{\\.comment-start ${id} ${by('Ed')}\\}the light\\[\\]\\{\\.comment-end ${id}\\}`,
        `\\[Add a scene here\\]\\{\\.comment-start ${id} ${by('Tester')}\\}`,
        `See \\[\\[Calm\\]\\(#calm\\)\\]\\{\\.insertion ${by('Tester')}\\}`,
      ]) {
        assert.match(text, new RegExp(pattern), text);
      }

      // What Word shows, exactly, whatever the pandoc version: the text of
      // each tracked change and comment, spaces included.
      const docx = file('exports', 'book.docx');
      const xml = zipText(docx, 'word/document.xml');
      const changes = (tag: 'ins' | 'del', textTag: string) =>
        [
          ...xml.matchAll(
            new RegExp(
              `<w:${tag}\\b[^>]*w:author="([^"]*)"[^>]*>([\\s\\S]*?)</w:${tag}>`,
              'g',
            ),
          ),
        ].map((match) => [
          match[1],
          [
            ...(match[2] ?? '').matchAll(
              new RegExp(`<w:${textTag}\\b[^>]*>([^<]*)</w:${textTag}>`, 'g'),
            ),
          ]
            .map((run) => run[1])
            .join(''),
        ]);
      assert.deepEqual(changes('ins', 't'), [
        ['Tester', 'very '],
        ['Tester', 'gale'],
        ['Tester', 'one to add'],
        ['Tester', 'Calm'],
        ['Tester', '[@key]'],
        ['Tester', '[@b]'],
      ]);
      assert.deepEqual(changes('del', 'delText'), [
        ['Tester', 'quite '],
        ['Tester', 'wind'],
        ['Tester', 'to cut'],
        ['Tester', '[@a]'],
      ]);
      assert.match(xml, /<w:ins\b[^>]*><w:hyperlink w:anchor="_?calm"/);
      assert.doesNotMatch(xml, /\{\.insertion|\{\.deletion/);
      const comments = [
        ...zipText(docx, 'word/comments.xml').matchAll(
          /<w:comment\b[^>]*w:author="([^"]*)"[^>]*>([\s\S]*?)<\/w:comment>/g,
        ),
      ].map((match) => [
        match[1],
        [...(match[2] ?? '').matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g)]
          .map((run) => run[1])
          .join(''),
      ]);
      assert.deepEqual(comments, [
        ['Ed', 'Which light?'],
        ['Tester', 'Add a scene here'],
      ]);
      // The comment covers the highlighted text.
      assert.match(
        xml,
        /<w:commentRangeStart w:id="(\d+)"\s*\/>(?:(?!commentRangeEnd)[\s\S])*>the light<(?:(?!commentRangeEnd)[\s\S])*<w:commentRangeEnd w:id="\1"\s*\/>/,
      );

      // Without the setting, the name git writes on save points.
      await setting('review.author', undefined);
      await exportWith('preset:Book docx', 'word', 'once');
      assert.match(
        read(file('exports', 'book-docx.md')),
        /\[very&#32;\]\{\.insertion author="Scribbler Test" date="/,
      );

      // Without git either: an unknown author, which Word needs and
      // pandoc reads back.
      await setting('git.enabled', false);
      await exportWith('preset:Book docx', 'word', 'once');
      const unknown = execFileSync(
        pandoc,
        [docx, '-t', 'markdown', '--track-changes=all', '--wrap=none'],
        { encoding: 'utf8' },
      );
      for (const pattern of [
        `\\[very ?\\]\\{\\.insertion ${by('Unknown')}\\}`,
        `\\[quite ?\\]\\{\\.deletion ${by('Unknown')}\\}`,
        `\\[Add a scene here\\]\\{\\.comment-start ${id} ${by('Unknown')}\\}`,
        `\\[Which light\\?\\]\\{\\.comment-start ${id} ${by('Ed')}\\}`,
      ]) {
        assert.match(unknown, new RegExp(pattern), unknown);
      }
      assert.match(
        zipText(docx, 'word/comments.xml'),
        /<w:comment\b[^>]*w:author="Unknown"/,
      );
    } finally {
      await setting('git.enabled', undefined);
      await setting('review.author', undefined);
      await setting('pandoc.path', undefined);
    }
  });
});
