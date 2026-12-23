import { constants as fsConstants, promises as fs } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { decodeUtf8, type Utf8Text } from '../core/encoding';
import { retryWhileBusy } from '../core/retry';
import { uriInside, uriKey } from '../core/uriCompare';
import { displaySafe } from '../core/util';
import {
  recordWriteProblem,
  settingsWriteProblem,
  type WriteMode,
  writeProblem,
} from '../core/writePolicy';
import { openFile } from './editors';
import { saveAction, UserError } from './notify';

const decoder = new TextDecoder('utf-8');
const encoder = new TextEncoder();

/**
 * The text of a file, to read only. Bytes that are not UTF-8 become U+FFFD,
 * so never write this text back: use `readTextToRewrite` for that.
 */
export async function readText(uri: vscode.Uri): Promise<string> {
  return decoder.decode(await vscode.workspace.fs.readFile(uri));
}

/**
 * The text of a file Scribbler is about to rewrite, with its byte order mark
 * split off (write `bom + text` back). A file that is not UTF-8 is refused:
 * rewriting it would replace its non-UTF-8 bytes.
 */
export async function readTextToRewrite(uri: vscode.Uri): Promise<Utf8Text> {
  const result = decodeUtf8(await vscode.workspace.fs.readFile(uri));
  if (!result) {
    throw new UserError(
      `${baseName(uri)} is not UTF-8; Scribbler won't rewrite it. Convert it to UTF-8 first.`,
      [{ title: 'Open File', run: () => openFile(uri) }],
    );
  }
  return result;
}

/**
 * Refuses to change and save a clean document whose file is not UTF-8:
 * opened as UTF-8 the editor holds U+FFFD for the invalid bytes, and saving
 * would write that. A document with unsaved changes is the user's to save.
 */
export async function assertSafeToSave(
  document: vscode.TextDocument,
): Promise<void> {
  if (!document.isDirty) {
    await readTextToRewrite(document.uri);
  }
}

export async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

/**
 * Writes a new file; fails when it already exists, so nothing is
 * overwritten. On disk the file is created exclusively (`wx`), so a file
 * another program creates at the same moment is not overwritten either.
 * `root` is the project folder the file must stay in (see
 * `assertWritable`).
 */
export async function writeNewFile(
  uri: vscode.Uri,
  content: string | Uint8Array,
  root: vscode.Uri,
): Promise<void> {
  await assertWritable(uri, root);
  if (writeFaults.check?.(uri)) {
    throw new Error(`Could not write ${baseName(uri)}`);
  }
  const bytes = typeof content === 'string' ? encoder.encode(content) : content;
  if (uri.scheme === 'file') {
    // workspace.fs.writeFile makes missing folders; node does not.
    await fs.mkdir(path.dirname(uri.fsPath), { recursive: true });
    try {
      await fs.writeFile(uri.fsPath, bytes, { flag: 'wx' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        throw appeared(uri);
      }
      throw error;
    }
    return;
  }
  if (await exists(uri)) {
    throw appeared(uri);
  }
  await vscode.workspace.fs.writeFile(uri, bytes);
}

/** A file that another program created where Scribbler meant to. */
function appeared(uri: vscode.Uri): UserError {
  return new UserError(
    `${vscode.workspace.asRelativePath(uri, false)} appeared on disk while Scribbler was creating it, so Scribbler left it as it is. Try again.`,
  );
}

/**
 * The bytes of a file to copy, exactly as on disk. A file with unsaved
 * changes in an editor is refused: copying the disk version would silently
 * drop them.
 */
export async function readForCopy(uri: vscode.Uri): Promise<Uint8Array> {
  const dirty = vscode.workspace.textDocuments.some(
    (document) =>
      document.isDirty && document.uri.toString() === uri.toString(),
  );
  if (dirty) {
    throw new UserError(
      `${baseName(uri)} has unsaved changes. Save it, then try again; Scribbler changed nothing.`,
      [saveAction([uri])],
    );
  }
  return vscode.workspace.fs.readFile(uri);
}

/**
 * True for the temporary files `writeTextAtomic` (and a pandoc step that
 * keeps its extension) leaves while it writes.
 */
export function isTempFile(name: string): boolean {
  return /^\..+\.scribbler-tmp(?:\.[A-Za-z0-9]+)?$/.test(name);
}

/**
 * Test hook (e2e only): `check` returns true for a write that should fail,
 * to test how an edit recovers from a full or locked disk. It sees every
 * `writeTextAtomic` and `writeNewFile` just before the write.
 */
export const writeFaults: { check?: (uri: vscode.Uri) => boolean } = {};

/**
 * Writes `text` to a temporary file next to `uri`, then renames it over
 * `uri`, so readers never see a half-written file and the file is never
 * absent. On disk the rename is node's: `workspace.fs.rename` with
 * `overwrite` deletes the target first (VS Code's file service does that
 * before every overwriting move), which leaves a moment without the file.
 * `root` is the project folder the file must stay in (see
 * `assertWritable`).
 *
 * A link at `uri` is replaced by a regular file, unless `links` is
 * 'follow': then the text goes to the file the link leads to (temporary
 * file next to it, renamed over it), which must itself be a place Scribbler
 * writes. Scribbles use 'follow', so a scribble that is a link stays one, as
 * when its editor saves it; exports and settings files replace the link.
 */
export async function writeTextAtomic(
  uri: vscode.Uri,
  text: string,
  root: vscode.Uri,
  options: { links?: 'replace' | 'follow' } = {},
): Promise<void> {
  if (options.links === 'follow' && (await isLink(uri))) {
    await assertWritable(uri, root, 'follow');
    await writeViaTemp(vscode.Uri.file(await realPathOf(uri.fsPath)), text);
    return;
  }
  await assertWritable(uri, root);
  await writeViaTemp(uri, text);
}

/** True when `uri` is a file on disk that is itself a link. */
async function isLink(uri: vscode.Uri): Promise<boolean> {
  if (uri.scheme !== 'file') {
    return false;
  }
  const stat = await fs.lstat(uri.fsPath).catch(() => undefined);
  return stat?.isSymbolicLink() ?? false;
}

/**
 * Writes `text` to `.vscode/extensions.json` in `root` (see
 * `settingsWriteProblem`), creating `.vscode` when needed, atomically as
 * `writeTextAtomic` does.
 */
export async function writeSettingsFile(
  uri: vscode.Uri,
  text: string,
  root: vscode.Uri,
): Promise<void> {
  await assertSettingsWritable(uri, root);
  await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(uri, '..'));
  await writeViaTemp(uri, text);
}

