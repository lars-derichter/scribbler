/**
 * Reads what the writer picked to import into `ImportEntry`s for the
 * planner. Imported files come from anywhere, so the reader is careful:
 * it never follows links (a link to a folder can loop, or lead outside
 * what was picked), never reads anything that is not a regular file, does
 * not look inside hidden folders and `node_modules`, and stops with a
 * message past `IMPORT_LIMITS` instead of reading a whole disk.
 */
import * as path from 'node:path';
import * as vscode from 'vscode';
import { decodeUtf8 } from '../../core/encoding';
import {
  IMPORT_LIMITS,
  type ImportEntry,
  isIgnoredName,
} from '../../core/import';
import { comparableUri } from '../../core/uriCompare';
import { displaySafe, isMarkdownName } from '../../core/util';
import { exists, readablePathOf } from '../fsUtil';
import { MANIFEST_FILE } from '../project/project';
import { UserError } from '../notify';

/** A folder whose contents the import leaves out, and why. */
export interface Excluded {
  uri: vscode.Uri;
  reason: string;
}

export interface ReadSources {
  /** One entry per picked uri. */
  entries: ImportEntry[];
  /** The uri of every entry, by its `path`. */
  uris: Map<string, vscode.Uri>;
}

/** How the caller follows and stops a read. */
export interface ReadControl {
  isCancelled: () => boolean;
  /** Hears how many markdown files have been read. */
  progress?: (files: number) => void;
}

/** Thrown when `ReadControl.isCancelled` says to stop. */
export class ReadCancelled extends Error {
  constructor() {
    super('Reading the files to import was cancelled');
  }
}

/**
 * The limits in force: `IMPORT_LIMITS`, unless an e2e test lowers them
 * (test hook, so a test need not create 5,000 files).
 */
export const readLimits: { current: typeof IMPORT_LIMITS } = {
  current: IMPORT_LIMITS,
};

const NOT_FOLLOWED = 'a link; Scribbler does not follow links';
const ANOTHER_PROJECT = `another Scribbler project (it has its own ${MANIFEST_FILE})`;
const UNCHANGED = 'Scribbler changed nothing.';

/**
 * Reads the picked files and folders. Folders in `exclude` (the project's
 * section folders) are left out with their reason, and so is every folder
 * with a `scribbler.yaml` of its own except `ownRoot`, the project's
 * folder: another project's files are not this import's to take. Throws a
 * UserError for a pick that is another project or lies inside one within
 * the project folder, past a limit, or when a markdown file has unsaved
 * changes in an editor: the import would take the text on disk and leave
 * those changes behind. Throws `ReadCancelled` when `control` says to stop.
 */
export async function readSources(
  picked: readonly vscode.Uri[],
  exclude: readonly Excluded[],
  ownRoot?: vscode.Uri,
  control?: ReadControl,
): Promise<ReadSources> {
  const reader = new Reader(exclude, ownRoot, control);
  const entries: ImportEntry[] = [];
  for (const uri of picked) {
    entries.push(await reader.top(uri));
  }
  return { entries, uris: reader.uris };
}

/**
 * The editors with unsaved changes when it is made, to ask whether a file
 * is one of them. Compares real paths: an editor may hold the file under
 * another spelling, through a linked workspace folder (`~/novel` for
 * `/Volumes/work/novel`) or in other letter case.
 */
class UnsavedEditors {
  private readonly dirty = vscode.workspace.textDocuments
    .filter((document) => document.isDirty)
    .map((document) => document.uri);
  private paths: Promise<Set<string>> | undefined;

  async has(uri: vscode.Uri): Promise<boolean> {
    if (this.dirty.length === 0) {
      return false;
    }
    const key = uri.toString();
    if (this.dirty.some((dirty) => dirty.toString() === key)) {
      return true;
    }
    if (uri.scheme !== 'file') {
      return false;
    }
    this.paths ??= Promise.all(
      this.dirty
        .filter((dirty) => dirty.scheme === 'file')
        .map((dirty) => readablePathOf(dirty.fsPath)),
    ).then((paths) => new Set(paths));
    return (await this.paths).has(await readablePathOf(uri.fsPath));
  }
}

/**
 * Refuses, naming the first one, when one of `uris` has unsaved changes in
 * an editor now: for the moment an import writes, which can be long after
 * it read the files.
 */
