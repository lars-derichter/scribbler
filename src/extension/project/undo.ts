import { createHash } from 'node:crypto';
import * as vscode from 'vscode';
import { exists, fileKey, readTextToRewrite } from '../fsUtil';
import type { LinkUpdate } from '../links/linkUpkeep';
import { saveAction, UserError } from '../notify';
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
 * What a split, merge, import or review (accepting, rejecting or
 * resolving all CriticMarkup in several scribbles) changed, to put it
 * back: the manifest and
 * each rewritten file as they were before, and a hash of what the operation
 * left in each touched file, to tell whether anything changed since.
 */
export interface UndoSnapshot {
  /** Tells an Undo button of an older operation that it is stale. */
  readonly id: number;
  readonly kind: 'split' | 'merge' | 'import' | 'review';
  /**
   * The title of the scribble that was split or merged into; for an
   * import, where it went as messages name it (`Draft`, `'Chapter One'`);
   * for a review, what it did (`accepting the changes in 'Calm'`).
   */
  readonly title: string;
  /** The node to select after the undo, if any. */
  readonly nodeId: string | undefined;
  readonly manifest: { before: string; afterHash: string };
  /**
   * Rewritten files: `uri` is where the file is after the operation (an
   * import can move a file and add its title), `before` its old text.
   */
  readonly rewrites: { uri: vscode.Uri; before: string; afterHash: string }[];
  readonly creates: { uri: vscode.Uri; afterHash: string }[];
  /** Files moved unchanged; `hash` is undefined for a missing file. */
  readonly moves: (FileMove & { hash: string | undefined })[];
  /** What else to set back once the undo is done; its failure is its own. */
  readonly afterUndo?: () => Promise<void>;
  /** The link update that followed the operation, taken back with it. */
  readonly links?: LinkUpdate;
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
 * One level of undo per project for split, merge, import and review. A
 * new operation replaces the snapshot of the previous one.
 */
export class UndoStore {
  private readonly snapshots = new Map<string, UndoSnapshot>();
  private nextId = 1;
  private readonly emitter = new vscode.EventEmitter<void>();
  /** Fires when a snapshot is recorded or goes. */
  readonly onDidChange = this.emitter.event;

  dispose(): void {
    this.emitter.dispose();
  }

  /** Records what an operation changed; returns the snapshot's id. */
  record(
    project: Project,
    input: {
      kind: UndoSnapshot['kind'];
      title: string;
      nodeId: string | undefined;
      manifest: AppliedManifest;
      rewrites: readonly FileRewrite[];
      creates: readonly { uri: vscode.Uri; content: string }[];
      moves: readonly (FileMove & { hash: string | undefined })[];
      afterUndo?: () => Promise<void>;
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
      ...(input.afterUndo ? { afterUndo: input.afterUndo } : {}),
    });
    this.emitter.fire();
    return id;
  }

  /**
   * Adds the link update made right after operation `id` on its behalf
   * (links that followed a merge): the files it changed count as what the
   * operation left in them, so its undo still works, and that undo takes
   * the update back too. When the update's own Undo button takes it back
   * first, the files it wrote count as the operation's result again.
   */
  async refresh(
    project: Project,
    id: number | undefined,
    links: LinkUpdate | undefined,
  ): Promise<void> {
    if (!links || !(await this.rehash(project, id, links.uris))) {
      return;
    }
    const snapshot = this.snapshots.get(project.key);
    if (snapshot) {
      this.snapshots.set(project.key, { ...snapshot, links });
    }
    links.onDidUndo(async (uris) => {
      await this.rehash(project, id, uris);
    });
  }

  /**
   * Takes the files in `uris` as they are now as what operation `id` left
   * in them. False when `id` is not the snapshot kept for the project.
   */
  private async rehash(
    project: Project,
    id: number | undefined,
    uris: readonly vscode.Uri[],
  ): Promise<boolean> {
    const snapshot = this.snapshots.get(project.key);
    if (!snapshot || snapshot.id !== id) {
      return false;
    }
    const touched = new Set(uris.map(fileKey));
    const hashOf = async (uri: vscode.Uri, hash: string) =>
      touched.has(fileKey(uri)) ? ((await hashFile(uri)) ?? hash) : hash;
    const rewrites = await Promise.all(
      snapshot.rewrites.map(async (rewrite) => ({
        ...rewrite,
        afterHash: await hashOf(rewrite.uri, rewrite.afterHash),
      })),
    );
    const creates = await Promise.all(
      snapshot.creates.map(async (create) => ({
        ...create,
        afterHash: await hashOf(create.uri, create.afterHash),
      })),
    );
    const moves = await Promise.all(
      snapshot.moves.map(async (move) => ({
        ...move,
        hash:
          move.hash === undefined
            ? undefined
            : await hashOf(move.to, move.hash),
      })),
    );
    // A later operation may have taken its place while hashing.
    if (this.snapshots.get(project.key)?.id !== id) {
      return false;
    }
    this.snapshots.set(project.key, {
      ...(this.snapshots.get(project.key) ?? snapshot),
      rewrites,
      creates,
      moves,
    });
    return true;
  }

