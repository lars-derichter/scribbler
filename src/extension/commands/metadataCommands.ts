import * as vscode from 'vscode';
import {
  type Choice,
  type ChoiceTarget,
  INHERIT,
  labelChoices,
  labelIdFor,
  NEW_LABEL,
  statusChoices,
} from '../../core/choices';
import {
  DEFAULT_STATUS_ICON,
  isReservedId,
  type Manifest,
} from '../../core/manifest';
import { LABEL_COLORS, nextLabelColor } from '../../core/metadata';
import { parseTarget } from '../../core/wordTarget';
import { showStatus, UserError } from '../notify';
import { writeFrontMatter } from '../metadata/frontMatterWriter';
import {
  addLabel,
  setMetaKey,
  toggleIncludeFor,
} from '../metadata/metaActions';
import { MetaCodeActions, MetaDiagnostics } from '../metadata/metaDiagnostics';
import { MANIFEST_FILE, type Project } from '../project/project';
import { openManifest } from '../project/projectManager';
import { applyEdit } from '../project/transaction';
import { pickProject, registerCommand, type Services } from '../services';

export function registerMetadataCommands(services: Services): void {
  const { context, manager } = services;

  context.subscriptions.push(
    new MetaDiagnostics(manager),
    vscode.languages.registerCodeActionsProvider(
      { scheme: 'file', language: 'markdown' },
      new MetaCodeActions(manager),
      { providedCodeActionKinds: MetaCodeActions.kinds },
    ),
  );

  registerCommand(services, 'scribbles.setStatus', (arg, args) =>
    setStatus(services, arg, args),
  );
  registerCommand(services, 'scribbles.setLabel', (arg, args) =>
    setLabel(services, arg, args),
  );
  registerCommand(services, 'scribbles.toggleInclude', async (arg, args) => {
    const { project, ids } = metaTargets(services, arg, args);
    await toggleIncludeFor(manager, project, ids);
  });
  registerCommand(services, 'scribbles.editSynopsis', (arg, args) =>
    editSynopsis(services, arg, args),
  );
  registerCommand(services, 'scribbles.setTarget', (arg, args) =>
    setTarget(services, arg, args),
  );
  registerCommand(services, 'scribbles.newLabel', async (arg) => {
    const [element] = services.outline.targets(arg);
    const project = await pickProject(services, element);
    if (!project?.manifest) {
      throw new UserError('There is no Scribbles project in this workspace.');
    }
    return newLabel(services, project as MetaTargets['project']);
  });
  registerCommand(services, 'scribbles.editStatusesAndLabels', async (arg) => {
    const [element] = services.outline.targets(arg);
    const project = await pickProject(services, element);
    if (project) {
      await openManifest(project, await listsLine(project));
    }
  });

  // Quick fixes for unknown ids in front matter (not in the palette).
  registerCommand(services, 'scribbles.addMetaId', (projectKey, key, id) =>
    addMetaId(services, projectKey, key, id),
  );
  registerCommand(services, 'scribbles.removeMetaKey', async (uri, key) => {
    if (!(uri instanceof vscode.Uri) || (key !== 'status' && key !== 'label')) {
      return;
    }
    const project = manager.projectFor(uri);
    const scribble = project?.findByUri(uri);
    if (!project || !scribble) {
      throw new UserError(
        'This file is not a scribble in a Scribbles project.',
      );
    }
    await writeFrontMatter(manager, project, [
      { nodeId: scribble.id, changes: { [key]: undefined } },
    ]);
  });
}

// ---------------------------------------------------------------------------
// Targets

interface MetaTargets {
  project: Project & { manifest: Manifest };
  ids: string[];
}

/**
 * The scribbles a metadata command acts on: the clicked or selected ones
 * in the outline (of the first one's project), else the active editor's
 * scribble. From the palette the selection counts only while the outline
 * is visible.
 */