export async function refuseUnsavedSources(
  uris: readonly vscode.Uri[],
): Promise<void> {
  const unsaved = new UnsavedEditors();
  for (const uri of uris) {
    if (await unsaved.has(uri)) {
      throw new UserError(
        `${displaySafe(vscode.workspace.asRelativePath(uri, false))} has unsaved changes. Save it, then import again; ${UNCHANGED}`,
      );
    }
  }
}

class Reader {
  readonly uris = new Map<string, vscode.Uri>();
  private readonly limits = readLimits.current;
  private entries = 0;
  private files = 0;
  private bytes = 0;
  private readonly dirty = new UnsavedEditors();
  private excludedPaths = new Map<string, string>();

  constructor(
    private readonly exclude: readonly Excluded[],
    private readonly ownRoot: vscode.Uri | undefined,
    private readonly control: ReadControl | undefined,
  ) {}

  async top(uri: vscode.Uri): Promise<ImportEntry> {
    const name = path.posix.basename(uri.path) || uri.path;
    this.uris.set(uri.path, uri);
    let type: vscode.FileType;
    try {
      type = (await vscode.workspace.fs.stat(uri)).type;
    } catch {
      return { name, path: uri.path, kind: 'file', skipped: 'not found' };
    }
    const kind = type & vscode.FileType.Directory ? 'folder' : 'file';
    // The excluded folders, spelled as paths below this pick, so that
    // links in the path (`/var` and `/private/var`) make no difference.
    this.excludedPaths = new Map();
    for (const { uri: folder, reason } of this.exclude) {
      const below = await relate(folder, uri);
      if (below !== 'same' && below !== 'outside') {
        this.excludedPaths.set(
          vscode.Uri.joinPath(uri, ...below.split('/')).path,
          reason,
        );
      } else if (
        below === 'same' ||
        (await relate(uri, folder)) !== 'outside'
      ) {
        return { name, path: uri.path, kind, skipped: reason };
      }
    }
    if (kind === 'folder') {
      await this.refuseInsideProject(uri, name);
    }
    // Picked on purpose: read even when its name is hidden.
    return { ...(await this.entry(uri, name, type, 0)), picked: true };
  }

  /**
   * Refuses a pick inside the project folder that lies in another project
   * nested there: moving its files would break that project's outline.
   */
  private async refuseInsideProject(
    uri: vscode.Uri,
    name: string,
  ): Promise<void> {
    if (!this.ownRoot) {
      return;
    }
    const below = await relate(uri, this.ownRoot);
    if (below === 'same' || below === 'outside') {
      return;
    }
    let folder = uri;
    for (let up = below.split('/').length - 1; up > 0; up--) {
      folder = vscode.Uri.joinPath(folder, '..');
      if (await exists(vscode.Uri.joinPath(folder, MANIFEST_FILE))) {
        throw new UserError(
          `${displaySafe(name)} is inside another Scribbler project (${displaySafe(vscode.workspace.asRelativePath(folder, false))} has its own ${MANIFEST_FILE}). Scribbler doesn't import from one project into another; ${UNCHANGED}`,
        );
      }
    }
  }

  private async entry(
    uri: vscode.Uri,
    name: string,
    type: vscode.FileType,
    depth: number,
  ): Promise<ImportEntry> {
    if (this.control?.isCancelled()) {
      throw new ReadCancelled();
    }
    this.uris.set(uri.path, uri);
    const isFolder = (type & vscode.FileType.Directory) !== 0;
    const entry: ImportEntry = {
      name,
      path: uri.path,
      kind: isFolder ? 'folder' : 'file',
    };
    if (depth > 0 && isIgnoredName(name)) {
      // Counted, not read.
      return entry;
    }
    const excluded = this.excludedPaths.get(uri.path);
    if (excluded !== undefined) {
      return { ...entry, skipped: excluded };
    }
    if (type & vscode.FileType.SymbolicLink) {
      return { ...entry, skipped: NOT_FOLLOWED };
    }
    if (isFolder) {
      return this.folder(entry, uri, depth);
    }
    if (type !== vscode.FileType.File) {
      return { ...entry, skipped: 'not a regular file' };
    }
    if (!isMarkdownName(name)) {
      return entry;
    }
    return this.markdown(entry, uri);
  }

