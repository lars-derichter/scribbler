import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  type CompileFile,
  type CompileOptions,
  type CompileResult,
  compile,
  emptyExportReason,
  exportSummary,
} from '../../core/compile';
import type { WordReview } from '../../core/critic';
import { decodeUtf8 } from '../../core/encoding';
import {
  CRITIC_EXPORTS,
  type CriticExport,
  type ExportPreset,
  type Manifest,
} from '../../core/manifest';
import {
  EXPORTS_FOLDER,
  normalizeOutput,
  outputProblem,
} from '../../core/exportPaths';
import {
  addPreset,
  builtInFormat,
  formatOutput,
  formatStep,
  PANDOC_FORMATS,
  type PandocFormat,
  presetFor,
  presetNameProblem,
  setPresetCritic,
} from '../../core/exportPresets';
import {
  commandLine,
  pandocArgs,
  pandocOutputProblem,
  pandocStep,
  writesDocx,
} from '../../core/pandoc';
import {
  type Baseline,
  baselineOf,
  buildRecord,
  documentState,
} from '../../core/exportRecord';
import { readDocx } from './docxRead';
import { walk } from '../../core/tree';
import { displaySafe } from '../../core/util';
import type { LinkCandidate } from '../../core/wikilinks';
import { openFile } from '../editors';
import {
  baseName,
  checkWrite,
  exists,
  readText,
  realPathOf,
  renameOver,
  writeTextAtomic,
} from '../fsUtil';
import {
  showError,
  showInfo,
  showStatus,
  showWarning,
  UserError,
} from '../notify';
import { MANIFEST_FILE, type Project, unsavedText } from '../project/project';
import { openManifest } from '../project/projectManager';
import { applyEdit } from '../project/transaction';
import type { Services } from '../services';
import { hasWord, openExport, openInWord } from './openers';
import { findPandoc, type PandocResult, runPandoc } from './pandoc';
import { hashFile, readRecords, recordsOf, writeRecord } from './exportRecords';
import { checkPandocWrites, pandocWriteUris } from './pandocPaths';

/** One export to run: what, where and how. */
export interface ExportRequest {
  /** For progress and logs: the preset name, or what was picked. */
  label: string;
  /** Set when the export comes from a preset in the manifest. */
  presetName?: string;
  select: string[];
  /** The file to write. */
  output: vscode.Uri;
  /** `output` relative to the project folder: in the exports folder. */
  relative: string;
  options: CompileOptions;
  /** Pandoc arguments, from a preset's pandoc step. */
  pandoc?: { args: string[] };
}

/** What the last export wrote, for e2e tests. */
export interface ExportOutcome {
  output: string;
  result: CompileResult;
}

export const exportOutcomes: { last?: ExportOutcome } = {};

/**
 * Test hook (e2e only): `afterSnapshot` runs after an export has read the
 * project and before it compiles, to change the project in between.
 */
export const exportHooks: {
  afterSnapshot?: () => Promise<void>;
  /** Runs at every compile of the project, to count them. */
  compiled?: () => void;
} = {};

/**
 * Compiles the request's selection from the scribbles' current text (an
 * editor's unsaved changes count), writes the output atomically, logs
 * warnings and skipped scribbles to the output channel and shows the
 * result. Refuses an output that would overwrite the manifest or a
 * scribble, or land in a section folder. Before it replaces a Word
 * document someone changed since its export, it asks; the writer can
 * import the review in it instead.
 */
export async function runExport(
  services: Services,
  project: Project,
  request: ExportRequest,
): Promise<ExportOutcome | undefined> {
  // Its place among exports to the same file, taken before anything else:
  // the export started last is published last, whichever checks first.
  const queued = queueFor(request.output, async () =>
    request.pandoc ? pandocWriteUris(project, request.pandoc.args) : [],
  );
  let done: ExportOutcome | ReviewFirst | undefined;
  try {
    done = await checkAndPublish(services, project, request, queued.turn);
  } finally {
    queued.done();
  }
  if (done && 'reviewFirst' in done) {
    // Out of the queue: the import can stay open as long as it likes.
    await vscode.commands.executeCommand(
      'scribbler.importReviewedWord',
      done.reviewFirst,
    );
    return undefined;
  }
  return done;
}

/** The writer wants the review in this document imported, not replaced. */
interface ReviewFirst {
  reviewFirst: vscode.Uri;
}

