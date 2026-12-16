import * as vscode from 'vscode';
import type { Choice } from '../../core/choices';
import {
  exportNameProblem,
  exportOutput,
  EXPORTS_FOLDER,
  normalizeOutput,
  presetOutputProblem,
} from '../../core/exportPaths';
import {
  describeSelection,
  formatOutput,
  formatStep,
  movePresetsToExports,
  outsideExports,
  presetFor,
  presetNameProblem,
  presetOptions,
} from '../../core/exportPresets';
import { type ExportKind, exportKind } from '../../core/exportFiles';
import { formatDate } from '../../core/git/history';
import { slugify, uniqueFileName } from '../../core/slug';
import type { ExportPreset } from '../../core/manifest';
import { defaultSection } from '../../core/project';
import {
  type ExportRequest,
  lastExport,
  MARKDOWN_ONLY,
  pickFormat,
  rememberLast,
  savePreset,
  runExport,
} from '../export/exporter';
import { exportElementUri, OPEN_EXPORT_COMMAND } from '../export/exportsView';
import { openExport, openInWord, showInFolder } from '../export/openers';
import { exists } from '../fsUtil';
import { showStatus, UserError } from '../notify';
import type { OutlineElement } from '../outline/outlineProvider';
import { MANIFEST_FILE, type Project } from '../project/project';
import { openManifest } from '../project/projectManager';
import { applyEdit } from '../project/transaction';
import { pickProject, registerCommand, type Services } from '../services';

const LAST = '$last';
const SELECTION = '$selection';
const SECTIONS = '$sections';
const PRESET = 'preset:';
const NEW_PRESET = '$newPreset';

export function registerExportCommands(services: Services): void {
  registerCommand(services, OPEN_EXPORT_COMMAND, async (arg) => {
    const uri = await exportFile(services, arg, 'Open Export');
    if (uri) {
      await openExport(uri);
    }
  });
  registerCommand(services, 'scribbler.openInWord', async (arg, args) => {
    // The Explorer passes the file clicked and every file selected.
    const selected: unknown[] = Array.isArray(args) ? args : [];
    const clicked = [arg, ...selected].filter(
      (candidate) => candidate instanceof vscode.Uri,
    );
    if (clicked.length > 0) {
      const documents = new Map(
        clicked
          .filter((uri) => exportKind(uri.path).id === 'docx')
          .map((uri) => [uri.toString(), uri]),
      );
      for (const uri of documents.values()) {
        await openInWord(uri);
      }
      return;
    }
    const uri = await exportFile(services, arg, 'Open in Word', 'docx');
    if (uri) {
      await openInWord(uri);
    }
  });
  registerCommand(services, 'scribbler.showExportInFolder', async (arg) => {
    const uri = await exportFile(services, arg, 'Show Export in Folder');
    if (uri) {
      await showInFolder(uri);
    }
  });
  registerCommand(services, 'scribbler.export', () => exportPick(services));
  registerCommand(services, 'scribbler.exportSelection', (arg, args) => {
    const elements =
      arg === undefined
        ? [...services.outline.visibleSelection]
        : services.outline.targets(arg, args);
    return exportSelection(services, elements);
  });
  registerCommand(services, 'scribbler.editExportPresets', async (arg) => {
    const [element] = services.outline.targets(arg);
    const project = await pickProject(services, element);
    if (project) {
      await openManifest(project, await exportsLine(project));
    }
  });
}

/**
 * The export a command acts on: the item of the Exports view it was run
 * on, else the writer's pick among the project's exports.
 */