/** Writes through a temporary file renamed over `uri`; no checks. */
async function writeViaTemp(uri: vscode.Uri, text: string): Promise<void> {
  if (writeFaults.check?.(uri)) {
    throw new Error(`Could not write ${baseName(uri)}`);
  }
  const name = uri.path.split('/').pop() ?? 'file';
  const random = Math.random().toString(36).slice(2, 10);
  const temp = vscode.Uri.joinPath(
    uri,
    '..',
    `.${name}.${random}.scribbler-tmp`,
  );
  try {
    await vscode.workspace.fs.writeFile(temp, encoder.encode(text));
    await renameOver(temp, uri);
  } catch (error) {
    await vscode.workspace.fs.delete(temp).then(undefined, () => undefined);
    throw error;
  }
}

/**
 * Renames `from` over `to` in one step: on disk node's rename, since POSIX
 * rename(2) and Windows MoveFileEx replace the target atomically (and
 * replace a link there instead of following it). Windows refuses the
 * rename while another program (a virus scanner, the search indexer, a
 * watcher) has `to` open, so there it is tried again for about 2 s,
 * unless `to` is read-only: then it fails at once.
 */
export async function renameOver(
  from: vscode.Uri,
  to: vscode.Uri,
): Promise<void> {
  if (from.scheme === 'file' && to.scheme === 'file') {
    await retryWhileBusy(() => fs.rename(from.fsPath, to.fsPath), {
      target: to.fsPath,
    });
  } else {
    await vscode.workspace.fs.rename(from, to, { overwrite: true });
  }
}

/** Names of the files (not folders) in `dir`; empty when it does not exist. */
export async function listFiles(dir: vscode.Uri): Promise<string[]> {
  let entries: [string, vscode.FileType][];
  try {
    entries = await vscode.workspace.fs.readDirectory(dir);
  } catch {
    return [];
  }
  return entries
    .filter(([name, type]) => type & vscode.FileType.File && !isTempFile(name))
    .map(([name]) => name)
    .sort((a, b) => a.localeCompare(b));
}

/** The same string for two URIs of one file, as `isInside` compares them. */
export function fileKey(uri: vscode.Uri): string {
  return uriKey(uri, process.platform);
}

export function baseName(uri: vscode.Uri): string {
  return uri.path.split('/').pop() ?? '';
}

