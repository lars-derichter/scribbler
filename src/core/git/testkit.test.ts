import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, nodeRunner, tempFolder } from './testkit';

describe('nodeRunner', () => {
  let dir: string | undefined;

  afterEach(() => {
    if (dir) {
      cleanup(dir);
    }
  });

  it('survives git exiting before it reads its input', async () => {
    dir = tempFolder();
    // `git --version` never reads stdin: writing 8 MB into a closed pipe
    // raises EPIPE on the stdin stream, which must not go unhandled.
    const input = 'x'.repeat(8 * 1024 * 1024);
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        nodeRunner()(['--version'], { cwd: dir, input }),
      ),
    );
    for (const result of results) {
      expect(result.code).toBe(0);
    }
  });
});