async function checkAndPublish(
  services: Services,
  project: Project,
  request: ExportRequest,
  turn: Promise<{ ahead: Promise<void> }>,
): Promise<ExportOutcome | ReviewFirst | undefined> {
  // One version of the project: the manifest, the files it names and the
  // editors' unsaved text, read together in the project queue, so an
  // outline edit can't land between reading the outline and the files.
  const snapshot: Snapshot = await project.run(async () => {
    const manifest = project.manifest;
    if (!manifest || project.errors.length > 0) {
      throw new UserError(
        `Fix the errors in ${MANIFEST_FILE} first, then export again.`,
        [
          {
            title: 'Open scribbler.yaml',
            run: () => openManifest(project, project.errors[0]?.line),
          },
        ],
      );
    }
    return {
      manifest,
      // Wikilinks lead where they lead in the editor.
      titles: project.titleIndex().all(),
      ...(await readFiles(project, manifest, request.select)),
    };
  });
  await exportHooks.afterSnapshot?.();
  const { manifest } = snapshot;
  const problem = outputProblem(request.relative, manifest);
  if (problem) {
    throw new UserError(problem);
  }
  await checkReallyInside(project, manifest, request);
  await checkPandocOutputs(project, request);
  await checkNotAFolder(request);
  // The compile that counts the marks is the export itself, unless the
  // answer changes what the marks become.
  let compiled: CompileResult | undefined;
  if (request.options.critic === undefined) {
    const counted = compileSnapshot(project, request, snapshot);
    const critic = await askCritic(
      services,
      project,
      request,
      counted.stats.critic,
    );
    if (critic === 'cancel') {
      return undefined;
    }
    if (critic !== undefined) {
      request.options = { ...request.options, critic };
    }
    if (critic === undefined || critic === 'keep') {
      compiled = counted;
    }
  }
  if (
    request.options.critic === 'word' &&
    !writesDocx(request.pandoc?.args ?? [])
  ) {
    throw new UserError(
      `The export '${request.label}' makes Word tracked changes (critic: word), but it has no pandoc step that writes a .docx file. Add one, such as pandoc: { args: [-o, exports/book.docx] }, or choose another critic value.`,
      [{ title: 'Open scribbler.yaml', run: () => openManifest(project) }],
    );
  }
  const review =
    request.options.critic === 'word'
      ? await wordReview(services, project)
      : undefined;
  const step = pandocStep(request, vscode.workspace.isTrusted);

  await (
    await turn
  ).ahead;
  if (step.kind === 'run') {
    // In its turn: an export ahead may just have written the document.
    const { output: target } = await checkPandocOutputs(project, request);
    if (target !== undefined && /\.docx$/i.test(target)) {
      const answer = await askReplace(services, project, target);
      if (answer !== 'replace') {
        return answer === 'cancel' ? undefined : answer;
      }
    }
  }
  return publish(services, project, request, snapshot, step, review, compiled);
}

const IMPORT_FIRST = 'Import Review First';
const REPLACE = 'Replace';

/**
 * Whether the export may replace the Word document at `target`, relative
 * to the project folder. Asks when the file there is not what an export
 * wrote: someone worked in it, and only that file holds what they did.
 */
async function askReplace(
  services: Services,
  project: Project,
  target: string,
): Promise<'replace' | 'cancel' | ReviewFirst> {
  const uri = vscode.Uri.file(path.resolve(project.folder.uri.fsPath, target));
  if (!(await exists(uri))) {
    return 'replace';
  }
  const records = recordsOf(
    project,
    (await readRecords(project)).records,
    uri,
  ).map(({ record }) => record);
  if (records.length === 0) {
    return 'replace';
  }
  const hash = await hashFile(uri).catch(() => undefined);
  if (hash === undefined) {
    // Locked by another program: replacing it fails then, and says why.
    return 'replace';
  }
  const state = documentState(records, hash);
  if (state === 'unknown' || state === 'asWritten') {
    return 'replace';
  }
  const answer = await services.prompter.choose({
    message: `${displaySafe(target)} was changed since it was exported. Replace it?`,
    detail:
      state === 'readBack'
        ? 'Its review was imported already. Formatting changes, and anything the report listed as not placed, are only in this document.'
        : 'Changes and comments made in Word are only in this document. Import them into your scribbles first, or they are lost.',
    actions: state === 'readBack' ? [REPLACE] : [IMPORT_FIRST, REPLACE],
  });
  return answer === IMPORT_FIRST
    ? { reviewFirst: uri }
    : answer === REPLACE
      ? 'replace'
      : 'cancel';
}

/**
 * Compiles a snapshot, writes the output and runs the pandoc step, with
 * progress. Runs in its turn from `queueFor`.
 */
