import * as vscode from 'vscode';
import type { Section } from '../../core/manifest';
import { indent, moveDown, moveUp, outdent } from '../../core/tree';
import { UserError } from '../notify';
import { applyEdit } from '../project/transaction';
import { registerCommand, type Services } from '../services';

type Reorder = (
  sections: readonly Section[],
  ids: readonly string[],
) => Section[];

/** Command, tree operation, and the section command for a selected section. */
const COMMANDS: [string, Reorder, string | undefined][] = [
  ['scribbles.moveUp', moveUp, 'scribbles.moveSectionUp'],
  ['scribbles.moveDown', moveDown, 'scribbles.moveSectionDown'],
  ['scribbles.indent', indent, undefined],
  ['scribbles.outdent', outdent, undefined],
];

export function registerOrderCommands(services: Services): void {
  for (const [id, reorder, sectionCommand] of COMMANDS) {
    registerCommand(services, id, async (arg, args) => {
      // Alt+Up and Alt+Down on a section move the section.
      const [first] = services.outline.targets(arg, args);
      if (first?.kind === 'section') {
        if (!sectionCommand) {
          throw new UserError('Sections cannot be indented or outdented.');
        }
        await vscode.commands.executeCommand(sectionCommand, first);
        return;
      }
      await reorderSelection(services, reorder, arg, args);
    });
  }
}

/**
 * Moves the selected scribbles within the outline. Reordering never moves
 * files between folders, so only the manifest changes.
 */
async function reorderSelection(
  services: Services,
  reorder: Reorder,
  arg: unknown,
  args: unknown,
): Promise<void> {
  const elements = services.outline.scribbleTargets(arg, args);
  const [first] = elements;
  const project = first && services.outline.provider.project(first);
  if (!first || !project) {
    throw new UserError('Select the scribbles to move in the outline.');
  }
  const ids = elements
    .filter((element) => element.projectKey === first.projectKey)
    .map((element) => element.nodeId);
  await project.run(() =>
    applyEdit(services.manager, project, (state) => {
      const sections = reorder(state.manifest.sections, ids);
      return sections === state.manifest.sections
        ? undefined
        : { manifest: { ...state.manifest, sections } };
    }),
  );
}
