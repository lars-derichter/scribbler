import * as vscode from 'vscode';
import type { Choice } from '../../core/choices';
import {
  describeImport,
  type ImportEntry,
  type ImportOptions,
  type ImportPlan,
  type ImportScan,
  type ImportTarget,
  importNodes,
  importQuestion,
  newImportScan,
  planDocument,
  planImport,
  plannedScribbles,
  samePlan,
  scanImport,
} from '../../core/import';
import type { Manifest, Section, TitleMode } from '../../core/manifest';
import { defaultSection } from '../../core/project';
import {
  collectIds,
  findNode,
  findSection,
  insertNodes,
  sectionFiles,
} from '../../core/tree';
import { displaySafe } from '../../core/util';
import { listFiles } from '../fsUtil';
import {
  ReadCancelled,
  type ReadSources,
  readSources,
  refuseUnsavedSources,
  relate,
} from '../import/reader';
import { showInfo, UserError } from '../notify';
import { MANIFEST_FILE, type Project } from '../project/project';
import { openManifest } from '../project/projectManager';
import {
  applyEdit,
  type FileMove,
  type FileRewrite,
  takenNames,
} from '../project/transaction';
import { hashFile, hashText } from '../project/undo';
import { pickProject, registerCommand, type Services } from '../services';
import {
  askProjectTitle,
  folderForNewProject,
  freeFolders,
  newProjectManifest,
  writeProject,
} from './projectCommands';
import { plural, selectQuietly, UNDO_COMMAND } from './structure';

/** The scheme of the read-only Show Plan document. */
export const IMPORT_PLAN_SCHEME = 'scribbler-import';

const SECTION_FOLDER =
  'already in the project (a section folder); files there that the outline does not list show under Unlisted files';

type LoadedProject = Project & { manifest: Manifest };

/** Where an import goes: the end of a section, or a scribble's children. */
export interface ImportPlace {
  sectionId: string;
  /** The scribble whose last children the imported scribbles become. */
  parentId: string | null;
}

export function registerImportCommands(services: Services): PlanDocuments {
  const plans = new PlanDocuments();
  services.context.subscriptions.push(
    plans,
    vscode.workspace.registerTextDocumentContentProvider(
      IMPORT_PLAN_SCHEME,
      plans,
    ),
  );
  registerCommand(services, 'scribbler.importMarkdown', () =>
    importFromPalette(services, plans),
  );
  registerCommand(services, 'scribbler.importMarkdownHere', (arg) =>
    importHere(services, plans, arg),
  );
  registerCommand(services, 'scribbler.importMarkdownFolder', () =>
    importFolderAsProject(services, plans),
  );
  return plans;
}

/** The Show Plan document: one at a time, read-only. */
export class PlanDocuments
  implements vscode.TextDocumentContentProvider, vscode.Disposable
{
  static readonly uri = vscode.Uri.from({
    scheme: IMPORT_PLAN_SCHEME,
    path: '/Import Plan.md',
  });
  private text = '';
  private readonly changed = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.changed.event;

  provideTextDocumentContent(): string {
    return this.text;
  }

  async show(plan: ImportPlan): Promise<void> {
    this.text = planDocument(plan);
    this.changed.fire(PlanDocuments.uri);
    const document = await vscode.workspace.openTextDocument(PlanDocuments.uri);
    await vscode.window.showTextDocument(document, { preview: true });
  }

  dispose(): void {
    this.changed.dispose();
  }
}

/** From the palette or the title bar: pick a project and a section. */
async function importFromPalette(
  services: Services,
  plans: PlanDocuments,
): Promise<void> {
  const project = loaded(await pickProject(services));
  const sections = liveSections(project.manifest.sections);
  let section = sections[0];
  if (sections.length > 1) {
    const choices: Choice[] = sections.map((candidate) => ({
      id: candidate.id,
      label: candidate.title,
      description: `${candidate.folder}/`,
    }));
    const picked = await services.prompter.pick(choices, {
      title: 'Import Markdown',
      placeHolder: 'Pick the section to import into',
    });
    if (!picked) {
      return;
    }
    section = sections.find((candidate) => candidate.id === picked.id);
  }
  if (!section) {
    throw new UserError('This project has no section to import into.');
  }
  await importInto(services, plans, project, {
    sectionId: section.id,
    parentId: null,
  });
}

