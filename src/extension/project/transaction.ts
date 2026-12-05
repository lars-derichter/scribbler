import * as vscode from 'vscode';
import {
  type Manifest,
  parseManifest,
  type Section,
  updateManifestDocument,
} from '../../core/manifest';
import type { SectionChange } from '../../core/tree';
import {
  exists,
  listFiles,
  readTextToRewrite,
  writeNewFile,
  writeTextAtomic,
} from '../fsUtil';
import { UserError } from '../notify';
import { MANIFEST_FILE, type Project } from './project';
import { openManifest, type ProjectManager } from './projectManager';

/** A file to move or rename; `to` must not exist. */
export interface FileMove {
  from: vscode.Uri;
  to: vscode.Uri;
}

/** What an edit wants done; see `applyEdit` for the order. */
export interface EditPlan {
  /** The new manifest; unchanged parts are written back untouched. */
  manifest: Manifest;
  /** Folders to create first (no error when they exist). */
  folders?: vscode.Uri[];
  /** New files; an existing file is never overwritten. */
  creates?: { uri: vscode.Uri; content: string | Uint8Array }[];
  moves?: FileMove[];
  /** Files to delete after the manifest is written. */
  deletes?: vscode.Uri[];
}

/** The fresh state an edit is planned on. */
export interface EditState {
  manifest: Manifest;
  /** File names on disk in a section's folder. */
  files(sectionId: string): ReadonlySet<string>;
}

/**
 * Reads the manifest for an edit, or throws a UserError when it cannot be
 * edited now: unsaved changes in an editor, errors, or not UTF-8. `bom` is
 * its byte order mark, to write back. Commands that change
 * a file before their outline edit call this first, so they never change
 * the file and then fail on the manifest. Call inside `project.run`.
 */
export async function readManifestForEdit(
  manager: ProjectManager,
  project: Project,
): Promise<{ text: string; bom: string; parsed: ParseSuccess }> {
  const dirty = vscode.workspace.textDocuments.find(
    (document) =>
      document.isDirty &&
      document.uri.toString() === project.manifestUri.toString(),
  );
  if (dirty) {
    throw new UserError(
      `Save or revert your changes to ${MANIFEST_FILE} first: Scribbles changes the outline in that file.`,
      [{ title: 'Open Manifest', run: () => openManifest(project) }],
    );
  }

  const { text, bom } = await readTextToRewrite(project.manifestUri);
  const parsed = parseManifest(text);
  if (!parsed.ok) {
    await manager.reloadNow(project);
    throw new UserError(
      `Fix the errors in ${MANIFEST_FILE} first: Scribbles changes the outline in that file.`,
      [
        {
          title: 'Open Manifest',
          run: () => openManifest(project, parsed.errors[0]?.line),
        },
      ],
    );
  }
  if (text !== project.manifestText) {
    // Changed outside the extension and not reloaded yet.
    await manager.reloadNow(project);
  }
  return { text, bom, parsed };
}

type ParseSuccess = Extract<ReturnType<typeof parseManifest>, { ok: true }>;

/**
 * Applies an edit to a project's files and manifest so that a failure leaves
 * a consistent state: folders and new files first, then file moves (through
 * VS Code, so open editors follow, unsaved changes included), then the
 * manifest, then deletions. When a move or the manifest write fails, the
 * moves and new files done so far are undone and the error is rethrown.
 * Deletions come last because they cannot be undone: if one fails, the file
 * stays behind as an unlisted file instead of the outline pointing at
 * nothing.
 *
 * The plan is built from the manifest on disk, read again here, so an edit
 * never overwrites changes made outside the extension. Call inside
 * `project.run`. Returns false when `build` returned nothing to do.
 */
export async function applyEdit(
  manager: ProjectManager,
  project: Project,
  build: (
    state: EditState,
  ) => EditPlan | undefined | Promise<EditPlan | undefined>,
): Promise<boolean> {
  const { text, bom, parsed } = await readManifestForEdit(manager, project);

  const listings = new Map<string, ReadonlySet<string>>();
  for (const section of parsed.manifest.sections) {
    listings.set(
      section.id,
      new Set(await listFiles(project.sectionUri(section))),
    );
  }
  const plan = await build({
    manifest: parsed.manifest,
    files: (sectionId) => listings.get(sectionId) ?? new Set(),
  });
  if (!plan) {
    return false;
  }

  for (const folder of plan.folders ?? []) {
    await vscode.workspace.fs.createDirectory(folder);
  }
  const created: vscode.Uri[] = [];
  const moved: FileMove[] = [];
  const undo = async () => {
    for (const move of [...moved].reverse()) {
      await renameFile(move.to, move.from);
    }
    for (const uri of created) {
      await vscode.workspace.fs.delete(uri).then(undefined, () => undefined);
    }
  };

  try {
    for (const { uri, content } of plan.creates ?? []) {
      await writeNewFile(uri, content);
      created.push(uri);
    }
    for (const move of plan.moves ?? []) {
      if (!(await exists(move.from))) {
        // A missing file stays missing in its new place.
        continue;
      }
      await vscode.workspace.fs.createDirectory(
        vscode.Uri.joinPath(move.to, '..'),
      );
      if (await exists(move.to)) {
        throw new Error(
          `${vscode.workspace.asRelativePath(move.to)} already exists`,
        );
      }
      if (!(await renameFile(move.from, move.to))) {
        throw new Error(
          `Could not move ${vscode.workspace.asRelativePath(move.from)} to ${vscode.workspace.asRelativePath(move.to)}`,
        );
      }
      moved.push(move);
    }
    const newText = updateManifestDocument(parsed.document, plan.manifest);
    if (newText !== text) {
      await writeTextAtomic(project.manifestUri, bom + newText);
    }
    project.setManifestText(newText);
  } catch (error) {
    await undo();
    throw error;
  }

  const leftBehind: string[] = [];
  for (const uri of plan.deletes ?? []) {
    try {
      await vscode.workspace.fs.delete(uri);
    } catch {
      leftBehind.push(vscode.workspace.asRelativePath(uri));
    }
  }

  const changed = new Set(
    [...created, ...moved.map((move) => move.to)].map((uri) => uri.toString()),
  );
  await project.refreshFiles({ changed });
  manager.changed(project);
  if (leftBehind.length > 0) {
    throw new UserError(
      `Could not delete ${leftBehind.join(', ')}. The outline no longer lists ${leftBehind.length === 1 ? 'it' : 'them'}; delete ${leftBehind.length === 1 ? 'it' : 'them'} in the Explorer.`,
    );
  }
  return true;
}

/** Renames through VS Code, so editors of the file follow it. */
async function renameFile(from: vscode.Uri, to: vscode.Uri): Promise<boolean> {
  const edit = new vscode.WorkspaceEdit();
  edit.renameFile(from, to, { overwrite: false });
  return vscode.workspace.applyEdit(edit);
}

/** The file moves for a tree operation's `changes`. */
export function movesFor(
  project: Project,
  sections: readonly Section[],
  changes: readonly SectionChange[],
): FileMove[] {
  const byId = new Map(sections.map((section) => [section.id, section]));
  return changes.flatMap((change) => {
    const from = byId.get(change.from);
    const to = byId.get(change.to);
    return from && to
      ? [
          {
            from: project.fileUri(from, change.fromFile),
            to: project.fileUri(to, change.toFile),
          },
        ]
      : [];
  });
}
