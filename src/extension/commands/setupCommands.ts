import * as vscode from 'vscode';
import { DEFAULT_WRAP, WRAP_COLUMNS } from '../../core/manifest';
import { showStatus } from '../notify';
import { applyEdit } from '../project/transaction';
import { writeWrapWidth } from '../project/wrapWidth';
import { pickProject, registerCommand, type Services } from '../services';
import type { Project } from '../project/project';
import {
  changeFont,
  moveWrapColumn,
  removeWritingSetup,
  runWritingSetup,
} from '../setup/writingSetup';

export function registerSetupCommands(services: Services): void {
  registerCommand(services, 'scribbler.setWrapWidth', (arg) =>
    setWrapWidth(services, arg),
  );
  registerCommand(services, 'scribbler.changeFont', async (arg) => {
    const project = await projectOf(services, arg);
    if (project) {
      await changeFont(services, project);
    }
  });
  registerCommand(
    services,
    'scribbler.setUpWritingEnvironment',
    async (arg) => {
      const project = await projectOf(services, arg);
      if (project) {
        await runWritingSetup(services, project);
      }
    },
  );
  registerCommand(services, 'scribbler.removeWritingSetup', async (arg) => {
    const project = await projectOf(services, arg);
    if (project) {
      await removeWritingSetup(project);
    }
  });
}

/**
 * The project a setup command acts on: the folder `arg` names (a message
 * button passes one), the outline's target, the active editor's, or a pick.
 */
async function projectOf(
  services: Services,
  arg: unknown,
): Promise<Project | undefined> {
  if (arg instanceof vscode.Uri) {
    return services.manager.get(arg.toString());
  }
  const [element] = services.outline.targets(arg);
  return pickProject(services, element);
}

/**
 * Asks for the width scribbles are hard-wrapped at, and writes it to
 * `scribbler.yaml` and `.editorconfig`.
 */
async function setWrapWidth(services: Services, arg: unknown): Promise<void> {
  const [element] = services.outline.targets(arg);
  const project = await pickProject(services, element);
  if (!project) {
    return;
  }
  const current = project.manifest?.wrap;
  const answer = await services.prompter.input({
    title: 'Set Wrap Width',
    prompt: 'Columns to wrap scribbles at',
    placeHolder: String(DEFAULT_WRAP),
    value: String(current ?? DEFAULT_WRAP),
    validateInput: (value) => {
      const width = Number(value.trim());
      return Number.isInteger(width) &&
        width >= WRAP_COLUMNS.min &&
        width <= WRAP_COLUMNS.max
        ? undefined
        : `Enter a whole number from ${WRAP_COLUMNS.min} to ${WRAP_COLUMNS.max}.`;
    },
  });
  if (answer === undefined) {
    return;
  }
  const width = Number(answer.trim());
  await project.run(() =>
    applyEdit(services.manager, project, ({ manifest }) =>
      manifest.wrap === width
        ? undefined
        : { manifest: { ...manifest, wrap: width } },
    ),
  );
  await writeWrapWidth(project.folder.uri, width);
  await moveWrapColumn(project, width);
  showStatus(`Scribbles wrap at ${width} columns`);
}