/** From the context menu of a section (append) or a scribble (children). */
async function importHere(
  services: Services,
  plans: PlanDocuments,
  arg: unknown,
): Promise<void> {
  const [element] = arg === undefined ? [] : services.outline.targets(arg);
  const project = element && services.outline.provider.project(element);
  if (!element || !project?.manifest) {
    await importFromPalette(services, plans);
    return;
  }
  let place: ImportPlace | undefined;
  if (element.kind === 'section') {
    place = { sectionId: element.sectionId, parentId: null };
  } else if (element.kind === 'scribble') {
    const location = project.locate(element.nodeId);
    place = location && {
      sectionId: location.sectionId,
      parentId: element.nodeId,
    };
  }
  if (!place) {
    await importFromPalette(services, plans);
    return;
  }
  await importInto(services, plans, loaded(project), place);
}

function loaded(project: Project | undefined): LoadedProject {
  if (!project) {
    throw new UserError('There is no Scribbler project in this workspace.', [
      {
        title: 'Import Markdown Folder…',
        run: () =>
          vscode.commands.executeCommand('scribbler.importMarkdownFolder'),
      },
      {
        title: 'Create Project…',
        run: () => vscode.commands.executeCommand('scribbler.createProject'),
      },
    ]);
  }
  if (!project.manifest || project.errors.length > 0) {
    throw new UserError(
      `Fix the errors in ${MANIFEST_FILE} first: an import adds to the outline in that file.`,
      [
        {
          title: 'Open scribbler.yaml',
          run: () => openManifest(project, project.errors[0]?.line),
        },
      ],
    );
  }
  return project as LoadedProject;
}

/** The sections an import can go to, the default one first. */
function liveSections(sections: readonly Section[]): Section[] {
  const first = defaultSection(sections);
  return [
    ...(first ? [first] : []),
    ...sections.filter(
      (section) => section !== first && section.kind !== 'trash',
    ),
  ];
}

/** How messages name the place: `Draft`, or `'Chapter One'`. */
function placeLabel(project: LoadedProject, place: ImportPlace): string {
  if (place.parentId !== null) {
    return `'${project.scribbles.get(place.parentId)?.title ?? place.parentId}'`;
  }
  return project.section(place.sectionId)?.title ?? place.sectionId;
}

/**
 * The whole import into an existing project: pick the files, read them,
 * copy or move, preview, write, report.
 */
async function importInto(
  services: Services,
  plans: PlanDocuments,
  project: LoadedProject,
  place: ImportPlace,
): Promise<void> {
  const section = project.section(place.sectionId);
  if (!section) {
    throw new UserError('That section is no longer in the outline.');
  }
  if (section.kind === 'trash') {
    throw new UserError(
      "Scribbler doesn't import into the Trash. Import into another section.",
    );
  }
  const label = placeLabel(project, place);
  const picked = await services.prompter.pickSources({
    title: `Import Markdown into ${displaySafe(label)}`,
    kind: 'filesAndFolders',
    defaultUri: project.folder.uri,
  });
  if (!picked || picked.length === 0) {
    return;
  }
  const sectionFolders = project.manifest.sections.map((candidate) =>
    project.sectionUri(candidate),
  );
  const folder = project.sectionUri(section);
  const { titleMode } = project.manifest;
  const prepared = await withImportProgress(async (progress) => {
    const { read, canMove } = await readPicked(
      picked,
      project.folder.uri,
      sectionFolders,
      progress,
    );
    const scan = await scanPicked(read.entries, titleMode, folder, progress);
    return { read, canMove, scan };
  });
  if (!prepared) {
    return;
  }
  const { read, canMove, scan } = prepared;
  const existingTitles = [...project.scribbles.values()].map(
    (scribble) => scribble.title,
  );
  const planFor = (mode: ImportOptions['mode']) =>
    planImport(read.entries, {
      titleMode,
      mode,
      scan,
      target: importTarget(label, folder, section),
      existingNames: new Set([
        ...sectionFiles(section),
        ...(project.folderFiles.get(section.id) ?? []),
      ]),
      takenIds: collectIds(project.manifest.sections),
      existingTitles,
    });
  assertImportable(services, planFor('copy'));
  const mode = canMove ? await askMode(services, section) : 'copy';
  if (!mode) {
    return;
  }
  const plan = planFor(mode);
  if (!(await confirmPlan(services, plans, plan))) {
    return;
  }
  const outcome = await commitImport(
    services,
    plans,
    project,
    place,
    read,
    picked,
    plan,
    scan,
  );
  if (outcome) {
    await reportImport(services, project, outcome);
  }
}