function publish(
  services: Services,
  project: Project,
  request: ExportRequest,
  { manifest, titles, files, warnings }: Snapshot,
  step: ReturnType<typeof pandocStep>,
  review: WordReview | undefined,
  compiled?: CompileResult,
): Thenable<ExportOutcome | undefined> {
  return vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: `Exporting ${request.label}`,
      // Only pandoc can be cancelled: the export itself is quick.
      cancellable: step.kind === 'run',
    },
    async (progress, token) => {
      const result =
        compiled ??
        compileSnapshot(
          project,
          request,
          { manifest, titles, files, warnings },
          review,
        );
      result.warnings.unshift(...warnings);
      const shownPath = request.relative;
      const empty = emptyExportReason(
        manifest.sections,
        request.select,
        result.stats,
      );
      if (empty) {
        refuseEmpty(services, request, shownPath, empty, result);
      }
      await vscode.workspace.fs.createDirectory(
        vscode.Uri.joinPath(request.output, '..'),
      );
      await checkReallyInside(project, manifest, request);
      await writeTextAtomic(
        request.output,
        result.markdown,
        project.folder.uri,
      );
      await ignoreExports(services, project);
      const outcome = { output: request.output.fsPath, result };
      exportOutcomes.last = outcome;
      const summary = exportSummary(
        result.stats,
        shownPath,
        vscode.env.language,
      );
      const details = logOutcome(
        services,
        project,
        summary,
        result,
        request.options,
      );
      const detailsAction: { title: string; run: () => unknown }[] = details
        ? [{ title: 'Show Details', run: () => services.log.show(true) }]
        : [];
      const showInView = (uri: vscode.Uri) => ({
        title: 'Show in Exports View',
        run: () => services.exports.show(project, uri),
      });
      const presetAction =
        request.presetName === undefined
          ? [
              {
                title: 'Save as Preset…',
                run: () => saveAsPreset(services, project, request),
              },
            ]
          : [];

      if (step.kind === 'run') {
        if (token.isCancellationRequested) {
          showInfo(
            `Export cancelled before pandoc ran. The markdown is in ${shownPath}.`,
          );
          return outcome;
        }
        const { output: target } = await checkPandocOutputs(project, request);
        progress.report({ message: 'Running pandoc…' });
        const format = builtInFormat(request.relative, step.args);
        const ran =
          format && target !== undefined
            ? await pandocToTemp(
                services,
                project,
                request.relative,
                target,
                token,
              )
            : await pandoc(
                services,
                project,
                request.relative,
                step.args,
                token,
              );
        if (!ran) {
          return outcome;
        }
        if (target !== undefined) {
          const targetUri = vscode.Uri.file(
            path.resolve(project.folder.uri.fsPath, target),
          );
          if (/\.docx$/i.test(target)) {
            const kept = await keepRecord(
              services,
              project,
              request,
              {
                // One spelling per document: `./exports/x.docx`, `exports\x.docx`.
                docx: normalizeOutput(target) ?? target,
                result,
                titles,
              },
              token,
            );
            if (!kept && detailsAction.length === 0) {
              detailsAction.push({
                title: 'Show Details',
                run: () => services.log.show(true),
              });
            }
          }
          showInfo(`${summary}; pandoc wrote ${target}`, [
            /\.docx$/i.test(target) && (await hasWord())
              ? { title: 'Open in Word', run: () => openInWord(targetUri) }
              : { title: 'Open', run: () => openExport(targetUri) },
            showInView(targetUri),
            ...detailsAction,
            ...presetAction,
          ]);
          return outcome;
        }
        showInfo(`${summary}, then ran pandoc`, [
          { title: 'Open', run: () => openFile(request.output) },
          ...detailsAction,
          ...presetAction,
        ]);
        return outcome;
      }

      showInfo(summary, [
        { title: 'Open', run: () => openFile(request.output) },
        showInView(request.output),
        ...detailsAction,
        ...presetAction,
      ]);
      if (step.kind === 'untrusted') {
        showWarning(
          `The pandoc step of '${request.label}' did not run: pandoc steps are off in a workspace you have not trusted. Trust the workspace to run it.`,
          [
            {
              title: 'Manage Workspace Trust',
              run: () =>
                vscode.commands.executeCommand('workbench.trust.manage'),
            },
          ],
        );
      }
      return outcome;
    },
  );
}

/**
 * Writes the record of an export that made a Word document, so the
 * document can be read back after review. Never fails the export: when
 * the record can't be written, the output channel says so in one line.
 * True when it was written.
 */
async function keepRecord(
  services: Services,
  project: Project,
  request: ExportRequest,
  input: { docx: string; result: CompileResult; titles: LinkCandidate[] },
  token: vscode.CancellationToken,
): Promise<boolean> {
  try {
    // First: reading it back takes a while, and the writer may have opened
    // the document by then.
    const written = await hashFile(
      vscode.Uri.joinPath(project.folder.uri, ...input.docx.split('/')),
    );
    const baseline = await readBaseline(services, project, input.docx, token);
    const record = buildRecord({
      baseline,
      written,
      time: new Date(),
      preset: request.presetName,
      docx: input.docx,
      critic: request.options.critic ?? 'keep',
      result: input.result,
      titles: new Map(input.titles.map(({ id, title }) => [id, title])),
    });
    const uri = await writeRecord(project, record);
    services.log.info(
      `Kept a record of this export in ${vscode.workspace.asRelativePath(uri, false)}`,
    );
    return true;
  } catch (error) {
    services.log.warn(
      `Scribbler could not keep a record of this export, so ${input.docx} can't be read back after review: ${error instanceof Error ? error.message : String(error)}`,
    );
    return false;
  }
}

/**
 * The Word document an export wrote, read back as a reviewed copy will be
 * (`readDocx`), for its record. When it can't be read, the record says
 * why, and reading a reviewed copy back compares with the markdown.
 */
