import * as vscode from 'vscode';
import { setFrontMatter, splitFrontMatter } from '../../core/frontmatter';
import { newId } from '../../core/ids';
import type { Manifest, ScribbleNode, Section } from '../../core/manifest';
import { titleFromFileName, withTitleHeading } from '../../core/markdown';
import {
  autoRenameTarget,
  explicitTitle,
  renameTarget,
} from '../../core/naming';
import {
  newScribbleTarget,
  newScribbleText,
  type OutlineRef,
} from '../../core/project';
import { slugify, uniqueFileName } from '../../core/slug';
import { minimalChange } from '../../core/textEdit';
import {
  ancestors,
  collectIds,
  findNode,
  findSection,
  insertNodes,
  removeNodes,
  restoreNodes,
  trashNodes,
  trashSection,
  updateNode,
} from '../../core/tree';
import { openFile } from '../editors';
import { assertSafeToSave, assertWritable } from '../fsUtil';
import { saveAction, showStatus, showWarning, UserError } from '../notify';
import { keepCopyPause } from '../../core/git/status';
import { gitUserError } from '../git/gitErrors';
import type {
  OutlineElement,
  ScribbleElement,
} from '../outline/outlineProvider';
import type { Project } from '../project/project';
import {
  applyEdit,
  applyEditWithMoves,
  type EditState,
  type FileMove,
  movesFor,
  readManifestForEdit,
  takenNames,
} from '../project/transaction';
import { pickProject, registerCommand, type Services } from '../services';

/** What other parts of the extension use from the scribble commands. */
export interface ScribbleActions {
  /** Renames a scribble: its title in the file, then its file name. */
  rename(element: ScribbleElement, title: string): Promise<void>;
  /**
   * Records the title a scribble's file was saved with by another route
   * (a Scroll save), so the next save of its editor compares with it.
   */
  titleSaved(uri: vscode.Uri, title: string | undefined): void;
}

export function registerScribbleCommands(services: Services): ScribbleActions {
  const { context, manager } = services;
  const titles = new TitleTracker(services);

  registerCommand(services, 'scribbler.newScribble', (arg, args) =>
    newScribble(services, arg, args, false),
  );
  registerCommand(services, 'scribbler.newChildScribble', (arg, args) =>
    newScribble(services, arg, args, true),
  );
  registerCommand(services, 'scribbler.renameScribble', (arg, args) =>
    renameScribble(services, titles, arg, args),
  );
  registerCommand(services, 'scribbler.moveToTrash', (arg, args) =>
    moveToTrash(services, arg, args),
  );
  registerCommand(services, 'scribbler.restoreFromTrash', (arg, args) =>
    restoreFromTrash(services, arg, args),
  );
  registerCommand(services, 'scribbler.deletePermanently', (arg, args) =>
    deletePermanently(services, arg, args),
  );
  registerCommand(services, 'scribbler.emptyTrash', (arg) =>
    emptyTrash(services, arg),
  );

  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument((document) =>
      titles.remember(document),
    ),
    vscode.workspace.onWillSaveTextDocument(({ document, reason }) =>
      titles.willSave(document, reason),
    ),
    vscode.workspace.onDidSaveTextDocument((document) =>
      titles.saved(document),
    ),
    manager.onDidChange(() => {
      for (const document of vscode.workspace.textDocuments) {
        titles.remember(document, false);
      }
    }),
  );
  return {
    rename: (element, title) =>
      renameScribbleTo(services, titles, element, title),
    titleSaved: (uri, title) => titles.set(uri, title),
  };
}

// ---------------------------------------------------------------------------
// Helpers

/** The project of the first target and the node ids of all scribble targets. */
function scribbleSelection(
  services: Services,
  arg: unknown,
  args: unknown,
): { project: Project; manifest: Manifest; ids: string[] } | undefined {
  const elements = services.outline.scribbleTargets(arg, args);
  const [first] = elements;
  const project = first && services.outline.provider.project(first);
  if (!project?.manifest) {
    return undefined;
  }
  const ids = elements
    .filter((element) => element.projectKey === project.key)
    .map((element) => element.nodeId);
  return { project, manifest: project.manifest, ids };
}

/** Selected ids without those whose ancestor is selected too. */
function roots(sections: readonly Section[], ids: readonly string[]): string[] {
  const set = new Set(ids);
  return ids.filter(
    (id) =>
      findNode(sections, id) &&
      !ancestors(sections, id).some((node) => set.has(node.id)),
  );
}