/** How a long read or scan reports progress and hears of a cancel. */
interface ImportProgress {
  isCancelled: () => boolean;
  report: (message: string) => void;
}

/**
 * Runs `task` (reading and scanning what was picked) with a progress
 * notification that can cancel it. Undefined when cancelled.
 */
async function withImportProgress<T>(
  task: (progress: ImportProgress) => Promise<T>,
): Promise<T | undefined> {
  try {
    return await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Reading the files to import',
        cancellable: true,
      },
      (progress, token) =>
        task({
          isCancelled: () => token.isCancellationRequested,
          report: (message) => progress.report({ message }),
        }),
    );
  } catch (error) {
    if (error instanceof ReadCancelled) {
      return undefined;
    }
    throw error;
  }
}

/**
 * Works out titles, new texts and links of the files to import once, so
 * that the plans for the preview and the write reuse them.
 */
async function scanPicked(
  entries: readonly ImportEntry[],
  titleMode: TitleMode,
  folder: vscode.Uri,
  progress: ImportProgress,
): Promise<ImportScan> {
  const scan = newImportScan(titleMode, folder.path);
  const done = await scanImport(entries, scan, {
    isCancelled: progress.isCancelled,
    progress: (files, total) =>
      progress.report(
        `Planning: ${files.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} files`,
      ),
  });
  if (!done) {
    throw new ReadCancelled();
  }
  return scan;
}

/**
 * The welcome view's Import Markdown Folder…: a new project in a workspace
 * folder, with the picked folder's files and subfolders imported into
 * Draft. Nothing is written until the writer confirms the preview.
 */
async function importFolderAsProject(
  services: Services,
  plans: PlanDocuments,
): Promise<void> {
  if ((vscode.workspace.workspaceFolders ?? []).length === 0) {
    // Says to open a folder first.
    await folderForNewProject(services);
    return;
  }
  const free = freeFolders(services);
  if (free.length === 0) {
    showInfo(
      'Every workspace folder already has a Scribbler project. Import into it instead.',
      [
        {
          title: 'Import Markdown…',
          run: () => vscode.commands.executeCommand('scribbler.importMarkdown'),
        },
      ],
    );
    return;
  }
  const [source] =
    (await services.prompter.pickSources({
      title: 'Import Markdown Folder',
      kind: 'folder',
      ...(free[0] ? { defaultUri: free[0].uri } : {}),
    })) ?? [];
  if (!source) {
    return;
  }
  // The project goes in the workspace folder that holds the notes, if it
  // has no project yet.
  const owner = vscode.workspace.getWorkspaceFolder(source);
  const folder =
    owner && free.includes(owner)
      ? await folderForNewProject(services, owner.uri)
      : await folderForNewProject(services);
  if (!folder) {
    return;
  }
  const title = await askProjectTitle(services, folder);
  if (title === undefined) {
    return;
  }
  const { manifest } = newProjectManifest(title);
  const draft = defaultSection(manifest.sections);
  if (!draft) {
    throw new Error('The new manifest has no section for scribbles');
  }
  const folderOf = (section: Section) =>
    vscode.Uri.joinPath(folder.uri, ...section.folder.split('/'));
  const draftUri = folderOf(draft);
  const prepared = await withImportProgress(async (progress) => {
    const { read, canMove } = await readPicked(
      [source],
      folder.uri,
      manifest.sections.map(folderOf),
      progress,
    );
    const [root] = read.entries;
    if (root?.skipped !== undefined) {
      throw new UserError(
        `Scribbler can't import ${displaySafe(root.name)}: it is ${root.skipped}.`,
      );
    }
    // The folder's contents, not the folder itself: it is the project now.
    const contents: ReadSources = {
      entries: root?.children ?? [],
      uris: read.uris,
    };
    const scan = await scanPicked(
      contents.entries,
      manifest.titleMode,
      draftUri,
      progress,
    );
    return { contents, canMove, scan };
  });
  if (!prepared) {
    return;
  }
  const { contents, canMove, scan } = prepared;
  const existingNames = new Set(await listFiles(draftUri));
  const planFor = (mode: ImportOptions['mode']) =>
    planImport(contents.entries, {
      titleMode: manifest.titleMode,
      mode,
      scan,
      target: importTarget(draft.title, draftUri, draft),
      existingNames,
      takenIds: collectIds(manifest.sections),
    });
  assertImportable(services, planFor('copy'));
  const mode = canMove ? await askMode(services, draft) : 'copy';
  if (!mode) {
    return;
  }
  const plan = planFor(mode);
  if (!(await confirmPlan(services, plans, plan))) {
    return;
  }
  await writeProject(services, folder, title, { firstScribble: false });
  const project = services.manager.get(folder.uri.toString());
  if (!project) {
    throw new Error('The new project did not load');
  }
  const outcome = await commitImport(
    services,
    plans,
    project,
    { sectionId: draft.id, parentId: null },
    contents,
    [source],
    plan,
    scan,
  );
  if (outcome) {
    await reportImport(services, project, outcome);
  }
}

