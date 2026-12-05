import * as vscode from 'vscode';
import { isReservedId } from '../../core/manifest';
import { unknownIds } from '../../core/metadata';
import { MANIFEST_FILE } from '../project/project';
import type { ProjectManager } from '../project/projectManager';

const SOURCE = 'Scribbles';
const CODES = { status: 'unknown-status', label: 'unknown-label' } as const;

/**
 * Warns about status and label ids in a scribble's front matter that the
 * manifest does not list, on the line of the key.
 */
export class MetaDiagnostics implements vscode.Disposable {
  private readonly collection =
    vscode.languages.createDiagnosticCollection('scribbles-metadata');
  private readonly subscription: vscode.Disposable;
  /** What each file's warnings were made from, by uri. */
  private readonly inputs = new Map<string, string>();

  constructor(private readonly manager: ProjectManager) {
    this.subscription = manager.onDidChange(() => this.update());
    this.update();
  }

  dispose(): void {
    this.subscription.dispose();
    this.collection.dispose();
  }

  /**
   * Brings the warnings up to date. Only files whose status, label or key
   * lines changed, or all files of a project whose lists changed, get new
   * warnings: every pause in typing reloads the project.
   */
  update(): void {
    const seen = new Set<string>();
    for (const project of this.manager.list()) {
      const manifest = project.manifest;
      if (!manifest) {
        continue;
      }
      const lists = JSON.stringify([
        manifest.statuses.map(({ id }) => id),
        manifest.labels.map(({ id }) => id),
      ]);
      for (const scribble of project.scribbles.values()) {
        const uri = scribble.uri.toString();
        seen.add(uri);
        const inputs = JSON.stringify([
          lists,
          scribble.meta.status,
          scribble.meta.label,
          scribble.keyLines.status,
          scribble.keyLines.label,
        ]);
        if (this.inputs.get(uri) === inputs) {
          continue;
        }
        this.inputs.set(uri, inputs);
        this.collection.set(
          scribble.uri,
          unknownIds(scribble.meta, manifest).map(({ key, id }) => {
            const line = scribble.keyLines[key] ?? 0;
            const diagnostic = new vscode.Diagnostic(
              new vscode.Range(line, 0, line, Number.MAX_SAFE_INTEGER),
              `Unknown ${key} '${id}': it is not in the ${key === 'status' ? 'statuses' : 'labels'} of ${MANIFEST_FILE}, so the scribble inherits its ${key}.`,
              vscode.DiagnosticSeverity.Warning,
            );
            diagnostic.source = SOURCE;
            diagnostic.code = CODES[key];
            return diagnostic;
          }),
        );
      }
    }
    for (const uri of [...this.inputs.keys()]) {
      if (!seen.has(uri)) {
        this.inputs.delete(uri);
        this.collection.delete(vscode.Uri.parse(uri));
      }
    }
  }
}

/** Quick fixes for unknown ids: add the id to the manifest, or remove it. */
export class MetaCodeActions implements vscode.CodeActionProvider {
  static readonly kinds = [vscode.CodeActionKind.QuickFix];

  constructor(private readonly manager: ProjectManager) {}

  provideCodeActions(
    document: vscode.TextDocument,
    _range: vscode.Range,
    context: vscode.CodeActionContext,
  ): vscode.CodeAction[] {
    const project = this.manager.projectFor(document.uri);
    const scribble = project?.findByUri(document.uri);
    if (!project || !scribble) {
      return [];
    }
    return context.diagnostics.flatMap((diagnostic) => {
      if (diagnostic.source !== SOURCE) {
        return [];
      }
      const key =
        diagnostic.code === CODES.status
          ? 'status'
          : diagnostic.code === CODES.label
            ? 'label'
            : undefined;
      const id = key && scribble.meta[key];
      if (!key || !id) {
        return [];
      }
      const actions: vscode.CodeAction[] = [];
      // A reserved id cannot go into the manifest; it can only go away.
      if (!isReservedId(id)) {
        const add = new vscode.CodeAction(
          `Add ${key} '${id}' to the project`,
          vscode.CodeActionKind.QuickFix,
        );
        add.diagnostics = [diagnostic];
        add.isPreferred = true;
        add.command = {
          command: 'scribbles.addMetaId',
          title: add.title,
          arguments: [project.key, key, id],
        };
        actions.push(add);
      }
      const remove = new vscode.CodeAction(
        `Remove ${key} '${id}' from this scribble`,
        vscode.CodeActionKind.QuickFix,
      );
      remove.diagnostics = [diagnostic];
      remove.command = {
        command: 'scribbles.removeMetaKey',
        title: remove.title,
        arguments: [document.uri, key],
      };
      actions.push(remove);
      return actions;
    });
  }
}
