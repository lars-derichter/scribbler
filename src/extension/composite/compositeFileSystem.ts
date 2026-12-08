import * as vscode from 'vscode';
import {
  type BaseSegment,
  boundaryMoves,
  compositeBody,
  compositeMembers,
  type Conflict,
  describeCompositeError,
  normalizeEol,
  parseComposite,
  planCompositeSave,
  restoreFile,
  sameIgnoringTrailingBreaks,
  serializeComposite,
} from '../../core/composite';
import { BOM, decodeUtf8 } from '../../core/encoding';
import { splitFrontMatter } from '../../core/frontmatter';
import type { Manifest } from '../../core/manifest';
import { titleFromFileName } from '../../core/markdown';
import { autoRenameTarget, explicitTitle } from '../../core/naming';
import { findNode, findSection, updateNode } from '../../core/tree';
import { mapLimited } from '../../core/util';
import type { ScribbleActions } from '../commands/scribbleCommands';
import type { LinkUpkeep, TitleChange } from '../links/linkUpkeep';
import { openFile } from '../editors';
import { baseName, isInside, isTempFile } from '../fsUtil';
import { showError, showInfo, showWarning, UserError } from '../notify';
import type { Project } from '../project/project';
import type { ProjectManager } from '../project/projectManager';
import {
  applyEditWithMoves,
  type FileMove,
  type FileRewrite,
  takenNames,
} from '../project/transaction';
import {
  COMPOSITE_SAVED_SCHEME,
  type CompositeKey,
  compositeKey,
  compositeLabel,
  isComposite,
  isCompositeFolder,
  parseCompositeUri,
} from './compositeUri';

const encoder = new TextEncoder();
const lossy = new TextDecoder('utf-8');

/** The segments a composite text was made of, as read or as saved. */
export interface Snapshot {
  ids: string[];
  segments: BaseSegment[];
}

/** A composite as built from the files on disk now. */
export type Rendered =
  | {
      kind: 'ok';
      project: Project;
      text: string;
      snapshot: Snapshot;
      /** Scribbles in the selection without a file, left out. */
      missing: string[];
    }
  /** The project or every scribble of the selection is gone. */
  | { kind: 'gone' }
  /** A body cannot be shown (see `serializeComposite`). */
  | {
      kind: 'refused';
      project: Project;
      message: string;
      id: string;
      line: number;
      /** Changes when the files change, for `stat`. */
      fingerprint: string;
    };

interface CompositeState {
  readonly uri: vscode.Uri;
  readonly key: CompositeKey;
  /**
   * Recent texts served by `readFile` or saved, newest last. Kept after
   * the editor closes: VS Code may report the close after it reopened the
   * same uri.
   */
  readonly served: Map<string, Snapshot>;
  /**
   * The snapshot of the text the editor holds as saved: the base of the
   * three-way save. Undefined when it is not known (an editor restored
   * after a restart), which refuses saving.
   */
  base: Snapshot | undefined;
  /** What `stat` reports: changes only when the composite text does. */
  stat: { fingerprint: string; mtime: number; size: number } | undefined;
  /** Titles before a save whose rename waits for a later save. */
  readonly pendingTitles: Map<string, string | undefined>;
  /** The last refusal shown, so auto-save does not repeat it. */
  lastRefusal?: string;
  timer?: ReturnType<typeof setTimeout>;
  /** The queued change must make VS Code read the composite again. */
  bump?: boolean;
}

/** How many served texts a composite remembers. */
const SERVED_LIMIT = 8;

/** How many scribble files a Scroll reads at once. */
const READ_LIMIT = 8;

/**
 * How long a view's state outlives its last tab: VS Code may report a
 * close after it opened the same uri again.
 */
const FORGET_AFTER_MS = 30_000;

/**
 * The `scribbler-scroll` file system: Scroll documents, built from
 * the scribbles' files on disk and saved back into them. VS Code treats
 * them as files, so dirty tracking, conflicts and auto-save work as usual;
 * see docs/scroll.md for what a save does and refuses.
 */
