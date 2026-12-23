import * as vscode from 'vscode';
import { FrontMatterError, setFrontMatter } from '../../core/frontmatter';
import { minimalChange } from '../../core/textEdit';
import { openFile } from '../editors';
import {
  assertWritable,
  baseName,
  readTextToRewrite,
  writeTextAtomic,
} from '../fsUtil';
import { UserError } from '../notify';
import type { Project } from '../project/project';
import type { ProjectManager } from '../project/projectManager';

/** Front matter keys to set on one scribble; `undefined` removes a key. */
export interface FrontMatterEdit {
  nodeId: string;
  changes: Record<string, unknown>;
}

interface Planned {
  uri: vscode.Uri;
  document: vscode.TextDocument | undefined;
  /** The byte order mark of a closed file, to write back. */
  bom: string;
  before: string;
  after: string;
}

/**
 * Changes front matter keys of scribbles, the one way metadata is written.
 * A file open in an editor gets a minimal edit of the editor's text: a
 * clean editor is saved afterwards, one with unsaved changes stays unsaved
 * with the change applied. Other files are written atomically, their byte
 * order mark kept. When any file's front matter is malformed, or a file
 * is not UTF-8, nothing is written. Runs inside
 * `project.run` (do not call it from code that already runs there).
 * When some files fail, the others are still changed and the error names
 * the failed ones. Returns the number of files that needed a change.
 */
export function writeFrontMatter(
  manager: ProjectManager,
  project: Project,
  edits: readonly FrontMatterEdit[],
): Promise<number> {
  return project.run(async () => {
    const planned: Planned[] = [];
    for (const { nodeId, changes } of edits) {
      const scribble = project.scribbles.get(nodeId);
      if (!scribble) {
        continue;
      }
      if (!scribble.exists) {
        throw new UserError(
          `The file ${scribble.fileName} is missing, so its metadata cannot be changed.`,
        );
      }
      const key = scribble.uri.toString();
      const document = vscode.workspace.textDocuments.find(
        (candidate) => candidate.uri.toString() === key,
      );
      let before: string;
      let bom = '';
      let target = document;
      if (document?.isDirty) {
        before = document.getText();
      } else {
        ({ text: before, bom } = await readTextToRewrite(scribble.uri));
        // A document VS Code has not reloaded since the file changed is
        // stale: write the file, and VS Code reloads the document.
        if (document && document.getText() !== before) {
          target = undefined;
        }
      }
      let after: string;
      try {
        after = setFrontMatter(before, changes);
      } catch (error) {
        const uri = scribble.uri;
        const reason = error instanceof FrontMatterError ? error : undefined;
        const detail = reason?.detail
          ? `: ${reason.detail}`
          : '. Fix the lines between the --- fences first.';
        throw new UserError(
          reason?.reason === 'unclosed'
            ? `The front matter of ${scribble.fileName} has no closing --- line, so Scribbler did not change it. Add the closing --- line first.`
            : `The front matter of ${scribble.fileName} is not valid YAML, so Scribbler did not change it${detail}`,
          [{ title: 'Open File', run: () => openFile(uri, { cursorLine: 0 }) }],
        );
      }
      if (after !== before) {
        planned.push({
          uri: scribble.uri,
          document: target,
          bom,
          before,
          after,
        });
      }
    }

    // Every file gets its turn: one that fails does not stop the others,
    // and the model is reloaded whatever happened.
    const failed: { uri: vscode.Uri; error: unknown }[] = [];
    try {
      for (const file of planned) {
        try {
          await apply(file, project.folder.uri);
        } catch (error) {
          failed.push({ uri: file.uri, error });
        }
      }
    } finally {
      if (planned.length > 0) {
        await manager.reloadNow(project, {
          changed: new Set(planned.map(({ uri }) => uri.toString())),
        });
      }
    }
    const [first] = failed;
    if (first && planned.length === 1) {
      throw first.error;
    }
    if (first) {
      const names = failed.map(({ uri }) => baseName(uri)).join(', ');
      throw new UserError(
        `Changed ${planned.length - failed.length} of ${planned.length} scribbles; ${failed.length} failed: ${names}`,
      );
    }
    return planned.length;
  });
}

/**
 * Writes one planned change: through its editor when open, else to disk.
 * `root` is the project folder the file must stay in.
 */
async function apply(
  { uri, document, bom, before, after }: Planned,
  root: vscode.Uri,
): Promise<void> {
  if (!document) {
    await writeTextAtomic(uri, bom + after, root, { links: 'follow' });
    return;
  }
  // Saving the editor writes through a link at the file, too.
  await assertWritable(uri, root, 'follow');
  const wasDirty = document.isDirty;
  const change = minimalChange(before, after);
  if (change) {
    const edit = new vscode.WorkspaceEdit();
    edit.replace(
      uri,
      new vscode.Range(
        document.positionAt(change.start),
        document.positionAt(change.end),
      ),
      change.insert,
    );
    if (!(await vscode.workspace.applyEdit(edit))) {
      throw new Error(
        `Could not change the front matter of ${vscode.workspace.asRelativePath(uri)}`,
      );
    }
  }
  // The writer's own unsaved changes stay unsaved.
  if (!wasDirty && !(await document.save())) {
    throw new UserError(
      `Could not save ${baseName(uri)}; its metadata change is in the editor, unsaved.`,
    );
  }
}