function plural(count: number, word = 'scribble'): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function isTrash(sections: readonly Section[], sectionId: string): boolean {
  return findSection(sections, sectionId)?.kind === 'trash';
}

async function requireProject(
  services: Services,
  element: OutlineElement | undefined,
): Promise<Project & { manifest: Manifest }> {
  const project = await pickProject(services, element);
  if (!project?.manifest) {
    throw new UserError('There is no Scribbler project in this workspace.', [
      {
        title: 'Create Project…',
        run: () => vscode.commands.executeCommand('scribbler.createProject'),
      },
    ]);
  }
  return project as Project & { manifest: Manifest };
}

// ---------------------------------------------------------------------------
// New scribble

async function newScribble(
  services: Services,
  arg: unknown,
  args: unknown,
  child: boolean,
): Promise<string | undefined> {
  const [element] = services.outline.targets(arg, args);
  const project = await requireProject(services, element);
  const ref: OutlineRef | undefined =
    element?.kind === 'scribble'
      ? { kind: 'scribble', id: element.nodeId }
      : element?.kind === 'section'
        ? { kind: 'section', id: element.sectionId }
        : undefined;
  if (child && !newScribbleTarget(project.manifest.sections, ref, true)) {
    throw new UserError(
      'Select the scribble in the outline that should get a child scribble.',
    );
  }

  const title = await services.prompter.input({
    title: child ? 'New Child Scribble' : 'New Scribble',
    prompt: 'Title of the new scribble',
    placeHolder: 'Chapter One',
    value: 'Untitled',
    validateInput: (value) =>
      value.trim() === '' ? 'Enter a title for the scribble.' : undefined,
  });
  if (title === undefined) {
    return undefined;
  }

  return createScribble(services, project, ref, child, title);
}

/**
 * Creates a scribble called `title` next to `ref` (or as its last child),
 * selects it in the outline and opens it. Returns its id.
 */
export async function createScribble(
  services: Services,
  project: Project,
  ref: OutlineRef | undefined,
  child: boolean,
  title: string,
): Promise<string | undefined> {
  let created: { id: string; uri: vscode.Uri; cursorLine: number } | undefined;
  await project.run(() =>
    applyEdit(services.manager, project, (state) => {
      const { sections } = state.manifest;
      const target = newScribbleTarget(sections, ref, child);
      const section = target && findSection(sections, target.sectionId);
      if (!target || !section) {
        throw new UserError('This project has no section for new scribbles.');
      }
      const fileName = uniqueFileName(
        slugify(title),
        takenNames(state, section),
      );
      const id = newId(collectIds(sections));
      const result = insertNodes(sections, [{ id, file: fileName }], target);
      if (!result.ok) {
        throw new Error(result.error);
      }
      const { text, cursorLine } = newScribbleText(
        state.manifest.titleMode,
        title,
      );
      const uri = project.fileUri(section, fileName);
      created = { id, uri, cursorLine };
      return {
        manifest: { ...state.manifest, sections: result.sections },
        folders: [project.sectionUri(section)],
        creates: [{ uri, content: text }],
      };
    }),
  );
  if (!created) {
    return undefined;
  }
  await services.outline
    .select(project, created.id)
    .then(undefined, () => undefined);
  await openFile(created.uri, {
    cursorLine: created.cursorLine,
    preview: false,
  });
  return created.id;
}

// ---------------------------------------------------------------------------
// Rename and auto-rename

/**
 * The text with its title set: the title heading in heading mode (inserted
 * when missing), `title` in the front matter in frontmatter mode.
 */
function withTitle(
  titleMode: Manifest['titleMode'],
  text: string,
  title: string,
): string {
  if (titleMode === 'frontmatter') {
    try {
      return setFrontMatter(text, { title: title.replace(/\s+/g, ' ').trim() });
    } catch (error) {
      throw new UserError(
        `Cannot set the title: ${error instanceof Error ? error.message : String(error)}. Fix the front matter first.`,
      );
    }
  }
  return withTitleHeading(text, title);
}