/**
 * True when `child` is `parent` or lies inside it, as spelled: on Windows
 * and macOS letter case aside, on Windows long paths too (see
 * `comparableUri`). Links and short
 * 8.3 names are not resolved; `isInsideOnDisk` does that for a real file.
 */
export function isInside(child: vscode.Uri, parent: vscode.Uri): boolean {
  return uriInside(child, parent, process.platform);
}

/**
 * `isInside` for a file on disk that the user picked or dropped: when the
 * spelling says outside, the real folders decide, so a file named through
 * a short 8.3 name (`C:\Users\RUNNER~1`) or a linked folder is inside
 * too. The file's own name is not resolved: a link at the file itself
 * stays a file of its own. A path that can't be resolved counts as
 * outside.
 */
export async function isInsideOnDisk(
  child: vscode.Uri,
  parent: vscode.Uri,
): Promise<boolean> {
  if (isInside(child, parent)) {
    return true;
  }
  if (child.scheme !== 'file' || parent.scheme !== 'file') {
    return false;
  }
  try {
    const [folder, base] = await Promise.all([
      realPathOf(path.dirname(child.fsPath)),
      realPathOf(parent.fsPath),
    ]);
    return realInside(path.join(folder, path.basename(child.fsPath)), base);
  } catch {
    return false;
  }
}

/** Links followed before a path counts as a loop. */
const MAX_LINKS = 40;

/**
 * The real path of `fsPath` with links resolved and letter case as on disk:
 * of the path itself, or, when it does not exist yet, of its nearest
 * existing ancestor with the rest appended. A link whose destination does
 * not exist yet resolves to that destination, since writing through it
 * would create the file there. Errors other than a missing path (a link
 * loop, no permission) are thrown: never guess where a path leads. Read
 * side callers use `readablePathOf`.
 */
export async function realPathOf(fsPath: string, hops = 0): Promise<string> {
  const full = path.resolve(fsPath);
  try {
    return await fs.realpath(full);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
  }
  const parent = path.dirname(full);
  if (parent === full) {
    return full;
  }
  // Below a file: POSIX says ENOTDIR, Windows ENOENT, as if the path
  // could still be made. It can't.
  const above = await fs.stat(parent).catch(() => undefined);
  if (above && !above.isDirectory()) {
    throw Object.assign(new Error(`Not a folder: ${parent}`), {
      code: 'ENOTDIR',
    });
  }
  const link = await fs.readlink(full).catch(() => undefined);
  const realParent = await realPathOf(parent, hops);
  if (link === undefined) {
    return path.join(realParent, path.basename(full));
  }
  if (hops >= MAX_LINKS) {
    throw Object.assign(new Error(`Too many links: ${full}`), {
      code: 'ELOOP',
    });
  }
  return realPathOf(path.resolve(realParent, link), hops + 1);
}

/**
 * Why a path can't be followed, in words that start with "it": for an
 * error `realPathOf` threw.
 */
export function unfollowable(error: unknown): string {
  switch ((error as NodeJS.ErrnoException).code) {
    case 'ELOOP':
      return 'it goes through links that lead in a loop';
    case 'ENOTDIR':
      return 'it treats a file as a folder';
    case 'EACCES':
    case 'EPERM':
      return 'it goes through a folder Scribbler may not open';
    case 'ENAMETOOLONG':
      return 'it is too long';
    default:
      return "it goes through links Scribbler can't follow";
  }
}

/**
 * `realPathOf` for a path Scribbler only reads or compares: an error other
 * than a missing path becomes a UserError that says in words why the path
 * can't be followed. Write checks call `realPathOf` and refuse instead.
 */
export async function readablePathOf(fsPath: string): Promise<string> {
  try {
    return await realPathOf(fsPath);
  } catch (error) {
    throw new UserError(
      `Scribbler can't follow ${displaySafe(vscode.workspace.asRelativePath(vscode.Uri.file(fsPath), false))}: ${unfollowable(error)}. Choose another path, then try again.`,
    );
  }
}

/** True when real path `child` is `parent` or inside it. */
function realInside(child: string, parent: string): boolean {
  const relative = path.relative(parent, child);
  return (
    relative === '' ||
    (!relative.startsWith('..') && !path.isAbsolute(relative))
  );
}

