import * as vscode from 'vscode';
import type { Choice } from '../../core/choices';
import {
  defaultOutput,
  normalizeOutput,
  outputProblem,
  presetOutputProblem,
} from '../../core/exportPaths';
import {
  describeSelection,
  formatStep,
  PANDOC_FORMATS,
  type PandocFormat,
  presetFor,
  presetNameProblem,
  presetOptions,
} from '../../core/exportPresets';
import { slugify } from '../../core/slug';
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
import { exists, isInside, realRelative } from '../fsUtil';
import { UserError } from '../notify';
import type { OutlineElement } from '../outline/outlineProvider';
import { MANIFEST_FILE, type Project } from '../project/project';
import { openManifest } from '../project/projectManager';
import { pickProject, registerCommand, type Services } from '../services';

const LAST = '$last';
const SELECTION = '$selection';
const SECTIONS = '$sections';
const PRESET = 'preset:';
const NEW_PRESET = '$newPreset';

export function registerExportCommands(services: Services): void {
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
 * New Export Preset…: asks the name, the sections, the output and the
 * format, saves the preset in the manifest and runs it.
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
  const typedOutput = await services.prompter.input({
    title,
    prompt: 'The markdown file to write, in the project folder',
    value: `build/${slugify(name)}.md`,
    validateInput: (value) => newOutputProblem(project, name, value),
  });
  const output = typedOutput && normalizeOutput(typedOutput);
  if (output === undefined) {
    return;
  }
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

/** Why New Export Preset can't write to `value`, as typed. */
function newOutputProblem(
  project: Project,
  name: string,
  value: string,
): string | undefined {
  const output = normalizeOutput(value);
  if (output === undefined) {
    return 'Choose a path inside the project folder, such as build/book.md.';
  }
  return (
    presetOutputProblem(name, output) ??
    (project.manifest && outputProblem(output, project.manifest))
  );
}

/** An export without a preset: asks where to write it. */
async function exportAdHoc(
  services: Services,
  project: Project,
  select: string[],
  label: string,
): Promise<void> {
  const folder = project.folder.uri;
  const suggestion = defaultOutput(project.title);
  const format = await pickFormat(services, suggestion, `Export ${label}`);
  if (!format) {
    return;
  }
  const suggested = vscode.Uri.joinPath(folder, ...suggestion.split('/'));
  // The macOS save dialog ignores a suggested folder that does not exist
  // and opens somewhere else: make build/ first, and take it away again
  // when the export does not go there and it is still empty.
  const made = await makeFolder(vscode.Uri.joinPath(suggested, '..'));
  let output: vscode.Uri | undefined;
  try {
    output = await services.prompter.saveFile({
      title: `Export ${label}`,
      saveLabel: 'Export',
      defaultUri: suggested,
      filters: { Markdown: ['md'] },
    });
  } finally {
    if (made && !(output && isInside(output, made))) {
      await removeIfEmpty(made);
    }
  }
  if (!output) {
    return;
  }
  const request: ExportRequest = {
    label,
    select,
    output,
    options: {},
  };
  const relative = await realRelative(output, folder);
  if (relative !== undefined) {
    request.relative = relative;
  }
  if (format !== MARKDOWN_ONLY) {
    const markdown =
      relative === undefined ? undefined : normalizeOutput(relative);
    if (markdown === undefined) {
      throw new UserError(
        `Pandoc makes the ${formatName(format)} only from an export inside the project folder. Export to a path such as ${suggestion} instead.`,
      );
    }
    request.pandoc = formatStep(markdown, format);
  }
  await runExport(services, project, request);
  rememberLast(project, request);
}

/** A format's name after "the": `Word document`, `PDF`. */
function formatName(format: PandocFormat): string {
  const label = PANDOC_FORMATS.find((entry) => entry.id === format)?.label;
  return format === 'pdf' ? 'PDF' : (label ?? format);
}

/** Creates `folder` when nothing is there; returns it when it did. */
async function makeFolder(folder: vscode.Uri): Promise<vscode.Uri | undefined> {
  if (await exists(folder)) {
    return undefined;
  }
  try {
    await vscode.workspace.fs.createDirectory(folder);
    return folder;
  } catch {
    // The dialog then opens where it likes: no worse than before.
    return undefined;
  }
}

/** Deletes `folder` when it holds nothing. */
async function removeIfEmpty(folder: vscode.Uri): Promise<void> {
  try {
    const entries = await vscode.workspace.fs.readDirectory(folder);
    if (entries.length === 0) {
      await vscode.workspace.fs.delete(folder);
    }
  } catch {
    // Gone already, or not ours to tidy.
  }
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
  await runExport(services, project, request);
  rememberLast(project, request);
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
      `The output of the export preset '${preset.name}' must be a path inside the project folder, such as build/book.md.`,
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