export function importTarget(
  label: string,
  folder: vscode.Uri,
  section: Pick<Section, 'folder'>,
): ImportTarget {
  return {
    label,
    folderPath: folder.path,
    folderLabel: `${section.folder}/`,
  };
}

/**
 * Reads the picked files. Moving is possible only when every pick lies in
 * the project folder and outside its section folders.
 */
export async function readPicked(
  picked: readonly vscode.Uri[],
  root: vscode.Uri,
  sectionFolders: readonly vscode.Uri[],
  progress?: ImportProgress,
): Promise<{ read: ReadSources; canMove: boolean }> {
  const read = await readSources(
    picked,
    sectionFolders.map((uri) => ({ uri, reason: SECTION_FOLDER })),
    root,
    progress && {
      isCancelled: progress.isCancelled,
      progress: (files) =>
        progress.report(`${files.toLocaleString('en-US')} files read`),
    },
  );
  return { read, canMove: await canMoveFrom(picked, root, sectionFolders) };
}

/**
 * Whether the picks can move: every one lies in the project folder and
 * outside its section folders.
 */
async function canMoveFrom(
  picked: readonly vscode.Uri[],
  root: vscode.Uri,
  sectionFolders: readonly vscode.Uri[],
): Promise<boolean> {
  for (const uri of picked) {
    if ((await relate(uri, root)) === 'outside') {
      return false;
    }
    for (const folder of sectionFolders) {
      if ((await relate(uri, folder)) !== 'outside') {
        return false;
      }
    }
  }
  return true;
}

/** Every markdown file the read took text from. */
function sourceUris(read: ReadSources): vscode.Uri[] {
  const uris: vscode.Uri[] = [];
  const visit = (entries: readonly ImportEntry[]) => {
    for (const entry of entries) {
      if (entry.text !== undefined) {
        const uri = read.uris.get(entry.path);
        if (uri) {
          uris.push(uri);
        }
      }
      visit(entry.children ?? []);
    }
  };
  visit(read.entries);
  return uris;
}

/**
 * Writes the import the writer confirmed. When the plan changed in the
 * meantime (a name taken, a section folder that makes moving impossible),
 * shows the new plan and asks again instead of writing.
 */
export async function commitImport(
  services: Services,
  plans: PlanDocuments,
  project: Project,
  place: ImportPlace,
  read: ReadSources,
  picked: readonly vscode.Uri[],
  plan: ImportPlan,
  scan?: ImportScan,
): Promise<ImportOutcome | undefined> {
  let shown = plan;
  for (;;) {
    const result = await writeImport(
      services,
      project,
      place,
      read,
      picked,
      shown,
      scan,
    );
    if (!result || !('changed' in result)) {
      return result;
    }
    if (!(await confirmPlan(services, plans, result.changed, true))) {
      return undefined;
    }
    shown = result.changed;
  }
}