  get(project: Project): UndoSnapshot | undefined {
    return this.snapshots.get(project.key);
  }

  /**
   * Puts the files and the manifest back as they were before the last
   * split, merge, import or review: rewritten files get their old text (before
   * they move back), moved files go back,
   * created files are deleted, and links the operation updated in other
   * files are put back. Refused, changing nothing, when any of them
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
        'There is no split, merge, import or review to undo in this project.',
      );
    }
    if (id !== undefined && snapshot.id !== id) {
      throw new UserError(
        `That ${snapshot.kind} can no longer be undone: a later split, merge, import or review took its place.`,
      );
    }
    const what = describeSnapshot(snapshot);
    await project.run(() =>
      applyEdit(manager, project, async (state) => {
        // A file both moved and rewritten is named once.
        const changed = new Set<string>();
        const unsaved = new Set<string>();
        const unsavedUris: vscode.Uri[] = [];
        const title = (uri: vscode.Uri) => {
          const scribble = project.findByUri(uri);
          return scribble ? `'${scribble.title}'` : name(uri);
        };
        if (isDirty(project.manifestUri)) {
          unsaved.add(MANIFEST_FILE);
          unsavedUris.push(project.manifestUri);
        } else if (
          hashText(state.manifestText) !== snapshot.manifest.afterHash
        ) {
          changed.add(`the outline (${MANIFEST_FILE})`);
        }
        const check = async (uri: vscode.Uri, hash: string) => {
          if (isDirty(uri)) {
            if (!unsaved.has(title(uri))) {
              unsavedUris.push(uri);
            }
            unsaved.add(title(uri));
          } else if ((await hashFile(uri)) !== hash) {
            changed.add(name(uri));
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
            changed.add(`${name(move.from)} (a new file)`);
          }
        }
        if (unsaved.size > 0) {
          throw new UserError(
            `Cannot undo ${what}: ${list([...unsaved])} ${unsaved.size === 1 ? 'has' : 'have'} unsaved changes. Save or revert ${unsaved.size === 1 ? 'it' : 'them'}, then undo again; Scribbler changed nothing.`,
            [saveAction(unsavedUris)],
          );
        }
        if (changed.size > 0) {
          throw new UserError(
            `Cannot undo ${what}: ${list([...changed])} changed since. Scribbler changed nothing; undo those changes by hand if you need the old text back.`,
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
    this.emitter.fire();
    await closeEditors(snapshot.creates.map((create) => create.uri));
    // The rewritten files have their old text back already; moved files
    // are back where they were.
    await snapshot.links
      ?.undo({
        skip: snapshot.rewrites.map((rewrite) => rewrite.uri),
        moved: snapshot.moves
          .filter((move) => move.hash !== undefined)
          .map((move) => ({ from: move.to, to: move.from })),
      })
      .catch(() => undefined);
    await snapshot.afterUndo?.().catch(() => undefined);
    return snapshot;
  }
}

/**
 * Keeps the context key `scribbler.canUndo` true while an open project has
 * a split, merge, import or review to undo, so the palette shows **Undo
 * Last Split, Merge, Import or Review** only then.
 */
export function registerCanUndoContext(
  manager: ProjectManager,
  store: UndoStore,
): vscode.Disposable {
  let published: boolean | undefined;
  const update = () => {
    const value = canUndo(manager, store);
    if (value !== published) {
      published = value;
      void vscode.commands.executeCommand(
        'setContext',
        'scribbler.canUndo',
        value,
      );
    }
  };
  update();
  return vscode.Disposable.from(
    store.onDidChange(update),
    // A project that closes takes its undo along.
    manager.onDidChange(update),
  );
}

/** Whether an open project has a split, merge, import or review to undo. */
export function canUndo(manager: ProjectManager, store: UndoStore): boolean {
  return manager.list().some((project) => store.get(project) !== undefined);
}

/**
 * "the split of 'The Storm'", "the import into Draft", "accepting the
 * changes in 'Calm'".
 */
export function describeSnapshot(snapshot: UndoSnapshot): string {
  switch (snapshot.kind) {
    case 'import':
      return `the import into ${snapshot.title}`;
    case 'review':
      return snapshot.title;
    default:
      return `the ${snapshot.kind} of '${snapshot.title}'`;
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
