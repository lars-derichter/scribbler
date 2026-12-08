import * as vscode from 'vscode';
import {
  CREATE_LINKED_COMMAND,
  LinkCodeActions,
  LinkDiagnostics,
} from '../links/linkDiagnostics';
import { UserError } from '../notify';
import { registerCommand, type Services } from '../services';
import { createScribble } from './scribbleCommands';

/** Registers the wikilink warnings, their quick fixes and their commands. */
export function registerLinkCommands(services: Services): void {
  const { context, manager } = services;
  context.subscriptions.push(
    new LinkDiagnostics(manager),
    vscode.languages.registerCodeActionsProvider(
      LinkCodeActions.selector,
      new LinkCodeActions(manager, services.outline),
      { providedCodeActionKinds: LinkCodeActions.kinds },
    ),
  );
  registerCommand(
    services,
    CREATE_LINKED_COMMAND,
    async (projectKey, holderId, title) => {
      const project =
        typeof projectKey === 'string' ? manager.get(projectKey) : undefined;
      if (!project?.manifest || typeof title !== 'string') {
        throw new UserError('The project of this link is no longer open.');
      }
      return createScribble(
        services,
        project,
        typeof holderId === 'string'
          ? { kind: 'scribble', id: holderId }
          : undefined,
        false,
        title,
      );
    },
  );
}