/** Move or copy, for files that are already in the project folder. */
export async function askMode(
  services: Services,
  section: Pick<Section, 'folder'>,
): Promise<ImportOptions['mode'] | undefined> {
  const picked = await services.prompter.pick(
    [
      {
        id: 'move',
        label: 'Move into the project (keeps git history)',
        detail: `The files move into ${section.folder}/ and are renamed after their titles.`,
      },
      {
        id: 'copy',
        label: 'Copy',
        detail: 'The originals stay where they are, unchanged.',
      },
    ],
    {
      title: 'Import Markdown',
      placeHolder: 'These files are in the project folder already',
    },
  );
  return picked?.id === 'move' ? 'move' : picked ? 'copy' : undefined;
}

/** Refuses a plan with nothing to import, before any more questions. */
export function assertImportable(services: Services, plan: ImportPlan): void {
  if (plan.scribbles.length === 0) {
    logPlan(services, plan, 'Nothing to import');
    throw new UserError(
      'There is nothing to import: what you picked holds no markdown files that Scribbler can read.',
      plan.skipped.length > 0 ? [showDetails(services)] : [],
    );
  }
}

/**
 * The preview: a modal with Import and Show Plan. Show Plan opens the plan
 * and asks again in a notification, so the writer can read the plan (and
 * scroll it) first; closing the notification cancels. True to import.
 */
export async function confirmPlan(
  services: Services,
  plans: PlanDocuments,
  plan: ImportPlan,
  changed = false,
): Promise<boolean> {
  const detail = `${changed ? 'The plan changed since you saw it: check it again. ' : ''}${
    plan.mode === 'move'
      ? `The files move into ${displaySafe(plan.target.folderLabel)} and are renamed after their titles; git keeps their history. You can undo the import afterwards.`
      : `Scribbler writes new files into ${displaySafe(plan.target.folderLabel)} and leaves the originals unchanged. You can undo the import afterwards.`
  }`;
  const answer = await services.prompter.choose({
    message: describeImport(plan),
    detail,
    actions: ['Import', 'Show Plan'],
  });
  if (answer !== 'Show Plan') {
    return answer === 'Import';
  }
  await plans.show(plan);
  const offered = await services.prompter.offer({
    message: importQuestion(plan),
    actions: ['Import'],
  });
  return offered === 'Import';
}

export interface ImportOutcome {
  plan: ImportPlan;
  label: string;
  snapshotId: number;
}

/**
 * Writes an import in one transaction: new files (copies, and folders
 * without an index file), or for moves the original renamed (and its
 * title added first), then the manifest. Planned again on the fresh
 * outline, so names taken in the meantime are avoided; when that plan
 * differs from `shown`, the plan the writer confirmed, nothing is written
 * and the new plan is returned as `changed`. Moving needs `picked` still
 * outside the section folders, or the plan becomes a copy. Records the
 * import for undo. A file that changed since it was read, or that has
 * unsaved changes now, stops the import.
 */
