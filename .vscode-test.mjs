import { readFileSync } from 'node:fs';
import { defineConfig } from '@vscode/test-cli';

const pkg = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
);

// Test against the oldest VS Code the extension claims to support. CI caches
// the download under this version.
const version = pkg.engines.vscode.replace(/^\^/, '');

export default defineConfig({
  label: 'e2e',
  files: 'out/suite/**/*.test.js',
  version,
  workspaceFolder: 'test/e2e/fixtures/basic',
  launchArgs: ['--disable-extensions', '--disable-workspace-trust'],
  mocha: {
    ui: 'tdd',
    timeout: 20_000,
  },
});