export class CompositeFileSystem
  implements vscode.FileSystemProvider, vscode.Disposable
{
  private readonly emitter = new vscode.EventEmitter<
    vscode.FileChangeEvent[]
  >();
  readonly onDidChangeFile = this.emitter.event;
  private readonly savedEmitter = new vscode.EventEmitter<vscode.Uri>();
  /** Fires the `scribbler-scroll-saved` uri of a composite that changed. */
  readonly onDidChangeSaved = this.savedEmitter.event;
  private readonly states = new Map<string, CompositeState>();
  private readonly saveReasons = new Map<
    string,
    vscode.TextDocumentSaveReason
  >();
  private readonly disposables: vscode.Disposable[] = [];
  private forgetTimer: ReturnType<typeof setTimeout> | undefined;
  /**
   * Test hook: the last changes on disk seen, as paths; per view (by
   * `viewKey`) the files read, the last changes that refreshed it and how
   * often VS Code was told it changed.
   */
  private readonly activity = {
    seen: [] as string[],
    reads: new Map<string, number>(),
    refreshed: new Map<string, string[]>(),
    changes: new Map<string, number>(),
  };

  constructor(
    private readonly manager: ProjectManager,
    private readonly actions: ScribbleActions,
    private readonly links: LinkUpkeep,
  ) {
    const watcher = vscode.workspace.createFileSystemWatcher('**/*');
    const changed = (uri: vscode.Uri) => this.fileChanged(uri);
    this.disposables.push(
      this.emitter,
      this.savedEmitter,
      watcher,
      watcher.onDidCreate(changed),
      watcher.onDidChange(changed),
      watcher.onDidDelete(changed),
      vscode.workspace.onDidOpenTextDocument((document) =>
        this.adoptClean(document),
      ),
      vscode.workspace.onDidChangeTextDocument(({ document }) =>
        this.adoptClean(document),
      ),
      vscode.workspace.onDidSaveTextDocument((document) =>
        this.adoptClean(document),
      ),
      vscode.workspace.onWillSaveTextDocument(({ document, reason }) => {
        if (isComposite(document.uri)) {
          this.saveReasons.set(compositeKey(document.uri), reason);
        }
      }),
      vscode.window.tabGroups.onDidChangeTabs(({ closed }) => {
        if (closed.length > 0) {
          this.queueForget();
        }
      }),
      vscode.workspace.onDidCloseTextDocument((document) => {
        if (isComposite(document.uri)) {
          this.queueForget();
        }
      }),
    );
  }

  dispose(): void {
    clearTimeout(this.forgetTimer);
    for (const state of this.states.values()) {
      clearTimeout(state.timer);
    }
    vscode.Disposable.from(...this.disposables).dispose();
  }

  private queueForget(): void {
    clearTimeout(this.forgetTimer);
    this.forgetTimer = setTimeout(() => this.forgetClosed(), FORGET_AFTER_MS);
  }

  /**
   * The views open in a tab (a Compare included) or still held by VS Code
   * as a document, by composite key. A document VS Code still holds can
   * show again without being read, so its base must stay.
   */
  private openKeys(): Set<string> {
    const keys = new Set<string>();
    const add = (uri: vscode.Uri) => {
      if (parseCompositeUri(uri)) {
        keys.add(compositeKey(uri));
      }
    };
    for (const tab of vscode.window.tabGroups.all.flatMap((g) => g.tabs)) {
      if (tab.input instanceof vscode.TabInputText) {
        add(tab.input.uri);
      } else if (tab.input instanceof vscode.TabInputTextDiff) {
        add(tab.input.original);
        add(tab.input.modified);
      }
    }
    for (const document of vscode.workspace.textDocuments) {
      add(document.uri);
    }
    return keys;
  }

  /** Drops the state of every view no tab shows any more. */
  forgetClosed(): void {
    const open = this.openKeys();
    for (const [key, state] of this.states) {
      if (!open.has(key)) {
        clearTimeout(state.timer);
        this.states.delete(key);
      }
    }
  }

  /** Test hook: what the file system did for the view of `uri`. */
  activityOf(uri: vscode.Uri): {
    seen: string[];
    reads: number;
    refreshed: string[];
    changes: number;
    pending: boolean;
  } {
    const key = parseCompositeUri(uri);
    const view = key ? viewKey(key) : '';
    return {
      seen: [...this.activity.seen],
      reads: this.activity.reads.get(view) ?? 0,
      refreshed: [...(this.activity.refreshed.get(view) ?? [])],
      changes: this.activity.changes.get(view) ?? 0,
      pending: this.states.get(compositeKey(uri))?.timer !== undefined,
    };
  }

  /** Test hook: handles a change on disk at `uri` as the watcher would. */
  diskChanged(uri: vscode.Uri): void {
    this.fileChanged(uri);
  }

  /** Test hook: whether the file system keeps state for a view. */
  knows(uri: vscode.Uri): boolean {
    return this.states.has(compositeKey(uri));
  }

  // -------------------------------------------------------------------------
  // Reading

  /** The project of a composite, waiting for projects still loading. */
  async projectOf(key: CompositeKey): Promise<Project | undefined> {
    const project = this.manager.get(key.projectKey);
    if (project) {
      return project;
    }
    await this.manager.idle();
    return this.manager.get(key.projectKey);
  }

  /** Builds the composite of `key` from the files on disk. */
  async render(key: CompositeKey): Promise<Rendered> {
    const project = await this.projectOf(key);
    const manifest = project?.manifest;
    if (!project || !manifest) {
      return { kind: 'gone' };
    }
    const { ids } = compositeMembers(manifest.sections, key.roots);
    // A bounded number at a time: a Scroll may hold thousands.
    const read = await mapLimited(ids, READ_LIMIT, async (id) => {
      const uri = memberUri(project, id);
      if (!uri) {
        return undefined;
      }
      try {
        const view = viewKey(key);
        this.activity.reads.set(view, (this.activity.reads.get(view) ?? 0) + 1);
        const bytes = await vscode.workspace.fs.readFile(uri);
        // Shown as read; a file that is not UTF-8 is refused on writing.
        const text = decodeUtf8(bytes)?.text ?? lossy.decode(bytes);
        return { id, text: compositeBody(text) };
      } catch {
        return { id, missing: true as const };
      }
    });
    const inputs: { id: string; title: string; text: string }[] = [];
    const missing: string[] = [];
    for (const entry of read) {
      if (!entry) {
        continue;
      }
      if ('missing' in entry) {
        missing.push(entry.id);
      } else {
        inputs.push({ ...entry, title: titleOf(project, entry.id) });
      }
    }
    if (inputs.length === 0) {
      return { kind: 'gone' };
    }
    const result = serializeComposite(inputs);
    if (!result.ok) {
      const file = fileOf(project, result.id);
      const message =
        result.reason === 'markerInBody'
          ? `'${result.title}' has a line that looks like a Scroll marker (line ${result.line + 1} of its text), so the Scroll cannot show it. Change that line in ${file}, then try again.`
          : `The id '${result.id}' of '${result.title}' in scribbler.yaml cannot mark it in the Scroll: use an id without spaces, < or >, or two dashes.`;
      return {
        kind: 'refused',
        project,
        message,
        id: result.id,
        line: result.line,
        fingerprint: `refused\n${inputs.map((input) => input.text).join('\n')}`,
      };
    }
    return {
      kind: 'ok',
      project,
      text: result.text,
      missing,
      snapshot: {
        ids: inputs.map((input) => input.id),
        segments: inputs.map(({ id, text }) => ({ id, text })),
      },
    };
  }

  private state(uri: vscode.Uri): CompositeState {
    const known = this.states.get(compositeKey(uri));
    if (known) {
      return known;
    }
    const key = parseCompositeUri(uri);
    if (!key) {
      throw vscode.FileSystemError.FileNotFound(uri);
    }
    const state: CompositeState = {
      uri,
      key,
      served: new Map(),
      base: undefined,
      stat: undefined,
      pendingTitles: new Map(),
    };
    this.states.set(compositeKey(uri), state);
    return state;
  }

  /** Records the composite's text for `stat`; a new text gets a new mtime. */
  private noteStat(state: CompositeState, fingerprint: string): void {
    if (state.stat?.fingerprint === fingerprint) {
      return;
    }
    state.stat = {
      fingerprint,
      mtime: Math.max(Date.now(), (state.stat?.mtime ?? 0) + 1),
      size: encoder.encode(fingerprint).length,
    };
  }

  async stat(uri: vscode.Uri): Promise<vscode.FileStat> {
    if (isCompositeFolder(uri)) {
      // `/<project folder>`: writing through `workspace.fs` checks it.
      return { type: vscode.FileType.Directory, ctime: 0, mtime: 0, size: 0 };
    }
    const state = this.state(uri);
    const rendered = await this.render(state.key);
    if (rendered.kind === 'gone') {
      throw vscode.FileSystemError.FileNotFound(uri);
    }
    this.noteStat(
      state,
      rendered.kind === 'ok' ? rendered.text : rendered.fingerprint,
    );
    const stat = state.stat as NonNullable<CompositeState['stat']>;
    return {
      type: vscode.FileType.File,
      ctime: 0,
      mtime: stat.mtime,
      size: stat.size,
    };
  }

  async readFile(uri: vscode.Uri): Promise<Uint8Array> {
    const state = this.state(uri);
    const project = await this.projectOf(state.key);
    if (!project) {
      throw vscode.FileSystemError.FileNotFound(uri);
    }
    // Queued behind edits, so a read never sees half of one.
    const rendered = await project.run(() => this.render(state.key));
    if (rendered.kind === 'gone') {
      throw vscode.FileSystemError.FileNotFound(uri);
    }
    if (rendered.kind === 'refused') {
      this.noteStat(state, rendered.fingerprint);
      throw new Error(rendered.message);
    }
    this.serve(state, rendered.text, rendered.snapshot);
    this.noteStat(state, rendered.text);
    return encoder.encode(rendered.text);
  }

  private serve(state: CompositeState, text: string, snapshot: Snapshot): void {
    state.served.delete(text);
    state.served.set(text, snapshot);
    while (state.served.size > SERVED_LIMIT) {
      const oldest = state.served.keys().next().value as string;
      state.served.delete(oldest);
    }
  }

  /**
   * A composite editor without unsaved changes holds the text the file
   * system served or saved last: that text's snapshot is the base of the
   * next save. Only the newest counts. The change event of an edit can
   * arrive before the editor reports itself dirty, so an undo back to an
   * older text (from before a save) must not make that text the base: the
   * save would then see no change and the view would reload without it.
   */
  private adoptClean(document: vscode.TextDocument): void {
    if (!isComposite(document.uri) || document.isDirty) {
      return;
    }
    const state = this.states.get(compositeKey(document.uri));
    const newest = state && [...state.served].pop();
    if (state && newest && newest[0] === document.getText()) {
      state.base = newest[1];
    }
  }

  /** The ids and segments the editor of `uri` was read with, if known. */
  baseOf(uri: vscode.Uri): Snapshot | undefined {
    return this.states.get(compositeKey(uri))?.base;
  }

  /**
   * The scribbles a view should show, for its diagnostics: those of its
   * base, else of the text served last.
   */
  expectedOf(uri: vscode.Uri): Snapshot | undefined {
    const state = this.states.get(compositeKey(uri));
    return state?.base ?? [...(state?.served.values() ?? [])].pop();
  }

  /** Test hook: forgets the base, as after a restart with unsaved text. */
  forgetBase(uri: vscode.Uri): void {
    const state = this.states.get(compositeKey(uri));
    if (state) {
      state.base = undefined;
      state.served.clear();
    }
  }

  // -------------------------------------------------------------------------
  // Changes on disk

  private fileChanged(uri: vscode.Uri): void {
    if (isTempFile(baseName(uri)) || /\/\.git(\/|$)/.test(uri.path)) {
      return;
    }
    note(this.activity.seen, uri.path);
    // Only for views a tab shows: a closed one reads the files when it
    // opens again.
    const open = this.openKeys();
    for (const [key, state] of this.states) {
      const project = this.manager.get(state.key.projectKey);
      if (
        open.has(key) &&
        project &&
        isInside(uri, project.folder.uri) &&
        concerns(project, state.key, uri)
      ) {
        const view = viewKey(state.key);
        const refreshed = this.activity.refreshed.get(view) ?? [];
        this.activity.refreshed.set(view, refreshed);
        note(refreshed, uri.path);
        this.queueChange(state);
      }
    }
  }

  /** Tells VS Code a moment later that the composite may have changed. */
  private queueChange(state: CompositeState, bump = false): void {
    clearTimeout(state.timer);
    state.bump = state.bump === true || bump;
    state.timer = setTimeout(() => {
      state.timer = undefined;
      const again = state.bump;
      state.bump = false;
      if (again && state.stat) {
        // Same text as saved, but the editor holds an older one: a new
        // mtime makes VS Code read it again.
        state.stat = {
          ...state.stat,
          mtime: Math.max(Date.now(), state.stat.mtime + 1),
        };
      }
      const view = viewKey(state.key);
      this.activity.changes.set(
        view,
        (this.activity.changes.get(view) ?? 0) + 1,
      );
      this.emitter.fire([
        { type: vscode.FileChangeType.Changed, uri: state.uri },
      ]);
      this.savedEmitter.fire(
        state.uri.with({ scheme: COMPOSITE_SAVED_SCHEME }),
      );
    }, 100);
  }

  watch(): vscode.Disposable {
    // Changes are reported for every composite read, watched or not.
    return new vscode.Disposable(() => undefined);
  }

  // -------------------------------------------------------------------------
  // Saving

  async writeFile(uri: vscode.Uri, content: Uint8Array): Promise<void> {
    const state = this.state(uri);
    const reason = this.saveReasons.get(compositeKey(uri));
    this.saveReasons.delete(compositeKey(uri));
    try {
      await this.save(state, content, reason);
      state.lastRefusal = undefined;
    } catch (error) {
      const refusal =
        error instanceof UserError
          ? error
          : new UserError(
              `Scribbler could not save ${compositeLabel(uri)}: ${(error instanceof Error ? error.message : String(error)).replace(/\.$/, '')}. Your files are as they were.`,
              [],
              'error',
            );
      // VS Code shows its own "failed to save" message too; it cannot be
      // left out. Scribbler adds its message with buttons on a save the
      // writer asked for, and on an auto-save only when it says something
      // new, so auto-save does not repeat it on every pause.
      const explicit =
        reason === undefined || reason === vscode.TextDocumentSaveReason.Manual;
      if (explicit || state.lastRefusal !== refusal.message) {
        (refusal.level === 'error' ? showError : showWarning)(
          refusal.message,
          refusal.actions,
        );
      }
      state.lastRefusal = refusal.message;
      // VS Code keeps the editor dirty and says the save failed, with
      // this text.
      throw new Error(refusal.message, { cause: error });
    }
  }

  private async save(
    state: CompositeState,
    content: Uint8Array,
    reason: vscode.TextDocumentSaveReason | undefined,
  ): Promise<void> {
    const { uri } = state;
    const base = state.base;
    const revert = { title: 'Revert Scroll', run: () => this.revert(uri) };
    const compare = { title: 'Compare', run: () => this.compare(uri) };
    if (!base) {
      // Never guess what the unsaved text was made on: offer to keep it.
      const unsaved = decodeUtf8(content)?.text ?? lossy.decode(content);
      throw new UserError(
        'This Scroll has unsaved changes from before VS Code restarted, and Scribbler cannot tell which text they were made on, so it saved nothing rather than guess. Copy to New Editor keeps your text; Compare shows the files now next to it. Then revert this view and bring your changes over.',
        [
          {
            title: 'Copy to New Editor',
            run: () => copyToNewEditor(unsaved),
          },
          compare,
          revert,
        ],
      );
    }
    const decoded = decodeUtf8(content);
    if (!decoded) {
      throw new UserError(
        'The Scroll saves as UTF-8 only, so Scribbler saved nothing. Set the encoding of this view to UTF-8 in the status bar, then save again.',
      );
    }
    const text = decoded.text;
    const project = await this.projectOf(state.key);
    if (!project?.manifest) {
      throw new UserError(
        'The project of this Scroll is no longer open, so Scribbler saved nothing.',
      );
    }
    const name = (id: string) => titleOf(project, id);
    const baseTexts = new Map(base.segments.map((s) => [s.id, s.text]));
    const parsed = parseComposite(text, base.ids, baseTexts);
    if (!parsed.ok) {
      const [first] = parsed.errors;
      const line = first?.line ?? 0;
      throw new UserError(
        `Scribbler saved nothing. Line ${line + 1}: ${describeCompositeError(first ?? { kind: 'removed', line }, name)}`,
        [
          {
            title: 'Show Problem',
            run: () => showLine(uri, line),
          },
          revert,
        ],
      );
    }

    const changed = parsed.segments.filter(
      (segment) => segment.text !== baseTexts.get(segment.id),
    );
    /** The body on disk of each changed scribble after the save. */
    const written = new Map<string, string>();
    const titleNotes: { uri: vscode.Uri; title: string | undefined }[] = [];
    /** Scribbles whose title this save changes, for their links. */
    const retitled: TitleChange[] = [];
    const noteTitle = (
      id: string,
      before: { title: string | undefined; uri: vscode.Uri },
      after: { title: string | undefined; uri: vscode.Uri },
    ): void => {
      if (before.title !== after.title) {
        retitled.push({
          from: {
            id,
            title: before.title ?? titleFromFileName(baseName(before.uri)),
          },
          to: {
            id,
            title: after.title ?? titleFromFileName(baseName(after.uri)),
          },
        });
      }
    };
    const pending = new Map(state.pendingTitles);
    const delayed = reason === vscode.TextDocumentSaveReason.AfterDelay;
    const renaming = vscode.workspace
      .getConfiguration('scribbler')
      .get<boolean>('autoRenameFiles', true);
    // A save the writer asked for also renames the files whose new title
    // an auto-save after a delay left waiting, changed now or not.
    if (changed.length > 0 || (pending.size > 0 && !delayed)) {
      const { moves: moved } = await project.run(() =>
        applyEditWithMoves(this.manager, project, async (edit) => {
          const sections = edit.manifest.sections;
          // Every scribble of the view must still be where a save can
          // reach it, or the view no longer matches the outline.
          for (const id of base.ids) {
            const location = findNode(sections, id);
            const section =
              location && findSection(sections, location.sectionId);
            if (!location || !section) {
              throw new UserError(
                `'${name(id)}' is no longer in the outline, so Scribbler saved nothing. Copy your changes, then revert the Scroll.`,
                [compare, revert],
              );
            }
            if (section.kind === 'trash') {
              throw new UserError(
                `'${name(id)}' was moved to the Trash since the Scroll showed it, so Scribbler saved nothing. Copy your changes, then revert the Scroll.`,
                [compare, revert],
              );
            }
          }
          const files = new Map<
            string,
            { uri: vscode.Uri; before: string; sectionId: string }
          >();
          const current = new Map<string, string | undefined>();
          for (const segment of changed) {
            const location = findNode(sections, segment.id);
            const section =
              location && findSection(sections, location.sectionId);
            if (!location || !section) {
              continue; // Checked above: never happens.
            }
            const fileUri = project.fileUri(section, location.node.file);
            const open = {
              title: `Open '${name(segment.id)}'`,
              run: () => openFile(fileUri),
            };
            if (isDirty(fileUri)) {
              throw new UserError(
                `Save or revert '${name(segment.id)}' first: it has unsaved changes in another editor. Scribbler saved nothing.`,
                [open],
              );
            }
            const before = await readExact(fileUri);
            if (before === 'notUtf8') {
              throw new UserError(
                `${location.node.file} ('${name(segment.id)}') is not UTF-8; Scribbler won't rewrite it, so it saved nothing. Convert it to UTF-8 first.`,
                [open],
              );
            }
            if (before === 'missing') {
              current.set(segment.id, undefined);
            } else {
              current.set(segment.id, compositeBody(before.text));
              files.set(segment.id, {
                uri: fileUri,
                before: before.text,
                sectionId: section.id,
              });
            }
          }
          const plan = planCompositeSave(
            base.segments,
            parsed.segments,
            current,
          );
          for (const segment of changed) {
            if (current.get(segment.id) === segment.text) {
              // Not written: the file holds this text already.
              written.set(segment.id, segment.text);
            }
          }
          if (!plan.ok) {
            throw conflictError(
              plan.conflicts,
              name,
              (id) => {
                const file = files.get(id)?.uri;
                return file
                  ? [{ title: `Open '${name(id)}'`, run: () => openFile(file) }]
                  : [];
              },
              [compare, revert],
            );
          }

          let manifest: Manifest = edit.manifest;
          const rewrites: FileRewrite[] = [];
          const moves: FileMove[] = [];
          const chosen = new Map<string, Set<string>>();
          /**
           * Renames the file of `id` to match its new title, as saving the
           * scribble itself would; returns the file's uri after the save.
           */
          const rename = (
            id: string,
            fileUri: vscode.Uri,
            previous: string | undefined,
            title: string | undefined,
          ): vscode.Uri => {
            const location = findNode(manifest.sections, id);
            const section =
              location && findSection(manifest.sections, location.sectionId);
            if (!renaming || title === previous || !location || !section) {
              return fileUri;
            }
            const taken = chosen.get(section.id) ?? takenNames(edit, section);
            chosen.set(section.id, taken);
            const target = autoRenameTarget({
              previousTitle: previous,
              title,
              fileName: location.node.file,
              taken,
            });
            if (!target) {
              return fileUri;
            }
            taken.add(target);
            const to = project.fileUri(section, target);
            moves.push({ from: fileUri, to });
            manifest = {
              ...manifest,
              sections: updateNode(manifest.sections, id, (node) => ({
                ...node,
                file: target,
              })),
            };
            return to;
          };
          for (const write of plan.writes) {
            const file = files.get(write.id) as NonNullable<
              ReturnType<typeof files.get>
            >;
            const after = restoreFile(file.before, write.text);
            if (after !== file.before) {
              rewrites.push({ uri: file.uri, before: file.before, after });
            }
            const title = titleIn(manifest, after);
            written.set(write.id, compositeBody(after));
            const previous = pending.has(write.id)
              ? pending.get(write.id)
              : titleIn(manifest, file.before);
            if (title !== previous && renaming && delayed) {
              // Auto-save after a delay: the title may be half typed. The
              // next save the writer asks for renames; until then the old
              // title counts, for the scribble's own editor too.
              pending.set(write.id, previous);
              titleNotes.push({ uri: file.uri, title: previous });
            } else {
              pending.delete(write.id);
              const finalUri = rename(write.id, file.uri, previous, title);
              titleNotes.push({ uri: finalUri, title });
              noteTitle(
                write.id,
                { title: previous, uri: file.uri },
                { title, uri: finalUri },
              );
            }
          }
          if (!delayed) {
            // Titles left waiting by an auto-save, in scribbles this save
            // does not write.
            for (const [id, previous] of [...pending]) {
              if (plan.writes.some((write) => write.id === id)) {
                continue;
              }
              const location = findNode(manifest.sections, id);
              const section =
                location && findSection(manifest.sections, location.sectionId);
              const fileUri =
                location &&
                section &&
                project.fileUri(section, location.node.file);
              const now = fileUri && (await readExact(fileUri));
              if (
                !fileUri ||
                !now ||
                typeof now === 'string' ||
                isDirty(fileUri)
              ) {
                continue; // Tried again on the next save.
              }
              pending.delete(id);
              const title = titleIn(manifest, now.text);
              const finalUri = rename(id, fileUri, previous, title);
              titleNotes.push({ uri: finalUri, title });
              noteTitle(
                id,
                { title: previous, uri: fileUri },
                { title, uri: finalUri },
              );
            }
          }
          if (rewrites.length === 0 && moves.length === 0) {
            return undefined;
          }
          return { manifest, rewrites, moves };
        }),
      );
      // Links to the scribbles whose title changed follow, and so do
      // relative links to renamed files, in the other scribbles of this
      // Scroll too: it is not dirty for that purpose.
      await project.run(() =>
        this.links.update(project, {
          titles: retitled,
          moves: moved,
          savingScroll: uri,
        }),
      );
    }

    // Saved: the text VS Code now holds as saved is the next base.
    state.pendingTitles.clear();
    for (const [id, title] of pending) {
      state.pendingTitles.set(id, title);
    }
    for (const note of titleNotes) {
      this.actions.titleSaved(note.uri, note.title);
    }
    const byId = new Map(base.segments.map((s) => [s.id, s]));
    const snapshot: Snapshot = {
      ids: base.ids,
      segments: parsed.segments.map(({ id, text: body }) => {
        const before = byId.get(id) as BaseSegment;
        const disk = written.get(id) ?? before.disk ?? before.text;
        return disk === body ? { id, text: body } : { id, text: body, disk };
      }),
    };
    this.serve(state, text, snapshot);
    state.base = snapshot;
    // Saved as asked, but a marker moved by accident (Alt+Up on its line)
    // moves text into another file: say so, while Undo still helps.
    for (const move of boundaryMoves(base.segments, parsed.segments)) {
      showInfo(`Moved text from '${name(move.from)}' to '${name(move.to)}'.`);
    }
    // The editor shows the saved text; when the files hold another (a
    // scribble that changed on disk meanwhile, a body the save adjusted),
    // read it again once VS Code has taken this save. Never for line
    // breaks at the end of a body alone: the cursor may be on that line.
    const now = await this.render(state.key);
    if (
      now.kind !== 'ok' ||
      (now.text !== normalizeEol(text) &&
        !sameIgnoringTrailingBreaks(now.snapshot.segments, parsed.segments))
    ) {
      this.queueChange(state, true);
    }
  }

  // -------------------------------------------------------------------------
  // Actions

  /** Discards the unsaved changes of a Scroll: reads it again. */
  async revert(uri: vscode.Uri): Promise<void> {
    await vscode.window.showTextDocument(uri, { preview: false });
    await vscode.commands.executeCommand('workbench.action.files.revert');
  }

  /** Opens a diff of the saved text (left) and the view (right). */
  async compare(uri: vscode.Uri): Promise<void> {
    await vscode.commands.executeCommand(
      'vscode.diff',
      uri.with({ scheme: COMPOSITE_SAVED_SCHEME }),
      uri,
      `${compositeLabel(uri)} (saved) ↔ Scroll`,
    );
  }

  /** The text of a `scribbler-scroll-saved` uri. */
  async savedText(uri: vscode.Uri): Promise<string> {
    const key = parseCompositeUri(uri);
    const rendered = key ? await this.render(key) : { kind: 'gone' as const };
    switch (rendered.kind) {
      case 'ok':
        return rendered.text;
      case 'refused':
        return rendered.message;
      default:
        return 'The scribbles of this Scroll are no longer in the outline.';
    }
  }

  // Not supported: Scroll documents exist only as views.
  readDirectory(): [string, vscode.FileType][] {
    return [];
  }

  createDirectory(uri: vscode.Uri): void {
    throw vscode.FileSystemError.NoPermissions(uri);
  }

  delete(uri: vscode.Uri): void {
    throw vscode.FileSystemError.NoPermissions(uri);
  }

  rename(uri: vscode.Uri): void {
    throw vscode.FileSystemError.NoPermissions(uri);
  }
}

