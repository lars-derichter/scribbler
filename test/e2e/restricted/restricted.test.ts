import * as assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { getApi, git, type TestApi } from '../helpers';

// Runs in its own VS Code (label `restricted` in .vscode-test.mjs): workspace
// trust on, the copy of fixtures/export opened untrusted.
suite('Restricted Mode', () => {
  let api: TestApi;
  let dir: string;

  const file = (...parts: string[]) => path.join(dir, ...parts);
  const run = (command: string, ...args: unknown[]) =>
    vscode.commands.executeCommand(`scribbler.${command}`, ...args);
  const lastMessage = () => api.messages[api.messages.length - 1];
  /** Log lines of git commands Scribbler ran. */
  const gitLines = () => api.log().filter((line) => /^\w+: git /.test(line));
  /** Everything that would make Scribbler run git. */
  const useSavePoints = async () => {
    await run('refreshSavePoints');
    await run('createSavePoint');
    await api.idle();
  };

  suiteSetup(async () => {
    const folder = vscode.workspace.workspaceFolders?.[0];
    assert.ok(folder, 'no workspace folder');
    dir = folder.uri.fsPath;
    api = await getApi();
    await api.idle();
    // A repository with the project committed, as a downloaded project
    // would come.
    git(dir, 'init', '-b', 'main');
    git(dir, 'add', '.');
    git(dir, 'commit', '-m', 'Downloaded');
  });

  test('the workspace is not trusted', () => {
    assert.equal(vscode.workspace.isTrusted, false);
  });

  test('Scribbler runs no git command', async () => {
    await useSavePoints();
    assert.deepEqual(gitLines(), []);
    assert.equal(
      lastMessage()?.text,
      "Save points are off in a workspace you have not trusted: git can run programs named in a project's own settings.",
    );
  });

  test("the folder's own git settings run no program", async () => {
    const hook = path.join(path.dirname(dir), 'fsmonitor-hook');
    const ran = `${hook}.ran`;
    fs.writeFileSync(hook, '#!/bin/sh\ntouch "$0.ran"\n', { mode: 0o755 });
    // Git for Windows runs the hook through its sh, which reads a
    // backslash as an escape: give it the path with forward slashes.
    git(dir, 'config', 'core.fsmonitor', hook.replace(/\\/g, '/'));
    try {
      // The hook runs whenever git looks at the working tree.
      git(dir, 'status');
      assert.ok(fs.existsSync(ran), 'the hook did not run for git status');
      fs.rmSync(ran);
      await useSavePoints();
      assert.ok(!fs.existsSync(ran), 'git ran in an untrusted workspace');
    } finally {
      git(dir, 'config', '--unset', 'core.fsmonitor');
    }
  });

  test('an export writes the markdown and runs no pandoc step', async function () {
    // A script that leaves a mark when it runs; Windows can't run one as a
    // program, so there the real pandoc, which would write exports/book.docx.
    const script = path.join(path.dirname(dir), 'pandoc');
    const ran = `${script}.ran`;
    fs.writeFileSync(script, '#!/bin/sh\ntouch "$0.ran"\n', { mode: 0o755 });
    let pandoc = script;
    if (process.platform === 'win32') {
      try {
        execFileSync('pandoc', ['--version'], { stdio: 'ignore' });
      } catch {
        console.log('      pandoc is not installed: skipping');
        this.skip();
      }
      pandoc = 'pandoc';
    }
    const settings = vscode.workspace.getConfiguration('scribbler');
    await settings.update(
      'pandoc.path',
      pandoc,
      vscode.ConfigurationTarget.Global,
    );
    try {
      api.prompter.queue('preset:Book docx');
      await run('export');
      assert.equal(api.prompter.pending(), 0, 'unused answers');
      assert.ok(fs.existsSync(file('exports', 'book.md')));
      assert.ok(!fs.existsSync(ran), 'pandoc ran in an untrusted workspace');
      assert.ok(
        !fs.existsSync(file('exports', 'book.docx')),
        'pandoc ran in an untrusted workspace',
      );
      assert.equal(
        lastMessage()?.text,
        "The pandoc step of 'Book docx' did not run: pandoc steps are off in a workspace you have not trusted. Trust the workspace to run it.",
      );
    } finally {
      await settings.update(
        'pandoc.path',
        undefined,
        vscode.ConfigurationTarget.Global,
      );
    }
  });

  test('reading a reviewed Word file back runs no pandoc', async () => {
    await run('importReviewedWord');
    assert.equal(api.prompter.pending(), 0, 'unused answers');
    assert.equal(
      lastMessage()?.text,
      'Reading a Word file back runs pandoc, which Scribbler does not run in a workspace you have not trusted. Trust the workspace, then try again.',
    );
  });
});