async function readBaseline(
  services: Services,
  project: Project,
  docx: string,
  token: vscode.CancellationToken,
): Promise<Baseline> {
  const uri = vscode.Uri.joinPath(project.folder.uri, ...docx.split('/'));
  try {
    const read = await readDocx(services, project, uri, docx, token);
    if (read.kind === 'ok') {
      return baselineOf(read.document);
    }
    const problem =
      read.kind === 'cancelled'
        ? 'reading it back was cancelled'
        : read.message;
    services.log.warn(
      `Scribbler could not read ${docx} back for the record of this export: ${problem}`,
    );
    return { problem };
  } catch (error) {
    const problem = error instanceof Error ? error.message : String(error);
    services.log.warn(
      `Scribbler could not read ${docx} back for the record of this export: ${problem}`,
    );
    return { problem };
  }
}

interface Snapshot {
  manifest: Manifest;
  titles: LinkCandidate[];
  files: Map<string, CompileFile>;
  warnings: string[];
}

function compileSnapshot(
  project: Project,
  request: ExportRequest,
  { manifest, titles, files }: Snapshot,
  review?: WordReview,
): CompileResult {
  exportHooks.compiled?.();
  return compile({
    manifest,
    files,
    selection: request.select,
    options: request.options,
    titles,
    ...(review ? { review } : {}),
    paths: {
      project: project.folder.uri.path,
      output: path.posix.dirname(request.output.path),
    },
  });
}

/**
 * Who a Word export says made the changes, and when (now, in UTC): the
 * `scribbler.review.author` setting, else git's `user.name` when git may
 * run, else no one.
 */
async function wordReview(
  services: Services,
  project: Project,
): Promise<WordReview> {
  const date = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const setting = vscode.workspace
    .getConfiguration('scribbler.review', project.folder.uri)
    .get<string>('author', '')
    .trim();
  if (setting !== '') {
    return { author: setting, date };
  }
  const git = services.git.gate() === 'on' && services.git.get(project);
  const author = git
    ? await git.core.userName().catch(() => undefined)
    : undefined;
  return author ? { author, date } : { date };
}

/** `3 suggested changes and 1 comment`. */
function criticCounts({
  changes,
  comments,
}: CompileResult['stats']['critic']): string {
  return [
    changes > 0
      ? `${changes} suggested ${changes === 1 ? 'change' : 'changes'}`
      : '',
    comments > 0
      ? `${comments} ${comments === 1 ? 'comment' : 'comments'}`
      : '',
  ]
    .filter((part) => part !== '')
    .join(' and ');
}

/** How the export question names each choice. */
const CRITIC_CHOICES: Record<CriticExport, { label: string; detail: string }> =
  {
    accept: {
      label: 'Accept all changes',
      detail:
        'Export the text as if every change was accepted, without comments',
    },
    reject: {
      label: 'Reject all changes',
      detail:
        'Export the text as if every change was rejected, without comments',
    },
    keep: {
      label: 'Keep the marks',
      detail: 'Export the CriticMarkup as written',
    },
    word: {
      label: 'Word tracked changes',
      detail:
        'Make tracked changes and comments in the Word document, to accept or reject in Word',
    },
  };

/**
 * What the question offers for a Word document: not `keep`, which would
 * show the marks' braces as text. A preset can still say `critic: keep`,
 * for a pandoc filter that reads them.
 */
const WORD_CHOICES: readonly CriticExport[] = ['word', 'accept', 'reject'];

/** What it offers for any other export, which has no tracked changes. */
const OTHER_CHOICES: readonly CriticExport[] = CRITIC_EXPORTS.filter(
  (id) => id !== 'word',
);

/**
 * For an export that does not say what to make of CriticMarkup: when the
 * exported text holds marks, asks, and for a preset offers to save the
 * answer in it (`critic`). Undefined when there are no marks, so nothing
 * was asked; `cancel` when the writer cancelled the export.
 */
async function askCritic(
  services: Services,
  project: Project,
  request: ExportRequest,
  found: CompileResult['stats']['critic'],
): Promise<CriticExport | 'cancel' | undefined> {
  if (found.changes + found.comments === 0) {
    return undefined;
  }
  const title = `Export ${request.presetName === undefined ? request.label : `'${request.presetName}'`}`;
  const docx = writesDocx(request.pandoc?.args ?? []);
  const choice = await services.prompter.pick(
    (docx ? WORD_CHOICES : OTHER_CHOICES).map((id) => ({
      id,
      ...CRITIC_CHOICES[id],
    })),
    {
      title,
      placeHolder: `The text holds ${criticCounts(found)}. What should the export make of them?`,
    },
  );
  if (!choice) {
    return 'cancel';
  }
  const critic = choice.id as CriticExport;
  const { presetName } = request;
  if (presetName === undefined) {
    return critic;
  }
  const save = await services.prompter.pick(
    [
      {
        id: SAVE_IN_PRESET,
        label: 'Save in the preset',
        description: `critic: ${critic} in ${MANIFEST_FILE}`,
        detail: 'Export this way from now on, without asking',
      },
      {
        id: ONLY_THIS_TIME,
        label: 'Only this time',
        detail: 'Ask again at the next export',
      },
    ],
    {
      title,
      placeHolder: `${CRITIC_CHOICES[critic].label}: save this choice in the preset '${presetName}'?`,
    },
  );
  if (!save) {
    return 'cancel';
  }
  if (save.id === SAVE_IN_PRESET) {
    await project.run(() =>
      applyEdit(services.manager, project, ({ manifest }) => {
        const set = setPresetCritic(manifest, presetName, critic);
        if (!set.ok) {
          throw new UserError(set.error);
        }
        return { manifest: set.manifest };
      }),
    );
  }
  return critic;
}

