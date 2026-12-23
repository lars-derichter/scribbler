import * as assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import * as vscode from 'vscode';

/**
 * Polls `predicate` until it returns true, or fails after `timeoutMs`.
 * A predicate that throws counts as "not yet"; the last error is attached to
 * the timeout error. Use this instead of fixed sleeps. `explain` (in place
 * of the timeout, with `timeoutMs` in it) adds what it returns to the
 * timeout error: the state that tells why the condition never came.
 * The error also says when the test window lost focus during the wait:
 * someone working at the machine makes editor and auto-save tests fail,
 * and that is no bug in the extension.
 */
export async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  timeout: number | { timeoutMs?: number; explain: () => unknown } = 5000,
  intervalMs = 50,
): Promise<void> {
  const { timeoutMs = 5000, explain = undefined } =
    typeof timeout === 'number' ? { timeoutMs: timeout } : timeout;
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  let unfocused = !vscode.window.state.focused;
  const watch = vscode.window.onDidChangeWindowState((state) => {
    unfocused ||= !state.focused;
  });
  try {
    for (;;) {
      try {
        if (await predicate()) {
          return;
        }
      } catch (error) {
        lastError = error;
      }
      if (Date.now() >= deadline) {
        const why = explain ? `: ${JSON.stringify(explain(), null, 1)}` : '';
        throw new Error(
          `waitFor: condition not met within ${timeoutMs} ms${focusNote(unfocused)}${why}`,
          { cause: lastError },
        );
      }
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  } finally {
    watch.dispose();
  }
}

/** Says when the window had no focus at some point during a wait. */
function focusNote(unfocused: boolean): string {
  if (!unfocused) {
    return '';
  }
  return vscode.window.state.focused
    ? ' (the test window lost focus during the wait: was someone using the machine?)'
    : ' (the test window has no focus: was someone using the machine?)';
}

// ---------------------------------------------------------------------------
// Extension and workspace helpers. The workspace is a .code-workspace file
// (see .vscode-test.mjs) whose first folder is a copy of fixtures/basic.

export const EXTENSION_ID = 'lars-derichter.scribbler';

/**
 * The Mocha timeout of the suites whose tests and hooks run git through
 * the extension (`this.timeout(GIT_TIMEOUT)` in the suite). They start
 * dozens of git processes, which Windows starts several times slower: a
 * restore suite's setup that takes 7 s on one Windows runner took over 20 s
 * on a slower one, its steps 2 to 4 times their usual time, no step stuck.
 * Elsewhere the default 20 s stays, so a hang still fails at 20 s there.
 */
export const GIT_TIMEOUT = process.platform === 'win32' ? 60_000 : 20_000;

/**
 * The `waitFor` timeout for a step that waits on git processes the
 * extension starts on its own, such as the fetch it runs when a project
 * opens (a project check and several git commands before it): 30 s on
 * Windows, for the reason of `GIT_TIMEOUT`; 5 s elsewhere.
 */
export const GIT_WAIT = process.platform === 'win32' ? 30_000 : 5000;

/** A node of the outline as the test API returns it. */
export interface OutlineNode {
  id: string;
  kind: string;
  label: string;
  description?: string;
  tooltip?: string;
  /** What a screen reader says for the item, when it is set. */
  ariaLabel?: string;
  icon?: string;
  /** ThemeColor id of the icon, if tinted. */
  iconColor?: string;
  contextValue?: string;
  resourceUri?: string;
  command?: string;
  collapsible: 'none' | 'collapsed' | 'expanded';
  children: OutlineNode[];
}

export interface PlainNode {
  id: string;
  file: string;
  title: string;
  words: number;
  exists: boolean;
  children: PlainNode[];
}

export interface PlainProject {
  folder: string;
  title: string;
  errors: { message: string; line?: number }[];
  sections: {
    id: string;
    title: string;
    folder: string;
    files: string[];
    children: PlainNode[];
  }[];
}

/** A quick pick entry (src/core/choices.ts). */
export interface Choice {
  id: string;
  label: string;
  description?: string;
  detail?: string;
  icon?: string;
  color?: string;
  current?: boolean;
}

/** Mirrors src/extension/testApi.ts (kept loose: out of this tsconfig). */
/** Mirrors `WritingFont` in src/core/fonts.ts. */
export interface TestFont {
  id: 'typewriter' | 'duospace' | 'serif';
  family: string;
  stack: string;
  serif: boolean;
  description: string;
  licence: string;
  files: {
    name: string;
    url: string;
    sha256: string;
    style: 'Regular' | 'Italic' | 'Bold' | 'Bold Italic';
  }[];
}

export interface TestApi {
  prompter: {
    queue(...answers: unknown[]): void;
    pending(): number;
    asked: string[];
    /** Every note shown below an input that was accepted all the same. */
    notes: string[];
    /** The detail text of every confirmation. */
    details: string[];
    /** The choices of every quick pick shown. */
    picks: { title: string; choices: Choice[] }[];
  };
  /** Mirrors src/extension/git/fakeGitHub.ts. */
  github: {
    session: string | undefined;
    account: string;
    signInToken: string | undefined;
    readonly taken: Set<string>;
    readonly repos: {
      fullName: string;
      cloneUrl: string;
      htmlUrl: string;
      private: boolean;
      description: string;
    }[];
    cloneUrlFor: (name: string) => string;
    readonly calls: string[];
    reset(): void;
  };
  /** Folders Open Project from Server would have opened. */
  openedFolders: { folder: string; newWindow: boolean }[];
  messages: { level: string; text: string; actions?: string[] }[];
  pressMessageButton(title: string, startsWith?: string): Promise<void>;
  /** Every line written to the Scribbler output channel, as `level: text`. */
  log(): string[];
  exportHook(hook: (() => Promise<void>) | undefined): void;
  compiles(): number;
  linkHook(hook: (() => Promise<void>) | undefined): void;
  /** Mirrors `fontHooks` in src/extension/fonts/fontInstaller.ts. */
  fonts(
    hooks:
      | {
          fetch?: (url: string) => Promise<Uint8Array>;
          userFolder?: string;
          systemFolders?: string[];
        }
      | undefined,
  ): void;
  extensions(
    hooks:
      | {
          installed?: (id: string) => boolean;
          install?: (id: string) => Promise<void>;
        }
      | undefined,
  ): void;
  installFont(font: TestFont): Promise<void>;
  fontInstalled(font: TestFont): Promise<boolean>;
  /** Mirrors `possibleSettings` in src/core/writingSetup.ts. */
  resetFontOffers(declined: boolean): Promise<void>;
  writingSetupSettings(): {
    key: string;
    scope: 'markdown' | 'resource' | 'window';
    value: unknown;
  }[];
  /** The plan and report Import Reviewed Word File showed last. */
  wordReview(): { report?: string };
  lastExport():
    | {
        output: string;
        result: {
          markdown: string;
          stats: {
            scribbles: number;
            words: number;
            skipped: { id: string; reason: string }[];
          };
          warnings: string[];
        };
      }
    | undefined;
  idle(): Promise<void>;
  changes(): { all: number; words: number };
  projects(): PlainProject[];
  outline(): Promise<OutlineNode[]>;
  /** An outline element to pass to commands (opaque to tests). */
  element(folder: string, id: string): unknown;
  unlistedFile(folder: string, sectionId: string, fileName: string): unknown;
  selection(): string[];
  drop(target: unknown, sources: unknown[]): Promise<void>;
  setClock(now: (() => number) | undefined): void;
  failWrites(fail: ((path: string) => boolean) | undefined): void;
  importLimits(limits: Record<string, number> | undefined): void;
  select(folder: string, id: string): Promise<void>;
  selectMany(items: [string, string][]): void;
  selectQuietly(folder: string, id: string): Promise<boolean>;
  outlineVisible(): boolean;
  selectionFlags(): Record<string, boolean>;
  /** What the `scribbler.canUndo` context key says. */
  canUndo(): boolean;
  outlineSelectionFlags(): Record<string, boolean>;
  editorFlags(): { isScribble: boolean; inTrash: boolean };
  statusBar(): { visible: boolean; text: string; tooltip: string };
  git: {
    state(folder: string): PlainGitState | undefined;
    savePoints(): Promise<OutlineNode[]>;
    fault(subcommand: string, reason: 'timeout' | undefined): void;
    changesShown(): {
      title: string;
      files: { label: string; original: string; modified: string }[];
    }[];
    idle(): Promise<void>;
    autosave(
      folder: string,
    ): Promise<{ kind: string; sha?: string; reason?: string }>;
    historyLimit(folder: string, limit: number): Promise<void>;
    statusBar(): {
      visible: boolean;
      text: string;
      tooltip: string;
      command?: string;
    };
  };
  scroll: {
    markers(
      uri: vscode.Uri,
    ): { line: number; id: string; text: string; color: string }[];
    folding(uri: vscode.Uri): { start: number; end: number }[];
    forgetBase(uri: vscode.Uri): void;
    forgetClosed(): void;
    knows(uri: vscode.Uri): boolean;
    activity(uri: vscode.Uri): {
      seen: string[];
      reads: number;
      refreshed: string[];
      changes: number;
      pending: boolean;
    };
    diskChanged(uri: vscode.Uri): void;
  };
  links: {
    targets(folder: string, id: string): string[];
    backlinks(folder: string, id: string): string[];
    checked(uri: vscode.Uri): { version: number; shown: boolean } | undefined;
  };
  review: {
    /** The CriticMarkup parts last drawn in a document. */
    looks(uri: vscode.Uri): { look: string; range: string; text: string }[];
    /** How many times the shared mark cache scanned an open document. */
    scans(uri: vscode.Uri): number;
    /** How many times the Review view redrew. */
    refreshes(): number;
    /**
     * Runs `hook` in Accept All (and the others) on scribbles from the
     * outline after it planned and before it writes; undefined removes it.
     */
    hook(hook: (() => Promise<void>) | undefined): void;
    /**
     * Runs `hook` at each step of planning an import of a reviewed Word
     * file, with what comes next: true stops it, as Cancel does.
     */
    planHook(hook: ((step: string) => boolean) | undefined): void;
    /** The Review view; each node's id is its element's key. */
    tree(): OutlineNode[];
    /** The element of a Review view node, by key, to pass to commands. */
    element(key: string): unknown;
    /** The keys of the nodes selected in the Review view. */
    selection(): string[];
  };
  exports: {
    /** The Exports view; each node's id is its element's key. */
    tree(): OutlineNode[];
    /** The element of an Exports view node, by key, to pass to commands. */
    element(key: string): unknown;
    /** The keys of the view's selected items. */
    selection(): string[];
    /** Replaces what opens a file outside VS Code; undefined restores it. */
    openers(
      hooks:
        | {
            external?: (uri: vscode.Uri) => Promise<boolean>;
            /** Word counts as installed while this is set. */
            word?: (uri: vscode.Uri) => Promise<void>;
          }
        | undefined,
    ): void;
  };
  inspector: {
    state(): InspectorState;
    post(message: Record<string, unknown>): Promise<void>;
    dropped(): string[];
    setSynopsisDelay(ms: number): void;
    resolved(): boolean;
  };
}

/** A project's history state (src/extension/testApi.ts PlainGitState). */
export interface PlainGitState {
  kind: string;
  autosave: boolean;
  changes: number;
  blocked?: string;
  pending: string[];
  entries: { name: string; kind: string; autosaves: number }[];
  lastSavePoint?: string;
}

/** Loose mirror of src/core/inspectorProtocol.ts. */
export interface SelectField {
  value: string | null;
  options: { value: string; label: string }[];
  note?: string;
  icon?: string;
  color?: string;
}

export interface InspectorState {
  kind: 'scribbles' | 'project' | 'empty';
  message?: string;
  projectKey?: string;
  ids?: string[];
  title?: string;
  titleEditable?: boolean;
  synopsis?: string | null;
  status?: SelectField;
  label?: SelectField;
  include?: SelectField;
  target?: number | null;
  words?: string;
  totalWords?: string;
  /** The titles of the sections in the project's word count. */
  counted?: string[];
  progress?: { text: string; fraction: number };
  linkedFrom?: { id: string; title: string; place: string }[];
  warnings?: string[];
  disabled?: string;
  projectTarget?: number;
  projectProgress?: { text: string; fraction: number };
  sessionTarget?: number;
  sessionWords?: string;
  sessionProgress?: { text: string; fraction: number };
}

export async function getApi(): Promise<TestApi> {
  const extension = vscode.extensions.getExtension<TestApi>(EXTENSION_ID);
  assert.ok(extension, `${EXTENSION_ID} is not installed`);
  const api = await extension.activate();
  assert.ok(api, 'The extension returned no test API');
  return api;
}

const FIXTURES = path.resolve(__dirname, '..', 'test', 'e2e', 'fixtures');

/** The text of `test/e2e/goldens/<name>`: expected output. */
export function golden(name: string): string {
  return fs.readFileSync(
    path.resolve(__dirname, '..', 'test', 'e2e', 'goldens', name),
    'utf8',
  );
}

/**
 * `file` as VS Code spells it in `Uri.fsPath`: on Windows with the drive
 * letter in lower case (`c:\Users\...`, where `os.tmpdir()` gives
 * `C:\Users\...`), so a path built from it compares equal to the path of
 * an editor or a tab.
 */
export function fsPathOf(file: string): string {
  return vscode.Uri.file(file).fsPath;
}

/**
 * `file` with its drive letter in upper case (`C:\Users\...`), as
 * `os.tmpdir()` and other programs write it; unchanged without one. For
 * tests that hand the extension a path in that spelling on Windows.
 */
export function upperDrive(file: string): string {
  return file.replace(/^[a-z]:/, (drive) => drive.toUpperCase());
}

/**
 * Copies a fixture to a new temp folder named after it; returns the path,
 * spelled as VS Code does (see `fsPathOf`).
 */
export function copyFixture(name: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scribbler-test-'));
  const target = path.join(root, name);
  fs.cpSync(path.join(FIXTURES, name), target, { recursive: true });
  return fsPathOf(target);
}

/** A new, empty temp folder called `name`, spelled as VS Code does. */
export function emptyFolder(name: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scribbler-test-'));
  const target = path.join(root, name);
  fs.mkdirSync(target);
  return fsPathOf(target);
}

function folderIndex(dir: string): number {
  return (vscode.workspace.workspaceFolders ?? []).findIndex(
    (folder) => folder.uri.fsPath === vscode.Uri.file(dir).fsPath,
  );
}

/**
 * Resolves on the next workspace folder change. VS Code refuses a second
 * folder update before the first one's event has fired.
 */
function nextFolderChange(): Promise<void> {
  return new Promise((resolve) => {
    const listener = vscode.workspace.onDidChangeWorkspaceFolders(() => {
      listener.dispose();
      resolve();
    });
  });
}

/**
 * Adds `dir` as the last workspace folder, waits until it is there and the
 * extension has loaded it.
 */
export async function addFolder(dir: string): Promise<vscode.WorkspaceFolder> {
  const count = vscode.workspace.workspaceFolders?.length ?? 0;
  const changed = nextFolderChange();
  assert.ok(
    vscode.workspace.updateWorkspaceFolders(count, 0, {
      uri: vscode.Uri.file(dir),
    }),
  );
  await changed;
  await waitFor(() => folderIndex(dir) >= 0);
  await (await getApi()).idle();
  const folder = vscode.workspace.workspaceFolders?.[folderIndex(dir)];
  assert.ok(folder);
  return folder;
}

export async function removeFolder(dir: string): Promise<void> {
  const index = folderIndex(dir);
  if (index < 0) {
    return;
  }
  const changed = nextFolderChange();
  assert.ok(vscode.workspace.updateWorkspaceFolders(index, 1));
  await changed;
  await waitFor(() => folderIndex(dir) < 0);
}

/** The test API's view of the project in `dir`. */
export function projectAt(api: TestApi, dir: string): PlainProject | undefined {
  return api
    .projects()
    .find((project) => project.folder === vscode.Uri.file(dir).fsPath);
}

/** Finds a node in the outline of the project folder `dir`. */
export async function findNode(
  api: TestApi,
  dir: string,
  id: string,
): Promise<OutlineNode | undefined> {
  const name = path.basename(dir);
  const roots = await api.outline();
  // With several projects, each one has its own top-level node.
  const projectNode = roots.find(
    (node) => node.kind === 'project' && node.id.includes(`/${name}|`),
  );
  const search = (nodes: OutlineNode[]): OutlineNode | undefined => {
    for (const node of nodes) {
      if (node.id === id) {
        return node;
      }
      const found = search(node.children);
      if (found) {
        return found;
      }
    }
    return undefined;
  };
  return search(projectNode ? projectNode.children : roots);
}

/**
 * Runs git in `cwd` for test setup and checks; returns its trimmed output.
 * The test environment (see .vscode-test.mjs) isolates git's config.
 */
export function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

/**
 * Skips the running test on Windows, saying why in the test output: for
 * tests that need what Windows doesn't give a test there (a shell script
 * as a program). For links use `skipWithoutLinks`.
 */
export function skipOnWindows(test: Mocha.Context, reason: string): void {
  if (process.platform === 'win32') {
    console.log(`      skipped on Windows: ${reason}`);
    test.skip();
  }
}

/**
 * Removes a folder and everything in it, such as a bare repository a test
 * pushed to. On the Windows runner the bare repositories that had received
 * a push could not be removed (EPERM, retries or not) while those without
 * objects could: git writes its objects read-only, and a read-only file
 * can't be deleted on Windows. So the files are made writable first. Node
 * still retries EBUSY and EPERM for a file a process has just closed.
 * Async, so the extension host stays responsive while it waits.
 */
export async function removeTree(dir: string): Promise<void> {
  const writable = async (folder: string): Promise<void> => {
    const entries = await fs.promises
      .readdir(folder, { withFileTypes: true })
      .catch(() => []);
    for (const entry of entries) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        await writable(full);
      } else if (entry.isFile()) {
        await fs.promises.chmod(full, 0o666);
      }
    }
  };
  await writable(dir);
  await fs.promises.rm(dir, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 200,
  });
}

