import {
  cpSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { defineConfig } from '@vscode/test-cli';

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

export default defineConfig({
  label: 'e2e',
  files: 'out/suite/**/*.test.js',
  version,
  workspaceFolder: workspace,
  launchArgs: ['--disable-extensions', '--disable-workspace-trust'],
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
});
