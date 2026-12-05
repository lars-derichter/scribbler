import * as vscode from 'vscode';
import { setFrontMatter } from '../../core/frontmatter';
import { minimalChange } from '../../core/textEdit';
import { openFile } from '../editors';
import { readText, writeTextAtomic } from '../fsUtil';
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
  before: string;
  after: string;
}

/**
 * Changes front matter keys of scribbles, the one way metadata is written.
 * A file open in an editor gets a minimal edit of the editor's text: a
 * clean editor is saved afterwards, one with unsaved changes stays unsaved
 * with the change applied. Other files are written atomically. When any
 * file's front matter is malformed, nothing is written. Runs inside
 * `project.run` (do not call it from code that already runs there).
 * Returns the number of files that changed.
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
      const before = document
        ? document.getText()
        : await readText(scribble.uri);
      let after: string;
      try {
        after = setFrontMatter(before, changes);
      } catch {
        const uri = scribble.uri;
        throw new UserError(
          `The front matter of ${scribble.fileName} is not valid YAML, so Scribbles did not change it. Fix the lines between the --- fences first.`,
          [{ title: 'Open File', run: () => openFile(uri, { cursorLine: 0 }) }],
        );
      }
      if (after !== before) {
        planned.push({ uri: scribble.uri, document, before, after });
      }
    }

    for (const { uri, document, before, after } of planned) {
      if (!document) {
        await writeTextAtomic(uri, after);
        continue;
      }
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
      if (!wasDirty) {
        await document.save();
      }
    }

    if (planned.length > 0) {
      await manager.reloadNow(project, {
        changed: new Set(planned.map(({ uri }) => uri.toString())),
      });
    }
    return planned.length;
  });
}
