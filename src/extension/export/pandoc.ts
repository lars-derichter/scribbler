import { execFile } from 'node:child_process';
import * as vscode from 'vscode';
import { findProgram } from '../../core/executable';
import {
  pandocExecutableProblem,
  pandocScriptProblem,
} from '../../core/pandoc';
import { isExecutable } from '../fsUtil';

export type PandocResult =
  /** `stdout`: what pandoc wrote to standard output, when captured. */
  | { kind: 'ok'; stdout?: string }
  | { kind: 'notFound' }
  | { kind: 'failed'; code: number | null; message: string }
  | { kind: 'cancelled' };

/** The pandoc to run, or why there is none. */
export type PandocProgram =
  | { kind: 'run'; executable: string }
  /** Found, but Scribbler won't run it: `message` says why. */
  | { kind: 'refused'; message: string }
  /** `where` says where it was looked for, for the log. */
  | { kind: 'notFound'; where: string };

/**
 * The pandoc to run for the project in `folder`: `scribbler.pandoc.path`
 * when it is a path, else the program of that name (`pandoc` by default)
 * found on `PATH` the way git is (`findProgram`): never in the project
 * folder, and never a `.cmd` or `.bat`.
 */
export async function findPandoc(folder: vscode.Uri): Promise<PandocProgram> {
  const configured =
    vscode.workspace
      .getConfiguration('scribbler', folder)
      .get<string>('pandoc.path', 'pandoc')
      .trim() || 'pandoc';
  const refused = pandocExecutableProblem(configured, process.platform);
  if (refused) {
    return { kind: 'refused', message: refused };
  }
  if (/[\\/]/.test(configured)) {
    return { kind: 'run', executable: configured };
  }
  const found = await findProgram(configured, {
    platform: process.platform,
    pathVariable: process.env.PATH,
    isExecutable,
  });
  switch (found.kind) {
    case 'found':
      return { kind: 'run', executable: found.file };
    case 'script':
      return { kind: 'refused', message: pandocScriptProblem(found.file) };
    case 'missing':
      return { kind: 'notFound', where: `'${configured}' on the PATH` };
  }
}

/**
 * Runs pandoc with `execFile`: no shell, so arguments are never parsed or
 * expanded. Its standard error goes to `log` line by line; of its standard
 * output only the size, and with `capture` the result holds it.
 * Cancelling kills the process.
 */
export function runPandoc(options: {
  executable: string;
  args: readonly string[];
  cwd: string;
  token: vscode.CancellationToken;
  log: vscode.LogOutputChannel;
  capture?: boolean;
}): Promise<PandocResult> {
  const { executable, args, cwd, token, log, capture = false } = options;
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
          resolve(
            capture ? { kind: 'ok', stdout: `${stdout}` } : { kind: 'ok' },
          );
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
