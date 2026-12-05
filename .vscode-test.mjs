import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

const root = mkdtempSync(join(tmpdir(), 'scribbles-e2e-'));
cpSync('test/e2e/fixtures/basic', join(root, 'basic'), { recursive: true });
const workspace = join(root, 'e2e.code-workspace');
writeFileSync(workspace, JSON.stringify({ folders: [{ path: 'basic' }] }));

export default defineConfig({
  label: 'e2e',
  files: 'out/suite/**/*.test.js',
  version,
  workspaceFolder: workspace,
  launchArgs: ['--disable-extensions', '--disable-workspace-trust'],
  mocha: {
    ui: 'tdd',
    timeout: 20_000,
  },
});
