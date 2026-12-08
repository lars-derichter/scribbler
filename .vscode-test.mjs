import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { defineConfig } from '@vscode/test-cli';
import { downloadAndUnzipVSCode } from '@vscode/test-electron';

const pkg = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
);

// Test against the oldest VS Code the extension claims to support. CI caches
// the download under this version.
const version = pkg.engines.vscode.replace(/^\^/, '');

// Tests never touch the fixture folder: the window opens a copy, inside a
// .code-workspace file. A workspace file lets suites add and remove more
// folders (temp copies of fixtures) without VS Code reloading the window.
// A fresh profile on every run: VS Code would otherwise restore windows (and
// rerun the tests in them) from an earlier run that was interrupted.
rmSync('.vscode-test/user-data', { recursive: true, force: true });

const root = mkdtempSync(join(tmpdir(), 'scribbler-e2e-'));
cpSync('test/e2e/fixtures/basic', join(root, 'basic'), { recursive: true });
const workspace = join(root, 'e2e.code-workspace');
writeFileSync(workspace, JSON.stringify({ folders: [{ path: 'basic' }] }));

// Git in the tests (the extension's and the suites' own) never reads the
// developer's config: a git config of its own with a test identity, no
// system config, and no looking for a repository above the temp folder.
const gitConfig = join(root, 'gitconfig');
writeFileSync(
  gitConfig,
  '[user]\n\tname = Scribbler Test\n\temail = test@example.com\n[init]\n\tdefaultBranch = main\n',
);
const ceiling = [...new Set([tmpdir(), realpathSync(tmpdir())])].join(
  delimiter,
);

const shared = {
  version,
  env: {
    GIT_CONFIG_GLOBAL: gitConfig,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CEILING_DIRECTORIES: ceiling,
    GIT_AUTHOR_NAME: undefined,
    GIT_AUTHOR_EMAIL: undefined,
    GIT_COMMITTER_NAME: undefined,
    GIT_COMMITTER_EMAIL: undefined,
  },
  mocha: {
    ui: 'tdd',
    timeout: 20_000,
  },
};

// Restricted Mode: workspace trust stays on and a profile of its own never
// asks (security.workspace.trust.startupPrompt: never), so VS Code opens a
// copy of fixtures/export untrusted. The suites in test/e2e/restricted/
// check that no git command and no pandoc step runs. @vscode/test-electron
// always adds --disable-workspace-trust, so this run starts VS Code through
// a small wrapper that drops that one argument.
const code = await downloadAndUnzipVSCode(version);
const wrapper = join(root, 'code-with-trust.cjs');
writeFileSync(
  wrapper,
  [
    `const { spawn } = require('node:child_process');`,
    `const args = process.argv.slice(2).filter((arg) => arg !== '--disable-workspace-trust');`,
    `const child = spawn(${JSON.stringify(code)}, args, { stdio: 'inherit' });`,
    // A test runner that stops the wrapper stops VS Code with it.
    `for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => child.kill(signal));`,
    `child.on('exit', (status) => process.exit(status ?? 1));`,
    '',
  ].join('\n'),
);
// What test-electron runs: a shell script, or on Windows a .cmd file (which
// it starts through the shell).
const launcher =
  process.platform === 'win32'
    ? join(root, 'code-with-trust.cmd')
    : join(root, 'code-with-trust');
writeFileSync(
  launcher,
  process.platform === 'win32'
    ? `@"${process.execPath}" "${wrapper}" %*\r\n`
    : `#!/bin/sh\nexec '${process.execPath}' '${wrapper}' "$@"\n`,
  { mode: 0o755 },
);
const restrictedData = '.vscode-test/user-data-restricted';
rmSync(restrictedData, { recursive: true, force: true });
mkdirSync(join(restrictedData, 'User'), { recursive: true });
writeFileSync(
  join(restrictedData, 'User', 'settings.json'),
  JSON.stringify({
    'security.workspace.trust.enabled': true,
    'security.workspace.trust.startupPrompt': 'never',
    'security.workspace.trust.emptyWindow': false,
  }),
);
cpSync('test/e2e/fixtures/export', join(root, 'restricted'), {
  recursive: true,
});
const restrictedWorkspace = join(root, 'restricted.code-workspace');
writeFileSync(
  restrictedWorkspace,
  JSON.stringify({ folders: [{ path: 'restricted' }] }),
);

export default defineConfig([
  {
    ...shared,
    label: 'e2e',
    files: 'out/suite/**/*.test.js',
    workspaceFolder: workspace,
    launchArgs: ['--disable-extensions', '--disable-workspace-trust'],
  },
  {
    ...shared,
    label: 'restricted',
    useInstallation: { fromPath: launcher },
    files: 'out/restricted/**/*.test.js',
    workspaceFolder: restrictedWorkspace,
    launchArgs: [
      '--disable-extensions',
      `--user-data-dir=${resolve(restrictedData)}`,
    ],
  },
]);
