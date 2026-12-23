import * as vscode from 'vscode';
import type { Choice } from '../../core/choices';
import type { ReviewedDocument } from '../../core/docxReview';
import { wordLockNames } from '../../core/exportFiles';
import {
  type ExportRecord,
  withoutReadBack,
  withReadBack,
} from '../../core/exportRecord';
import { quotedNames } from '../../core/linkReport';
import type { Manifest } from '../../core/manifest';
import {
  type AlignedReview,
  alignSteps,
  matchScore,
  quickScore,
} from '../../core/reviewAlign';
import {
  type PlacedReview,
  placeReview,
  unplaceAll,
} from '../../core/reviewPlace';
import {
  alreadyText,
  doneMessage,
  goneText,
  resolvedText,
  codeMarksText,
  type ReviewSummary,
  reviewReport,
  reviewTotals,
  type ScribbleOutcome,
} from '../../core/reviewReport';
import { findNode } from '../../core/tree';
import { displaySafe } from '../../core/util';
import {
  hashFile,
  readRecords,
  recordsOf,
  rewriteRecord,
  type StoredRecord,
} from '../export/exportRecords';
import { readDocx } from '../export/docxRead';
import { exportElementUri } from '../export/exportsView';
import { exists, fileKey, readTextToRewrite } from '../fsUtil';
import { saveAction, showInfo, UserError } from '../notify';
import type { Project, ScribbleFile } from '../project/project';
import { applyEdit, type FileRewrite } from '../project/transaction';
import { pickProject, registerCommand, type Services } from '../services';
import { isDirty, refuseHeld, reviewHooks } from './reviewCommands';
import { UNDO_COMMAND } from './structure';

const SCHEME = 'scribbler-word-review';
const REPORT_URI = vscode.Uri.from({
  scheme: SCHEME,
  path: '/Review Report.md',
});

/** The share of matching words below which reading back asks first. */
const LOW_MATCH = 0.5;

/** For tests: the report last shown. */
export const wordReviewShown: { report?: string } = {};

/** The report: read-only markdown, one at a time. */
class ReviewDocuments
  implements vscode.TextDocumentContentProvider, vscode.Disposable
{
  private readonly texts = new Map<string, string>();
  private readonly changed = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.changed.event;

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.texts.get(uri.path) ?? '';
  }

  async show(uri: vscode.Uri, text: string): Promise<void> {
    this.texts.set(uri.path, text);
    this.changed.fire(uri);
    await vscode.workspace.openTextDocument(uri);
    try {
      await vscode.commands.executeCommand('markdown.showPreview', uri);
    } catch {
      // Without the markdown preview, the text itself.
      await vscode.window.showTextDocument(uri, { preview: true });
    }
  }

  dispose(): void {
    this.changed.dispose();
  }
}

export function registerWordReviewCommands(services: Services): void {
  const documents = new ReviewDocuments();
  services.context.subscriptions.push(
    documents,
    vscode.workspace.registerTextDocumentContentProvider(SCHEME, documents),
  );
  registerCommand(services, 'scribbler.importReviewedWord', (arg) =>
    importReviewedWord(
      services,
      documents,
      // An item of the Exports view, or a file in the Explorer.
      exportElementUri(arg) ?? (arg instanceof vscode.Uri ? arg : undefined),
    ),
  );
}

/** What the plan holds for one scribble that gets something. */
interface PlannedScribble {
  scribble: ScribbleFile;
  /** Its text as planned, without a byte order mark. */
  text: string;
  placed: PlacedReview;
}

/**
 * Import Reviewed Word File…: reads a Word document an editor reviewed
 * back into the scribbles it was exported from, as CriticMarkup. Reads
 * `file` when it is given, else the one the writer picks. It doesn't ask
 * before it writes: a mark changes nothing until it is accepted, and the
 * message offers Undo.
 */
