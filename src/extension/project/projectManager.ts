import * as vscode from 'vscode';
import { confirmAbsent } from '../../core/absence';
import { baseName, exists, fileKey, isTempFile } from '../fsUtil';
import { sameFile } from '../openDocuments';
import { showError } from '../notify';
import { MANIFEST_FILE, type ManifestState, Project } from './project';

/** How long after the last keystroke the word count follows. */
const TYPING_DELAY_MS = 300;

/**
 * Finds the Scribbler projects in the workspace (one per workspace folder
 * with a `scribbler.yaml`), loads them and reports manifest problems.
 */
export class ProjectManager implements vscode.Disposable {
  private readonly projects = new Map<string, Project>();
  private readonly emitter = new vscode.EventEmitter<Project | undefined>();
  /** Fires with the changed project, or undefined when projects came or went. */
  readonly onDidChange = this.emitter.event;
  private readonly wordsEmitter = new vscode.EventEmitter<{
    project: Project;
    nodeId: string;
  }>();
  /**
   * Fires when typing changed only a scribble's word count, without
   * `onDidChange`: nothing else about the project changed, so views that
   * show no counts need not redraw.
   */
  readonly onDidChangeWords = this.wordsEmitter.event;
  private readonly diagnostics =
    vscode.languages.createDiagnosticCollection('scribbler');
  private readonly disposables: vscode.Disposable[] = [];
  /** Last error signature reported per project, so each problem shows once. */
  private readonly reported = new Map<string, string>();
  private readonly pending = new Set<Promise<unknown>>();
  private readonly loading = new Map<string, Promise<Project | undefined>>();
  private readonly watchers = new Map<string, vscode.Disposable>();
  /** File events waiting for the debounce, per workspace folder. */
  private readonly changes = new Map<
    string,
    {
      uris: Map<string, vscode.Uri>;
      timer: ReturnType<typeof setTimeout>;
      release: () => void;
    }
  >();

  /** Unsaved scribbles waiting for their word count, by uri. */
  private readonly typing = new Map<
    string,
    { timer: ReturnType<typeof setTimeout>; release: () => void }
  >();

  constructor() {
    this.disposables.push(this.emitter, this.diagnostics);
  }

  async start(): Promise<void> {
    this.disposables.push(
      vscode.workspace.onDidChangeWorkspaceFolders(({ added, removed }) => {
        for (const folder of removed) {
          this.unwatch(folder);
          this.removeFolder(folder);
        }
        for (const folder of added) {
          this.watch(folder);
          void this.addFolder(folder);
        }
      }),
    );
    // Metadata follows unsaved changes (see ScribbleFile.meta): when they
    // are reverted or discarded, the file on disk counts again.
    const reread = (document: vscode.TextDocument) => {
      const project = this.projectFor(document.uri);
      if (project?.findByUri(document.uri)) {
        void this.reload(project, {
          changed: new Set([document.uri.toString()]),
        });
      }
    };
    this.disposables.push(
      vscode.workspace.onDidChangeTextDocument(({ document }) => {
        if (document.isDirty) {
          this.queueTyping(document);
        } else {
          reread(document);
        }
      }),
      vscode.workspace.onDidCloseTextDocument(reread),
    );
    const folders = vscode.workspace.workspaceFolders ?? [];
    folders.forEach((folder) => this.watch(folder));
    await Promise.all(folders.map((folder) => this.addFolder(folder)));
    this.updateContext();
  }

  dispose(): void {
    for (const project of this.projects.values()) {
      project.dispose();
    }
    this.projects.clear();
    for (const { timer, release } of [
      ...this.changes.values(),
      ...this.typing.values(),
    ]) {
      clearTimeout(timer);
      release();
    }
    vscode.Disposable.from(
      ...this.watchers.values(),
      ...this.disposables,
      this.wordsEmitter,
    ).dispose();
  }

  /** Projects in workspace folder order. */
  list(): Project[] {
    return [...this.projects.values()].sort(
      (a, b) => a.folder.index - b.folder.index,
    );
  }

  get(key: string): Project | undefined {
    return this.projects.get(key);
  }

  /** The project whose workspace folder contains `uri`. */
  projectFor(uri: vscode.Uri): Project | undefined {
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    return folder ? this.projects.get(folder.uri.toString()) : undefined;
  }

  /** Resolves when the loads and reloads started so far have finished. */
  async idle(): Promise<void> {
    while (this.pending.size > 0) {
      await Promise.all([...this.pending]);
    }
  }

  /** Counts `promise` as pending work for `idle()`. */
  track<T>(promise: Promise<T>): Promise<T> {
    this.pending.add(promise);
    void promise.finally(() => this.pending.delete(promise));
    return promise;
  }