async function exportFile(
  services: Services,
  arg: unknown,
  title: string,
  kind?: ExportKind['id'],
): Promise<vscode.Uri | undefined> {
  const uri = exportElementUri(arg);
  if (uri) {
    return uri;
  }
  const project = await pickProject(services);
  if (!project) {
    return undefined;
  }
  const { provider } = services.exports;
  await provider.refresh(project);
  const files = provider
    .filesOf(project)
    .flatMap((element) => (element.kind === 'file' ? [element] : []))
    .filter(({ path }) => !kind || exportKind(path).id === kind);
  if (files.length === 0) {
    const what = kind === 'docx' ? 'Word exports' : 'exports';
    throw new UserError(`There are no ${what} in ${project.title} yet.`, [
      {
        title: 'Export…',
        run: () => vscode.commands.executeCommand('scribbler.export'),
      },
    ]);
  }
  const picked = await services.prompter.pick(
    files.map(({ path, time }) => ({
      id: path,
      label: path,
      description: formatDate(time, vscode.env.language),
      icon: exportKind(path).icon,
    })),
    { title, placeHolder: 'Pick an export, newest first' },
  );
  return files.find(({ path }) => path === picked?.id)?.uri;
}

/** Export…: a quick pick of the presets and the ad hoc exports. */
async function exportPick(services: Services): Promise<void> {
  const visible = services.outline.visibleSelection;
  const project = await pickProject(services, visible[0]);
  if (!project) {
    if (services.manager.list().length === 0) {
      throw new UserError('Open a Scribbler project to export it.');
    }
    return;
  }
  const manifest = project.manifest;
  if (!manifest) {
    throw new UserError(
      `Fix the errors in ${MANIFEST_FILE} first, then export again.`,
    );
  }
  const title = (id: string) => project.scribbles.get(id)?.title;
  const selection = selectionIds(services, project, visible);
  const choices: Choice[] = [];
  const last = lastExport(project);
  if (last) {
    choices.push({
      id: LAST,
      label: 'Run Last Export Again',
      description: last.label,
      icon: 'history',
    });
  }
  for (const preset of manifest.exports) {
    choices.push({
      id: PRESET + preset.name,
      label: preset.name,
      description: preset.output,
      detail: presetDetail(
        preset,
        describeSelection(manifest, preset.select, title),
      ),
      icon: 'export',
    });
  }
  if (selection.length > 0) {
    choices.push({
      id: SELECTION,
      label: 'Export Selection…',
      description: describeSelection(manifest, selection, title),
      icon: 'list-selection',
    });
  }
  choices.push(
    {
      id: SECTIONS,
      label: 'Export Sections…',
      description: 'Pick the sections to export',
      icon: 'folder',
    },
    {
      id: NEW_PRESET,
      label: 'New Export Preset…',
      description: 'Save what to export, where, and in which format',
      icon: 'add',
    },
  );
  const picked = await services.prompter.pick(choices, {
    title: 'Export',
    placeHolder:
      manifest.exports.length > 0
        ? 'Pick an export preset, or what to export'
        : 'Pick what to export (save an export as a preset to find it here)',
  });
  if (!picked) {
    return;
  }
  if (picked.id === LAST && last) {
    await runAgain(services, project, last);
  } else if (picked.id === SELECTION) {
    await exportAdHoc(services, project, selection, 'Selection');
  } else if (picked.id === SECTIONS) {
    await exportSections(services, project);
  } else if (picked.id === NEW_PRESET) {
    await newPreset(services, project);
  } else if (picked.id.startsWith(PRESET)) {
    await exportPreset(services, project, picked.id.slice(PRESET.length));
  }
}

/** The line under a preset in the quick pick. */
function presetDetail(preset: ExportPreset, selects: string): string {
  return preset.pandoc ? `${selects} · then pandoc` : selects;
}

/** Export Selection: the outline's selected scribbles and sections. */
async function exportSelection(
  services: Services,
  elements: readonly OutlineElement[],
): Promise<void> {
  const exportable = elements.filter(
    (element) => element.kind === 'scribble' || element.kind === 'section',
  );
  const keys = new Set(exportable.map((element) => element.projectKey));
  if (keys.size > 1) {
    throw new UserError(
      'The selected scribbles belong to different projects. Select scribbles and sections of one project to export.',
    );
  }
  const [first] = exportable;
  const project = first && services.outline.provider.project(first);
  if (!project) {
    throw new UserError(
      'Select scribbles or sections in the outline to export.',
    );
  }
  await exportAdHoc(
    services,
    project,
    selectionIds(services, project, exportable),
    'Selection',
  );
}

