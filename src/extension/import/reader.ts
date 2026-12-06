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
  isMarkdownName,
} from '../../core/import';
import { realPathOf } from '../fsUtil';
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

/**
 * The limits in force: `IMPORT_LIMITS`, unless an e2e test lowers them
 * (test hook, so a test need not create 5,000 files).
 */
export const readLimits: { current: typeof IMPORT_LIMITS } = {
  current: IMPORT_LIMITS,
};

const NOT_FOLLOWED = 'a link; Scribbles does not follow links';
const UNCHANGED = 'Scribbles changed nothing.';

/**
 * Reads the picked files and folders. Folders in `exclude` (the project's
 * section folders) are left out with their reason. Throws a UserError past
 * a limit, or when a markdown file has unsaved changes in an editor: the
 * import would take the text on disk and leave those changes behind.
 */
export async function readSources(
  picked: readonly vscode.Uri[],
  exclude: readonly Excluded[],
): Promise<ReadSources> {
  const reader = new Reader(exclude);
  const entries: ImportEntry[] = [];
  for (const uri of picked) {
    entries.push(await reader.top(uri));
  }
  return { entries, uris: reader.uris };
}

class Reader {
  readonly uris = new Map<string, vscode.Uri>();
  private readonly limits = readLimits.current;
  private entries = 0;
  private files = 0;
  private bytes = 0;
  private readonly dirty: Set<string>;
  private excludedPaths = new Map<string, string>();

  constructor(private readonly exclude: readonly Excluded[]) {
    this.dirty = new Set(
      vscode.workspace.textDocuments
        .filter((document) => document.isDirty)
        .map((document) => document.uri.toString()),
    );
  }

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
    return this.entry(uri, name, type, 0);
  }

  private async entry(
    uri: vscode.Uri,
    name: string,
    type: vscode.FileType,
    depth: number,
  ): Promise<ImportEntry> {
    this.uris.set(uri.path, uri);
    const isFolder = (type & vscode.FileType.Directory) !== 0;
    const entry: ImportEntry = {
      name,
      path: uri.path,
      kind: isFolder ? 'folder' : 'file',
    };
    if (isIgnoredName(name)) {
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
    if (this.dirty.has(uri.toString())) {
      throw new UserError(
        `${vscode.workspace.asRelativePath(uri, false)} has unsaved changes. Save it, then import again; ${UNCHANGED}`,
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
  if (
    target.scheme !== folder.scheme ||
    target.authority !== folder.authority
  ) {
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
    realPathOf(target.fsPath),
    realPathOf(folder.fsPath),
  ]);
  const relative = path.relative(base, real);
  if (relative === '') {
    return 'same';
  }
  return relative.startsWith('..') || path.isAbsolute(relative)
    ? 'outside'
    : relative.split(path.sep).join('/');
}
