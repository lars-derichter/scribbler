import * as vscode from 'vscode';
import type { Choice } from '../../core/choices';
import {
  NotADocument,
  parseReviewedDocument,
  type ReviewedDocument,
} from '../../core/docxReview';
import { quotedNames } from '../../core/linkReport';
import type { Manifest } from '../../core/manifest';
import { pandocExecutableProblem } from '../../core/pandoc';
import { alignReview, matchScore } from '../../core/reviewAlign';
import {
  type PlacedReview,
  placeReview,
  unplaceAll,
} from '../../core/reviewPlace';
import {
  changesAndComments,
  doneMessage,
  type ReviewSummary,
  reviewPlan,
  reviewReport,
  reviewTotals,
  type ScribbleOutcome,
} from '../../core/reviewReport';
import { findNode } from '../../core/tree';
import { displaySafe } from '../../core/util';
import { readRecords, type StoredRecord } from '../export/exportRecords';
import { pandocExecutable, runPandoc } from '../export/pandoc';
import { fileKey, readTextToRewrite } from '../fsUtil';
import { saveAction, showInfo, UserError } from '../notify';
import type { Project, ScribbleFile } from '../project/project';
import { applyEdit, type FileRewrite } from '../project/transaction';
import { pickProject, registerCommand, type Services } from '../services';
import { isDirty, refuseHeld } from './reviewCommands';
import { plural, UNDO_COMMAND } from './structure';

const SCHEME = 'scribbler-word-review';
const PLAN_URI = vscode.Uri.from({ scheme: SCHEME, path: '/Review Plan.md' });
const REPORT_URI = vscode.Uri.from({
  scheme: SCHEME,
  path: '/Review Report.md',
});

/** The share of matching words below which reading back asks first. */
const LOW_MATCH = 0.5;

/** For tests: the plan and the report last shown. */
export const wordReviewShown: { plan?: string; report?: string } = {};

