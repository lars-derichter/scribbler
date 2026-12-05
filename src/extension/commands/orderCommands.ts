import type { Section } from '../../core/manifest';
import { indent, moveDown, moveUp, outdent } from '../../core/tree';
import { UserError } from '../notify';
import { applyEdit } from '../project/transaction';
import { registerCommand, type Services } from '../services';

type Reorder = (
  sections: readonly Section[],
  ids: readonly string[],
) => Section[];

const COMMANDS: [string, Reorder][] = [
  ['scribbles.moveUp', moveUp],
  ['scribbles.moveDown', moveDown],
  ['scribbles.indent', indent],
  ['scribbles.outdent', outdent],
];

export function registerOrderCommands(services: Services): void {
  for (const [id, reorder] of COMMANDS) {
    registerCommand(services, id, (arg, args) =>
      reorderSelection(services, reorder, arg, args),
    );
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