/** Section and scribble ids of the selected elements of `project`. */
function selectionIds(
  services: Services,
  project: Project,
  elements: readonly OutlineElement[],
): string[] {
  return elements.flatMap((element) => {
    if (services.outline.provider.project(element) !== project) {
      return [];
    }
    if (element.kind === 'scribble') {
      return [element.nodeId];
    }
    return element.kind === 'section' ? [element.sectionId] : [];
  });
}

/** Export Sections…: pick sections, Draft preselected. */
async function exportSections(
  services: Services,
  project: Project,
): Promise<void> {
  const picked = await pickSections(services, project, 'Export Sections');
  if (!picked) {
    return;
  }
  await exportAdHoc(
    services,
    project,
    picked.map((choice) => choice.id),
    picked.map((choice) => choice.label).join(', '),
  );
}

/**
 * Asks for sections to export, Draft preselected and the Trash left out.
 * Undefined when the writer cancels or picks none.
 */
async function pickSections(
  services: Services,
  project: Project,
  title: string,
): Promise<Choice[] | undefined> {
  const sections = (project.manifest?.sections ?? []).filter(
    (section) => section.kind !== 'trash',
  );
  const preselected = defaultSection(sections)?.id;
  const picked = await services.prompter.pickMany(
    sections.map((section) => ({
      id: section.id,
      label: section.title,
      description: `${section.folder}/`,
      current: section.id === preselected,
    })),
    { title, placeHolder: 'Pick the sections to export' },
  );
  return picked && picked.length > 0 ? picked : undefined;
}

/**
 * New Export Preset…: asks the name, the sections and the format, saves the
 * preset in the manifest and runs it. Its file is named after the preset.
 */
async function newPreset(services: Services, project: Project): Promise<void> {
  const exports = project.manifest?.exports ?? [];
  const typed = await services.prompter.input({
    title: 'New Export Preset',
    prompt: 'Name of the export preset',
    placeHolder: 'Full manuscript',
    validateInput: (value) => presetNameProblem(value, exports),
  });
  if (typed === undefined) {
    return;
  }
  const name = typed.trim();
  const title = `New Export Preset '${name}'`;
  const sections = await pickSections(services, project, title);
  if (!sections) {
    return;
  }
  // Another preset's file is not this one's to overwrite.
  const taken = new Set(
    exports.map((preset) => preset.output.split('/').pop() ?? ''),
  );
  const output = `${EXPORTS_FOLDER}/${uniqueFileName(slugify(name), taken)}`;
  const format = await pickFormat(services, output, title);
  if (!format) {
    return;
  }
  const preset = presetFor({
    name,
    select: sections.map((choice) => choice.id),
    output,
  });
  if (format !== MARKDOWN_ONLY) {
    preset.pandoc = formatStep(output, format);
  }
  if (await savePreset(services, project, preset)) {
    await exportPreset(services, project, preset.name);
  }
}

/** An export without a preset: asks for the format and the file's name. */
async function exportAdHoc(
  services: Services,
  project: Project,
  select: string[],
  label: string,
): Promise<void> {
  const title = `Export ${label}`;
  const suggestion = slugify(project.title);
  const format = await pickFormat(services, exportOutput(suggestion), title);
  if (!format) {
    return;
  }
  const fileOf = (path: string) =>
    vscode.Uri.joinPath(project.folder.uri, ...path.split('/'));
  const name = await services.prompter.input({
    title,
    prompt: `Name of the file in ${EXPORTS_FOLDER}/`,
    value: suggestion,
    validateInput: async (value) => {
      const problem = exportNameProblem(value);
      if (problem) {
        return problem;
      }
      const markdown = exportOutput(value);
      const made =
        format === MARKDOWN_ONLY ? markdown : formatOutput(markdown, format);
      for (const path of new Set([made, markdown])) {
        if (await exists(fileOf(path))) {
          return {
            message: `${path} is there already. This export replaces it.`,
            severity: vscode.InputBoxValidationSeverity.Info,
          };
        }
      }
      return undefined;
    },
  });
  if (name === undefined) {
    return;
  }
  const relative = exportOutput(name);
  const request: ExportRequest = {
    label,
    select,
    output: fileOf(relative),
    relative,
    options: {},
    ...(format === MARKDOWN_ONLY
      ? {}
      : { pandoc: formatStep(relative, format) }),
  };
  await runExport(services, project, request);
  rememberLast(project, request);
}