/** The plan and the report: read-only markdown, one of each at a time. */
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
  registerCommand(services, 'scribbler.importReviewedWord', () =>
    importReviewedWord(services, documents),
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
 * back into the scribbles it was exported from, as CriticMarkup.
 */
async function importReviewedWord(
  services: Services,
  documents: ReviewDocuments,
): Promise<void> {
  const project = await pickProject(services);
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
  const picked = await services.prompter.pickFile({
    title: 'Import Reviewed Word File',
    openLabel: 'Read Back',
    canSelectFiles: true,
    canSelectFolders: false,
    canSelectMany: false,
    filters: { 'Word documents': ['docx'] },
    defaultUri: vscode.Uri.joinPath(project.folder.uri, ...docxFolder),
  });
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
    (_progress, token) => readDocument(services, project, picked, name, token),
  );
  if (!doc) {
    return;
  }
  const stored = await pickRecord(services, records, doc, name);
  if (!stored) {
    return;
  }
  const { record } = stored;
  const scribbles = record.scribbles
    .map((recorded) => project.scribbles.get(recorded.id))
    .filter((scribble): scribble is ScribbleFile => scribble?.exists === true);
  refuseUnsaved(project, scribbles);
  const aligned = alignReview(doc.document, record);
  const planned: PlannedScribble[] = [];
  const outcomes: ScribbleOutcome[] = [];
  for (const review of aligned.scribbles) {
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
  const summary: ReviewSummary = {
    docx: name,
    exported: shownTime(record.time),
    preset: record.preset,
    score: doc.score(record),
    scribbles: outcomes,
    outside: aligned.unplaced,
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
  if (planned.length === 0) {
    showInfo(
      `There is nothing to add from ${displaySafe(name)}: Scribbler found no change or comment it can place.`,
      totals.unplaced + totals.gone > 0 ? [openReport] : [],
    );
    return;
  }
  const plan = reviewPlan(summary);
  wordReviewShown.plan = plan;
  wordReviewShown.report = undefined;
  await documents.show(PLAN_URI, plan);
  const answer = await services.prompter.offer({
    message: `Add ${changesAndComments(totals)} from ${displaySafe(name)} to ${plural(totals.scribbles)}? The plan shows what goes where.`,
    actions: ['Apply', 'Cancel'],
  });
  if (answer !== 'Apply') {
    return;
  }
  const snapshotId = await apply(services, project, planned, name);
  showInfo(doneMessage(totals), [
    {
      title: 'Undo',
      run: () =>
        vscode.commands.executeCommand(UNDO_COMMAND, project.key, snapshotId),
    },
    ...(totals.unplaced + totals.gone > 0 ? [openReport] : []),
  ]);
}

/** The document read, and how well it matches a record. */
interface ReadDocument {
  document: ReviewedDocument;
  score: (record: StoredRecord['record']) => number;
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
  const executable = pandocExecutable(project.folder.uri);
  const openSettings = {
    title: 'Open Settings',
    run: () =>
      vscode.commands.executeCommand(
        'workbench.action.openSettings',
        'scribbler.pandoc.path',
      ),
  };
  const refused = pandocExecutableProblem(executable, process.platform);
  if (refused) {
    throw new UserError(refused, [openSettings]);
  }
  services.log.info(`Reading ${name} with pandoc`);
  const result = await runPandoc({
    executable,
    args: ['-f', 'docx', '--track-changes=all', '-t', 'json', file.fsPath],
    cwd: project.folder.uri.fsPath,
    token,
    log: services.log,
    capture: true,
  });
  switch (result.kind) {
    case 'cancelled':
      return undefined;
    case 'notFound':
      throw new UserError(
        'Pandoc was not found. Install it or set scribbler.pandoc.path.',
        [
          {
            title: 'Open pandoc.org',
            run: () =>
              vscode.env.openExternal(
                vscode.Uri.parse('https://pandoc.org/installing.html'),
              ),
          },
          openSettings,
        ],
      );
    case 'failed':
      services.log.error(result.message);
      throw new UserError(
        `Pandoc could not read ${displaySafe(name)}${result.code === null ? '' : ` (exit code ${result.code})`}. Is it a Word document? The output channel has pandoc's messages.`,
        [{ title: 'Show Output', run: () => services.log.show(true) }],
      );
    case 'ok':
      break;
  }
  let document: ReviewedDocument;
  try {
    document = parseReviewedDocument(result.stdout ?? '');
  } catch (error) {
    if (error instanceof NotADocument) {
      throw new UserError(
        `Scribbler could not read what pandoc made of ${displaySafe(name)}: ${error.message}`,
      );
    }
    throw error;
  }
  const scores = new Map<StoredRecord['record'], number>();
  return {
    document,
    score: (record) => {
      let score = scores.get(record);
      if (score === undefined) {
        score = matchScore(document, record);
        scores.set(record, score);
      }
      return score;
    },
  };
}

/**
 * The record to read the document against: a quick pick of every record,
 * newest first, the best match marked and picked. Asks again when less
 * than half the document's words match it.
 */
async function pickRecord(
  services: Services,
  records: readonly StoredRecord[],
  doc: ReadDocument,
  name: string,
): Promise<StoredRecord | undefined> {
  let best = records[0] as StoredRecord;
  for (const stored of records) {
    if (doc.score(stored.record) > doc.score(best.record)) {
      best = stored;
    }
  }
  const choices: Choice[] = records.map((stored) => {
    const { record } = stored;
    const percent = Math.round(doc.score(record) * 100);
    const docx = record.docx.split('/').pop() ?? record.docx;
    const choice: Choice = {
      id: stored.name,
      label: shownTime(record.time),
      description: `${record.preset === null ? 'no preset' : `'${record.preset}'`}, ${docx}`,
      detail: `${percent}% of the words match${stored === best ? ' (best match)' : ''}`,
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
  const stored = picked && records.find((r) => r.name === picked.id);
  if (!stored) {
    return undefined;
  }
  const score = doc.score(stored.record);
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
            `'${displaySafe(scribble.title)}' changed since the plan was made, so Scribbler changed nothing. Import the Word file again to plan with its new text.`,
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