function metaTargets(
  services: Services,
  arg: unknown,
  args: unknown,
): MetaTargets {
  const elements =
    arg === undefined && !services.outline.treeView.visible
      ? []
      : services.outline.scribbleTargets(arg, args);
  const [first] = elements;
  const fromOutline = first && services.outline.provider.project(first);
  if (first && fromOutline?.manifest) {
    return {
      project: fromOutline as MetaTargets['project'],
      ids: elements
        .filter((element) => element.projectKey === first.projectKey)
        .map((element) => element.nodeId),
    };
  }
  const uri = vscode.window.activeTextEditor?.document.uri;
  const project = uri && services.manager.projectFor(uri);
  const scribble = uri && project?.findByUri(uri);
  if (project?.manifest && scribble) {
    return {
      project: project as MetaTargets['project'],
      ids: [scribble.id],
    };
  }
  throw new UserError(
    'Select scribbles in the outline, or open a scribble in the editor.',
  );
}

function subject(project: Project, ids: readonly string[]): string {
  return ids.length === 1
    ? `"${project.scribbles.get(ids[0] ?? '')?.title ?? ids[0]}"`
    : `${ids.length} scribbles`;
}

function titleOf(project: Project): (id: string) => string {
  return (id) => project.scribbles.get(id)?.title ?? id;
}

function choiceTargets(
  project: Project,
  ids: readonly string[],
  key: 'status' | 'label',
): ChoiceTarget[] {
  const resolver = project.metaResolver();
  return ids.map((id) => ({
    own: project.scribbles.get(id)?.meta[key],
    inherited: resolver?.inherited(id, key) ?? {
      value: undefined,
      source: { kind: 'builtin' },
    },
  }));
}

// ---------------------------------------------------------------------------
// Commands

async function setStatus(
  services: Services,
  arg: unknown,
  args: unknown,
): Promise<void> {
  const { project, ids } = metaTargets(services, arg, args);
  const choice = await services.prompter.pick(
    statusChoices(
      project.manifest.statuses,
      choiceTargets(project, ids, 'status'),
      titleOf(project),
    ),
    {
      title: 'Set Status',
      placeHolder: `Status of ${subject(project, ids)}`,
    },
  );
  if (!choice) {
    return;
  }
  await setMetaKey(
    services.manager,
    project,
    ids,
    'status',
    choice.id === INHERIT ? undefined : choice.id,
  );
}

async function setLabel(
  services: Services,
  arg: unknown,
  args: unknown,
): Promise<void> {
  const { project, ids } = metaTargets(services, arg, args);
  const choice = await services.prompter.pick(
    labelChoices(
      project.manifest.labels,
      choiceTargets(project, ids, 'label'),
      titleOf(project),
    ),
    {
      title: 'Set Label',
      placeHolder: `Label of ${subject(project, ids)}`,
    },
  );
  if (!choice) {
    return;
  }
  let id: string | undefined = choice.id;
  if (choice.id === NEW_LABEL) {
    id = await newLabel(services, project);
    if (id === undefined) {
      return;
    }
  }
  await setMetaKey(
    services.manager,
    project,
    ids,
    'label',
    id === INHERIT ? undefined : id,
  );
}

async function editSynopsis(
  services: Services,
  arg: unknown,
  args: unknown,
): Promise<void> {
  const { project, ids } = metaTargets(services, arg, args);
  const id = ids[0] ?? '';
  const scribble = project.scribbles.get(id);
  if (!scribble) {
    return;
  }
  // An input box is one line; a synopsis written over several lines in
  // the front matter is shown joined, and only written back when edited.
  const shown = (scribble.meta.synopsis ?? '').replace(/\s*\n\s*/g, ' ');
  const synopsis = await services.prompter.input({
    title: 'Edit Synopsis',
    prompt: `A sentence or two about ${subject(project, [id])}. Leave it empty to remove the synopsis.`,
    placeHolder: 'Anna finds the letter and decides to leave.',
    value: shown,
  });
  if (synopsis === undefined || synopsis === shown) {
    return;
  }
  await setMetaKey(
    services.manager,
    project,
    [id],
    'synopsis',
    synopsis.trim() === '' ? undefined : synopsis.trim(),
  );
}