async function renameScribble(
  services: Services,
  titles: TitleTracker,
  arg: unknown,
  args: unknown,
): Promise<void> {
  // F2 renames whatever is selected: a section has its own command.
  const [target] = services.outline.targets(arg, args);
  if (target?.kind === 'section') {
    await vscode.commands.executeCommand('scribbler.renameSection', target);
    return;
  }
  const [element] = services.outline.scribbleTargets(arg, args);
  const project = element && services.outline.provider.project(element);
  const scribble = project?.scribbles.get(element?.nodeId ?? '');
  if (!element || !project?.manifest || !scribble) {
    throw new UserError('Select the scribble to rename in the outline.');
  }
  if (!scribble.exists) {
    throw new UserError(
      `The file ${scribble.fileName} is missing, so it has no title to change.`,
    );
  }
  const title = await services.prompter.input({
    title: 'Rename Scribble',
    prompt: 'New title of the scribble',
    value: scribble.title,
    validateInput: (value) =>
      value.trim() === '' ? 'Enter a title for the scribble.' : undefined,
  });
  if (title === undefined || title.trim() === '') {
    return;
  }
  await renameScribbleTo(services, titles, element, title);
}

async function renameScribbleTo(
  services: Services,
  titles: TitleTracker,
  element: ScribbleElement,
  title: string,
): Promise<void> {
  const project = services.outline.provider.project(element);
  const scribble = project?.scribbles.get(element.nodeId);
  if (!project?.manifest || !scribble?.exists) {
    throw new UserError(
      'This scribble has no file, so it has no title to change.',
    );
  }
  const clean = title.replace(/\s+/g, ' ').trim();
  if (clean === '') {
    throw new UserError('Enter a title for the scribble.');
  }

  const oldTitle = scribble.title;
  let moves: FileMove[] = [];
  await project.run(async () => {
    // Check the manifest before touching the file: a title changed in the
    // file whose rename then fails would never be renamed afterwards.
    const { parsed } = await readManifestForEdit(services.manager, project);
    const manifest = parsed.manifest;
    const document = await vscode.workspace.openTextDocument(scribble.uri);
    // Saving the editor writes through links: keep it in the project.
    await assertWritable(scribble.uri, project.folder.uri, 'follow');
    await assertSafeToSave(document);
    const wasDirty = document.isDirty;
    const before = document.getText();
    const change = minimalChange(
      before,
      withTitle(manifest.titleMode, before, clean),
    );
    if (change) {
      const edit = new vscode.WorkspaceEdit();
      edit.replace(
        document.uri,
        new vscode.Range(
          document.positionAt(change.start),
          document.positionAt(change.end),
        ),
        change.insert,
      );
      titles.set(document.uri, clean);
      if (!(await vscode.workspace.applyEdit(edit))) {
        throw new Error(`Could not change the title in ${scribble.fileName}`);
      }
      // Unsaved changes of the writer's own stay unsaved: only a clean
      // document is saved. Without that save the file must keep its name:
      // the title in it would not match.
      if (!wasDirty && !(await document.save())) {
        throw new UserError(
          `Could not save ${scribble.fileName}, so Scribbler did not rename it. The new title is in the editor, unsaved: save it, then rename again.`,
        );
      }
    }

    try {
      ({ moves } = await applyEditWithMoves(
        services.manager,
        project,
        (state) => {
          const location = findNode(state.manifest.sections, element.nodeId);
          const section =
            location &&
            findSection(state.manifest.sections, location.sectionId);
          if (!location || !section) {
            return undefined;
          }
          const fileName = renameTarget({
            fileName: location.node.file,
            title: clean,
            taken: takenNames(state, section),
          });
          return fileName
            ? renamePlan(project, state, section, location.node, fileName)
            : undefined;
        },
      ));
    } catch (error) {
      if (!change) {
        throw error;
      }
      const reason = (error instanceof Error ? error.message : String(error))
        .trim()
        .replace(/\.$/, '');
      throw new UserError(
        `The title changed to '${clean}', but the file name did not: ${reason}. Rename the scribble again to retry the file name.`,
        error instanceof UserError ? error.actions : [],
        error instanceof UserError ? error.level : 'warning',
      );
    } finally {
      // The title changed even when the file name did not, and links to
      // it follow either way; relative links follow a new file name.
      await services.manager.reloadNow(project, {
        changed: new Set([scribble.uri.toString()]),
      });
      await services.links.update(project, {
        titles: [
          {
            from: { id: element.nodeId, title: oldTitle },
            to: { id: element.nodeId, title: clean },
          },
        ],
        moves,
      });
    }
  });
}