/** The 0-based line where a file's body starts: below its front matter. */
export async function bodyStartLine(uri: vscode.Uri): Promise<number> {
  try {
    // The text of its editor, if open: that is where the line is shown.
    const open = vscode.workspace.textDocuments.find(
      (document) => document.uri.toString() === uri.toString(),
    );
    const text =
      open?.getText() ?? lossy.decode(await vscode.workspace.fs.readFile(uri));
    return splitFrontMatter(text.startsWith(BOM) ? text.slice(1) : text)
      .bodyOffsetLines;
  } catch {
    return 0;
  }
}

/** A view's project and selection, as one string. */
function viewKey(key: CompositeKey): string {
  return JSON.stringify([key.projectKey, key.roots]);
}

/** Adds `entry` to a test hook's list, keeping the last 100. */
function note(list: string[], entry: string): void {
  list.push(entry);
  if (list.length > 100) {
    list.shift();
  }
}

/** The file of a scribble in the outline, if it has a section. */
function memberUri(project: Project, id: string): vscode.Uri | undefined {
  const location = project.locate(id);
  const section = location && project.section(location.sectionId);
  return location && section
    ? project.fileUri(section, location.node.file)
    : undefined;
}

/**
 * Whether a change on disk at `uri` can change the Scroll of `key`: a
 * change to the manifest (which says what the Scroll holds), to the file
 * of one of its scribbles, or to a folder holding one. Export output and
 * the files of other scribbles leave it alone.
 */