/**
 * `file` relative to `root` with `/` between segments, as the tests write
 * project paths, also on Windows.
 */
export function relativeTo(root: string, file: string): string {
  return path.relative(root, file).split(path.sep).join('/');
}

let linksWork: boolean | undefined;

/**
 * Skips the running test, saying why, when this Windows machine can't make
 * a symbolic link: Windows allows it only with Developer Mode or as an
 * administrator, and refuses with EPERM otherwise. Tried once per run.
 * Elsewhere links always work, so nothing is tried. Any other error is
 * thrown, and on CI (`CI` set) so is EPERM: a runner that loses the right
 * to make links fails the run instead of skipping the link tests.
 */
export function skipWithoutLinks(test: Mocha.Context): void {
  if (process.platform !== 'win32') {
    return;
  }
  if (linksWork === undefined) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scribbler-links-'));
    try {
      fs.mkdirSync(path.join(root, 'target'));
      fs.symlinkSync('target', path.join(root, 'link'), 'dir');
      linksWork = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EPERM' || process.env.CI) {
        throw error;
      }
      linksWork = false;
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
  if (!linksWork) {
    console.log(
      '      skipped: Windows makes symbolic links only with Developer Mode or as an administrator',
    );
    test.skip();
  }
}

export function read(file: string): string {
  return fs.readFileSync(file, 'utf8');
}