function renamePlan(
  project: Project,
  state: EditState,
  section: Section,
  node: ScribbleNode,
  fileName: string,
) {
  return {
    manifest: {
      ...state.manifest,
      sections: updateNode(state.manifest.sections, node.id, (copy) => ({
        ...copy,
        file: fileName,
      })),
    },
    moves: [
      {
        from: project.fileUri(section, node.file),
        to: project.fileUri(section, fileName),
      },
    ],
  };
}

/**
 * Remembers each scribble document's title as of its last save, so a save
 * can tell whether the title changed, and renames the file when it did.
 */
class TitleTracker {
  private readonly titles = new Map<string, string | undefined>();
  /**
   * Documents whose new title waits for a save the writer makes (see
   * `renameAfterSave`): their recorded title is the one before it, and
   * opening the document again must not replace it with the new one.
   */
  private readonly waiting = new Set<string>();
  /** The last rename problem shown per document. */
  private readonly problems = new Map<string, string>();
  /** Why each document is being saved, from `onWillSaveTextDocument`. */
  private readonly saveReasons = new Map<
    string,
    vscode.TextDocumentSaveReason
  >();

  constructor(private readonly services: Services) {
    for (const document of vscode.workspace.textDocuments) {
      this.remember(document);
    }
  }

  set(uri: vscode.Uri, title: string | undefined): void {
    this.record(uri.toString(), title);
  }

  private record(key: string, title: string | undefined): void {
    this.titles.set(key, title);
    this.waiting.delete(key);
  }

  /** Records the title of a scribble document not seen before. */
  remember(document: vscode.TextDocument, overwrite = true): void {
    const key = document.uri.toString();
    if (this.waiting.has(key) || (!overwrite && this.titles.has(key))) {
      return;
    }
    const project = this.services.manager.projectFor(document.uri);
    if (!project?.manifest || !project.findByUri(document.uri)) {
      return;
    }
    // A dirty document's text is not what is on disk; the model knows that.
    this.titles.set(
      key,
      document.isDirty
        ? project.findByUri(document.uri)?.explicitTitle
        : titleOf(project.manifest, document.getText()),
    );
  }

  willSave(
    document: vscode.TextDocument,
    reason: vscode.TextDocumentSaveReason,
  ): void {
    this.saveReasons.set(document.uri.toString(), reason);
  }

  saved(document: vscode.TextDocument): void {
    const key = document.uri.toString();
    // With `files.autoSave: afterDelay` every pause in typing saves; renaming
    // then would rename the file while the title is half typed. Those saves
    // wait for the next manual, focus-change or window-change save.
    const delayed =
      this.saveReasons.get(key) === vscode.TextDocumentSaveReason.AfterDelay;
    this.saveReasons.delete(key);
    const project = this.services.manager.projectFor(document.uri);
    if (!project?.findByUri(document.uri)) {
      return;
    }
    void this.services.manager.track(
      project
        .run(() => this.renameAfterSave(project, document, delayed))
        .catch((error: unknown) => this.report(document, error)),
    );
  }

  /**
   * Shows why a rename after save failed. Nobody awaits the save handler,
   * so this is the only report; the same problem shows once, not on every
   * save until it is fixed.
   */
  private report(document: vscode.TextDocument, error: unknown): void {
    const key = document.uri.toString();
    const message = error instanceof Error ? error.message : String(error);
    if (this.problems.get(key) === message) {
      return;
    }
    this.problems.set(key, message);
    showWarning(
      `Scribbler could not rename ${vscode.workspace.asRelativePath(document.uri)} to match its title: ${message.replace(/\.$/, '')}. It tries again on the next save.`,
      error instanceof UserError ? error.actions : [],
    );
  }

