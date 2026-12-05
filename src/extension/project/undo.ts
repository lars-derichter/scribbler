import { createHash } from 'node:crypto';
import * as vscode from 'vscode';
import { exists, readTextToRewrite } from '../fsUtil';
import { UserError } from '../notify';
import { MANIFEST_FILE, type Project } from './project';
import type { ProjectManager } from './projectManager';
import {
  type AppliedManifest,
  applyEdit,
  type FileMove,
  type FileRewrite,
} from './transaction';

const encoder = new TextEncoder();

/**
 * What a split or merge changed, to put it back: the manifest and each
 * rewritten file as they were before, and a hash of what the operation left
 * in each touched file, to tell whether anything changed since.
 */
export interface UndoSnapshot {
  /** Tells an Undo button of an older operation that it is stale. */
  readonly id: number;
  readonly kind: 'split' | 'merge';
  /** The title of the scribble that was split or merged into. */
  readonly title: string;
  /** The node to select after the undo. */
  readonly nodeId: string;
  readonly manifest: { before: string; afterHash: string };
  readonly rewrites: { uri: vscode.Uri; before: string; afterHash: string }[];
  readonly creates: { uri: vscode.Uri; afterHash: string }[];
  /** Files moved unchanged; `hash` is undefined for a missing file. */
  readonly moves: (FileMove & { hash: string | undefined })[];
}

export function hashText(text: string): string {
  return hashBytes(encoder.encode(text));
}

function hashBytes(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** The hash of a file's bytes, or undefined when it does not exist. */
export async function hashFile(uri: vscode.Uri): Promise<string | undefined> {
  try {
    return hashBytes(await vscode.workspace.fs.readFile(uri));
  } catch {
    return undefined;
  }
}

function isDirty(uri: vscode.Uri): boolean {
  return vscode.workspace.textDocuments.some(
    (document) =>
      document.isDirty && document.uri.toString() === uri.toString(),
  );
}

function name(uri: vscode.Uri): string {
  return vscode.workspace.asRelativePath(uri, false);
}

function list(names: readonly string[]): string {
  if (names.length <= 1) {
    return names.join('');
  }
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1] ?? ''}`;
}

/**
 * One level of undo per project for split and merge. A new operation
 * replaces the snapshot of the previous one.
 */
export class UndoStore {
  private readonly snapshots = new Map<string, UndoSnapshot>();
  private nextId = 1;

  /** Records what an operation changed; returns the snapshot's id. */
  record(
    project: Project,
    input: {
      kind: UndoSnapshot['kind'];
      title: string;
      nodeId: string;
      manifest: AppliedManifest;
      rewrites: readonly FileRewrite[];
      creates: readonly { uri: vscode.Uri; content: string }[];
      moves: readonly (FileMove & { hash: string | undefined })[];
    },
  ): number {
    const id = this.nextId++;
    this.snapshots.set(project.key, {
      id,
      kind: input.kind,
      title: input.title,
      nodeId: input.nodeId,
      manifest: {
        before: input.manifest.before,
        afterHash: hashText(input.manifest.after),
      },
      rewrites: input.rewrites.map(({ uri, before, after }) => ({
        uri,
        before,
        afterHash: hashText(after),
      })),
      creates: input.creates.map(({ uri, content }) => ({
        uri,
        afterHash: hashText(content),
      })),
      moves: input.moves.map((move) => ({ ...move })),
    });
    return id;
  }

  get(project: Project): UndoSnapshot | undefined {
    return this.snapshots.get(project.key);
  }

  /**
   * Puts the files and the manifest back as they were before the last split
   * or merge: rewritten files get their old text, moved files go back,
   * created files are deleted. Refused, changing nothing, when any of them
   * or the manifest changed since, or has unsaved changes. With `id`, only
   * that operation is undone. Queues itself with `project.run`.
   */
  async undo(
    manager: ProjectManager,
    project: Project,
    id?: number,
  ): Promise<UndoSnapshot> {
    const snapshot = this.snapshots.get(project.key);
    if (!snapshot) {
      throw new UserError(
        'There is no split or merge to undo in this project.',
      );
    }
    if (id !== undefined && snapshot.id !== id) {
      throw new UserError(
        `That ${snapshot.kind === 'split' ? 'split' : 'merge'} can no longer be undone: a later split or merge took its place.`,
      );
    }
    const what = `the ${snapshot.kind} of '${snapshot.title}'`;
    await project.run(() =>
      applyEdit(manager, project, async (state) => {
        const changed: string[] = [];
        const unsaved: string[] = [];
        if (isDirty(project.manifestUri)) {
          unsaved.push(MANIFEST_FILE);
        } else if (
          hashText(state.manifestText) !== snapshot.manifest.afterHash
        ) {
          changed.push(`the outline (${MANIFEST_FILE})`);
        }
        const check = async (uri: vscode.Uri, hash: string) => {
          if (isDirty(uri)) {
            unsaved.push(name(uri));
          } else if ((await hashFile(uri)) !== hash) {
            changed.push(name(uri));
          }
        };
        for (const rewrite of snapshot.rewrites) {
          await check(rewrite.uri, rewrite.afterHash);
        }
        for (const create of snapshot.creates) {
          await check(create.uri, create.afterHash);
        }
        for (const move of snapshot.moves) {
          if (move.hash === undefined) {
            continue;
          }
          await check(move.to, move.hash);
          if (await exists(move.from)) {
            changed.push(`${name(move.from)} (a new file)`);
          }
        }
        if (unsaved.length > 0) {
          throw new UserError(
            `Cannot undo ${what}: ${list(unsaved)} ${unsaved.length === 1 ? 'has' : 'have'} unsaved changes. Save or revert them first.`,
          );
        }
        if (changed.length > 0) {
          throw new UserError(
            `Cannot undo ${what}: ${list(changed)} changed since. Scribbles changed nothing; undo those changes by hand if you need the old text back.`,
          );
        }

        const rewrites: FileRewrite[] = [];
        for (const rewrite of snapshot.rewrites) {
          const { text, bom } = await readTextToRewrite(rewrite.uri);
          rewrites.push({
            uri: rewrite.uri,
            before: bom + text,
            after: rewrite.before,
          });
        }
        return {
          manifest: state.manifest,
          manifestText: snapshot.manifest.before,
          rewrites,
          moves: snapshot.moves
            .filter((move) => move.hash !== undefined)
            .reverse()
            .map((move) => ({ from: move.to, to: move.from })),
          deletes: snapshot.creates.map((create) => create.uri),
        };
      }),
    );
    this.snapshots.delete(project.key);
    await closeEditors(snapshot.creates.map((create) => create.uri));
    return snapshot;
  }
}

/** Closes the (unchanged) editors of files the undo deleted. */
async function closeEditors(uris: readonly vscode.Uri[]): Promise<void> {
  const keys = new Set(uris.map((uri) => uri.toString()));
  const tabs = vscode.window.tabGroups.all
    .flatMap((group) => group.tabs)
    .filter(
      (tab) =>
        tab.input instanceof vscode.TabInputText &&
        keys.has(tab.input.uri.toString()) &&
        !tab.isDirty,
    );
  if (tabs.length > 0) {
    await vscode.window.tabGroups.close(tabs).then(undefined, () => false);
  }
}