  /** Starts tracking `folder` when it holds a manifest; returns its project. */
  addFolder(folder: vscode.WorkspaceFolder): Promise<Project | undefined> {
    const key = folder.uri.toString();
    const known = this.projects.get(key);
    if (known) {
      return Promise.resolve(known);
    }
    let loading = this.loading.get(key);
    if (!loading) {
      loading = this.track(this.load(folder)).finally(() =>
        this.loading.delete(key),
      );
      this.loading.set(key, loading);
    }
    return loading;
  }

  private async load(
    folder: vscode.WorkspaceFolder,
  ): Promise<Project | undefined> {
    const manifestUri = vscode.Uri.joinPath(folder.uri, MANIFEST_FILE);
    if (!(await exists(manifestUri))) {
      return undefined;
    }
    const project = new Project(folder);
    const state = await project.reloadManifest();
    await project.refreshFiles();
    const stillOpen = vscode.workspace.workspaceFolders?.some(
      (candidate) => candidate.uri.toString() === folder.uri.toString(),
    );
    if (!stillOpen) {
      project.dispose();
      return undefined;
    }
    this.projects.set(project.key, project);
    this.report(project, state);
    this.updateContext();
    this.emitter.fire(undefined);
    return project;
  }

  removeFolder(folder: vscode.WorkspaceFolder): void {
    const key = folder.uri.toString();
    const project = this.projects.get(key);
    if (!project) {
      return;
    }
    this.projects.delete(key);
    this.reported.delete(key);
    this.diagnostics.delete(project.manifestUri);
    project.dispose();
    this.updateContext();
    this.emitter.fire(undefined);
  }

  /**
   * Reads the manifest and files again. With `all`, every file is read;
   * otherwise only the uris in `changed` and files that moved or appeared.
   * Queued behind the project's edits, so a reload never interleaves with
   * one and writes back what it read halfway through.
   */
  reload(
    project: Project,
    options: { all?: boolean; changed?: ReadonlySet<string> } = {},
  ): Promise<void> {
    return this.track(project.run(() => this.reloadNow(project, options)));
  }

  /** `reload` for code that already runs inside `project.run`. */
  async reloadNow(
    project: Project,
    options: { all?: boolean; changed?: ReadonlySet<string> } = {},
  ): Promise<void> {
    if (!this.projects.has(project.key)) {
      return;
    }
    const state = await project.reloadManifest();
    this.report(project, state);
    const files = await project.refreshFiles(options);
    if (state !== 'unchanged' || files === 'all' || options.all) {
      this.emitter.fire(project);
    } else if (files !== 'none') {
      for (const nodeId of files.words) {
        this.wordsEmitter.fire({ project, nodeId });
      }
    }
  }

  /**
   * Counts the words of a scribble being typed in, a moment after the last
   * keystroke, so the outline and the status bar follow unsaved text.
   */
  private queueTyping(document: vscode.TextDocument): void {
    const project = this.projectFor(document.uri);
    if (!project?.findByUri(document.uri)) {
      return;
    }
    const key = document.uri.toString();
    const entry = this.typing.get(key);
    if (entry) {
      clearTimeout(entry.timer);
    }
    let release: () => void = () => undefined;
    if (entry) {
      release = entry.release;
    } else {
      // Tracked from the first keystroke, so `idle()` waits for the count.
      void this.track(new Promise<void>((resolve) => (release = resolve)));
    }
    const timer = setTimeout(() => {
      this.typing.delete(key);
      try {
        if (
          !document.isClosed &&
          document.isDirty &&
          this.projects.has(project.key)
        ) {
          const { changed, nodeId } = project.applyUnsavedText(
            document.uri,
            document.getText(),
          );
          if (changed === 'all') {
            this.emitter.fire(project);
          } else if (changed === 'words' && nodeId) {
            this.wordsEmitter.fire({ project, nodeId });
          }
        }
      } finally {
        release();
      }
    }, TYPING_DELAY_MS);
    this.typing.set(key, { timer, release });
  }

  // -------------------------------------------------------------------------
  // File watching

