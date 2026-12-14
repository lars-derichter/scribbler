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
  normalizeOutput,
  outputProblem,
  presetOutputProblem,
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
  pandocExecutableProblem,
  pandocOutputProblem,
  pandocStep,
  writesDocx,
} from '../../core/pandoc';
import {
  type Baseline,
  baselineOf,
  buildRecord,
} from '../../core/exportRecord';
import { readDocx } from './docxRead';
import { walk } from '../../core/tree';
import type { LinkCandidate } from '../../core/wikilinks';
import { openFile } from '../editors';
import {
  baseName,
  checkWrite,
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
import { pandocExecutable, runPandoc } from './pandoc';
import { writeRecord } from './exportRecords';
import { checkPandocWrites } from './pandocPaths';

/** One export to run: what, where and how. */
export interface ExportRequest {
  /** For progress and logs: the preset name, or what was picked. */
  label: string;
  /** Set when the export comes from a preset in the manifest. */
  presetName?: string;
  select: string[];
  /** The file to write. */
  output: vscode.Uri;
  /** `output` relative to the project folder; unset when outside it. */
  relative?: string;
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
export const exportHooks: { afterSnapshot?: () => Promise<void> } = {};

/**
 * Compiles the request's selection from the scribbles' current text (an
 * editor's unsaved changes count), writes the output atomically, logs
 * warnings and skipped scribbles to the output channel and shows the
 * result. Refuses an output that would overwrite the manifest or a
 * scribble, or land in a section folder.
 */
export async function runExport(
  services: Services,
  project: Project,
  request: ExportRequest,
): Promise<ExportOutcome | undefined> {
  // Its place among exports to the same file, taken before anything else:
  // the export started last is published last, whichever checks first.
  const queued = queueFor(request.output);
  try {
    return await checkAndPublish(services, project, request, queued.turn);
  } finally {
    queued.done();
  }
}

async function checkAndPublish(
  services: Services,
  project: Project,
  request: ExportRequest,
  turn: Promise<{ ahead: Promise<void> }>,
): Promise<ExportOutcome | undefined> {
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
  const problem =
    request.relative === undefined
      ? undefined
      : outputProblem(request.relative, manifest);
  if (problem) {
    throw new UserError(problem);
  }
  await checkReallyInside(project, manifest, request);
  await checkPandocOutputs(project, request);
  await checkNotAFolder(request);
  if (request.options.critic === undefined) {
    const critic = await askCritic(services, project, request, snapshot);
    if (critic === 'cancel') {
      return undefined;
    }
    if (critic !== undefined) {
      request.options = { ...request.options, critic };
    }
  }
  if (
    request.options.critic === 'word' &&
    !writesDocx(request.pandoc?.args ?? [])
  ) {
    throw new UserError(
      `The export '${request.label}' makes Word tracked changes (critic: word), but it has no pandoc step that writes a .docx file. Add one, such as pandoc: { args: [-o, build/book.docx] }, or choose another critic value.`,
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
  return publish(services, project, request, snapshot, step, review);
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
): Thenable<ExportOutcome | undefined> {
  return vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: `Exporting ${request.label}`,
      // Only pandoc can be cancelled: the export itself is quick.
      cancellable: step.kind === 'run',
    },
    async (progress, token) => {
      const result = compileSnapshot(
        project,
        request,
        { manifest, titles, files, warnings },
        review,
      );
      result.warnings.unshift(...warnings);
      const shownPath = request.relative ?? request.output.fsPath;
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
      // A preset's output must stay in the project; an ad hoc output goes
      // where the user chose in the save dialog.
      await writeTextAtomic(
        request.output,
        result.markdown,
        request.presetName === undefined ? null : project.folder.uri,
      );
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
      const presetAction =
        presetOutput(request) !== undefined
          ? [
              {
                title: 'Save as Preset…',
                run: () => saveAsPreset(services, project, request),
              },
            ]
          : [];

      if (step.kind === 'run' && request.relative !== undefined) {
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
                // One spelling per document: `./build/x.docx`, `build\x.docx`.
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
            { title: 'Open', run: () => vscode.env.openExternal(targetUri) },
            {
              title: 'Reveal in Explorer View',
              run: () =>
                vscode.commands.executeCommand('revealInExplorer', targetUri),
            },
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
        {
          title: 'Reveal in Explorer View',
          run: () =>
            vscode.commands.executeCommand('revealInExplorer', request.output),
        },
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
    const baseline = await readBaseline(services, project, input.docx, token);
    const record = buildRecord({
      baseline,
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
 * For an export that does not say what to make of CriticMarkup: when the
 * exported text holds marks, asks, and for a preset offers to save the
 * answer in it (`critic`). Undefined when there are no marks, so nothing
 * was asked; `cancel` when the writer cancelled the export.
 */
async function askCritic(
  services: Services,
  project: Project,
  request: ExportRequest,
  snapshot: Snapshot,
): Promise<CriticExport | 'cancel' | undefined> {
  const { critic: found } = compileSnapshot(project, request, snapshot).stats;
  if (found.changes + found.comments === 0) {
    return undefined;
  }
  const title = `Export ${request.presetName === undefined ? request.label : `'${request.presetName}'`}`;
  const docx = writesDocx(request.pandoc?.args ?? []);
  const choice = await services.prompter.pick(
    CRITIC_EXPORTS.filter((id) => id !== 'word' || docx).map((id) => ({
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
 * Takes an export's place in the queue of `output`, at once: two exports
 * to one file (and its pandoc step) never interleave, and the one started
 * last is published last. `turn` gives what to wait for before publishing;
 * `done` must run when the export ends, failed or not.
 */
function queueFor(output: vscode.Uri): {
  turn: Promise<{ ahead: Promise<void> }>;
  done: () => void;
} {
  let done!: () => void;
  const finished = new Promise<void>((resolve) => {
    done = resolve;
  });
  const turn = admitting.then(async () => {
    const key = await outputKey(output);
    const ahead = publishing.get(key) ?? Promise.resolve();
    const mine = ahead.then(() => finished);
    publishing.set(key, mine);
    void mine.then(() => {
      if (publishing.get(key) === mine) {
        publishing.delete(key);
      }
    });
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
 * Refuses a preset's output that, links resolved, lands where the preset
 * may not write by name: outside the project, in a hidden folder, on the
 * manifest or a scribble, or in a section folder. A committed link (`build`
 * to `draft`, a folder to somewhere else) must not carry an untrusted
 * preset's text there. An atomic write replaces a link at the output
 * itself, so only the folders on the way are resolved. Ad hoc exports go
 * where the user chose.
 */
async function checkReallyInside(
  project: Project,
  manifest: Manifest,
  request: ExportRequest,
): Promise<void> {
  if (request.presetName === undefined) {
    return;
  }
  const declared = request.relative ?? request.output.fsPath;
  const problem = await landingProblem(
    project,
    manifest,
    request.output,
    declared,
  );
  if (problem) {
    throw new UserError(
      `The output of the export preset '${request.presetName}' (${declared}) ${problem}`,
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
    return `${checked.reason.replace(/^it /, '')}. Choose a folder inside the project, such as build/.`;
  }
  const problem = outputProblem(checked.real, manifest);
  if (!problem) {
    return undefined;
  }
  return checked.real === declared
    ? `would be refused when the preset runs. ${problem}`
    : `leads to ${checked.real} through a link. ${problem}`;
}

/** Refuses an output that is an existing folder. */
async function checkNotAFolder(request: ExportRequest): Promise<void> {
  const stat = await vscode.workspace.fs.stat(request.output).then(
    (found) => found,
    () => undefined,
  );
  if (stat && stat.type & vscode.FileType.Directory) {
    throw new UserError(
      `${request.relative ?? request.output.fsPath} is a folder. Choose a file name for the export, such as build/export.md.`,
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
      await renameOver(tempUri, targetUri);
    }
    return ran;
  } finally {
    await vscode.workspace.fs.delete(tempUri).then(undefined, () => undefined);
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
    services.log.error(`Pandoc not run: ${refused}`);
    showError(`${refused} The markdown is in ${input}.`, [openSettings]);
    return false;
  }
  const fullArgs = pandocArgs(input, args, path.delimiter);
  services.log.info(`Running ${commandLine(executable, fullArgs)}`);
  const result = await runPandoc({
    executable,
    args: fullArgs,
    cwd: project.folder.uri.fsPath,
    token,
    log: services.log,
  });
  const showOutput = {
    title: 'Show Output',
    run: () => services.log.show(true),
  };
  switch (result.kind) {
    case 'ok':
      services.log.info('Pandoc finished');
      return true;
    case 'notFound':
      services.log.error(`Pandoc was not found at '${executable}'`);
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
 * The output a preset made from an ad hoc export would have: its path in
 * the project, when a preset may write there (`presetOutputProblem`: a
 * markdown file, no folder or file whose name starts with a dot). Undefined
 * for a preset's own export, or an output a preset could not replay.
 */
function presetOutput(request: ExportRequest): string | undefined {
  if (request.presetName !== undefined || request.relative === undefined) {
    return undefined;
  }
  const output = normalizeOutput(request.relative);
  return output !== undefined && !presetOutputProblem('', output)
    ? output
    : undefined;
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
  const output = presetOutput(request);
  if (output === undefined) {
    throw new UserError(
      `A preset can't write to ${request.relative ?? request.output.fsPath}: its output must be a markdown file in the project folder, not in a folder or file whose name starts with a dot. Export to a path such as build/book.md, then save that as a preset.`,
    );
  }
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