const SAVE_IN_PRESET = 'save';
const ONLY_THIS_TIME = 'once';

/**
 * The end of each output's queue, by `outputKey`: settles when the export
 * queued last for that output is done.
 */
const publishing = new Map<string, Promise<void>>();

/**
 * Settles when every export started so far has its place in `publishing`:
 * the outputs' keys resolve one at a time, in the order the exports
 * started, so the places are in that order too.
 */
let admitting: Promise<unknown> = Promise.resolve();

/**
 * Takes an export's place in the queues of `output` and of what its pandoc
 * step writes (`others`: the document, a log, a media folder), at once:
 * two exports that write one file never interleave, whether they share the
 * Markdown output or only a hand-written `-o`, and the one started last is
 * published last. An export waits for every queue it is in; since places
 * are taken one export at a time, it only ever waits for exports started
 * before it. `turn` gives what to wait for before publishing; `done` must
 * run when the export ends, failed or not.
 */
function queueFor(
  output: vscode.Uri,
  others: () => Promise<readonly vscode.Uri[]>,
): {
  turn: Promise<{ ahead: Promise<void> }>;
  done: () => void;
} {
  let done!: () => void;
  const finished = new Promise<void>((resolve) => {
    done = resolve;
  });
  const turn = admitting.then(async () => {
    const uris = [output, ...(await others().catch(() => []))];
    const keys = [...new Set(await Promise.all(uris.map(outputKey)))];
    const ahead = Promise.all(
      keys.map((key) => publishing.get(key) ?? Promise.resolve()),
    ).then(() => undefined);
    const mine = ahead.then(() => finished);
    for (const key of keys) {
      publishing.set(key, mine);
      void mine.then(() => {
        if (publishing.get(key) === mine) {
          publishing.delete(key);
        }
      });
    }
    // Wrapped: a promise returned as is would make `turn` wait for it.
    return { ahead };
  });
  admitting = turn.then(
    () => undefined,
    () => undefined,
  );
  return { turn, done };
}

/**
 * The output's real path, links resolved, in one letter case where file
 * names ignore case; the URI itself outside the file system or when the
 * path can't be resolved.
 */
async function outputKey(output: vscode.Uri): Promise<string> {
  if (output.scheme !== 'file') {
    return output.toString();
  }
  const real = await realPathOf(output.fsPath).catch(() => output.fsPath);
  return process.platform === 'darwin' || process.platform === 'win32'
    ? real.toLowerCase()
    : real;
}

/**
 * Refuses an output that, links resolved, lands where an export may not go
 * by name: outside the project, in a hidden folder, on the manifest or a
 * scribble, or in a section folder. A committed link (`exports` to `draft`,
 * or to somewhere else) must not carry an untrusted project's text there.
 * An atomic write replaces a link at the output itself, so only the folders
 * on the way are resolved.
 */
async function checkReallyInside(
  project: Project,
  manifest: Manifest,
  request: ExportRequest,
): Promise<void> {
  const declared = request.relative;
  const problem = await landingProblem(
    project,
    manifest,
    request.output,
    declared,
  );
  if (problem) {
    throw new UserError(
      request.presetName === undefined
        ? `The export ${declared} ${problem}`
        : `The output of the export preset '${request.presetName}' (${declared}) ${problem}`,
    );
  }
}

/**
 * Why a preset may not write to `output` (declared as `declared`) once
 * links are resolved, as `checkReallyInside` judges it, or undefined. The
 * text follows the output's name: "leads to …".
 */
async function landingProblem(
  project: Project,
  manifest: Manifest,
  output: vscode.Uri,
  declared: string,
): Promise<string | undefined> {
  const checked = await checkWrite(output, project.folder.uri, 'replace');
  if (!checked.ok) {
    return `${checked.reason.replace(/^it /, '')}. Choose a folder inside the project, such as exports/.`;
  }
  const problem = outputProblem(checked.real, manifest);
  if (!problem) {
    return undefined;
  }
  return checked.real === declared
    ? `would be refused when the preset runs. ${problem}`
    : `leads to ${checked.real} through a link. ${problem}`;
}

/** The `.gitignore` Scribbler wrote before exports went into `exports/`. */
const OLD_GITIGNORE = 'build/\n.DS_Store\n';