/**
 * What VS Code holds for `file`, for a failure message: whether a text
 * document for it is loaded, dirty, and in step with the disk. Matches
 * the path case-insensitively, as Windows does.
 */
export function documentState(file: string): Record<string, unknown> {
  const wanted = path.resolve(file).toLowerCase();
  const document = vscode.workspace.textDocuments.find(
    (candidate) =>
      candidate.uri.scheme === 'file' &&
      path.resolve(candidate.uri.fsPath).toLowerCase() === wanted,
  );
  let disk: string | undefined;
  try {
    disk = read(file);
  } catch (error) {
    disk = `unreadable: ${String(error)}`;
  }
  if (!document) {
    return { file: path.basename(file), loaded: false, disk };
  }
  const text = document.getText();
  return {
    file: path.basename(file),
    loaded: true,
    dirty: document.isDirty,
    version: document.version,
    matchesDisk: text === disk,
    visible: vscode.window.visibleTextEditors.some(
      (editor) => editor.document === document,
    ),
    ...(text === disk ? { disk } : { text, disk }),
  };
}

/**
 * True when VS Code holds no copy of `file` that differs from the disk:
 * no document loaded, or a clean one with the disk's text. Wait on this
 * after writing a file with `fs`: what the extension reads of a file
 * comes from its loaded document first, which catches up only once VS
 * Code has seen the change.
 */
