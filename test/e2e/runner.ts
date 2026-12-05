// Mocha entry point for the "Extension Tests" launch configuration, so suites
// can be debugged with breakpoints. `npm run test:e2e` uses @vscode/test-cli
// and .vscode-test.mjs instead; keep the Mocha options of both in line.
import * as fs from 'node:fs';
import * as path from 'node:path';
import Mocha from 'mocha';

export async function run(): Promise<void> {
  // No timeout: a paused debugger must not fail the test.
  const mocha = new Mocha({ ui: 'tdd', color: true, timeout: 0 });

  const suiteDir = path.join(__dirname, 'suite');
  const files = fs.readdirSync(suiteDir, { recursive: true, encoding: 'utf8' });
  for (const file of files.filter((f) => f.endsWith('.test.js')).sort()) {
    mocha.addFile(path.join(suiteDir, file));
  }

  const failures = await new Promise<number>((resolve) => mocha.run(resolve));
  if (failures > 0) {
    throw new Error(`${failures} test(s) failed`);
  }
}