export async function writeImport(
  services: Services,
  project: Project,
  place: ImportPlace,
  read: ReadSources,
  picked: readonly vscode.Uri[],
  shown: ImportPlan,
  scan?: ImportScan,
): Promise<ImportOutcome | { changed: ImportPlan } | undefined> {
  let outcome: ImportOutcome | { changed: ImportPlan } | undefined;
  await project.run(() =>
    applyEdit(services.manager, project, async (state) => {
      const { sections } = state.manifest;
      const section = findSection(sections, place.sectionId);
      if (!section || section.kind === 'trash') {
        throw new UserError(
          'The section to import into is no longer in the outline. Scribbler changed nothing.',
        );
      }
      let name = section.title;
      if (place.parentId !== null) {
        const location = findNode(sections, place.parentId);
        if (location?.sectionId !== section.id) {
          throw new UserError(
            'The scribble to import into is no longer in that place. Scribbler changed nothing.',
          );
        }
        name = `'${project.scribbles.get(place.parentId)?.title ?? location.node.file}'`;
      }
      const label = displaySafe(name);
      const folder = project.sectionUri(section);
      // The preview can stay open while the writer edits: no source may
      // have unsaved changes now, and moving needs every pick still
      // outside the section folders.
      await refuseUnsavedSources(sourceUris(read));
      let mode = shown.mode;
      if (
        mode === 'move' &&
        !(await canMoveFrom(
          picked,
          project.folder.uri,
          sections.map((candidate) => project.sectionUri(candidate)),
        ))
      ) {
        mode = 'copy';
      }
      // Names and ids again, on the fresh outline; the scan of the files
      // is reused unless the title mode or the section folder changed.
      const plan = planImport(read.entries, {
        titleMode: state.manifest.titleMode,
        mode,
        scan,
        target: importTarget(name, folder, section),
        existingNames: takenNames(state, section),
        takenIds: collectIds(sections),
        existingTitles: [...project.scribbles.values()].map(
          (scribble) => scribble.title,
        ),
      });
      if (!samePlan(shown, plan)) {
        outcome = { changed: plan };
        return undefined;
      }
      const inserted = insertNodes(sections, importNodes(plan), {
        sectionId: section.id,
        parentId: place.parentId,
        index: Infinity,
      });
      if (!inserted.ok) {
        throw new Error(inserted.error);
      }
      const creates: { uri: vscode.Uri; content: string }[] = [];
      const rewrites: FileRewrite[] = [];
      const moves: FileMove[] = [];
      // For undo: where moved files are afterwards, and their text there.
      const movedRewrites: FileRewrite[] = [];
      const movedFiles: (FileMove & { hash: string })[] = [];
      for (const scribble of plannedScribbles(plan)) {
        const to = vscode.Uri.joinPath(folder, scribble.file);
        const source = scribble.source;
        if (!source) {
          creates.push({ uri: to, content: scribble.text });
          continue;
        }
        const from = read.uris.get(source.path);
        if (!from) {
          throw new Error(`No file for ${source.path}`);
        }
        // The preview showed what was read: a copy or move of a file
        // changed since would import other text than it promised.
        if ((await hashFile(from)) !== hashText(source.text)) {
          throw new UserError(
            `${displaySafe(vscode.workspace.asRelativePath(from, false))} changed since Scribbler read it. Import again; Scribbler changed nothing.`,
          );
        }
        if (mode === 'copy') {
          creates.push({ uri: to, content: scribble.text });
          continue;
        }
        if (scribble.text !== source.text) {
          rewrites.push({
            uri: from,
            before: source.text,
            after: scribble.text,
          });
          movedRewrites.push({
            uri: to,
            before: source.text,
            after: scribble.text,
          });
        }
        moves.push({ from, to });
        movedFiles.push({ from, to, hash: hashText(scribble.text) });
      }
      return {
        manifest: { ...state.manifest, sections: inserted.sections },
        folders: [folder],
        creates,
        rewrites,
        moves,
        onApplied: (manifest) => {
          outcome = {
            plan,
            label,
            snapshotId: services.undo.record(project, {
              kind: 'import',
              title: label,
              nodeId: place.parentId ?? undefined,
              manifest,
              rewrites: movedRewrites,
              creates,
              moves: movedFiles,
            }),
          };
        },
      };
    }),
  );
  return outcome;
}

/**
 * After an import: the plan in the output channel, a notification with
 * Undo (and Show Details when something was skipped or needs a look),
 * and the first new scribble selected in the outline.
 */
export async function reportImport(
  services: Services,
  project: Project,
  { plan, label, snapshotId }: ImportOutcome,
): Promise<void> {
  logPlan(
    services,
    plan,
    `Imported into ${label} (${displaySafe(project.title)})`,
  );
  const actions: { title: string; run: () => unknown }[] = [
    {
      title: 'Undo',
      run: () =>
        vscode.commands.executeCommand(UNDO_COMMAND, project.key, snapshotId),
    },
  ];
  if (plan.warnings.length > 0 || plan.skipped.length > 0) {
    actions.push(showDetails(services));
  }
  showInfo(
    `Imported ${plural(plannedScribbles(plan).length)} into ${label}.`,
    actions,
  );
  const first = plan.scribbles[0];
  if (first) {
    await selectQuietly(services, project, first.id);
  }
}

function showDetails(services: Services): { title: string; run: () => void } {
  return { title: 'Show Details', run: () => services.log.show(true) };
}

function logPlan(services: Services, plan: ImportPlan, heading: string): void {
  services.log.info(`${heading}\n${planDocument(plan)}`);
}
