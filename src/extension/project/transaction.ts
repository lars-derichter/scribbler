import * as vscode from 'vscode';
import {
  type Manifest,
  parseManifest,
  type Section,
  updateManifestDocument,
} from '../../core/manifest';
import { type SectionChange, sectionFiles } from '../../core/tree';
import {
  assertWritable,
  exists,
  fileKey,
  listFiles,
  readTextToRewrite,
  writeNewFile,
  writeTextAtomic,
} from '../fsUtil';
import { BOM } from '../../core/encoding';
import { saveAction, UserError } from '../notify';
import { MANIFEST_FILE, type Project } from './project';
import { openManifest, type ProjectManager } from './projectManager';
import { sameFile } from '../openDocuments';

/** A file to move or rename; `to` must not exist. */
export interface FileMove {
  from: vscode.Uri;
  to: vscode.Uri;
}

/**
 * An existing file to rewrite. `before` and `after` are its whole text,
 * byte order mark included; `before` must be what is on disk.
 */
export interface FileRewrite {
  uri: vscode.Uri;
  before: string;
  after: string;
}

/** What an edit wrote to the manifest, byte order mark included. */
export interface AppliedManifest {
  before: string;
  after: string;
}

/** What an edit wants done; see `applyEdit` for the order. */
export interface EditPlan {
  /** The new manifest; unchanged parts are written back untouched. */
  manifest: Manifest;
  /**
   * The manifest's exact new text (byte order mark included), written
   * instead of `manifest`: to restore an earlier version byte for byte.
   */
  manifestText?: string;
  /** Folders to create first (no error when they exist). */
  folders?: vscode.Uri[];
  /** New files; an existing file is never overwritten. */
  creates?: { uri: vscode.Uri; content: string | Uint8Array }[];
  /**
   * Existing files to rewrite on disk. Refused when an editor has unsaved
   * changes to one, or the file no longer holds `before`.
   */
  rewrites?: FileRewrite[];
  moves?: FileMove[];
  /** Files to delete after the manifest is written. */
  deletes?: vscode.Uri[];
  /** Called once everything is written, with the manifest's two versions. */
  onApplied?: (manifest: AppliedManifest) => void;
}