/** Runs the preset `name` from the project's manifest. */
async function exportPreset(
  services: Services,
  project: Project,
  name: string,
): Promise<void> {
  const preset = project.manifest?.exports.find((p) => p.name === name);
  if (!preset) {
    throw new UserError(
      `There is no export preset '${name}' in ${MANIFEST_FILE} anymore.`,
      [
        {
          title: 'Edit Export Presets',
          run: () =>
            vscode.commands.executeCommand('scribbler.editExportPresets'),
        },
      ],
    );
  }
  const request = presetRequest(project, preset);
  const outside = outsideExports(preset);
  if (outside !== undefined) {
    throw new UserError(
      `The export preset '${name}' writes to ${outside}, but every export goes into ${EXPORTS_FOLDER}/.`,
      [
        {
          title: `Use ${EXPORTS_FOLDER}/ for All Presets`,
          run: async () => {
            if (await usePresetsInExports(services, project)) {
              await exportPreset(services, project, name);
            }
          },
        },
        { title: 'Open scribbler.yaml', run: () => openManifest(project) },
      ],
    );
  }
  await runExport(services, project, request);
  rememberLast(project, request);
}

/**
 * Points every preset that writes elsewhere (older ones went to `build/`)
 * at the exports folder, in the manifest. The files they made stay where
 * they are. Returns whether the manifest was saved.
 */
async function usePresetsInExports(
  services: Services,
  project: Project,
): Promise<boolean> {
  const saved = await project.run(() =>
    applyEdit(services.manager, project, ({ manifest }) => ({
      manifest: {
        ...manifest,
        exports: movePresetsToExports(manifest.exports),
      },
    })),
  );
  if (saved) {
    showStatus(`The export presets now write to ${EXPORTS_FOLDER}/`);
  }
  return saved === true;
}

/** The request for a preset; refuses an output outside the project. */
export function presetRequest(
  project: Project,
  preset: ExportPreset,
): ExportRequest {
  const relative = normalizeOutput(preset.output);
  const problem =
    relative === undefined
      ? undefined
      : presetOutputProblem(preset.name, relative);
  if (problem) {
    throw new UserError(problem, [
      { title: 'Open scribbler.yaml', run: () => openManifest(project) },
    ]);
  }
  if (relative === undefined) {
    throw new UserError(
      `The output of the export preset '${preset.name}' must be a path inside the project folder, such as exports/book.md.`,
      [{ title: 'Open scribbler.yaml', run: () => openManifest(project) }],
    );
  }
  return {
    label: preset.name,
    presetName: preset.name,
    select: [...preset.select],
    output: vscode.Uri.joinPath(project.folder.uri, ...relative.split('/')),
    relative,
    options: presetOptions(preset),
    ...(preset.pandoc ? { pandoc: { args: [...preset.pandoc.args] } } : {}),
  };
}

/** Run Last Export Again: a preset is read again from the manifest. */
async function runAgain(
  services: Services,
  project: Project,
  last: ExportRequest,
): Promise<void> {
  if (last.presetName !== undefined) {
    await exportPreset(services, project, last.presetName);
    return;
  }
  await runExport(services, project, last);
}

/** The 1-based line of `exports:` in the manifest, if there is one. */
async function exportsLine(project: Project): Promise<number | undefined> {
  const document = await vscode.workspace.openTextDocument(project.manifestUri);
  const index = document
    .getText()
    .split(/\r?\n/)
    .findIndex((line) => line.startsWith('exports:'));
  return index >= 0 ? index + 1 : undefined;
}