/**
 * Adds the exports folder to the project's `.gitignore` when that is still
 * the one an older Scribbler wrote, so exports stay out of save points as
 * they did in `build/`. A file the writer changed is left alone. Never
 * fails the export.
 */
async function ignoreExports(
  services: Services,
  project: Project,
): Promise<void> {
  const uri = vscode.Uri.joinPath(project.folder.uri, '.gitignore');
  try {
    if (!(await exists(uri))) {
      return;
    }
    const text = await readText(uri);
    if (text.replace(/\r\n/g, '\n') === OLD_GITIGNORE) {
      await writeTextAtomic(
        uri,
        `${EXPORTS_FOLDER}/\n${OLD_GITIGNORE}`,
        project.folder.uri,
      );
      services.log.info(`Added ${EXPORTS_FOLDER}/ to .gitignore`);
    }
  } catch (error) {
    services.log.warn(
      `Scribbler could not add ${EXPORTS_FOLDER}/ to .gitignore: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** Refuses an output that is an existing folder. */
async function checkNotAFolder(request: ExportRequest): Promise<void> {
  const stat = await vscode.workspace.fs.stat(request.output).then(
    (found) => found,
    () => undefined,
  );
  if (stat && stat.type & vscode.FileType.Directory) {
    throw new UserError(
      `${request.relative} is a folder. Choose a file name for the export, such as exports/export.md.`,
    );
  }
}

/**
 * Refuses a pandoc step that would write where a preset may not (see
 * `checkPandocWrites`). Returns the file pandoc's output ends up in.
 */
async function checkPandocOutputs(
  project: Project,
  request: ExportRequest,
): Promise<{ output?: string }> {
  const manifest = project.manifest;
  if (!request.pandoc || !manifest || !vscode.workspace.isTrusted) {
    return {};
  }
  return checkPandocWrites(
    project,
    manifest,
    request.pandoc.args,
    request.label,
  );
}

/**
 * Runs a built-in format step (see `builtInFormat`) to a temporary file
 * next to `target`, then renames it over `target`: readers never see a
 * half-written document, and a failed or cancelled run leaves the previous
 * one as it was. The temporary name keeps the extension, from which pandoc
 * picks the format.
 */
async function pandocToTemp(
  services: Services,
  project: Project,
  input: string,
  target: string,
  token: vscode.CancellationToken,
): Promise<boolean> {
  const slash = target.lastIndexOf('/');
  const folder = target.slice(0, slash + 1);
  const name = target.slice(slash + 1);
  const dot = name.lastIndexOf('.');
  const random = Math.random().toString(36).slice(2, 10);
  const temp = `${folder}.${name.slice(0, dot)}.${random}.scribbler-tmp${name.slice(dot)}`;
  const root = project.folder.uri;
  const tempUri = vscode.Uri.joinPath(root, ...temp.split('/'));
  const targetUri = vscode.Uri.joinPath(root, ...target.split('/'));
  try {
    const ran = await pandoc(services, project, input, ['-o', temp], token);
    if (ran) {
      await replaceDocument(tempUri, targetUri, target);
    }
    return ran;
  } finally {
    await vscode.workspace.fs.delete(tempUri).then(undefined, () => undefined);
  }
}

/**
 * Moves the new document over the previous one. Windows refuses that while
 * Word has the previous one open, which is what a writer who looks at an
 * export and then exports again runs into.
 */
async function replaceDocument(
  from: vscode.Uri,
  to: vscode.Uri,
  shown: string,
): Promise<void> {
  try {
    await renameOver(from, to);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? '';
    if (!['EBUSY', 'EPERM', 'EACCES'].includes(code)) {
      throw error;
    }
    throw new UserError(
      `Scribbler could not replace ${shown}: it is open in another program, such as Word, or it is read-only. Close it there, then export again. The previous document is still there as it was.`,
    );
  }
}

/**
 * Runs pandoc on the exported markdown (`input`, relative to the project
 * folder, which is the working directory). Shows what went wrong; returns
 * true when pandoc succeeded.
 */
async function pandoc(
  services: Services,
  project: Project,
  input: string,
  args: readonly string[],
  token: vscode.CancellationToken,
): Promise<boolean> {
  const program = await findPandoc(project.folder.uri);
  const openSettings = {
    title: 'Open Settings',
    run: () =>
      vscode.commands.executeCommand(
        'workbench.action.openSettings',
        'scribbler.pandoc.path',
      ),
  };
  if (program.kind === 'refused') {
    services.log.error(`Pandoc not run: ${program.message}`);
    showError(`${program.message} The markdown is in ${input}.`, [
      openSettings,
    ]);
    return false;
  }
  let result: PandocResult = { kind: 'notFound' };
  if (program.kind === 'run') {
    const fullArgs = pandocArgs(input, args, path.delimiter);
    services.log.info(`Running ${commandLine(program.executable, fullArgs)}`);
    result = await runPandoc({
      executable: program.executable,
      args: fullArgs,
      cwd: project.folder.uri.fsPath,
      token,
      log: services.log,
    });
  }
  const showOutput = {
    title: 'Show Output',
    run: () => services.log.show(true),
  };
  switch (result.kind) {
    case 'ok':
      services.log.info('Pandoc finished');
      return true;
    case 'notFound':
      services.log.error(
        `Pandoc was not found at ${program.kind === 'run' ? `'${program.executable}'` : program.where}`,
      );
      showError(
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
      return false;
    case 'cancelled':
      services.log.info('Pandoc was cancelled');
      showInfo(`Pandoc was cancelled. The markdown is in ${input}.`);
      return false;
    case 'failed':
      services.log.error(result.message);
      showError(
        `Pandoc failed${result.code === null ? '' : ` (exit code ${result.code})`}. The markdown is in ${input}; the output channel has pandoc's messages.`,
        [showOutput],
      );
      return false;
  }
}

