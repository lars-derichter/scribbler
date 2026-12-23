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
  golden,
  read,
  removeFolder,
  skipOnWindows,
  skipWithoutLinks,
  type TestApi,
  waitFor,
} from '../helpers';

suite('Export', () => {
  let api: TestApi;
  let dir: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const element = (id: string) => api.element(dir, id);
  const lastMessage = () => api.messages[api.messages.length - 1];
  const run = (command: string, ...args: unknown[]) =>
    vscode.commands.executeCommand(`scribbler.${command}`, ...args);
  /** Export… with these answers queued; checks that all were used. */
  const exportWith = async (...answers: unknown[]) => {
    api.prompter.queue(...answers);
    await run('export');
    assert.equal(api.prompter.pending(), 0, 'unused answers');
  };
  const lastPick = () => api.prompter.picks[api.prompter.picks.length - 1];
  /**
   * Waits until Export… offers the preset `name`: VS Code reports a
   * scribbler.yaml written from outside a moment later, and only then does
   * `api.idle()` know of a reload to wait for.
   */
  const presetOffered = (name: string) =>
    waitFor(async () => {
      await exportWith(undefined);
      return !!lastPick()?.choices.some(({ id }) => id === `preset:${name}`);
    }, 15_000);
  /** Removes exports/, so no test passes on a file an earlier one wrote. */
  const clearExports = () =>
    fs.rmSync(file('exports'), { recursive: true, force: true });

  suiteSetup(async () => {
    api = await getApi();
    dir = copyFixture('export');
    await addFolder(dir);
    await run('outline.focus');
  });

  suiteTeardown(async () => {
    await closeAllEditors();
    await removeFolder(dir);
  });

  setup(async () => {
    // Export… from the palette acts on the project of the outline's
    // selection.
    await closeAllEditors();
    await api.select(dir, 'draft');
    // No test may read a message an earlier one left.
    api.messages.length = 0;
  });

  test('a preset writes the golden output and reports what it did', async () => {
    clearExports();
    await exportWith('preset:Manuscript');
    assert.equal(
      read(file('exports', 'manuscript.md')),
      golden('manuscript.md'),
    );
    const message = lastMessage();
    assert.equal(
      message?.text,
      'Exported 5 scribbles (44 words) to exports/manuscript.md',
    );
    assert.deepEqual(message?.actions, [
      'Open',
      'Show in Exports View',
      'Show Details',
    ]);
    assert.deepEqual(api.lastExport()?.result.stats.skipped, [
      { id: 'cut', reason: 'excluded' },
    ]);
  });

  test('the quick pick lists presets, last export and ad hoc exports', async () => {
    await exportWith('preset:Manuscript');
    await exportWith(undefined);
    const choices = lastPick()?.choices ?? [];
    assert.equal(choices[0]?.label, 'Run Last Export Again');
    assert.equal(choices[0]?.description, 'Manuscript');
    const preset = choices.find((choice) => choice.label === 'Manuscript');
    assert.equal(preset?.description, 'exports/manuscript.md');
    const docx = choices.find((choice) => choice.label === 'Manuscript docx');
    assert.equal(
      (docx as { detail?: string } | undefined)?.detail,
      'Draft · then pandoc',
    );
    assert.deepEqual(
      choices.slice(-2).map((choice) => choice.label),
      ['Export Sections…', 'New Export Preset…'],
    );
  });

  test('New Export Preset saves the preset and runs it', async () => {
    clearExports();
    const manifest = read(file('scribbler.yaml'));
    try {
      await exportWith(
        '$newPreset',
        'Full manuscript',
        ['draft', 'notes'],
        'markdown',
      );
      await api.idle();
      assert.match(
        read(file('scribbler.yaml')),
        /- name: Full manuscript\n\s+select: \[draft, notes\]\n\s+output: exports\/full-manuscript\.md\n/,
      );
      assert.ok(fs.existsSync(file('exports', 'full-manuscript.md')));
      assert.equal(api.lastExport()?.result.stats.scribbles, 5);

      // A name that gives a file another preset has gets its own.
      await exportWith('$newPreset', 'Full Manuscript!', ['draft'], 'markdown');
      await api.idle();
      assert.ok(fs.existsSync(file('exports', 'full-manuscript-2.md')));
    } finally {
      fs.writeFileSync(file('scribbler.yaml'), manifest);
      await api.idle();
    }
  });

  test('Run Last Export Again writes again, with unsaved text', async () => {
    await exportWith('preset:Manuscript');
    clearExports();
    const document = await vscode.workspace.openTextDocument(
      file('draft', 'the-storm.md'),
    );
    const editor = await vscode.window.showTextDocument(document);
    await editor.edit((edit) =>
      edit.insert(new vscode.Position(2, 0), 'Unsaved words here.\n\n'),
    );
    await exportWith('$last');
    assert.match(
      read(file('exports', 'manuscript.md')),
      /## The Storm\n\nUnsaved words here\.\n\nThree days of wind\.\n$/,
    );
    await vscode.commands.executeCommand(
      'workbench.action.revertAndCloseActiveEditor',
    );
  });

  test('a preset can not write into a section folder', async () => {
    await exportWith('preset:Into the draft');
    assert.match(
      lastMessage()?.text ?? '',
      /^The export preset 'Into the draft' writes to draft\/compiled\.md, but every export goes into exports\//,
    );
    assert.equal(fs.existsSync(file('draft', 'compiled.md')), false);
  });

  test('a preset writes only markdown, never under a dot folder', async () => {
    await exportWith('preset:Into git');
    assert.match(lastMessage()?.text ?? '', /must be a markdown file/);
    assert.equal(fs.existsSync(file('.git', 'config')), false);
    await exportWith('preset:Hidden folder');
    assert.match(
      lastMessage()?.text ?? '',
      /can't be in a folder or file whose name starts with a dot/,
    );
    assert.equal(fs.existsSync(file('.vscode')), false);
  });

  test('a preset cannot write through a link out of the project', async function () {
    skipWithoutLinks(this);
    const outside = fs.mkdtempSync(
      path.join(os.tmpdir(), 'scribbler-outside-'),
    );
    clearExports();
    fs.mkdirSync(file('exports'));
    fs.symlinkSync(outside, file('exports', 'linked'), 'dir');
    try {
      await exportWith('preset:Through a link');
      assert.match(
        lastMessage()?.text ?? '',
        /leads outside the project folder through a link/,
      );
      assert.deepEqual(fs.readdirSync(outside), []);
    } finally {
      fs.rmSync(file('exports', 'linked'));
    }
  });

  test('a preset cannot write into a section folder through a link', async function () {
    skipWithoutLinks(this);
    clearExports();
    fs.symlinkSync('draft', file('exports'), 'dir');
    try {
      await exportWith('preset:Manuscript');
      assert.equal(
        lastMessage()?.text,
        "The output of the export preset 'Manuscript' (exports/manuscript.md) leads to draft/manuscript.md through a link. The export can't go into draft/, the folder of the section Draft: it would show up there as an unlisted scribble. Choose another output path, such as exports/export.md.",
      );
      assert.equal(fs.existsSync(file('draft', 'manuscript.md')), false);
    } finally {
      fs.rmSync(file('exports'));
    }
  });

  test('a link to a folder that does not exist yet counts where it leads', async function () {
    skipWithoutLinks(this);
    clearExports();
    const outside = fs.mkdtempSync(
      path.join(os.tmpdir(), 'scribbler-outside-'),
    );
    fs.symlinkSync(path.join(outside, 'later'), file('exports'), 'dir');
    try {
      await exportWith('preset:Manuscript');
      assert.match(
        lastMessage()?.text ?? '',
        /leads outside the project folder through a link/,
      );
      assert.deepEqual(fs.readdirSync(outside), []);
    } finally {
      fs.rmSync(file('exports'));
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  test('a link loop on the way is refused with a message', async function () {
    skipWithoutLinks(this);
    clearExports();
    fs.symlinkSync('exports', file('exports'), 'dir');
    try {
      await exportWith('preset:Manuscript');
      assert.equal(
        lastMessage()?.text,
        "The output of the export preset 'Manuscript' (exports/manuscript.md) goes through links that lead in a loop. Choose a folder inside the project, such as exports/.",
      );
    } finally {
      fs.rmSync(file('exports'));
    }
  });

  test('a preset replaces a link at its output, not what it leads to', async function () {
    skipWithoutLinks(this);
    clearExports();
    fs.mkdirSync(file('exports'));
    const scene = read(file('draft', 'the-boat.md'));
    fs.symlinkSync(
      path.join('..', 'draft', 'the-boat.md'),
      file('exports', 'manuscript.md'),
    );
    await exportWith('preset:Manuscript');
    assert.equal(read(file('draft', 'the-boat.md')), scene);
    assert.equal(fs.lstatSync(file('exports', 'manuscript.md')).isFile(), true);
    assert.equal(
      read(file('exports', 'manuscript.md')),
      golden('manuscript.md'),
    );
  });

  test('an outline edit during an export does not mix versions', async () => {
    clearExports();
    const storm = file('draft', 'the-storm.md');
    const before = read(storm);
    api.exportHook(async () => {
      // Between reading the project and compiling: a scene goes to the
      // Trash and another changes on disk.
      api.exportHook(undefined);
      await run('moveToTrash', element('sc2'), [element('sc2')]);
      fs.writeFileSync(storm, before.replace('Three days', 'Four days'));
      await api.idle();
    });
    try {
      await exportWith('preset:Manuscript');
      assert.equal(
        read(file('exports', 'manuscript.md')),
        golden('manuscript.md'),
      );
    } finally {
      api.exportHook(undefined);
      fs.writeFileSync(storm, before);
      await run('restoreFromTrash', element('sc2'), [element('sc2')]);
      await api.idle();
    }
  });

  test('an export started later is published later, checks or not', async () => {
    clearExports();
    const storm = file('draft', 'the-storm.md');
    const before = read(storm);
    let second: Thenable<unknown> | undefined;
    api.exportHook(async () => {
      // The first export has read the project. A second one starts with
      // newer text and may finish its checks first; the first goes on once
      // the second is done or plainly waits for it.
      api.exportHook(undefined);
      fs.writeFileSync(storm, before.replace('Three days', 'Four days'));
      api.prompter.queue('preset:Manuscript');
      second = run('export');
      await Promise.race([
        second,
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ]);
    });
    try {
      await exportWith('preset:Manuscript');
      await second;
      assert.match(read(file('exports', 'manuscript.md')), /Four days/);
    } finally {
      api.exportHook(undefined);
      fs.writeFileSync(storm, before);
      await api.idle();
    }
  });

  test('Export Selection exports the selection and saves it as a preset', async () => {
    clearExports();
    api.prompter.queue('markdown', 'selection');
    await run('exportSelection', element('ch2'), [
      element('ch2'),
      element('sc2'),
    ]);
    assert.equal(api.prompter.pending(), 0);
    assert.equal(
      read(file('exports', 'selection.md')),
      [
        '---',
        'title: "The Lighthouse: A Novel"',
        "author: Anna O'Brien",
        'lang: en-GB',
        '---',
        '',
        '# The Keeper',
        '',
        'He does not wave.',
        '',
        '## His hands',
        '',
        'Tar under the nails.',
        '',
        '# The Storm',
        '',
        'Three days of wind.',
        '',
      ].join('\n'),
    );
    assert.deepEqual(lastMessage()?.actions, [
      'Open',
      'Show in Exports View',
      'Save as Preset…',
    ]);

    api.prompter.queue('Two scenes', 'markdown');
    await api.pressMessageButton('Save as Preset…');
    assert.equal(api.prompter.pending(), 0);
    await api.idle();
    assert.match(
      read(file('scribbler.yaml')),
      /\n {2}- \{ name: Two scenes, select: \[ch2, sc2\], output: exports\/selection\.md \}\n/,
    );
    const formats = lastPick();
    assert.equal(formats?.title, "Save as Preset 'Two scenes'");
    assert.deepEqual(
      formats?.choices.map((choice) => [choice.label, choice.description]),
      [
        ['Markdown only', 'exports/selection.md'],
        ['Word document', 'exports/selection.docx'],
        ['EPUB e-book', 'exports/selection.epub'],
        ['PDF', 'exports/selection.pdf'],
      ],
    );

    // A preset can make a Word document with pandoc right away.
    api.prompter.queue('Two scenes (Word)', 'docx');
    await api.pressMessageButton('Save as Preset…');
    assert.equal(api.prompter.pending(), 0);
    await api.idle();
    assert.match(
      read(file('scribbler.yaml')),
      /name: Two scenes \(Word\)[\s\S]*pandoc: \{ args: \[-o, exports\/selection\.docx\] \}/,
    );
    await exportWith(undefined);
    assert.equal(lastPick()?.choices[0]?.description, 'Two scenes (Word)');
    assert.ok(
      lastPick()?.choices.some((choice) => choice.id === 'preset:Two scenes'),
    );
  });

  test('Save as Preset checks the output as a run of the preset would', async function () {
    skipWithoutLinks(this);
    clearExports();
    api.prompter.queue('markdown', 'linked');
    await run('exportSelection', element('ch2'), [element('ch2')]);
    assert.ok(lastMessage()?.actions?.includes('Save as Preset…'));
    // Before the button is pressed, exports/ becomes a link into a section.
    clearExports();
    fs.symlinkSync('draft', file('exports'), 'dir');
    const manifest = read(file('scribbler.yaml'));
    try {
      await api.pressMessageButton('Save as Preset…');
      assert.equal(api.prompter.pending(), 0);
      assert.equal(
        lastMessage()?.text,
        "A preset can't write to exports/linked.md: it leads to draft/linked.md through a link. The export can't go into draft/, the folder of the section Draft: it would show up there as an unlisted scribble. Choose another output path, such as exports/export.md.",
      );
      assert.equal(read(file('scribbler.yaml')), manifest);
    } finally {
      fs.rmSync(file('exports'));
    }
  });

  test('Export Sections preselects Draft', async () => {
    clearExports();
    await exportWith('$sections', ['draft', 'notes'], 'markdown', 'sections');
    assert.ok(fs.existsSync(file('exports', 'sections.md')));
    const sections =
      api.prompter.picks.find((pick) => pick.title === 'Export Sections')
        ?.choices ?? [];
    assert.deepEqual(
      sections.map((choice) => [choice.id, choice.current === true]),
      [
        ['draft', true],
        ['notes', false],
      ],
    );
    const result = api.lastExport()?.result;
    assert.equal(result?.stats.scribbles, 5);
    assert.ok(result?.stats.skipped.some((skip) => skip.id === 'n1'));
  });

  test('an ad hoc export asks for a name, and says what it replaces', async () => {
    clearExports();
    const notes = api.prompter.notes.length;
    await exportWith('$sections', ['draft'], 'markdown', 'Mijn boek.docx');
    assert.equal(api.prompter.asked.at(-1), 'Name of the file in exports/');
    assert.equal(
      lastMessage()?.text,
      'Exported 5 scribbles (44 words) to exports/Mijn boek.md',
    );
    assert.deepEqual(fs.readdirSync(file('exports')), ['Mijn boek.md']);
    assert.equal(api.prompter.notes.length, notes);
    await exportWith('$sections', ['draft'], 'markdown', 'Mijn boek');
    assert.deepEqual(api.prompter.notes.slice(notes), [
      'exports/Mijn boek.md is there already. This export replaces it.',
    ]);

    // Nowhere but in exports/, and nothing without a name.
    clearExports();
    for (const name of ['../elsewhere', 'draft/the-boat.md', '.hidden', ' ']) {
      api.prompter.queue('$sections', ['draft'], 'markdown', name);
      await assert.rejects(async () => run('export'), /^Error: Invalid input/);
    }
    await exportWith('$sections', ['draft'], 'markdown', undefined);
    assert.equal(fs.existsSync(file('exports')), false);
  });

  test('a preset outside exports/ is refused, and one button moves them all', async function () {
    const manifest = file('scribbler.yaml');
    const original = read(manifest);
    clearExports();
    try {
      fs.writeFileSync(
        manifest,
        `${original}  - name: Old
    select: [draft] # kept
    output: build/old.md
  - name: Old docx
    select: [draft]
    output: exports/old-docx.md
    pandoc: { args: [-o, build/old.docx, --toc] }
`,
      );
      await presetOffered('Old docx');
      await exportWith('preset:Old docx');
      assert.match(
        lastMessage()?.text ?? '',
        /^The export preset 'Old docx' writes to build\/old\.docx, but every/,
      );
      await exportWith('preset:Old');
      assert.equal(
        lastMessage()?.text,
        "The export preset 'Old' writes to build/old.md, but every export goes into exports/.",
      );
      assert.deepEqual(lastMessage()?.actions, [
        'Use exports/ for All Presets',
        'Open scribbler.yaml',
      ]);
      assert.equal(fs.existsSync(file('build')), false);

      // It changes the presets, then runs the one that was refused.
      await api.pressMessageButton('Use exports/ for All Presets');
      await api.idle();
      assert.match(
        read(manifest),
        / {2}- name: Old\n {4}select: \[draft\] # kept\n {4}output: exports\/old\.md\n/,
      );
      assert.match(
        read(manifest),
        /pandoc: \{ args: \[-o, exports\/old\.docx, --toc\] \}/,
      );
      assert.equal(
        lastMessage()?.text,
        'Exported 5 scribbles (44 words) to exports/old.md',
      );
      assert.ok(fs.existsSync(file('exports', 'old.md')));
    } finally {
      fs.writeFileSync(manifest, original);
      await api.idle();
    }
  });

  test("an older Scribbler's .gitignore learns exports/, another does not", async () => {
    const ignore = file('.gitignore');
    try {
      fs.writeFileSync(ignore, 'build/\n.DS_Store\n');
      await exportWith('preset:Manuscript');
      assert.equal(read(ignore), 'exports/\nbuild/\n.DS_Store\n');
      fs.writeFileSync(ignore, 'build/\nmine/\n');
      await exportWith('preset:Manuscript');
      assert.equal(read(ignore), 'build/\nmine/\n');
    } finally {
      fs.rmSync(ignore);
    }
  });

  test('an ad hoc output through a link loop is refused in words', async function () {
    skipWithoutLinks(this);
    clearExports();
    fs.symlinkSync('exports', file('exports'), 'dir');
    try {
      await exportWith('$sections', ['draft'], 'markdown', 'loop');
      assert.equal(
        lastMessage()?.text,
        'The export exports/loop.md goes through links that lead in a loop. Choose a folder inside the project, such as exports/.',
      );
    } finally {
      fs.rmSync(file('exports'));
    }
  });

  test('an output that is a folder is refused', async () => {
    fs.mkdirSync(file('exports', 'folder.md'), { recursive: true });
    await exportWith('$sections', ['draft'], 'markdown', 'folder');
    assert.equal(
      lastMessage()?.text,
      'exports/folder.md is a folder. Choose a file name for the export, such as exports/export.md.',
    );
  });

  test('a preset that would export none of its scribbles writes nothing', async () => {
    clearExports();
    await exportWith('preset:Manuscript');
    const output = file('exports', 'manuscript.md');
    const before = fs.readFileSync(output);
    const manifest = file('scribbler.yaml');
    const original = read(manifest);
    try {
      fs.writeFileSync(
        manifest,
        `${original}  - name: Stale
    select: [gone, also-gone]
    output: exports/manuscript.md
  - name: Only notes
    select: [notes]
    output: exports/manuscript.md
`,
      );
      await presetOffered('Only notes');

      await exportWith('preset:Stale');
      assert.deepEqual(fs.readFileSync(output), before);
      assert.equal(
        lastMessage()?.text,
        'None of the scribbles or sections this export names is in the outline anymore, so Scribbler wrote nothing and left exports/manuscript.md as it was.',
      );
      assert.deepEqual(lastMessage()?.actions, [
        'Edit Export Presets',
        'Show Details',
      ]);

      await exportWith('preset:Only notes');
      assert.deepEqual(fs.readFileSync(output), before);
      assert.equal(
        lastMessage()?.text,
        'Every scribble in this export is excluded from export (include: false), so Scribbler wrote nothing and left exports/manuscript.md as it was.',
      );
    } finally {
      fs.writeFileSync(manifest, original);
      await api.idle();
    }
  });

  test('Edit Export Presets opens the manifest at exports', async () => {
    await run('editExportPresets', element('draft'));
    const editor = vscode.window.activeTextEditor;
    assert.equal(
      editor?.document.uri.fsPath,
      vscode.Uri.file(file('scribbler.yaml')).fsPath,
    );
    assert.ok(
      editor?.document
        .lineAt(editor.selection.active.line)
        .text.startsWith('exports:'),
    );
  });

  suite('pandoc step', () => {
    const setPandoc = (value: string | undefined) =>
      vscode.workspace
        .getConfiguration('scribbler')
        .update('pandoc.path', value, vscode.ConfigurationTarget.Global);

    teardown(() => setPandoc(undefined));

    test('a preset with pandoc args writes a .docx', async function () {
      const pandoc = findPandoc();
      if (!pandoc) {
        console.log('      pandoc is not installed: skipping the .docx test');
        this.skip();
      }
      await setPandoc(pandoc);
      clearExports();
      await exportWith('preset:Manuscript docx');
      assert.equal(
        lastMessage()?.text,
        'Exported 5 scribbles (44 words) to exports/manuscript-docx.md; pandoc wrote exports/manuscript.docx',
      );
      const docx = fs.readFileSync(file('exports', 'manuscript.docx'));
      assert.equal(docx.subarray(0, 2).toString(), 'PK', 'not a zip file');
      // The image, linked from draft/the-boat.md, made it into the document.
      assert.ok(docx.includes('word/media/'), 'the image is missing');
      assert.deepEqual(lastMessage()?.actions, [
        'Open',
        'Show in Exports View',
        'Show Details',
      ]);

      // On a computer with Word, the first button opens it there.
      const inWord: string[] = [];
      api.exports.openers({
        word: (uri) => {
          inWord.push(path.basename(uri.fsPath));
          return Promise.resolve();
        },
      });
      try {
        await exportWith('preset:Manuscript docx');
        assert.equal(lastMessage()?.actions?.[0], 'Open in Word');
        await api.pressMessageButton('Open in Word');
        assert.deepEqual(inWord, ['manuscript.docx']);
      } finally {
        api.exports.openers(undefined);
      }
    });

    test("pandoc's -o may not overwrite the manifest", async () => {
      const manifest = read(file('scribbler.yaml'));
      await exportWith('preset:Pandoc over the manifest');
      assert.match(
        lastMessage()?.text ?? '',
        /^The export preset 'Pandoc over the manifest' writes to scribbler\.yaml, but every export goes into exports\//,
      );
      assert.equal(read(file('scribbler.yaml')), manifest);
      assert.equal(fs.existsSync(file('exports', 'over.md')), false);
    });

    test("pandoc's output may not follow a link out of the project", async function () {
      skipWithoutLinks(this);
      clearExports();
      const outside = fs.mkdtempSync(
        path.join(os.tmpdir(), 'scribbler-outside-'),
      );
      fs.mkdirSync(file('exports'));
      fs.symlinkSync(
        path.join(outside, 'manuscript.docx'),
        file('exports', 'manuscript.docx'),
      );
      try {
        await exportWith('preset:Manuscript docx');
        assert.equal(
          lastMessage()?.text,
          "Pandoc's output exports/manuscript.docx (-o) leads outside the project folder through a link. Choose a folder inside the project, such as exports/ (export preset 'Manuscript docx').",
        );
        assert.deepEqual(fs.readdirSync(outside), []);
      } finally {
        clearExports();
        fs.rmSync(outside, { recursive: true, force: true });
      }
    });

    test("a defaults file's output-file follows the same rules", async () => {
      await exportWith('preset:Pandoc defaults into the draft');
      assert.match(
        lastMessage()?.text ?? '',
        /^Pandoc's output draft\/book\.docx \(defaults file pandoc\/into-draft\.yaml\): The export can't go into draft\//,
      );
      assert.equal(fs.existsSync(file('exports', 'defaults.md')), false);
    });

    test('a defaults file is read by its name, else with .yaml added', async () => {
      // Each file sends pandoc's output somewhere else in the draft, so the
      // refusal says which one was read.
      const bare = file('pandoc', 'bare');
      const yaml = file('pandoc', 'bare.yaml');
      const refusal = (output: string, defaults: string) =>
        `Pandoc's output draft/${output} (defaults file ${defaults}): The export can't go into draft/`;
      try {
        fs.writeFileSync(bare, 'output-file: draft/by-name.docx\n');
        fs.writeFileSync(yaml, 'output-file: draft/with-yaml.docx\n');
        await exportWith('preset:Pandoc defaults by bare name');
        assert.ok(
          lastMessage()?.text.startsWith(
            refusal('by-name.docx', 'pandoc/bare'),
          ),
          lastMessage()?.text,
        );
        fs.rmSync(bare);
        await exportWith('preset:Pandoc defaults by bare name');
        assert.ok(
          lastMessage()?.text.startsWith(
            refusal('with-yaml.docx', 'pandoc/bare.yaml'),
          ),
          lastMessage()?.text,
        );
        fs.rmSync(yaml);
        fs.writeFileSync(bare, 'output-file: draft/by-name.docx\n');
        await exportWith('preset:Pandoc defaults by bare name');
        assert.ok(
          lastMessage()?.text.startsWith(
            refusal('by-name.docx', 'pandoc/bare'),
          ),
          lastMessage()?.text,
        );
      } finally {
        fs.rmSync(bare, { force: true });
        fs.rmSync(yaml, { force: true });
      }
    });

    test('a defaults file Scribbler cannot read is refused', async () => {
      await exportWith('preset:Pandoc defaults missing');
      assert.equal(
        lastMessage()?.text,
        "Scribbler can't read the pandoc defaults file pandoc/nowhere.yaml in the project folder, so it can't check what pandoc writes. Keep defaults files in the project folder (export preset 'Pandoc defaults missing').",
      );
    });

    test("pandoc's log file follows the same rules", async () => {
      await exportWith('preset:Pandoc log into git');
      assert.match(
        lastMessage()?.text ?? '',
        /^Pandoc's log file \.git\/pandoc\.json \(--log\) can't be in a folder or file whose name starts with a dot/,
      );
    });

    test('a media folder may hold no link, which pandoc would write through', async function () {
      skipWithoutLinks(this);
      clearExports();
      fs.mkdirSync(file('exports', 'media', 'img'), { recursive: true });
      fs.writeFileSync(file('exports', 'media', 'img', 'plain.png'), 'png');
      fs.symlinkSync(
        path.join('..', '..', '..', 'scribbler.yaml'),
        file('exports', 'media', 'img', 'cover.png'),
      );
      try {
        await exportWith('preset:Pandoc media');
        assert.equal(
          lastMessage()?.text,
          "Pandoc's media folder exports/media (--extract-media) holds a link, img/cover.png, and pandoc would write through it. Remove the link or choose another folder (export preset 'Pandoc media').",
        );
        assert.equal(fs.existsSync(file('exports', 'media.md')), false);
      } finally {
        clearExports();
      }
    });

    test('a failed built-in format step leaves the previous document', async function () {
      skipOnWindows(
        this,
        'needs a pandoc that writes half a document, then fails: a script, which Windows does not run as a program',
      );
      // A pandoc that writes half a document to -o, then fails.
      const fake = path.join(
        fs.mkdtempSync(path.join(os.tmpdir(), 'scribbler-pandoc-')),
        'pandoc',
      );
      fs.writeFileSync(
        fake,
        '#!/bin/sh\nwhile [ "$1" != "-o" ]; do shift; done\nprintf half > "$2"\nexit 1\n',
        { mode: 0o755 },
      );
      await setPandoc(fake);
      clearExports();
      fs.mkdirSync(file('exports'));
      fs.writeFileSync(file('exports', 'book.docx'), 'previous');
      await exportWith('preset:Book docx');
      assert.match(lastMessage()?.text ?? '', /^Pandoc failed \(exit code 1\)/);
      assert.equal(read(file('exports', 'book.docx')), 'previous');
      assert.deepEqual(fs.readdirSync(file('exports')).sort(), [
        'book.docx',
        'book.md',
      ]);
      fs.rmSync(path.dirname(fake), { recursive: true, force: true });
    });

    test('a document that is open elsewhere is left, with a message', async function () {
      if (process.platform !== 'win32') {
        this.skip(); // Elsewhere a file can be replaced while it is open.
      }
      const pandoc = findPandoc();
      if (!pandoc) {
        this.skip();
      }
      await setPandoc(pandoc);
      clearExports();
      fs.mkdirSync(file('exports'));
      const docx = file('exports', 'book.docx');
      fs.writeFileSync(docx, 'previous');
      // Read-only, Windows refuses it as it does for a file Word has open.
      fs.chmodSync(docx, 0o444);
      try {
        await exportWith('preset:Book docx');
        assert.match(
          lastMessage()?.text ?? '',
          /^Scribbler could not replace exports\/book\.docx: it is open in another program/,
        );
        assert.equal(read(docx), 'previous');
        assert.deepEqual(fs.readdirSync(file('exports')).sort(), [
          'book.docx',
          'book.md',
        ]);
      } finally {
        fs.chmodSync(docx, 0o666);
      }
    });

    test('a built-in format step moves the document into place', async function () {
      const pandoc = findPandoc();
      if (!pandoc) {
        this.skip();
      }
      await setPandoc(pandoc);
      clearExports();
      await exportWith('preset:Book docx');
      assert.equal(
        lastMessage()?.text,
        'Exported 5 scribbles (44 words) to exports/book.md; pandoc wrote exports/book.docx',
      );
      const docx = fs.readFileSync(file('exports', 'book.docx'));
      assert.equal(docx.subarray(0, 2).toString(), 'PK', 'not a zip file');
      assert.deepEqual(fs.readdirSync(file('exports')).sort(), [
        'book.docx',
        'book.md',
      ]);
    });

    test('an ad hoc export makes the format asked for, and a preset keeps it', async function () {
      const pandoc = findPandoc();
      if (!pandoc) {
        this.skip();
      }
      await setPandoc(pandoc);
      clearExports();
      await exportWith('$sections', ['draft'], 'docx', 'adhoc');
      const format = api.prompter.picks.find(
        (pick) => pick.title === 'Export Draft',
      );
      assert.deepEqual(
        format?.choices.map((choice) => choice.id),
        ['markdown', 'docx', 'epub', 'pdf'],
      );
      assert.equal(
        lastMessage()?.text,
        'Exported 5 scribbles (44 words) to exports/adhoc.md; pandoc wrote exports/adhoc.docx',
      );
      const docx = fs.readFileSync(file('exports', 'adhoc.docx'));
      assert.equal(docx.subarray(0, 2).toString(), 'PK', 'not a zip file');

      // Save as Preset takes the format over without asking for it.
      const manifest = read(file('scribbler.yaml'));
      try {
        api.prompter.queue('Ad hoc docx');
        await api.pressMessageButton('Save as Preset…');
        assert.equal(api.prompter.pending(), 0);
        await api.idle();
        assert.match(
          read(file('scribbler.yaml')),
          /name: Ad hoc docx[\s\S]*-o[\s\S]*exports\/adhoc\.docx/,
        );
      } finally {
        fs.writeFileSync(file('scribbler.yaml'), manifest);
        await api.idle();
      }
    });

    test('two exports to the same output publish one after the other', async function () {
      skipOnWindows(
        this,
        'needs a pandoc that takes its time over one input: a script, which Windows does not run as a program',
      );
      // A pandoc that copies its input to -o, taking its time over an input
      // that says SLOW: it reads the input first, leaves pandoc.slow and
      // waits.
      const fake = path.join(
        fs.mkdtempSync(path.join(os.tmpdir(), 'scribbler-pandoc-')),
        'pandoc',
      );
      fs.writeFileSync(
        fake,
        [
          '#!/bin/sh',
          'out=; in=',
          'while [ $# -gt 0 ]; do',
          '  case "$1" in -o) out="$2"; shift ;; *.md) in="$1" ;; esac',
          '  shift',
          'done',
          'text=$(cat "$in")',
          'case "$text" in *SLOW*) touch "$0.slow"; sleep 3 ;; esac',
          'printf \'%s\' "$text" > "$out"',
          '',
        ].join('\n'),
        { mode: 0o755 },
      );
      await setPandoc(fake);
      clearExports();
      const storm = file('draft', 'the-storm.md');
      const before = read(storm);
      const book = file('exports', 'book.md');
      try {
        fs.writeFileSync(storm, before.replace('Three days', 'SLOW days'));
        api.prompter.queue('preset:Book docx');
        const first = run('export');
        // The first pandoc has read the SLOW markdown and waits.
        await waitFor(() => fs.existsSync(`${fake}.slow`));
        fs.writeFileSync(storm, before);
        await exportWith('preset:Book docx');
        await first;
        const markdown = read(book);
        assert.ok(!markdown.includes('SLOW'), 'the later export is published');
        assert.equal(read(file('exports', 'book.docx')), markdown.trimEnd());
      } finally {
        fs.writeFileSync(storm, before);
        fs.rmSync(path.dirname(fake), { recursive: true, force: true });
      }
    });

    test('two presets that share only a pandoc output publish one after the other', async function () {
      skipOnWindows(
        this,
        'needs a pandoc that takes its time over one input: a script, which Windows does not run as a program',
      );
      // The same slow pandoc as above, reading --output= too.
      const fake = path.join(
        fs.mkdtempSync(path.join(os.tmpdir(), 'scribbler-pandoc-')),
        'pandoc',
      );
      fs.writeFileSync(
        fake,
        [
          '#!/bin/sh',
          'out=; in=',
          'while [ $# -gt 0 ]; do',
          '  case "$1" in -o) out="$2"; shift ;; --output=*) out="${1#--output=}" ;; *.md) in="$1" ;; esac',
          '  shift',
          'done',
          'text=$(cat "$in")',
          'case "$text" in *SLOW*) touch "$0.slow"; sleep 3 ;; esac',
          'printf \'%s\' "$text" > "$out"',
          '',
        ].join('\n'),
        { mode: 0o755 },
      );
      await setPandoc(fake);
      clearExports();
      const storm = file('draft', 'the-storm.md');
      const before = read(storm);
      try {
        fs.writeFileSync(storm, before.replace('Three days', 'SLOW days'));
        api.prompter.queue('preset:Book docx');
        const first = run('export');
        await waitFor(() => fs.existsSync(`${fake}.slow`));
        fs.writeFileSync(storm, before);
        // Another Markdown output, the same document: it waits its turn.
        await exportWith('preset:Also book docx');
        await first;
        const docx = read(file('exports', 'book.docx'));
        assert.ok(!docx.includes('SLOW'), 'the later export is published');
        assert.equal(docx, read(file('exports', 'also.md')).trimEnd());
      } finally {
        fs.writeFileSync(storm, before);
        fs.rmSync(path.dirname(fake), { recursive: true, force: true });
      }
    });

    test("pandoc's standard output is logged as a size, not as text", async function () {
      // A shell script can't stand in for pandoc on Windows: there the
      // real one writes the manuscript as plain text.
      let fake: string | undefined;
      let pandoc: string | undefined;
      if (process.platform === 'win32') {
        pandoc = findPandoc();
        if (!pandoc) {
          console.log('      pandoc is not installed: skipping');
          this.skip();
        }
      } else {
        fake = path.join(
          fs.mkdtempSync(path.join(os.tmpdir(), 'scribbler-pandoc-')),
          'pandoc',
        );
        fs.writeFileSync(fake, "#!/bin/sh\nprintf 'The manuscript itself'\n", {
          mode: 0o755,
        });
        pandoc = fake;
      }
      await setPandoc(pandoc);
      const before = api.log().length;
      await exportWith('preset:Pandoc to standard output');
      const lines = api.log().slice(before);
      const size = fake ? '21' : '[1-9][0-9]*';
      assert.ok(
        lines.some((line) =>
          new RegExp(
            `^info: pandoc wrote ${size} bytes to standard output$`,
          ).test(line),
        ),
        lines.join('\n'),
      );
      for (const text of ['manuscript itself', 'Three days']) {
        assert.ok(!lines.some((line) => line.includes(text)), text);
      }
      if (fake) {
        fs.rmSync(path.dirname(fake), { recursive: true, force: true });
      }
    });

    test('a missing pandoc says how to fix it', async () => {
      await setPandoc(path.join(dir, 'no-such-pandoc'));
      clearExports();
      await exportWith('preset:Manuscript docx');
      const message = lastMessage();
      assert.equal(message?.level, 'error');
      assert.equal(
        message?.text,
        'Pandoc was not found. Install it or set scribbler.pandoc.path.',
      );
      assert.deepEqual(message?.actions, ['Open pandoc.org', 'Open Settings']);
      assert.ok(fs.existsSync(file('exports', 'manuscript-docx.md')));
    });

    test('a pandoc named without a folder is looked for on PATH only', async () => {
      // A program of that name in the project folder doesn't count.
      fs.writeFileSync(file('no-such-pandoc'), '#!/bin/sh\nexit 0\n', {
        mode: 0o755,
      });
      try {
        await setPandoc('no-such-pandoc');
        clearExports();
        await exportWith('preset:Manuscript docx');
        assert.equal(
          lastMessage()?.text,
          'Pandoc was not found. Install it or set scribbler.pandoc.path.',
        );
        assert.ok(
          api
            .log()
            .includes(
              "error: Pandoc was not found at 'no-such-pandoc' on the PATH",
            ),
          api.log().slice(-5).join('\n'),
        );
      } finally {
        fs.rmSync(file('no-such-pandoc'), { force: true });
      }
    });

    test('a .cmd or .bat pandoc is refused on Windows before it runs', async () => {
      // Elsewhere .CMD is a name like any other, and this file is missing.
      await setPandoc(path.join(dir, 'tools', 'pandoc.CMD'));
      clearExports();
      await exportWith('preset:Manuscript docx');
      const message = lastMessage();
      assert.equal(message?.level, 'error');
      if (process.platform === 'win32') {
        assert.equal(
          message?.text,
          "scribbler.pandoc.path points to pandoc.CMD. Scribbler doesn't run pandoc through a .cmd or .bat file: the command prompt would read pandoc's arguments again. Set scribbler.pandoc.path to pandoc.exe itself. The markdown is in exports/manuscript-docx.md.",
        );
        assert.deepEqual(message?.actions, ['Open Settings']);
      } else {
        assert.match(message?.text ?? '', /^Pandoc was not found\./);
      }
      assert.ok(fs.existsSync(file('exports', 'manuscript-docx.md')));
    });

    test('a failing pandoc shows an error with its output', async () => {
      // git stands in for a pandoc that fails, on every platform: given
      // pandoc's arguments it says the input is not a git command on
      // standard error and exits with 1.
      await setPandoc('git');
      const before = api.log().length;
      await exportWith('preset:Manuscript docx');
      const message = lastMessage();
      assert.equal(message?.level, 'error');
      assert.match(message?.text ?? '', /^Pandoc failed \(exit code 1\)\. /);
      assert.deepEqual(message?.actions, ['Show Output']);
      const lines = api.log().slice(before);
      assert.ok(
        lines.some((line) =>
          /^warn: pandoc: .*is not a git command/.test(line),
        ),
        lines.join('\n'),
      );
    });
  });
});
