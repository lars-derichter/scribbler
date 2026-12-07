import * as vscode from 'vscode';
import {
  type CompositeError,
  describeCompositeError,
  parseComposite,
} from '../../core/composite';
import type { ProjectManager } from '../project/projectManager';
import type { CompositeFileSystem } from './compositeFileSystem';
import { titleOf } from './compositeFileSystem';
import {
  COMPOSITE_SCHEME,
  isComposite,
  parseCompositeUri,
} from './compositeUri';

/** How long after typing the markers are checked. */
const DELAY_MS = 150;

/**
 * Checks the markers of Scrivenings views while you type: an Error
 * diagnostic on the line of every damaged marker, with quick fixes to
 * restore it (where the parser knows where it goes) or to revert the view.
 */
export class CompositeGuard
  implements vscode.CodeActionProvider, vscode.Disposable
{
  static readonly kinds = [vscode.CodeActionKind.QuickFix];
  private readonly diagnostics = vscode.languages.createDiagnosticCollection(
    'scribbles-scrivenings',
  );
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly manager: ProjectManager,
    private readonly files: CompositeFileSystem,
  ) {
    this.disposables.push(
      this.diagnostics,
      vscode.workspace.onDidOpenTextDocument((document) =>
        this.queue(document),
      ),
      vscode.workspace.onDidChangeTextDocument(({ document }) =>
        this.queue(document),
      ),
      vscode.workspace.onDidSaveTextDocument((document) =>
        this.queue(document),
      ),
      vscode.workspace.onDidCloseTextDocument((document) => {
        if (isComposite(document.uri)) {
          const key = document.uri.toString();
          clearTimeout(this.timers.get(key));
          this.timers.delete(key);
          this.diagnostics.delete(document.uri);
        }
      }),
      vscode.languages.registerCodeActionsProvider(
        { scheme: COMPOSITE_SCHEME },
        this,
        { providedCodeActionKinds: CompositeGuard.kinds },
      ),
    );
    for (const document of vscode.workspace.textDocuments) {
      this.queue(document);
    }
  }

  dispose(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    vscode.Disposable.from(...this.disposables).dispose();
  }

  private queue(document: vscode.TextDocument): void {
    if (!isComposite(document.uri)) {
      return;
    }
    const key = document.uri.toString();
    clearTimeout(this.timers.get(key));
    this.timers.set(
      key,
      setTimeout(() => {
        this.timers.delete(key);
        if (!document.isClosed) {
          this.check(document);
        }
      }, DELAY_MS),
    );
  }

  /** The marker problems of a view, by the scribbles it should show. */
  private errors(document: vscode.TextDocument): CompositeError[] {
    const expected = this.files.expectedOf(document.uri);
    if (!expected) {
      return [];
    }
    const base = new Map(expected.segments.map((s) => [s.id, s.text]));
    const result = parseComposite(document.getText(), expected.ids, base);
    return result.ok ? [] : result.errors;
  }

  private title(document: vscode.TextDocument): (id: string) => string {
    const key = parseCompositeUri(document.uri);
    const project = key && this.manager.get(key.projectKey);
    return (id) => (project ? titleOf(project, id) : id);
  }

  /** Sets the diagnostics of a view now. */
  check(document: vscode.TextDocument): void {
    const title = this.title(document);
    this.diagnostics.set(
      document.uri,
      this.errors(document).map((error) => {
        const line = Math.min(error.line, document.lineCount - 1);
        const diagnostic = new vscode.Diagnostic(
          document.lineAt(line).range,
          describeCompositeError(error, title),
          vscode.DiagnosticSeverity.Error,
        );
        diagnostic.source = 'Scribbler';
        diagnostic.code = error.kind;
        return diagnostic;
      }),
    );
  }

  provideCodeActions(
    document: vscode.TextDocument,
    _range: vscode.Range,
    context: vscode.CodeActionContext,
  ): vscode.CodeAction[] {
    const ours = context.diagnostics.filter(
      (diagnostic) => diagnostic.source === 'Scribbler',
    );
    if (ours.length === 0) {
      return [];
    }
    const errors = this.errors(document);
    const actions: vscode.CodeAction[] = [];
    for (const diagnostic of ours) {
      const error = errors.find(
        (candidate) =>
          Math.min(candidate.line, document.lineCount - 1) ===
            diagnostic.range.start.line && candidate.kind === diagnostic.code,
      );
      const fix = error?.fix;
      if (!fix) {
        continue;
      }
      const action = new vscode.CodeAction(
        'Restore marker',
        vscode.CodeActionKind.QuickFix,
      );
      const edit = new vscode.WorkspaceEdit();
      if (fix.replace) {
        edit.replace(document.uri, document.lineAt(fix.line).range, fix.text);
      } else {
        edit.insert(
          document.uri,
          new vscode.Position(fix.line, 0),
          `${fix.text}\n`,
        );
      }
      action.edit = edit;
      action.diagnostics = [diagnostic];
      action.isPreferred = true;
      actions.push(action);
    }
    const revert = new vscode.CodeAction(
      'Revert Scrivenings',
      vscode.CodeActionKind.QuickFix,
    );
    revert.command = {
      command: 'scribbler.revertScrivenings',
      title: 'Revert Scrivenings',
      arguments: [document.uri],
    };
    revert.diagnostics = ours;
    actions.push(revert);
    return actions;
  }
}