async function setTarget(
  services: Services,
  arg: unknown,
  args: unknown,
): Promise<void> {
  const { project, ids } = metaTargets(services, arg, args);
  const targets = new Set(
    ids.map((id) => project.scribbles.get(id)?.meta.target),
  );
  const [current] = targets;
  const text = await services.prompter.input({
    title: 'Set Word Target',
    prompt: `Word target for ${subject(project, ids)}. Leave it empty to remove the target.`,
    placeHolder: '1500',
    value: targets.size === 1 && current !== undefined ? String(current) : '',
    validateInput: (value) => {
      const result = parseTarget(value);
      return result.ok ? undefined : result.error;
    },
  });
  if (text === undefined) {
    return;
  }
  const result = parseTarget(text);
  if (!result.ok) {
    return;
  }
  await setMetaKey(
    services.manager,
    project,
    ids,
    'target',
    result.value ?? undefined,
  );
}

/** Asks for a name and a colour and adds the label; returns its id. */
async function newLabel(
  services: Services,
  project: Project & { manifest: Manifest },
): Promise<string | undefined> {
  const name = await services.prompter.input({
    title: 'New Label',
    prompt: 'Name of the label, for example a point-of-view character',
    placeHolder: 'POV Anna',
    validateInput: (value) => {
      if (value.trim() === '') {
        return 'Enter a name for the label.';
      }
      const taken = project.manifest.labels.some(
        (label) => label.label.toLowerCase() === value.trim().toLowerCase(),
      );
      return taken ? 'There is a label with this name already.' : undefined;
    },
  });
  if (name === undefined || name.trim() === '') {
    return undefined;
  }
  const suggested = nextLabelColor(project.manifest.labels);
  const colors: Choice[] = LABEL_COLORS.map((color) => ({
    id: color,
    label: colorName(color),
    icon: 'circle-filled',
    color,
    ...(color === suggested ? { current: true } : {}),
  }));
  const color = await services.prompter.pick(colors, {
    title: 'New Label',
    placeHolder: `Colour of "${name.trim()}"`,
  });
  if (!color) {
    return undefined;
  }
  const id = await addLabel(services.manager, project, {
    id: labelIdFor(name, project.manifest.labels),
    label: name.trim(),
    color: color.id,
  });
  showStatus(`Added label "${name.trim()}"`);
  return id;
}

/** `charts.red` as "Red". */
function colorName(color: string): string {
  const name = color.split('.').pop() ?? color;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** The 1-based line of `statuses:` (else `labels:`) in the manifest. */
async function listsLine(project: Project): Promise<number | undefined> {
  const document = await vscode.workspace.openTextDocument(project.manifestUri);
  const lines = document.getText().split(/\r?\n/);
  for (const key of ['statuses', 'labels']) {
    const index = lines.findIndex((line) => line.startsWith(`${key}:`));
    if (index >= 0) {
      return index + 1;
    }
  }
  return undefined;
}

/** Adds a status or label with `id` to the project's manifest. */
async function addMetaId(
  services: Services,
  projectKey: unknown,
  key: unknown,
  id: unknown,
): Promise<void> {
  const project =
    typeof projectKey === 'string'
      ? services.manager.get(projectKey)
      : undefined;
  if (!project || typeof id !== 'string' || id === '' || isReservedId(id)) {
    return;
  }
  if (key === 'label') {
    const color = nextLabelColor(project.manifest?.labels ?? []);
    await addLabel(services.manager, project, { id, label: id, color });
    showStatus(`Added label '${id}' to the project`);
    return;
  }
  if (key !== 'status') {
    return;
  }
  const added = await project.run(() =>
    applyEdit(services.manager, project, ({ manifest }) =>
      manifest.statuses.some((status) => status.id === id)
        ? undefined
        : {
            manifest: {
              ...manifest,
              statuses: [
                ...manifest.statuses,
                { id, label: id, icon: DEFAULT_STATUS_ICON },
              ],
            },
          },
    ),
  );
  if (added) {
    showStatus(`Added status '${id}' to ${MANIFEST_FILE}`);
  }
}