export function inStepWithDisk(file: string): boolean {
  const state = documentState(file);
  return (
    state.loaded === false ||
    (state.matchesDisk === true && state.dirty === false)
  );
}

export async function closeAllEditors(): Promise<void> {
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
}

/** A pandoc that runs, from the PATH or a usual install folder. */
export function findPandoc(): string | undefined {
  for (const candidate of [
    'pandoc',
    '/opt/local/bin/pandoc',
    '/opt/homebrew/bin/pandoc',
    '/usr/local/bin/pandoc',
    '/usr/bin/pandoc',
  ]) {
    try {
      execFileSync(candidate, ['--version'], { stdio: 'ignore' });
      return candidate;
    } catch {
      // Not this one.
    }
  }
  return undefined;
}

/**
 * The text of one file in a zip archive (a .docx), read with node's zlib:
 * the end of central directory record, then the entry's local header.
 * Enough for what pandoc writes: stored or deflated entries, no zip64.
 */
export function zipText(archive: string, name: string): string {
  const zip = fs.readFileSync(archive);
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0, `${archive} is not a zip file`);
  let at = zip.readUInt32LE(end + 16);
  for (let i = 0; i < zip.readUInt16LE(end + 10); i++) {
    const nameLength = zip.readUInt16LE(at + 28);
    const entry = zip.toString('utf8', at + 46, at + 46 + nameLength);
    if (entry === name) {
      const method = zip.readUInt16LE(at + 10);
      const size = zip.readUInt32LE(at + 20);
      const local = zip.readUInt32LE(at + 42);
      const start =
        local +
        30 +
        zip.readUInt16LE(local + 26) +
        zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + size);
      return (method === 0 ? data : inflateRawSync(data)).toString('utf8');
    }
    at +=
      46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  throw new Error(`${name} is not in ${archive}`);
}