  /**
   * Watches a workspace folder for a manifest that appears, changes or goes,
   * and for files in its project's section folders. Events are collected for
   * a moment, so a burst (a git checkout, an editor's save) is one reload.
   * The extension's own writes come back here too; reloading compares the
   * manifest text and file contents, so they change nothing.
   */
  private watch(folder: vscode.WorkspaceFolder): void {
    const key = folder.uri.toString();
    if (this.watchers.has(key)) {
      return;
    }
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(folder, '**/*'),
    );
    const queue = (uri: vscode.Uri) => this.queueChange(folder, uri);
    watcher.onDidCreate(queue);
    watcher.onDidChange(queue);
    watcher.onDidDelete(queue);
    this.watchers.set(key, watcher);
  }

  private unwatch(folder: vscode.WorkspaceFolder): void {
    const key = folder.uri.toString();
    this.watchers.get(key)?.dispose();
    this.watchers.delete(key);
    const pending = this.changes.get(key);
    if (pending) {
      clearTimeout(pending.timer);
      pending.release();
      this.changes.delete(key);
    }
  }

  private queueChange(folder: vscode.WorkspaceFolder, uri: vscode.Uri): void {
    if (
      isTempFile(baseName(uri)) ||
      /\/(\.git|node_modules)(\/|$)/.test(uri.path)
    ) {
      return;
    }
    const key = folder.uri.toString();
    const entry = this.changes.get(key);
    const uris = entry?.uris ?? new Map<string, vscode.Uri>();
    uris.set(uri.toString(), uri);
    if (entry) {
      clearTimeout(entry.timer);
    }
    // Tracked from the first event, so `idle()` waits for the debounce too.
    let release: () => void = () => undefined;
    if (!entry) {
      void this.track(new Promise<void>((resolve) => (release = resolve)));
    } else {
      release = entry.release;
    }
    const timer = setTimeout(() => {
      this.changes.delete(key);
      void this.track(this.processChanges(folder, [...uris.values()])).finally(
        release,
      );
    }, 100);
    this.changes.set(key, { uris, timer, release });
  }

  private async processChanges(
    folder: vscode.WorkspaceFolder,
    uris: readonly vscode.Uri[],
  ): Promise<void> {
    const key = folder.uri.toString();
    const manifestUri = vscode.Uri.joinPath(folder.uri, MANIFEST_FILE);
    const project = this.projects.get(key);
    if (uris.some((uri) => sameFile(uri, manifestUri))) {
      // A manifest that is being rewritten can be gone for a moment.
      if (await confirmAbsent(() => exists(manifestUri))) {
        this.removeFolder(folder);
        return;
      }
      if (!project) {
        await this.addFolder(folder);
        return;
      }
    }
    if (!project?.manifest) {
      if (project) {
        await this.reload(project);
      }
      return;
    }
    // The watcher spells paths as the disk does, the manifest as the
    // writer typed them: on macOS and Windows they may differ in case.
    const sectionFolders = new Set(
      project.manifest.sections.map((section) =>
        fileKey(project.sectionUri(section)),
      ),
    );
    const relevant = uris.filter(
      (uri) =>
        sameFile(uri, manifestUri) ||
        sectionFolders.has(fileKey(uri)) ||
        sectionFolders.has(fileKey(vscode.Uri.joinPath(uri, '..'))),
    );
    if (relevant.length > 0) {
      await this.reload(project, {
        changed: new Set(relevant.map((uri) => uri.toString())),
      });
    }
  }

  /** Tells listeners that `project` changed after an edit by the extension. */
  changed(project: Project): void {
    this.report(project, 'loaded');
    this.emitter.fire(project);
  }

  /** Updates the problem markers and shows one notification per new problem. */
  private report(project: Project, state: ManifestState): void {
    if (state === 'unchanged') {
      return;
    }
    const key = project.key;
    if (project.errors.length === 0) {
      this.diagnostics.delete(project.manifestUri);
      this.reported.delete(key);
      return;
    }
    this.diagnostics.set(
      project.manifestUri,
      project.errors.map((error) => {
        const line = Math.max((error.line ?? 1) - 1, 0);
        const diagnostic = new vscode.Diagnostic(
          new vscode.Range(line, 0, line, Number.MAX_SAFE_INTEGER),
          error.message,
          vscode.DiagnosticSeverity.Error,
        );
        diagnostic.source = 'Scribbler';
        return diagnostic;
      }),
    );
    const signature = project.errors
      .map((error) => `${error.line ?? ''}:${error.message}`)
      .join('\n');
    if (this.reported.get(key) === signature) {
      return;
    }
    this.reported.set(key, signature);
    const [first] = project.errors;
    const where = first?.line ? ` (line ${first.line})` : '';
    const more =
      project.errors.length > 1
        ? ` and ${project.errors.length - 1} more problem${project.errors.length > 2 ? 's' : ''}`
        : '';
    const keeps = project.manifest
      ? ' The outline shows the last valid version until you fix it.'
      : ' Fix it to see the outline.';
    showError(
      `${MANIFEST_FILE} in ${project.folder.name} has an error${where}: ${(first?.message ?? '').replace(/\.+$/, '')}${more}.${keeps}`,
      [
        {
          title: 'Open scribbler.yaml',
          run: () => openManifest(project, first?.line),
        },
      ],
    );
  }

  private updateContext(): void {
    void vscode.commands.executeCommand(
      'setContext',
      'scribbler.hasProject',
      this.projects.size > 0,
    );
  }
}

/** Opens `scribbler.yaml`, with the cursor on `line` (1-based) if given. */
export async function openManifest(
  project: Project,
  line?: number,
): Promise<void> {
  const position = new vscode.Position(Math.max((line ?? 1) - 1, 0), 0);
  await vscode.window.showTextDocument(project.manifestUri, {
    selection: new vscode.Range(position, position),
  });
}