  private async folder(
    entry: ImportEntry,
    uri: vscode.Uri,
    depth: number,
  ): Promise<ImportEntry> {
    if (depth >= this.limits.depth) {
      throw new UserError(
        `What you picked has folders nested more than ${this.limits.depth} levels deep. Import a smaller folder; ${UNCHANGED}`,
      );
    }
    let listing: [string, vscode.FileType][];
    try {
      listing = await vscode.workspace.fs.readDirectory(uri);
    } catch {
      return { ...entry, skipped: 'could not be read' };
    }
    const manifest = listing.some(
      ([child, type]) =>
        child.toLowerCase() === MANIFEST_FILE &&
        (type & vscode.FileType.File) !== 0,
    );
    if (manifest) {
      const own =
        this.ownRoot !== undefined &&
        (await relate(uri, this.ownRoot)) === 'same';
      if (depth === 0 && !own) {
        throw new UserError(
          `${displaySafe(entry.name)} is another Scribbler project (it has its own ${MANIFEST_FILE}). Scribbler doesn't import one project into another; ${UNCHANGED}`,
        );
      }
      if (depth > 0) {
        return {
          ...entry,
          skipped: own
            ? 'the folder of this Scribbler project'
            : ANOTHER_PROJECT,
        };
      }
    }
    this.entries += listing.length;
    if (this.entries > this.limits.entries) {
      throw new UserError(
        `What you picked holds more than ${this.limits.entries.toLocaleString('en-US')} files and folders. Import a smaller folder; ${UNCHANGED}`,
      );
    }
    const children: ImportEntry[] = [];
    for (const [name, type] of listing) {
      children.push(
        await this.entry(vscode.Uri.joinPath(uri, name), name, type, depth + 1),
      );
    }
    return { ...entry, children };
  }

  private async markdown(
    entry: ImportEntry,
    uri: vscode.Uri,
  ): Promise<ImportEntry> {
    if (await this.dirty.has(uri)) {
      throw new UserError(
        `${displaySafe(vscode.workspace.asRelativePath(uri, false))} has unsaved changes. Save it, then import again; ${UNCHANGED}`,
      );
    }
    let bytes: Uint8Array;
    try {
      const { size } = await vscode.workspace.fs.stat(uri);
      if (size > this.limits.fileBytes) {
        return {
          ...entry,
          skipped: `larger than ${this.limits.fileBytes / 1024 / 1024} MB`,
        };
      }
      this.count(size);
      bytes = await vscode.workspace.fs.readFile(uri);
    } catch (error) {
      if (error instanceof UserError) {
        throw error;
      }
      return { ...entry, skipped: 'could not be read' };
    }
    const decoded = decodeUtf8(bytes);
    return decoded
      ? { ...entry, text: decoded.bom + decoded.text }
      : { ...entry, encodingError: true };
  }

  private count(size: number): void {
    this.files++;
    this.bytes += size;
    if (this.files % 100 === 0) {
      this.control?.progress?.(this.files);
    }
    if (this.files > this.limits.files) {
      throw new UserError(
        `What you picked holds more than ${this.limits.files.toLocaleString('en-US')} markdown files. Import fewer at a time; ${UNCHANGED}`,
      );
    }
    if (this.bytes > this.limits.totalBytes) {
      throw new UserError(
        `The markdown files you picked add up to more than ${this.limits.totalBytes / 1024 / 1024} MB. Import fewer at a time; ${UNCHANGED}`,
      );
    }
  }
}

/**
 * Where `target` is relative to `folder`, comparing real paths: `same`,
 * `outside`, or the relative path (with `/`) of a target inside.
 */
export async function relate(
  target: vscode.Uri,
  folder: vscode.Uri,
): Promise<string> {
  // A share's name ignores case on Windows (see comparableUri).
  const one = comparableUri(target, process.platform);
  const other = comparableUri(folder, process.platform);
  if (one.scheme !== other.scheme || one.authority !== other.authority) {
    return 'outside';
  }
  if (target.scheme !== 'file') {
    const base = folder.path.replace(/\/+$/, '');
    if (target.path === base) {
      return 'same';
    }
    return target.path.startsWith(`${base}/`)
      ? target.path.slice(base.length + 1)
      : 'outside';
  }
  const [real, base] = await Promise.all([
    readablePathOf(target.fsPath),
    readablePathOf(folder.fsPath),
  ]);
  const relative = path.relative(base, real);
  if (relative === '') {
    return 'same';
  }
  return relative.startsWith('..') || path.isAbsolute(relative)
    ? 'outside'
    : relative.split(path.sep).join('/');
}