/**
 * Refuses to write `target` when, links resolved, the write would land
 * outside `root`, the project folder, or where Scribbler never writes by
 * name (see `writeProblem`): a section folder can be a committed link to a
 * folder elsewhere, or to `.git` in the project, and an untrusted project
 * must not carry ordinary actions (set a status, rename, split) there.
 * `mode` says whether the write replaces a link at the target itself or
 * follows it (see `WriteMode`). Returns where the write lands, relative to
 * `root`.
 */
export async function assertWritable(
  target: vscode.Uri,
  root: vscode.Uri,
  mode: WriteMode = 'replace',
): Promise<string> {
  const checked = await checkWrite(target, root, mode);
  if (!checked.ok) {
    throw new UserError(
      `Scribbler won't write ${vscode.workspace.asRelativePath(target, false)}: ${checked.reason}.`,
      [],
      'error',
    );
  }
  return checked.real;
}

/**
 * Where a write to `target` lands, relative to `root`, or why it may not
 * (a reason that starts with "it", such as "it leads outside the project
 * folder through a link"). See `assertWritable`.
 */
export async function checkWrite(
  target: vscode.Uri,
  root: vscode.Uri,
  mode: WriteMode,
): Promise<{ ok: true; real: string } | { ok: false; reason: string }> {
  let real: string | undefined;
  try {
    real = await landing(target, root, mode);
  } catch (error) {
    return { ok: false, reason: unfollowable(error) };
  }
  if (real === undefined) {
    return {
      ok: false,
      reason: 'it leads outside the project folder through a link',
    };
  }
  const problem = writeProblem(relativePath(target, root), real, mode);
  return problem ? { ok: false, reason: problem } : { ok: true, real };
}

/**
 * Refuses to write or delete `target` as a record of an export unless it
 * lands, with no link on the way, right in `.scribbler/exports` of `root`
 * (see `recordWriteProblem`).
 */
export async function assertRecordWritable(
  target: vscode.Uri,
  root: vscode.Uri,
): Promise<void> {
  let real: string | undefined;
  try {
    real = await landing(target, root, 'replace');
  } catch (error) {
    throw new Error(
      `Scribbler won't write ${relativePath(target, root)}: ${unfollowable(error)}`,
      { cause: error },
    );
  }
  const problem =
    real === undefined
      ? 'it leads outside the project folder through a link'
      : recordWriteProblem(relativePath(target, root), real);
  if (problem) {
    throw new Error(
      `Scribbler won't write ${relativePath(target, root)}: ${problem}`,
    );
  }
}

/**
 * Refuses to write `target` as a project settings file unless it is
 * `.vscode/extensions.json` of `root`, with no link on the way (see
 * `settingsWriteProblem`).
 */
export async function assertSettingsWritable(
  target: vscode.Uri,
  root: vscode.Uri,
): Promise<void> {
  let real: string | undefined;
  try {
    real = await landing(target, root, 'replace');
  } catch (error) {
    throw new UserError(
      `Scribbler won't write ${relativePath(target, root)}: ${unfollowable(error)}.`,
      [],
      'error',
    );
  }
  const problem =
    real === undefined
      ? 'it leads outside the project folder through a link'
      : settingsWriteProblem(relativePath(target, root), real);
  if (problem) {
    throw new UserError(
      `Scribbler won't write ${relativePath(target, root)}: ${problem}.`,
      [],
      'error',
    );
  }
}

/**
 * Where a write to `target` lands, relative to `root` with `/` between
 * segments ('' for `root` itself), or undefined when it lands outside.
 */
async function landing(
  target: vscode.Uri,
  root: vscode.Uri,
  mode: WriteMode,
): Promise<string | undefined> {
  if (target.scheme !== 'file' || root.scheme !== 'file') {
    return isInside(target, root) ? relativePath(target, root) : undefined;
  }
  const [real, base] = await Promise.all([
    mode === 'follow'
      ? realPathOf(target.fsPath)
      : realPathOf(path.dirname(target.fsPath)).then((folder) =>
          path.join(folder, path.basename(target.fsPath)),
        ),
    realPathOf(root.fsPath),
  ]);
  return realInside(real, base)
    ? path.relative(base, real).split(path.sep).join('/')
    : undefined;
}

/** `target` relative to `root` as declared, links not resolved. */
function relativePath(target: vscode.Uri, root: vscode.Uri): string {
  return path.posix.relative(root.path, target.path);
}

/** True when `file` is a regular file this user may run. */
export async function isExecutable(file: string): Promise<boolean> {
  try {
    if (!(await fs.stat(file)).isFile()) {
      return false;
    }
    await fs.access(file, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}