  private async renameAfterSave(
    project: Project,
    document: vscode.TextDocument,
    delayed: boolean,
  ): Promise<void> {
    const key = document.uri.toString();
    const scribble = project.findByUri(document.uri);
    const manifest = project.manifest;
    if (!scribble || !manifest || document.isClosed) {
      return;
    }
    const previous = this.titles.has(key)
      ? this.titles.get(key)
      : scribble.explicitTitle;
    const title = titleOf(manifest, document.getText());
    const enabled = vscode.workspace
      .getConfiguration('scribbler')
      .get<boolean>('autoRenameFiles', true);
    // The outline shows the saved title and word count either way.
    const reload = () =>
      this.services.manager.reloadNow(project, { changed: new Set([key]) });
    if (title === previous) {
      await reload();
      return;
    }
    if (document.isDirty || delayed) {
      // Changed again after the save, or saved by auto-save after a delay:
      // the next save renames and updates links. The title is not
      // recorded, so that save still sees it as changed.
      this.waiting.add(key);
      await reload();
      return;
    }
    const oldTitle = previous ?? titleFromFileName(scribble.fileName);
    /** Links to the old title follow the new one, and the new file name. */
    const relink = (moves: FileMove[] = []) => {
      const now = project.scribbles.get(scribble.id);
      return this.services.links.update(project, {
        titles: [
          {
            from: { id: scribble.id, title: oldTitle },
            to: {
              id: scribble.id,
              title: title ?? titleFromFileName(now?.fileName ?? ''),
            },
          },
        ],
        moves,
      });
    };
    if (!enabled) {
      this.record(key, title);
      await reload();
      await relink();
      return;
    }
    let renamed: { applied: boolean; moves: FileMove[] };
    try {
      renamed = await this.renameFile(project, scribble.id, previous, title);
    } catch (error) {
      // Not recorded either: the next save tries again.
      this.waiting.add(key);
      await reload();
      throw error;
    }
    this.record(key, title);
    this.problems.delete(key);
    if (!renamed.applied) {
      await reload();
    }
    await relink(renamed.moves);
  }

  private renameFile(
    project: Project,
    nodeId: string,
    previous: string | undefined,
    title: string | undefined,
  ): Promise<{ applied: boolean; moves: FileMove[] }> {
    return applyEditWithMoves(this.services.manager, project, (state) => {
      const location = findNode(state.manifest.sections, nodeId);
      const section =
        location && findSection(state.manifest.sections, location.sectionId);
      if (!location || !section) {
        return undefined;
      }
      const fileName = autoRenameTarget({
        previousTitle: previous,
        title,
        fileName: location.node.file,
        taken: takenNames(state, section),
      });
      if (!fileName) {
        return undefined;
      }
      this.set(project.fileUri(section, fileName), title);
      return renamePlan(project, state, section, location.node, fileName);
    });
  }
}

function titleOf(manifest: Manifest, text: string): string | undefined {
  const { data, body } = splitFrontMatter(text);
  return explicitTitle({ titleMode: manifest.titleMode, body, data });
}

// ---------------------------------------------------------------------------
// Trash

async function moveToTrash(
  services: Services,
  arg: unknown,
  args: unknown,
): Promise<void> {
  const selected = scribbleSelection(services, arg, args);
  if (!selected) {
    const section = services.outline
      .targets(arg, args)
      .some((element) => element.kind === 'section');
    throw new UserError(
      section
        ? 'Sections cannot be moved to the Trash. Empty a section, then use Delete Section.'
        : 'Select the scribbles to move to the Trash in the outline.',
    );
  }
  const { project, manifest } = selected;
  const allTrashed = selected.ids.every((id) =>
    isTrash(
      manifest.sections,
      findNode(manifest.sections, id)?.sectionId ?? '',
    ),
  );
  if (allTrashed) {
    throw new UserError(
      'These scribbles are in the Trash already. Use Delete Permanently to delete them for good.',
    );
  }
  let count = 0;
  await project.run(async () => {
    const { moves } = await applyEditWithMoves(
      services.manager,
      project,
      (state) => {
        const { sections } = state.manifest;
        const live = roots(sections, selected.ids).filter(
          (id) => !isTrash(sections, findNode(sections, id)?.sectionId ?? ''),
        );
        if (live.length === 0) {
          return undefined;
        }
        const result = trashNodes(sections, live, {
          extraTaken: (id) => state.files(id),
        });
        if (!result.ok) {
          throw new UserError(result.error);
        }
        count = live.length;
        const trash = trashSection(result.sections);
        return {
          manifest: { ...state.manifest, sections: result.sections },
          folders: trash ? [project.sectionUri(trash)] : [],
          moves: movesFor(project, result.sections, result.changes),
        };
      },
    );
    await services.links.update(project, { moves });
  });
  if (count > 0) {
    showStatus(`Moved ${plural(count)} to Trash`);
  }
}