function concerns(
  project: Project,
  key: CompositeKey,
  uri: vscode.Uri,
): boolean {
  const manifest = project.manifest;
  const changed = foldCase(uri);
  if (!manifest || isInside(foldCase(project.manifestUri), changed)) {
    return true;
  }
  return compositeMembers(manifest.sections, key.roots).ids.some((id) => {
    const file = memberUri(project, id);
    return file !== undefined && isInside(foldCase(file), changed);
  });
}

/**
 * `uri` in lower case where file names ignore case, so a watcher event in
 * the letter case on disk matches the name in the manifest.
 */
function foldCase(uri: vscode.Uri): vscode.Uri {
  return process.platform === 'darwin' || process.platform === 'win32'
    ? uri.with({ path: uri.path.toLowerCase() })
    : uri;
}

/** A scribble's title for messages. */
export function titleOf(project: Project, id: string): string {
  return project.scribbles.get(id)?.title ?? id;
}

function fileOf(project: Project, id: string): string {
  const scribble = project.scribbles.get(id);
  const section = scribble && project.section(scribble.sectionId);
  return section && scribble ? `${section.folder}/${scribble.fileName}` : id;
}

/** The title a file's text sets itself, per the project's title mode. */
function titleIn(manifest: Manifest, text: string): string | undefined {
  const { data, body } = splitFrontMatter(
    text.startsWith(BOM) ? text.slice(1) : text,
  );
  return explicitTitle({ titleMode: manifest.titleMode, body, data });
}

