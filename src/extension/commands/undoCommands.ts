import { showStatus, UserError } from '../notify';
import { pickProject, registerCommand, type Services } from '../services';
import { selectQuietly, UNDO_COMMAND } from './structure';

export function registerUndoCommands(services: Services): void {
  // The Undo button passes the project and the operation it belongs to;
  // the palette passes nothing.
  registerCommand(services, UNDO_COMMAND, async (key, id) => {
    const project =
      typeof key === 'string'
        ? services.manager.get(key)
        : await pickProject(services);
    if (!project) {
      throw new UserError('There is no Scribbler project in this workspace.');
    }
    const snapshot = await services.undo.undo(
      services.manager,
      project,
      typeof id === 'number' ? id : undefined,
    );
    showStatus(
      snapshot.kind === 'split'
        ? `Undid the split of '${snapshot.title}'`
        : snapshot.kind === 'merge'
          ? `Undid the merge into '${snapshot.title}'`
          : snapshot.kind === 'review'
            ? `Undid ${snapshot.title}`
            : `Undid the import into ${snapshot.title}`,
    );
    if (snapshot.nodeId !== undefined) {
      await selectQuietly(services, project, snapshot.nodeId);
    }
  });
}