async function importReviewedWord(
  services: Services,
  documents: ReviewDocuments,
  file?: vscode.Uri,
): Promise<void> {
  const project =
    (file && services.manager.projectFor(file)) ??
    (await pickProject(services));
  const manifest = project?.manifest;
  if (!project || !manifest) {
    throw new UserError(
      'Open a Scribbler project to read a reviewed Word file back into it.',
    );
  }
  if (!vscode.workspace.isTrusted) {
    throw new UserError(
      'Reading a Word file back runs pandoc, which Scribbler does not run in a workspace you have not trusted. Trust the workspace, then try again.',
    );
  }
  const { records, newer } = await readRecords(project);
  const [newest] = records;
  if (!newest && newer > 0) {
    throw new UserError(
      `The ${newer === 1 ? 'record' : 'records'} of Word exports in this project ${newer === 1 ? 'was' : 'were'} written by a newer version of Scribbler, which this one can't read. Update Scribbler, then try again.`,
    );
  }
  if (!newest) {
    throw new UserError(
      'Scribbler can only read a Word file back after it exported it, and this project has no record of a Word export. Export with a preset whose pandoc step writes a .docx file, have that file reviewed, then read it back.',
    );
  }
  const docxFolder = newest.record.docx.split('/').slice(0, -1);
  const picked =
    file ??
    (await services.prompter.pickFile({
      title: 'Import Reviewed Word File',
      openLabel: 'Read Back',
      canSelectFiles: true,
      canSelectFolders: false,
      canSelectMany: false,
      filters: { 'Word documents': ['docx'] },
      defaultUri: vscode.Uri.joinPath(project.folder.uri, ...docxFolder),
    }));
  if (!picked) {
    return;
  }
  const name = picked.path.split('/').pop() ?? picked.path;
  const doc = await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: `Reading ${displaySafe(name)}`,
      cancellable: true,
    },
    async (progress, token) => {
      const read = await readDocument(services, project, picked, name, token);
      if (!read) {
        return undefined;
      }
      progress.report({ message: 'comparing it with the exports' });
      return (await rankRecords(read, records, token)) ? read : undefined;
    },
  );
  if (!doc) {
    return;
  }
  const open = (await isOpenInWord(picked))
    ? ` ${displaySafe(name)} seems to be open in Word: only saved changes and posted comments were read.`
    : '';
  // Only a file the command was run on is taken to be its own export: one
  // picked in the dialog may be anything.
  const own = file && recordsOf(project, records, file)[0];
  const stored = await pickRecord(services, records, doc, name, own);
  if (!stored) {
    return;
  }
  const { record } = stored;
  if (record.readBack?.includes(doc.hash)) {
    const answer = await services.prompter.choose({
      message: `${displaySafe(name)} was read back against this export before.`,
      detail: `Read again, it adds only what is not in the scribbles yet: insertions and comments already there are left out.${open}`,
      actions: ['Read Back Again'],
    });
    if (answer !== 'Read Back Again') {
      return;
    }
  }
  const scribbles = record.scribbles
    .map((recorded) => project.scribbles.get(recorded.id))
    .filter((scribble): scribble is ScribbleFile => scribble?.exists === true);
  refuseUnsaved(project, scribbles);
  const planning = await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: `Placing the review of ${displaySafe(name)}`,
      cancellable: true,
    },
    (progress, token) =>
      planReview(project, manifest, doc, record, progress, token),
  );
  if (!planning) {
    return;
  }
  const { aligned, planned, outcomes } = planning;
  const summary: ReviewSummary = {
    docx: name,
    exported: shownTime(record.time),
    preset: record.preset,
    score: scoreOf(doc, record),
    scribbles: outcomes,
    outside: aligned.unplaced,
    ...(aligned.fallback ? { fallback: aligned.fallback } : {}),
    ...(doc.codeMarks > 0 ? { codeMarks: doc.codeMarks } : {}),
  };
  const totals = reviewTotals(summary);
  services.log.info(
    `Read ${name} against the record ${stored.name}: ${totals.changes} changes and ${totals.comments} comments to add, ${totals.unplaced} not placed`,
  );
  const openReport = {
    title: 'Open Report',
    run: async () => {
      const report = reviewReport(summary);
      wordReviewShown.report = report;
      await documents.show(REPORT_URI, report);
    },
  };
  wordReviewShown.report = undefined;
  // What went in is in the Review view; what didn't, or may be wrong, is
  // only in the report.
  const needsReport = totals.unplaced > 0 || summary.fallback !== undefined;
  const gone = `${totals.gone > 0 ? ` ${goneText(totals.gone)}` : ''}${doc.resolved > 0 ? ` ${resolvedText(doc.resolved)}` : ''}${doc.codeMarks > 0 ? ` ${codeMarksText(doc.codeMarks)}` : ''}`;
  if (planned.length === 0) {
    showInfo(
      `There is nothing to add from ${displaySafe(name)}: Scribbler found no change or comment it can place.${totals.already > 0 ? ` ${alreadyText(totals.already)}` : ''}${gone}${open}`,
      totals.unplaced + totals.gone > 0 ? [openReport] : [],
    );
    if (totals.unplaced > 0) {
      await openReport.run();
    }
    return;
  }
  await reviewHooks.beforeApply?.();
  /** Notes in the record that this file was read back, or no longer. */
  const note = async (read: boolean): Promise<void> => {
    try {
      await rewriteRecord(project, stored, (now) =>
        read ? withReadBack(now, doc.hash) : withoutReadBack(now, doc.hash),
      );
    } catch (error) {
      services.log.warn(
        `Scribbler could not note in ${stored.name} that ${name} was ${read ? '' : 'no longer '}read back: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };
  const snapshotId = await apply(services, project, planned, name, () =>
    note(false),
  );
  await note(true);
  const notPlaced =
    totals.unplaced > 0
      ? ` ${totals.unplaced} could not be placed: the report lists ${totals.unplaced === 1 ? 'it' : 'them'}.`
      : '';
  showInfo(`${doneMessage(totals)}${notPlaced}${gone}${open}`, [
    {
      title: 'Undo',
      run: () =>
        vscode.commands.executeCommand(UNDO_COMMAND, project.key, snapshotId),
    },
    openReport,
  ]);
  const [first] = planned;
  if (first) {
    await services.review.show(project, first.scribble.id);
  }
  if (needsReport) {
    await openReport.run();
  }
}

/** Whether Word's lock file says that it has the document open. */
async function isOpenInWord(document: vscode.Uri): Promise<boolean> {
  const name = document.path.split('/').pop() ?? '';
  for (const lock of wordLockNames(name)) {
    if (await exists(vscode.Uri.joinPath(document, '..', lock))) {
      return true;
    }
  }
  return false;
}

/** Lets the extension host take a breath: a click on Cancel, say. */
function breathe(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/**
 * Lines the document up with `record` and places what it holds in each
 * scribble as it is now. Undefined when cancelled.
 */
async function planReview(
  project: Project,
  manifest: Manifest,
  doc: ReadDocument,
  record: ExportRecord,
  progress: vscode.Progress<{ message?: string }>,
  token: vscode.CancellationToken,
): Promise<
  | {
      aligned: AlignedReview;
      planned: PlannedScribble[];
      outcomes: ScribbleOutcome[];
    }
  | undefined
> {
  /** Lets Cancel and other work in between; false when cancelled. */
  const step = async (message: string): Promise<boolean> => {
    progress.report({ message });
    await breathe();
    return !(
      token.isCancellationRequested || reviewHooks.planStep?.(message) === true
    );
  };
  if (!(await step('Reading the export'))) {
    return undefined;
  }
  const steps = alignSteps(doc.document, record);
  let aligned: AlignedReview;
  for (;;) {
    const next = steps.next();
    if (next.done) {
      aligned = next.value;
      break;
    }
    if (!(await step(next.value))) {
      return undefined;
    }
  }
  const planned: PlannedScribble[] = [];
  const outcomes: ScribbleOutcome[] = [];
  for (const [i, review] of aligned.scribbles.entries()) {
    if (
      !(await step(`Placing scribble ${i + 1} of ${aligned.scribbles.length}`))
    ) {
      return undefined;
    }
    const { id } = review.scribble;
    const scribble = project.scribbles.get(id);
    const location = findNode(manifest.sections, id);
    const section = manifest.sections.find(
      (candidate) => candidate.id === location?.sectionId,
    );
    const outcome: ScribbleOutcome = {
      title: scribble?.title ?? review.scribble.title,
      path:
        section && location
          ? `${section.folder}/${location.node.file}`
          : review.scribble.path,
      unplaced: [],
      gone: review.gone,
    };
    outcomes.push(outcome);
    if (!scribble || !location || !scribble.exists) {
      outcome.unplaced = unplaceAll(review, 'missing');
      continue;
    }
    if (section?.kind === 'trash') {
      outcome.unplaced = unplaceAll(review, 'trash');
      continue;
    }
    if (review.edits.length === 0 && review.comments.length === 0) {
      outcome.unplaced = review.unplaced;
      continue;
    }
    let text: string;
    try {
      ({ text } = await readTextToRewrite(scribble.uri));
    } catch {
      outcome.unplaced = unplaceAll(review, 'unreadable');
      continue;
    }
    const placed = placeReview(review, text, record.critic);
    outcome.placed = placed;
    outcome.unplaced = placed.unplaced;
    if (placed.text !== text) {
      planned.push({ scribble, text, placed });
    }
  }
  return { aligned, planned, outcomes };
}

/** The document read, and how well it matches the records. */
interface ReadDocument {
  /** Without the comments resolved in Word. */
  document: ReviewedDocument;
  /** The comments resolved in Word, left out. */
  resolved: number;
  /** The tracked changes and comments in code blocks, which pandoc drops. */
  codeMarks: number;
  /** The SHA-256 of the file, hex. */
  hash: string;
  /** `quickScore` of every record, by record. */
  quick: Map<ExportRecord, number>;
  /** `matchScore` of the records it was worked out for. */
  full: Map<ExportRecord, number>;
}

/** How many of the records ranked best get the full score. */
const FULL_SCORED = 2;

/** The full score of `record` if worked out, its quick one otherwise. */
function scoreOf(doc: ReadDocument, record: ExportRecord): number {
  return doc.full.get(record) ?? doc.quick.get(record) ?? 0;
}

/**
 * Scores every record quickly, then the best ones in full. False when
 * cancelled.
 */
async function rankRecords(
  doc: ReadDocument,
  records: readonly StoredRecord[],
  token: vscode.CancellationToken,
): Promise<boolean> {
  for (const { record } of records) {
    await breathe();
    if (token.isCancellationRequested) {
      return false;
    }
    doc.quick.set(record, quickScore(doc.document, record));
  }
  const ranked = [...records].sort(
    (a, b) => scoreOf(doc, b.record) - scoreOf(doc, a.record),
  );
  for (const { record } of ranked.slice(0, FULL_SCORED)) {
    if (!(await scoreInFull(doc, record, token))) {
      return false;
    }
  }
  return true;
}

/** Works out the full score of `record`. False when cancelled. */
async function scoreInFull(
  doc: ReadDocument,
  record: ExportRecord,
  token: vscode.CancellationToken,
): Promise<boolean> {
  await breathe();
  if (token.isCancellationRequested) {
    return false;
  }
  if (!doc.full.has(record)) {
    doc.full.set(record, matchScore(doc.document, record));
  }
  return true;
}

/**
 * Runs pandoc on the Word file, as JSON with every tracked change and
 * comment, and reads that. Undefined when cancelled.
 */
async function readDocument(
  services: Services,
  project: Project,
  file: vscode.Uri,
  name: string,
  token: vscode.CancellationToken,
): Promise<ReadDocument | undefined> {
  const read = await readDocx(services, project, file, name, token);
  if (read.kind === 'cancelled') {
    return undefined;
  }
  if (read.kind === 'problem') {
    throw new UserError(read.message, read.actions);
  }
  const { document, resolved, codeMarks } = read;
  const hash = await hashFile(file);
  return {
    document,
    resolved,
    codeMarks,
    hash,
    quick: new Map(),
    full: new Map(),
  };
}

/**
 * The record to read the document against: a quick pick of every record,
 * newest first, the best match marked and picked. Asks again when less
 * than half the document's words match it. Doesn't ask when `own`, the
 * newest record of the very file being read, is the best match and a good
 * one.
 */
async function pickRecord(
  services: Services,
  records: readonly StoredRecord[],
  doc: ReadDocument,
  name: string,
  own?: StoredRecord,
): Promise<StoredRecord | undefined> {
  let best = records[0] as StoredRecord;
  for (const stored of records) {
    if (scoreOf(doc, stored.record) > scoreOf(doc, best.record)) {
      best = stored;
    }
  }
  const stored =
    best === own && scoreOf(doc, best.record) >= LOW_MATCH
      ? best
      : await askRecord(services, records, doc, name, best);
  if (!stored) {
    return undefined;
  }
  const scored = await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: `Comparing ${displaySafe(name)} with that export`,
      cancellable: true,
    },
    (_progress, token) => scoreInFull(doc, stored.record, token),
  );
  if (!scored) {
    return undefined;
  }
  const score = scoreOf(doc, stored.record);
  if (score < LOW_MATCH) {
    const answer = await services.prompter.choose({
      message: `Only ${Math.round(score * 100)}% of the words in ${displaySafe(name)} match that export.`,
      detail:
        'It may be another document, or come from another export. Read against this export, little of it would find its place.',
      actions: ['Read Back Anyway'],
    });
    if (answer !== 'Read Back Anyway') {
      return undefined;
    }
  }
  return stored;
}

/** Asks which export the document was made from; `best` is marked. */
async function askRecord(
  services: Services,
  records: readonly StoredRecord[],
  doc: ReadDocument,
  name: string,
  best: StoredRecord,
): Promise<StoredRecord | undefined> {
  const choices: Choice[] = records.map((stored) => {
    const { record } = stored;
    const percent = `${doc.full.has(record) ? '' : 'about '}${Math.round(scoreOf(doc, record) * 100)}%`;
    const docx = record.docx.split('/').pop() ?? record.docx;
    const choice: Choice = {
      id: stored.name,
      label: shownTime(record.time),
      description: `${record.preset === null ? 'no preset' : `'${record.preset}'`}, ${docx}`,
      detail: `${percent} of the words match${stored === best ? ' (best match)' : ''}`,
    };
    if (stored === best) {
      choice.current = true;
      choice.icon = 'star-full';
    }
    return choice;
  });
  const picked = await services.prompter.pick(choices, {
    title: 'Import Reviewed Word File',
    placeHolder: `Pick the export ${name} was made from`,
  });
  return picked && records.find((r) => r.name === picked.id);
}

/**
 * Refuses while a scribble of the export has unsaved changes (with a
 * Save button) or is shown by a Scroll with unsaved changes.
 */
function refuseUnsaved(
  project: Project,
  scribbles: readonly ScribbleFile[],
): void {
  const dirty = scribbles.filter((scribble) => isDirty(scribble.uri));
  if (dirty.length > 0) {
    throw new UserError(
      `${quotedNames(dirty.map((scribble) => scribble.title))} ${dirty.length === 1 ? 'has' : 'have'} unsaved changes. Save ${dirty.length === 1 ? 'it' : 'them'}, then try again; Scribbler changed nothing.`,
      [saveAction(dirty.map((scribble) => scribble.uri))],
    );
  }
  refuseHeld(project, scribbles);
}

/**
 * Writes the plan in one transaction and records it for Undo. Refused,
 * writing nothing, when a scribble changed since the plan was made: on
 * disk, in an editor, or moved out of the project.
 */
async function apply(
  services: Services,
  project: Project,
  planned: readonly PlannedScribble[],
  name: string,
  afterUndo: () => Promise<void>,
): Promise<number | undefined> {
  let snapshotId: number | undefined;
  await project.run(() =>
    applyEdit(services.manager, project, async (state) => {
      const manifest: Manifest = state.manifest;
      refuseUnsaved(
        project,
        planned.map(({ scribble }) => scribble),
      );
      const rewrites: FileRewrite[] = [];
      for (const { scribble, text, placed } of planned) {
        const location = findNode(manifest.sections, scribble.id);
        const now = project.scribbles.get(scribble.id);
        const read =
          location && now?.exists
            ? await readTextToRewrite(now.uri).catch(() => undefined)
            : undefined;
        if (
          !read ||
          read.text !== text ||
          !now ||
          fileKey(now.uri) !== fileKey(scribble.uri)
        ) {
          throw new UserError(
            `'${displaySafe(scribble.title)}' changed while Scribbler was reading the Word file, so Scribbler changed nothing. Import the Word file again.`,
          );
        }
        rewrites.push({
          uri: scribble.uri,
          before: read.bom + read.text,
          after: read.bom + placed.text,
        });
      }
      return {
        manifest,
        rewrites,
        onApplied: (written) => {
          snapshotId = services.undo.record(project, {
            kind: 'review',
            title: `reading back ${name}`,
            nodeId: undefined,
            manifest: written,
            rewrites,
            creates: [],
            moves: [],
            afterUndo,
          });
        },
      };
    }),
  );
  return snapshotId;
}

/** A record's time as the writer reads times: local, to the minute. */
function shownTime(time: string): string {
  const date = new Date(time);
  return Number.isNaN(date.getTime())
    ? time
    : date.toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
}