function isDirty(uri: vscode.Uri): boolean {
  const key = uri.toString();
  return vscode.workspace.textDocuments.some(
    (document) => document.isDirty && document.uri.toString() === key,
  );
}

/**
 * A file's whole text, byte order mark included; 'missing' when it does
 * not exist, 'notUtf8' when it cannot be rewritten without loss.
 */
async function readExact(
  uri: vscode.Uri,
): Promise<{ text: string } | 'missing' | 'notUtf8'> {
  let bytes: Uint8Array;
  try {
    bytes = await vscode.workspace.fs.readFile(uri);
  } catch {
    return 'missing';
  }
  const decoded = decodeUtf8(bytes);
  return decoded ? { text: decoded.bom + decoded.text } : 'notUtf8';
}

function conflictError(
  conflicts: readonly Conflict[],
  name: (id: string) => string,
  open: (id: string) => { title: string; run: () => unknown }[],
  more: { title: string; run: () => unknown }[],
): UserError {
  const [first] = conflicts;
  const missing = conflicts.filter((c) => c.reason === 'missing');
  if (missing.length > 0) {
    return new UserError(
      `The file of ${list(missing.map((c) => `'${name(c.id)}'`))} is missing, so Scribbler saved nothing. Copy your changes, then revert the Scroll.`,
      more,
    );
  }
  const names = list(conflicts.map((c) => `'${name(c.id)}'`));
  return new UserError(
    `${names} changed on disk since the Scroll showed ${conflicts.length === 1 ? 'it' : 'them'}, and you changed ${conflicts.length === 1 ? 'it' : 'them'} here too, so Scribbler saved nothing. Compare to see both, keep your changes somewhere, then revert the Scroll.`,
    [...more.slice(0, 1), ...(first ? open(first.id) : []), ...more.slice(1)],
  );
}

function list(names: readonly string[]): string {
  if (names.length <= 1) {
    return names.join('');
  }
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1] ?? ''}`;
}

/** Opens `text` in a new untitled markdown editor, so it cannot be lost. */
export async function copyToNewEditor(text: string): Promise<void> {
  const document = await vscode.workspace.openTextDocument({
    language: 'markdown',
    content: text,
  });
  await vscode.window.showTextDocument(document, { preview: false });
}

/** Shows a 0-based line of a composite editor. */
export async function showLine(uri: vscode.Uri, line: number): Promise<void> {
  const position = new vscode.Position(line, 0);
  await vscode.window.showTextDocument(uri, {
    preview: false,
    selection: new vscode.Range(position, position),
  });
}
