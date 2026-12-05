import * as vscode from 'vscode';
import { DEFAULT_STATUS_ICON } from '../../core/manifest';
import { nextLabelColor } from '../../core/metadata';
import { showStatus, UserError } from '../notify';
import { writeFrontMatter } from '../metadata/frontMatterWriter';
import { MetaCodeActions, MetaDiagnostics } from '../metadata/metaDiagnostics';
import { applyEdit } from '../project/transaction';
import { registerCommand, type Services } from '../services';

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
  if (!project || typeof id !== 'string' || id === '') {
    return;
  }
  const added = await project.run(() =>
    applyEdit(services.manager, project, ({ manifest }) => {
      if (key === 'status') {
        if (manifest.statuses.some((status) => status.id === id)) {
          return undefined;
        }
        return {
          manifest: {
            ...manifest,
            statuses: [
              ...manifest.statuses,
              { id, label: id, icon: DEFAULT_STATUS_ICON },
            ],
          },
        };
      }
      if (key === 'label') {
        if (manifest.labels.some((label) => label.id === id)) {
          return undefined;
        }
        return {
          manifest: {
            ...manifest,
            labels: [
              ...manifest.labels,
              { id, label: id, color: nextLabelColor(manifest.labels) },
            ],
          },
        };
      }
      return undefined;
    }),
  );
  if (added) {
    showStatus(`Added ${String(key)} '${id}' to the project`);
  }
}