/**
 * The text of every scribble in the sections of `manifest` the selection
 * touches: an editor's unsaved text, else the file. Files that are not
 * UTF-8 are read all the same, with a warning. Call inside `project.run`,
 * with the project's current manifest.
 */
async function readFiles(
  project: Project,
  manifest: Manifest,
  select: readonly string[],
): Promise<{ files: Map<string, CompileFile>; warnings: string[] }> {
  const files = new Map<string, CompileFile>();
  const warnings: string[] = [];
  const wanted = new Set(select);
  const touched = new Set<string>();
  walk(manifest.sections, ({ node, sectionId }) => {
    if (wanted.has(node.id)) {
      touched.add(sectionId);
    }
  });
  for (const section of manifest.sections) {
    if (wanted.has(section.id)) {
      touched.add(section.id);
    }
  }
  const reads: Promise<void>[] = [];
  walk(manifest.sections, ({ node, sectionId }) => {
    const section = manifest.sections.find(({ id }) => id === sectionId);
    if (!section || !touched.has(sectionId)) {
      return false;
    }
    const uri = project.fileUri(section, node.file);
    reads.push(
      readScribble(uri).then(({ file, warning }) => {
        files.set(node.id, file);
        if (warning) {
          warnings.push(warning);
        }
      }),
    );
    return undefined;
  });
  await Promise.all(reads);
  return { files, warnings };
}

async function readScribble(
  uri: vscode.Uri,
): Promise<{ file: CompileFile; warning?: string }> {
  const live = unsavedText(uri);
  if (live !== undefined) {
    return { file: { text: live, exists: true } };
  }
  let bytes: Uint8Array;
  try {
    bytes = await vscode.workspace.fs.readFile(uri);
  } catch {
    return { file: { text: '', exists: false } };
  }
  const decoded = decodeUtf8(bytes);
  if (decoded) {
    return { file: { text: decoded.text, exists: true } };
  }
  return {
    file: { text: new TextDecoder('utf-8').decode(bytes), exists: true },
    warning: `${vscode.workspace.asRelativePath(uri, false)} is not UTF-8: characters that could not be read became � in the export`,
  };
}

/**
 * Refuses an export that would hold none of its scribbles, before anything
 * is written: it would replace a usable output (and pandoc's) with nothing.
 */
function refuseEmpty(
  services: Services,
  request: ExportRequest,
  shownPath: string,
  why: string,
  result: CompileResult,
): never {
  const message = `${why}, so Scribbler wrote nothing and left ${shownPath} as it was.`;
  services.log.warn(`${request.label}: ${message}`);
  for (const warning of result.warnings) {
    services.log.warn(warning);
  }
  throw new UserError(message, [
    ...(request.presetName === undefined
      ? []
      : [
          {
            title: 'Edit Export Presets',
            run: () =>
              vscode.commands.executeCommand('scribbler.editExportPresets'),
          },
        ]),
    { title: 'Show Details', run: () => services.log.show(true) },
  ]);
}

/**
 * Writes the outcome to the output channel. Returns true when there are
 * warnings or skipped scribbles worth a look.
 */
function logOutcome(
  services: Services,
  project: Project,
  summary: string,
  result: CompileResult,
  options: CompileOptions,
): boolean {
  const { log } = services;
  log.info(summary);
  const marks = criticCounts(result.stats.critic);
  if (marks !== '') {
    log.info(criticOutcome(result.stats.critic, options.critic ?? 'keep'));
  }
  for (const warning of result.warnings) {
    log.warn(warning);
  }
  for (const { id, reason } of result.stats.skipped) {
    if (reason === 'excluded') {
      const title = project.scribbles.get(id)?.title ?? id;
      log.info(`Skipped '${title}': excluded from export`);
    }
  }
  return result.warnings.length > 0 || result.stats.skipped.length > 0;
}

/**
 * What the export made of the CriticMarkup it held: "Accepted 3 suggested
 * changes and left out 1 comment".
 */
