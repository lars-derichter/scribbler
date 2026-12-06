import * as vscode from 'vscode';
import {
  type CompileFile,
  type CompileOptions,
  type CompileResult,
  compile,
} from '../../core/compile';
import { decodeUtf8 } from '../../core/encoding';
import { outputProblem } from '../../core/exportPaths';
import {
  addPreset,
  presetFor,
  presetNameProblem,
} from '../../core/exportPresets';
import { walk } from '../../core/tree';
import { formatNumber } from '../../core/words';
import { plural } from '../commands/structure';
import { openFile } from '../editors';
import { baseName, writeTextAtomic } from '../fsUtil';
import { showInfo, showStatus, UserError } from '../notify';
import { MANIFEST_FILE, type Project, unsavedText } from '../project/project';
import { openManifest } from '../project/projectManager';
import { applyEdit } from '../project/transaction';
import type { Services } from '../services';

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
}

/** What the last export wrote, for e2e tests. */
export interface ExportOutcome {
  output: string;
  result: CompileResult;
}

export const exportOutcomes: { last?: ExportOutcome } = {};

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
  const manifest = project.manifest;
  if (!manifest || project.errors.length > 0) {
    throw new UserError(
      `Fix the errors in ${MANIFEST_FILE} first, then export again.`,
      [
        {
          title: 'Open Manifest',
          run: () => openManifest(project, project.errors[0]?.line),
        },
      ],
    );
  }
  const problem =
    request.relative === undefined
      ? undefined
      : outputProblem(request.relative, manifest);
  if (problem) {
    throw new UserError(problem);
  }

  return vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: `Exporting ${request.label}`,
    },
    async () => {
      const { files, warnings } = await readFiles(project, request.select);
      const result = compile({
        manifest,
        files,
        selection: request.select,
        options: request.options,
      });
      result.warnings.unshift(...warnings);
      await vscode.workspace.fs.createDirectory(
        vscode.Uri.joinPath(request.output, '..'),
      );
      await writeTextAtomic(request.output, result.markdown);
      const outcome = { output: request.output.fsPath, result };
      exportOutcomes.last = outcome;
      const shownPath = request.relative ?? request.output.fsPath;
      const summary = `Exported ${plural(result.stats.scribbles)} (${formatNumber(result.stats.words, vscode.env.language)} words) to ${shownPath}`;
      const details = logOutcome(services, project, summary, result);
      showInfo(summary, [
        { title: 'Open', run: () => openFile(request.output) },
        {
          title: 'Reveal in Explorer',
          run: () =>
            vscode.commands.executeCommand('revealInExplorer', request.output),
        },
        ...(details
          ? [{ title: 'Show Details', run: () => services.log.show(true) }]
          : []),
        ...(request.presetName === undefined && request.relative !== undefined
          ? [
              {
                title: 'Save as Preset…',
                run: () => saveAsPreset(services, project, request),
              },
            ]
          : []),
      ]);
      return outcome;
    },
  );
}

/**
 * The text of every scribble in the sections the selection touches: an
 * editor's unsaved text, else the file. Files that are not UTF-8 are read
 * all the same, with a warning.
 */
async function readFiles(
  project: Project,
  select: readonly string[],
): Promise<{ files: Map<string, CompileFile>; warnings: string[] }> {
  const manifest = project.manifest;
  const files = new Map<string, CompileFile>();
  const warnings: string[] = [];
  if (!manifest) {
    return { files, warnings };
  }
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
    const section = project.section(sectionId);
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
 * Writes the outcome to the output channel. Returns true when there are
 * warnings or skipped scribbles worth a look.
 */
function logOutcome(
  services: Services,
  project: Project,
  summary: string,
  result: CompileResult,
): boolean {
  const { log } = services;
  log.info(summary);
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

/** Saves an ad hoc export as a preset in the manifest. */
export async function saveAsPreset(
  services: Services,
  project: Project,
  request: ExportRequest,
): Promise<void> {
  if (request.relative === undefined) {
    return;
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
  const preset = presetFor({
    name,
    select: request.select,
    output: request.relative,
    options: request.options,
  });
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
    rememberLast(project, {
      ...request,
      presetName: preset.name,
      label: preset.name,
    });
    showStatus(`Saved the export preset '${preset.name}' in ${MANIFEST_FILE}`);
  }
}

/** The last export of each project this session, by project key. */
const lastExports = new Map<string, ExportRequest>();

export function rememberLast(project: Project, request: ExportRequest): void {
  lastExports.set(project.key, request);
}

export function lastExport(project: Project): ExportRequest | undefined {
  return lastExports.get(project.key);
}