async function restoreFromTrash(
  services: Services,
  arg: unknown,
  args: unknown,
): Promise<void> {
  const selected = scribbleSelection(services, arg, args);
  if (!selected) {
    throw new UserError('Select the scribbles to restore in the Trash.');
  }
  const { project } = selected;
  let count = 0;
  await project.run(async () => {
    const { moves } = await applyEditWithMoves(
      services.manager,
      project,
      (state) => {
        const { sections } = state.manifest;
        const trashed = roots(sections, selected.ids).filter((id) =>
          isTrash(sections, findNode(sections, id)?.sectionId ?? ''),
        );
        if (trashed.length === 0) {
          return undefined;
        }
        const result = restoreNodes(sections, trashed, {
          extraTaken: (id) => state.files(id),
        });
        if (!result.ok) {
          throw new UserError(result.error);
        }
        count = trashed.length;
        return {
          manifest: { ...state.manifest, sections: result.sections },
          folders: result.sections
            .filter((section) => section.kind !== 'trash')
            .map((section) => project.sectionUri(section)),
          moves: movesFor(project, result.sections, result.changes),
        };
      },
    );
    await services.links.update(project, { moves });
  });
  if (count > 0) {
    showStatus(`Restored ${plural(count)} from Trash`);
  }
}

async function deletePermanently(
  services: Services,
  arg: unknown,
  args: unknown,
): Promise<void> {
  const selected = scribbleSelection(services, arg, args);
  if (!selected) {
    throw new UserError('Select the scribbles in the Trash to delete.');
  }
  const { manifest } = selected;
  const ids = roots(manifest.sections, selected.ids).filter((id) =>
    isTrash(
      manifest.sections,
      findNode(manifest.sections, id)?.sectionId ?? '',
    ),
  );
  if (ids.length === 0) {
    throw new UserError(
      'Only scribbles in the Trash can be deleted permanently. Move them to the Trash first.',
    );
  }
  await deleteNodes(services, selected.project, ids);
}

async function emptyTrash(services: Services, arg: unknown): Promise<void> {
  const [element] = services.outline.targets(arg);
  const project = await requireProject(services, element);
  const trash = trashSection(project.manifest.sections);
  if (!trash || trash.children.length === 0) {
    showStatus('The Trash is empty');
    return;
  }
  await deleteNodes(
    services,
    project,
    trash.children.map((node) => node.id),
  );
}

/**
 * What a permanent delete deletes, for the history entry before it: up to
 * three titles (`'Storm'`, `'Storm' and 'Calm'`), else a count.
 */
function deletedWhat(titles: readonly string[]): string {
  if (titles.length === 0 || titles.length > 3) {
    return plural(titles.length);
  }
  const quoted = titles.map((title) => `'${title}'`);
  const last = quoted.pop() as string;
  return quoted.length > 0 ? `${quoted.join(', ')} and ${last}` : last;
}

/** The scribbles (with their children) that deleting `ids` removes. */
function deletedFiles(
  sections: readonly Section[],
  ids: readonly string[],
): { id: string; file: string }[] {
  const files: { id: string; file: string }[] = [];
  const collect = (nodes: readonly ScribbleNode[]) => {
    for (const node of nodes) {
      files.push({ id: node.id, file: node.file });
      collect(node.children ?? []);
    }
  };
  collect(removeNodes(sections, ids).removed);
  return files;
}

/** Refuses when an editor has unsaved changes to one of `files`. */
function refuseUnsaved(
  project: Project,
  files: readonly { id: string }[],
): void {
  const dirty = files
    .map(({ id }) => project.scribbles.get(id))
    .filter((scribble) =>
      vscode.workspace.textDocuments.some(
        (document) =>
          document.isDirty &&
          document.uri.toString() === scribble?.uri.toString(),
      ),
    );
  if (dirty.length > 0) {
    throw new UserError(
      `${dirty.map((scribble) => `'${scribble?.title ?? ''}'`).join(', ')} ${dirty.length === 1 ? 'has' : 'have'} unsaved changes. Save or revert ${dirty.length === 1 ? 'it' : 'them'}, then delete again; Scribbler changed nothing.`,
      [
        saveAction(
          dirty.flatMap((scribble) => (scribble ? [scribble.uri] : [])),
        ),
      ],
    );
  }
}

/**
 * Why the copy before a permanent delete failed, in git's words, with a
 * way to delete without one (behind a second confirmation).
 */