function criticOutcome(
  found: CompileResult['stats']['critic'],
  mode: CriticExport,
): string {
  const one = found.changes === 1;
  const changes = `${found.changes} suggested ${one ? 'change' : 'changes'}`;
  const comments = `${found.comments} ${found.comments === 1 ? 'comment' : 'comments'}`;
  if (mode === 'keep') {
    return `Kept ${criticCounts(found)} as CriticMarkup`;
  }
  if (mode === 'word') {
    return `Made Word tracked changes and comments of ${criticCounts(found)}`;
  }
  const done = mode === 'accept' ? 'Accepted' : 'Rejected';
  if (found.comments === 0) {
    return `${done} ${changes}`;
  }
  return found.changes === 0
    ? `Left out ${comments}`
    : `${done} ${changes} and left out ${comments}`;
}

/**
 * Saves an ad hoc export as a preset in the manifest. Its output and the
 * pandoc step it gets pass the checks a preset's run makes, links resolved
 * as they are now, so the preset can run again.
 */
export async function saveAsPreset(
  services: Services,
  project: Project,
  request: ExportRequest,
): Promise<void> {
  const output = request.relative;
  const problem =
    project.manifest &&
    (await landingProblem(
      project,
      project.manifest,
      vscode.Uri.joinPath(project.folder.uri, ...output.split('/')),
      output,
    ));
  if (problem) {
    throw new UserError(`A preset can't write to ${output}: it ${problem}`);
  }
  const name = await services.prompter.input({
    title: 'Save as Preset',
    prompt: 'Name of the export preset',
    placeHolder: 'Full manuscript',
    value: baseName(request.output).replace(/\.md$/i, ''),
    validateInput: (value) =>
      presetNameProblem(value, project.manifest?.exports ?? []),
  });
  if (name === undefined) {
    return;
  }
  // An export that made a format already keeps it, without asking again.
  const made = request.pandoc && builtInFormat(output, request.pandoc.args);
  const format =
    made ||
    (await pickFormat(services, output, `Save as Preset '${name.trim()}'`));
  if (!format) {
    return;
  }
  const preset = presetFor({
    name,
    select: request.select,
    output,
    options: request.options,
  });
  if (format !== MARKDOWN_ONLY) {
    preset.pandoc = formatStep(output, format);
  }
  if (preset.critic === 'keep' && writesDocx(preset.pandoc?.args ?? [])) {
    // Chosen for the markdown: the Word document asks for itself.
    delete preset.critic;
  }
  if (await savePreset(services, project, preset)) {
    rememberLast(project, {
      ...request,
      presetName: preset.name,
      label: preset.name,
    });
  }
}

/**
 * Adds `preset` to the manifest, after the checks a run of it makes: its
 * output and its pandoc step's, links resolved as they are now. Returns
 * whether it was saved.
 */
export async function savePreset(
  services: Services,
  project: Project,
  preset: ExportPreset,
): Promise<boolean> {
  const manifest = project.manifest;
  if (manifest) {
    const problem = await landingProblem(
      project,
      manifest,
      vscode.Uri.joinPath(project.folder.uri, ...preset.output.split('/')),
      preset.output,
    );
    if (problem) {
      throw new UserError(
        `A preset can't write to ${preset.output}: it ${problem}`,
      );
    }
    const pandocProblem =
      preset.pandoc && pandocOutputProblem(preset.pandoc.args, manifest);
    if (pandocProblem) {
      throw new UserError(pandocProblem);
    }
  }
  const saved = await project.run(() =>
    applyEdit(services.manager, project, ({ manifest }) => {
      const added = addPreset(manifest, preset);
      if (!added.ok) {
        throw new UserError(added.error);
      }
      return { manifest: added.manifest };
    }),
  );
  if (saved) {
    showStatus(`Saved the export preset '${preset.name}' in ${MANIFEST_FILE}`);
  }
  return saved === true;
}

/** The format choice that adds no pandoc step. */
export const MARKDOWN_ONLY = 'markdown';

/**
 * Asks which format pandoc should also make from the markdown at `output`
 * (relative to the project folder): `MARKDOWN_ONLY`, a format, or
 * undefined when the writer cancels.
 */
export async function pickFormat(
  services: Services,
  output: string,
  title: string,
): Promise<PandocFormat | typeof MARKDOWN_ONLY | undefined> {
  const picked = await services.prompter.pick(
    [
      { id: MARKDOWN_ONLY, label: 'Markdown only', description: output },
      ...PANDOC_FORMATS.map((entry) => ({
        ...entry,
        description: formatOutput(output, entry.id),
      })),
    ],
    {
      title,
      placeHolder: 'Also turn the markdown into another format with pandoc?',
    },
  );
  if (!picked) {
    return undefined;
  }
  return (
    PANDOC_FORMATS.find((entry) => entry.id === picked.id)?.id ?? MARKDOWN_ONLY
  );
}

/** The last export of each project this session, by project key. */
const lastExports = new Map<string, ExportRequest>();

export function rememberLast(project: Project, request: ExportRequest): void {
  lastExports.set(project.key, request);
}

export function lastExport(project: Project): ExportRequest | undefined {
  return lastExports.get(project.key);
}