/** The names of the files in a zip archive, in its order. */
function zipNames(zip: Buffer): string[] {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const names: string[] = [];
  let at = zip.readUInt32LE(end + 16);
  for (let i = 0; i < zip.readUInt16LE(end + 10); i++) {
    const nameLength = zip.readUInt16LE(at + 28);
    names.push(zip.toString('utf8', at + 46, at + 46 + nameLength));
    at +=
      46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return names;
}

/** CRC-32 as zip files use it. */
function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Rewrites a zip archive (a .docx) with the files of `changes` replaced or
 * added, as a program that edits a Word file would: every file deflated.
 */
export function rewriteZip(
  archive: string,
  changes: Record<string, string>,
): void {
  const zip = fs.readFileSync(archive);
  const names = zipNames(zip);
  const files = new Map(
    names.map((name) => [name, Buffer.from(zipText(archive, name), 'utf8')]),
  );
  for (const [name, text] of Object.entries(changes)) {
    files.set(name, Buffer.from(text, 'utf8'));
  }
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, raw] of files) {
    const nameBytes = Buffer.from(name, 'utf8');
    const data = deflateRawSync(raw);
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    parts.push(local, nameBytes, data);
    central.push(entry, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  fs.writeFileSync(archive, Buffer.concat([...parts, directory, end]));
}