function copyFailed(
  services: Services,
  project: Project,
  ids: readonly string[],
  error: unknown,
): UserError {
  const shown = gitUserError(error, services.log, {
    projectKey: project.key,
    failed: 'Git could not make the commit.',
  });
  const reason =
    shown instanceof UserError
      ? // The refusal's own ending ("Scribbler saved nothing.") is said here.
        shown.message.replace(
          /[;.]\s*Scribbler (saved|changed) nothing\.$/,
          '.',
        )
      : 'See the output for details.';
  return new UserError(
    `Scribbler could not keep a copy in the history, so it deleted nothing. ${reason}`,
    [
      {
        title: 'Delete Without a Copy',
        run: () => deleteNodes(services, project, ids, { withoutCopy: true }),
      },
      ...(shown instanceof UserError ? shown.actions : []),
    ],
    shown instanceof UserError ? shown.level : 'warning',
  );
}

/**
 * Deletes trashed scribbles and their files, after a modal confirmation.
 * With save points on (and allowed to write, as for autosave), the history
 * first gets the project as it is in a `Before deleting <what>` entry, so
 * the text written since the last autosave is not lost with the files.
 * Nothing is written before the writer confirms; afterwards the targets
 * are checked again, and the copy and the delete happen in one step.
 */
async function deleteNodes(
  services: Services,
  project: Project,
  ids: readonly string[],
  { withoutCopy = false }: { withoutCopy?: boolean } = {},
): Promise<void> {
  const manifest = project.manifest as Manifest;
  const files = deletedFiles(manifest.sections, ids);
  refuseUnsaved(project, files);

  const git = withoutCopy ? undefined : services.git.get(project);
  await git?.refresh();
  const noCopy = git
    ? git.keepCopyPause()
    : keepCopyPause({ state: 'noRepo', hasSavePoint: false });
  const what = deletedWhat(
    files.map(({ id }) => project.scribbles.get(id)?.title ?? id),
  );
  const one = files.length === 1;
  const confirmed = await services.prompter.confirm(
    withoutCopy
      ? {
          message: `Delete ${plural(files.length)} without a copy?`,
          detail: `Scribbler could not keep a copy in the history, so the text of ${what} cannot be recovered from it after this. You cannot undo this.`,
          action: 'Delete Without a Copy',
        }
      : {
          message: `Delete ${plural(files.length)} permanently?`,
          detail: `This deletes ${one ? 'its file' : 'their files'} from disk. ${
            noCopy === undefined
              ? `Scribbler first keeps a copy from before deleting ${what} in the history: to get ${one ? 'its' : 'their'} text back, compare that copy with now or restore it in the Save Points view.`
              : `${noCopy}, so Scribbler keeps no copy. You cannot undo this.`
          }`,
          action: 'Delete Permanently',
        },
  );
  if (!confirmed) {
    return;
  }

  const same = (a: readonly { id: string; file: string }[]) =>
    JSON.stringify(a) === JSON.stringify(files);
  try {
    await project.run(() =>
      applyEdit(services.manager, project, async (state) => {
        const { sections } = state.manifest;
        const stillTrashed = ids.every((id) =>
          isTrash(sections, findNode(sections, id)?.sectionId ?? ''),
        );
        if (!stillTrashed || !same(deletedFiles(sections, ids))) {
          throw new UserError(
            'The Trash changed while Scribbler was asking, so it deleted nothing. Look at the Trash, then delete again.',
          );
        }
        refuseUnsaved(project, files);
        if (git && noCopy === undefined) {
          try {
            // Not git.write: that queues on project.run, which runs this.
            await git.core.keepInHistory(what);
          } catch (error) {
            services.log.warn(
              `Could not keep the project in the history before deleting: ${error instanceof Error ? error.message : String(error)}`,
            );
            throw copyFailed(services, project, ids, error);
          }
        }
        const result = removeNodes(sections, ids);
        const trash = trashSection(sections);
        const deletes: vscode.Uri[] = [];
        const visit = (nodes: readonly ScribbleNode[]) => {
          for (const node of nodes) {
            if (trash && state.files(trash.id).has(node.file)) {
              deletes.push(project.fileUri(trash, node.file));
            }
            visit(node.children ?? []);
          }
        };
        visit(result.removed);
        return {
          manifest: { ...state.manifest, sections: result.sections },
          deletes,
        };
      }),
    );
  } finally {
    if (git && noCopy === undefined) {
      await git.refresh();
    }
  }
  showStatus(`Deleted ${plural(files.length)}`);
}
