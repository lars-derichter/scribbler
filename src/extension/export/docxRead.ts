import * as vscode from 'vscode';
import {
  NotADocument,
  parseReviewedDocument,
  type ReviewedDocument,
} from '../../core/docxReview';
import { codeMarks } from '../../core/docxCode';
import { resolvedComments, withoutResolved } from '../../core/docxResolved';
import { displaySafe } from '../../core/util';
import type { Project } from '../project/project';
import type { Services } from '../services';
import { findPandoc, type PandocResult, runPandoc } from './pandoc';

export type DocxRead =
  /**
   * Without the comments resolved in Word; `resolved` counts them.
   * `codeMarks`: the tracked changes and comments in code blocks, which
   * pandoc leaves out.
   */
  | {
      kind: 'ok';
      document: ReviewedDocument;
      resolved: number;
      codeMarks: number;
    }
  | { kind: 'cancelled' }
  /** What went wrong, as a message, with buttons that help. */
  | {
      kind: 'problem';
      message: string;
      actions: { title: string; run: () => unknown }[];
    };

/**
 * Reads a Word document as Scribbler compares it: pandoc's JSON of it with
 * every tracked change and comment (`-f docx --track-changes=all -t
 * json`), read by `readReviewedDocument`. The same for a reviewed copy and
 * for an export's own document, so the two read alike. `name` is how
 * messages call it.
 */
export async function readDocx(
  services: Services,
  project: Project,
  file: vscode.Uri,
  name: string,
  token: vscode.CancellationToken,
): Promise<DocxRead> {
  const program = await findPandoc(project.folder.uri);
  const openSettings = {
    title: 'Open Settings',
    run: () =>
      vscode.commands.executeCommand(
        'workbench.action.openSettings',
        'scribbler.pandoc.path',
      ),
  };
  if (program.kind === 'refused') {
    return {
      kind: 'problem',
      message: program.message,
      actions: [openSettings],
    };
  }
  services.log.info(`Reading ${name} with pandoc`);
  const result: PandocResult =
    program.kind === 'notFound'
      ? { kind: 'notFound' }
      : await runPandoc({
          executable: program.executable,
          args: [
            '-f',
            'docx',
            '--track-changes=all',
            '-t',
            'json',
            file.fsPath,
          ],
          cwd: project.folder.uri.fsPath,
          token,
          log: services.log,
          capture: true,
        });
  switch (result.kind) {
    case 'cancelled':
      return { kind: 'cancelled' };
    case 'notFound':
      return {
        kind: 'problem',
        message:
          'Pandoc was not found. Install it or set scribbler.pandoc.path.',
        actions: [
          {
            title: 'Open pandoc.org',
            run: () =>
              vscode.env.openExternal(
                vscode.Uri.parse('https://pandoc.org/installing.html'),
              ),
          },
          openSettings,
        ],
      };
    case 'failed':
      services.log.error(result.message);
      return {
        kind: 'problem',
        message: `Pandoc could not read ${displaySafe(name)}${result.code === null ? '' : ` (exit code ${result.code})`}. Is it a Word document? The output channel has pandoc's messages.`,
        actions: [{ title: 'Show Output', run: () => services.log.show(true) }],
      };
    case 'ok':
      break;
  }
  try {
    const document = parseReviewedDocument(result.stdout ?? '');
    // Pandoc reads a resolved comment as an open one.
    const bytes = await vscode.workspace.fs.readFile(file).then(
      (read) => read,
      () => new Uint8Array(),
    );
    const resolved = resolvedComments(bytes);
    return {
      kind: 'ok',
      ...withoutResolved(document, resolved),
      codeMarks: codeMarks(bytes, resolved),
    };
  } catch (error) {
    if (error instanceof NotADocument) {
      return {
        kind: 'problem',
        message: `Scribbler could not read what pandoc made of ${displaySafe(name)}: ${error.message}`,
        actions: [],
      };
    }
    throw error;
  }
}
