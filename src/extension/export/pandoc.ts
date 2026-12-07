import { execFile } from 'node:child_process';
import type * as vscode from 'vscode';

export type PandocResult =
  | { kind: 'ok' }
  | { kind: 'notFound' }
  | { kind: 'failed'; code: number | null; message: string }
  | { kind: 'cancelled' };

/**
 * Runs pandoc with `execFile`: no shell, so arguments are never parsed or
 * expanded. Its standard error goes to `log` line by line; of its standard
 * output only the size. Cancelling kills the process.
 */
export function runPandoc(options: {
  executable: string;
  args: readonly string[];
  cwd: string;
  token: vscode.CancellationToken;
  log: vscode.LogOutputChannel;
}): Promise<PandocResult> {
  const { executable, args, cwd, token, log } = options;
  return new Promise((resolve) => {
    let cancelled = false;
    const child = execFile(
      executable,
      [...args],
      { cwd, maxBuffer: 64 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        listener.dispose();
        for (const line of `${stderr}`.split(/\r?\n/)) {
          if (line.trim() !== '') {
            log.warn(`pandoc: ${line}`);
          }
        }
        // Without -o, standard output is the converted manuscript: the log
        // (which writers copy into bug reports) gets only its size.
        const bytes = Buffer.byteLength(`${stdout}`, 'utf8');
        if (bytes > 0) {
          log.info(`pandoc wrote ${bytes} bytes to standard output`);
        }
        if (cancelled) {
          resolve({ kind: 'cancelled' });
        } else if (!error) {
          resolve({ kind: 'ok' });
        } else if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          resolve({ kind: 'notFound' });
        } else {
          const code = typeof error.code === 'number' ? error.code : null;
          resolve({ kind: 'failed', code, message: error.message });
        }
      },
    );
    const listener = token.onCancellationRequested(() => {
      cancelled = true;
      child.kill();
    });
  });
}