/** The fresh state an edit is planned on. */
export interface EditState {
  manifest: Manifest;
  /** The manifest's text on disk, byte order mark included. */
  manifestText: string;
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
      document.isDirty && sameFile(document.uri, project.manifestUri),
  );
  if (dirty) {
    throw new UserError(
      `Save or revert your changes to ${MANIFEST_FILE} first: Scribbler changes the outline in that file.`,
      [{ title: 'Open scribbler.yaml', run: () => openManifest(project) }],
    );
  }

  const { text, bom } = await readTextToRewrite(project.manifestUri);
  const parsed = parseManifest(text);
  if (!parsed.ok) {
    await manager.reloadNow(project);
    throw new UserError(
      `Fix the errors in ${MANIFEST_FILE} first: Scribbler changes the outline in that file.`,
      [
        {
          title: 'Open scribbler.yaml',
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
 * a consistent state: folders and new files first, then rewrites of
 * existing files, then file moves (through VS Code, so open editors follow,
 * unsaved changes included), then the manifest, then deletions. When a
 * rewrite, a move or the manifest write fails, the moves, rewrites (their
 * old text written back) and new files done so far are undone and the
 * error is rethrown.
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
    manifestText: bom + text,
    files: (sectionId) => listings.get(sectionId) ?? new Set(),
  });
  if (!plan) {
    return false;
  }

  // Nothing is written when any target leads, links resolved, out of the
  // project or where Scribbler never writes (a hidden folder, the
  // manifest), so a refused edit leaves no half-done state behind. Moves,
  // deletes and new files replace a link at the path itself; creating a
  // folder and rewriting a scribble follow it.
  const root = project.folder.uri;
  for (const uri of [
    ...(plan.folders ?? []),
    ...(plan.rewrites ?? []).map((rewrite) => rewrite.uri),
  ]) {
    await assertWritable(uri, root, 'follow');
  }
  for (const uri of [
    ...(plan.creates ?? []).map((create) => create.uri),
    ...(plan.moves ?? []).flatMap((move) => [move.from, move.to]),
    ...(plan.deletes ?? []),
  ]) {
    await assertWritable(uri, root);
  }

  for (const folder of plan.folders ?? []) {
    await vscode.workspace.fs.createDirectory(folder);
  }
  let applied: AppliedManifest | undefined;
  const created: vscode.Uri[] = [];
  const rewritten: FileRewrite[] = [];
  const moved: FileMove[] = [];
  /**
   * Undoes what was done so far; returns what could not be put back. When
   * a rewritten file cannot get its old text back, the new files stay:
   * the text that moved out of it may be in them and nowhere else.
   */
  const undo = async (): Promise<string[]> => {
    const problems: string[] = [];
    for (const move of [...moved].reverse()) {
      if (!(await renameFile(move.to, move.from).catch(() => false))) {
        problems.push(`${relative(move.from)} is now ${relative(move.to)}`);
      }
    }
    let restored = true;
    for (const rewrite of [...rewritten].reverse()) {
      // A file changed since the edit wrote it holds someone's newer text:
      // writing the old text back would lose that.
      if (!(await holds(rewrite.uri, rewrite.after))) {
        restored = false;
        problems.push(
          `${relative(rewrite.uri)} changed after Scribbler wrote it, so Scribbler left it as it is`,
        );
        continue;
      }
      try {
        await writeTextAtomic(rewrite.uri, rewrite.before, root, {
          links: 'follow',
        });
      } catch {
        restored = false;
        problems.push(`${relative(rewrite.uri)} keeps its new text`);
      }
    }
    if (!restored) {
      if (created.length > 0) {
        problems.push(
          `the new ${created.length === 1 ? 'file' : 'files'} ${created.map(relative).join(', ')} ${created.length === 1 ? 'stays' : 'stay'}, so no text is lost: ${created.length === 1 ? 'it holds' : 'they hold'} the rest of the text`,
        );
      }
      return problems;
    }
    for (const uri of created) {
      try {
        await vscode.workspace.fs.delete(uri);
      } catch {
        problems.push(`the new file ${relative(uri)} could not be removed`);
      }
    }
    return problems;
  };

  try {
    for (const { uri, content } of plan.creates ?? []) {
      await writeNewFile(uri, content, root);
      created.push(uri);
    }
    for (const rewrite of plan.rewrites ?? []) {
      await checkUnchanged(rewrite);
      await writeTextAtomic(rewrite.uri, rewrite.after, root, {
        links: 'follow',
      });
      rewritten.push(rewrite);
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
    let newBom = bom;
    let newText: string;
    if (plan.manifestText === undefined) {
      newText = updateManifestDocument(parsed.document, plan.manifest);
    } else {
      newBom = plan.manifestText.startsWith(BOM) ? BOM : '';
      newText = plan.manifestText.slice(newBom.length);
    }
    if (newBom + newText !== bom + text) {
      // Listing, building and moving took a while: another window, editor
      // or git may have changed the project file since it was read.
      await checkUnchanged(
        {
          uri: project.manifestUri,
          before: bom + text,
          after: newBom + newText,
        },
        MANIFEST_FILE,
      );
      await writeTextAtomic(project.manifestUri, newBom + newText, root);
    }
    project.setManifestText(newText);
    applied = { before: bom + text, after: newBom + newText };
  } catch (error) {
    const problems = await undo();
    if (problems.length > 0) {
      const message = error instanceof Error ? error.message : String(error);
      throw new UserError(
        `Scribbler could not finish this change (${message.replace(/\.$/, '')}) and could not undo all of it: ${problems.join('; ')}. Check these files before you go on; the outline was not changed.`,
        [],
        'error',
      );
    }
    throw error;
  }

  if (applied) {
    plan.onApplied?.(applied);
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
    [
      ...created,
      ...rewritten.map((rewrite) => rewrite.uri),
      ...moved.map((move) => move.to),
    ].map((uri) => uri.toString()),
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

/**
 * `applyEdit`, also returning the file moves of the plan it applied (none
 * when there was nothing to do), so links can follow them afterwards.
 */
export async function applyEditWithMoves(
  manager: ProjectManager,
  project: Project,
  build: (
    state: EditState,
  ) => EditPlan | undefined | Promise<EditPlan | undefined>,
): Promise<{ applied: boolean; moves: FileMove[] }> {
  let moves: FileMove[] = [];
  const applied = await applyEdit(manager, project, async (state) => {
    const plan = await build(state);
    moves = plan?.moves ?? [];
    return plan;
  });
  return { applied, moves: applied ? moves : [] };
}

/**
 * Refuses a rewrite when an editor has unsaved changes to the file, or the
 * file no longer holds the text the edit was planned on.
 */
async function checkUnchanged(
  rewrite: FileRewrite,
  name = vscode.workspace.asRelativePath(rewrite.uri),
): Promise<void> {
  const dirty = vscode.workspace.textDocuments.some(
    (document) =>
      document.isDirty && fileKey(document.uri) === fileKey(rewrite.uri),
  );
  if (dirty) {
    throw new UserError(
      `${name} has unsaved changes. Save it, then try again; Scribbler changed nothing.`,
      [saveAction([rewrite.uri])],
    );
  }
  const { text, bom } = await readTextToRewrite(rewrite.uri);
  if (bom + text !== rewrite.before) {
    throw new UserError(
      `${name} changed on disk in the meantime. Try again; Scribbler changed nothing.`,
    );
  }
}

/** Whether the file holds exactly `text` (byte order mark included). */
async function holds(uri: vscode.Uri, text: string): Promise<boolean> {
  try {
    const current = await readTextToRewrite(uri);
    return current.bom + current.text === text;
  } catch {
    return false;
  }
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

/** Names taken in a section folder: listed in the manifest or on disk. */
export function takenNames(state: EditState, section: Section): Set<string> {
  return new Set([...sectionFiles(section), ...state.files(section.id)]);
}

function relative(uri: vscode.Uri): string {
  return vscode.workspace.asRelativePath(uri, false);
}
