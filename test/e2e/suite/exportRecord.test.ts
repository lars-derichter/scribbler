import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  addFolder,
  closeAllEditors,
  copyFixture,
  findPandoc,
  getApi,
  projectAt,
  read,
  removeFolder,
  skipOnWindows,
  type TestApi,
} from '../helpers';

interface Record {
  version: number;
  time: string;
  preset: string | null;
  docx: string;
  critic: string;
  markdown: string;
  scribbles: {
    id: string;
    path: string;
    title: string;
    body: string;
    start: number;
    end: number;
  }[];
  marks: { kind: string; start: number; end: number; text: string }[];
  baseline?: { words?: [string, number, string?][]; problem?: string };
}

suite('Export records', () => {
  let api: TestApi;
  let dir: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const records = () => file('.scribbler', 'exports');
  const recordNames = () =>
    fs.existsSync(records()) ? fs.readdirSync(records()).sort() : [];
  const readRecord = (name: string) =>
    JSON.parse(read(path.join(records(), name))) as Record;
  const exportWith = async (preset: string) => {
    await vscode.window.showTextDocument(
      vscode.Uri.file(file('draft', 'calm.md')),
    );
    api.prompter.queue(`preset:${preset}`);
    await vscode.commands.executeCommand('scribbler.export');
    assert.equal(api.prompter.pending(), 0);
  };

  suiteSetup(async function () {
    if (!findPandoc()) {
      console.log('      pandoc is not installed: skipping export records');
      this.skip();
    }
    api = await getApi();
  });

  setup(async () => {
    dir = copyFixture('reread');
    await addFolder(dir);
  });

  teardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  test('an export to a Word document keeps a record of what went in', async () => {
    await exportWith('Editor');
    assert.ok(fs.existsSync(file('exports', 'editor.docx')));
    const names = recordNames();
    assert.equal(names.length, 1, JSON.stringify(names));
    assert.match(
      names[0] ?? '',
      /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\dZ-editor\.json$/,
    );
    const record = readRecord(names[0] ?? '');
    // Compact: one line.
    assert.equal(
      read(path.join(records(), names[0] ?? ''))
        .trimEnd()
        .split('\n').length,
      1,
    );
    assert.equal(record.version, 2);
    // The document's own words, read back as a reviewed copy is.
    assert.deepEqual(record.baseline?.words?.slice(0, 4), [
      ['Opening', 0],
      ['The', 1],
      ['night', 1],
      ['was', 1],
    ]);
    assert.equal(record.preset, 'Editor');
    assert.equal(record.docx, 'exports/editor.docx');
    assert.equal(record.critic, 'accept');
    assert.equal(record.markdown, read(file('exports', 'editor.md')));
    assert.deepEqual(record.marks, []);
    assert.deepEqual(
      record.scribbles.map(({ id, path: where, title }) => [id, where, title]),
      [
        ['open', 'draft/opening.md', 'Opening'],
        ['stor', 'draft/the-storm.md', 'The Storm'],
        ['calm', 'draft/calm.md', 'Calm'],
        ['harb', 'draft/harbour.md', 'Harbour'],
      ],
    );
    const text = (id: string) => {
      const scribble = record.scribbles.find((entry) => entry.id === id);
      return record.markdown.slice(scribble?.start, scribble?.end);
    };
    assert.equal(
      text('open'),
      '# Opening\n\nThe night was dark and cold over the harbour.\n\nThe keeper climbed the stairs.',
    );
    assert.equal(
      text('harb'),
      '# Harbour\n\nBoats came slowly home one by one.',
    );
    assert.equal(
      record.scribbles.find((entry) => entry.id === 'harb')?.body,
      read(file('draft', 'harbour.md')),
    );
    // The record is no scribble: no section sees it.
    await api.idle();
    const sections = projectAt(api, dir)?.sections ?? [];
    assert.deepEqual(
      sections.map((section) => [section.id, section.files]),
      [
        ['draft', ['calm.md', 'harbour.md', 'opening.md', 'the-storm.md']],
        ['notes', ['characters.md']],
        ['trash', ['cut.md']],
      ],
    );
    assert.match(api.log().join('\n'), /Kept a record of this export in /);
  });

  test('a critic: word export records its tracked changes and comments', async () => {
    await exportWith('Editor word');
    const [name] = recordNames();
    const record = readRecord(name ?? '');
    assert.equal(record.critic, 'word');
    assert.deepEqual(
      record.marks.map((mark) => [
        mark.kind,
        mark.text,
        record.markdown.slice(mark.start, mark.end),
      ]),
      [
        ['insertion', 'slowly ', 'slowly&#32;'],
        ['comment', '', ''],
      ],
    );
    // The tracked insertion the export wrote, as the document has it.
    assert.ok(
      record.baseline?.words?.some(
        ([text, , change]) => text === 'slowly' && change === 'i',
      ),
    );
  });

  test('a document that can not be read back is named in the record', async function () {
    skipOnWindows(
      this,
      'needs a pandoc that writes but can not read: a script, which Windows does not run as a program',
    );
    const real = findPandoc() as string;
    const fake = path.join(
      fs.mkdtempSync(path.join(os.tmpdir(), 'scribbler-pandoc-')),
      'pandoc',
    );
    fs.writeFileSync(
      fake,
      `#!/bin/sh\nfor arg in "$@"; do [ "$arg" = docx ] && { echo "no reading" >&2; exit 3; }; done\nexec '${real}' "$@"\n`,
      { mode: 0o755 },
    );
    const settings = vscode.workspace.getConfiguration('scribbler');
    await settings.update(
      'pandoc.path',
      fake,
      vscode.ConfigurationTarget.Global,
    );
    try {
      await exportWith('Editor');
    } finally {
      await settings.update(
        'pandoc.path',
        undefined,
        vscode.ConfigurationTarget.Global,
      );
      fs.rmSync(path.dirname(fake), { recursive: true, force: true });
    }
    assert.ok(fs.existsSync(file('exports', 'editor.docx')));
    const [name] = recordNames();
    assert.match(
      readRecord(name ?? '').baseline?.problem ?? '',
      /^Pandoc could not read exports\/editor\.docx \(exit code 3\)/,
    );
    assert.match(
      api.log().join('\n'),
      /could not read exports\/editor\.docx back/,
    );
  });

  test('keeps the ten newest records of a document', async () => {
    fs.mkdirSync(records(), { recursive: true });
    const old = (day: number, docx: string, stem: string) => {
      const time = `2026-01-${String(day).padStart(2, '0')}T10:00:00Z`;
      const name = `${time.replace(/:/g, '-')}-${stem}.json`;
      fs.writeFileSync(
        path.join(records(), name),
        JSON.stringify({
          version: 1,
          time,
          preset: 'Editor',
          docx,
          critic: 'accept',
          markdown: '',
          scribbles: [],
          marks: [],
        }),
      );
      return name;
    };
    const editor = Array.from({ length: 10 }, (_, i) =>
      old(i + 1, 'exports/editor.docx', 'editor'),
    );
    const elsewhere = old(1, 'other/editor.docx', 'editor-2');
    fs.writeFileSync(path.join(records(), 'notes.txt'), 'not a record');
    await exportWith('Editor');
    const names = recordNames();
    assert.equal(names.length, 12, JSON.stringify(names));
    assert.ok(!names.includes(editor[0] ?? ''), 'the oldest record stays');
    assert.ok(names.includes(editor[1] ?? ''));
    assert.ok(names.includes(elsewhere), 'another document lost its record');
    assert.ok(names.includes('notes.txt'));
  });

  test('a record names its document one way however the preset spells it', async () => {
    // Opened again with the preset changed, so the export reads it.
    await removeFolder(dir);
    fs.writeFileSync(
      file('scribbler.yaml'),
      read(file('scribbler.yaml')).replace(
        '[-o, exports/editor.docx]',
        '[-o, ./exports/../exports/editor.docx]',
      ),
    );
    await addFolder(dir);
    await exportWith('Editor');
    assert.match(
      api.log().join('\n'),
      /-o \.\/exports\/\.\.\/exports\/editor\.docx/,
    );
    const [name] = recordNames();
    assert.equal(readRecord(name ?? '').docx, 'exports/editor.docx');
  });

  test('an export without a Word document keeps no record', async () => {
    await exportWith('Markdown');
    assert.ok(fs.existsSync(file('exports', 'book.md')));
    assert.ok(!fs.existsSync(file('.scribbler')));
  });

  test('a record that cannot be written does not fail the export', async () => {
    // A file where the folder should be.
    fs.writeFileSync(file('.scribbler'), 'in the way');
    await exportWith('Editor');
    assert.ok(fs.existsSync(file('exports', 'editor.docx')));
    assert.match(
      api.messages.at(-1)?.text ?? '',
      /pandoc wrote exports\/editor\.docx$/,
    );
    assert.ok(api.messages.at(-1)?.actions?.includes('Show Details'));
    assert.match(
      api.log().join('\n'),
      /could not keep a record of this export, so exports\/editor\.docx can't be read back after review/,
    );
  });
});
