import * as vscode from 'vscode';
import type { ProjectManager } from '../project/projectManager';
import type { GitFeature } from './gitFeature';

/** The scheme of read-only earlier versions of a project's files. */
export const VERSION_SCHEME = 'scribbles-git';

/** Which file in which commit a version uri stands for. */
export interface VersionRef {
  projectKey: string;
  /** The commit; empty for "no file" (the empty side of a diff). */
  sha: string;
  /** The path relative to the repository root. */
  path: string;
  /** What the version is called, for titles. */
  label?: string;
}

/**
 * The uri of a file's version in a commit. The path keeps the file's
 * name (so the editor knows its language and shows its name); the query
 * says where to read it.
 */
export function versionUri(ref: VersionRef): vscode.Uri {
  return vscode.Uri.from({
    scheme: VERSION_SCHEME,
    path: `/${ref.path}`,
    query: JSON.stringify(ref),
  });
}

/** The reference in a version uri, or undefined for any other uri. */
export function parseVersionUri(uri: vscode.Uri): VersionRef | undefined {
  if (uri.scheme !== VERSION_SCHEME) {
    return undefined;
  }
  try {
    const ref = JSON.parse(uri.query) as Partial<VersionRef>;
    if (
      typeof ref.projectKey === 'string' &&
      typeof ref.sha === 'string' &&
      typeof ref.path === 'string'
    ) {
      return ref as VersionRef;
    }
  } catch {
    // Not one of ours.
  }
  return undefined;
}

/**
 * Serves earlier versions read-only, straight from git. A commit never
 * changes, so neither does a version's text.
 */
export class VersionContentProvider
  implements vscode.TextDocumentContentProvider
{
  constructor(
    private readonly manager: ProjectManager,
    private readonly git: GitFeature,
  ) {}

  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    const ref = parseVersionUri(uri);
    if (!ref || ref.sha === '') {
      return '';
    }
    const project = this.manager.get(ref.projectKey);
    const git = project && this.git.get(project);
    if (!git || git.state.kind !== 'ready') {
      return '';
    }
    const version = await git.core.fileAt(ref.sha, ref.path);
    return version?.text ?? '';
  }
}

/** The earlier version the active diff editor compares, if it is one. */
export function activeVersionDiff():
  { ref: VersionRef; modified: vscode.Uri } | undefined {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  if (!(input instanceof vscode.TabInputTextDiff)) {
    return undefined;
  }
  const ref = parseVersionUri(input.original);
  return ref && input.modified.scheme === 'file'
    ? { ref, modified: input.modified }
    : undefined;
}

/**
 * Keeps `scribbles.versionDiff` true while the active editor compares an
 * earlier version with a file, for the Restore This Version button.
 */
export class VersionDiffContext implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[];
  private value: boolean | undefined;

  constructor() {
    this.disposables = [
      vscode.window.tabGroups.onDidChangeTabs(() => this.update()),
      vscode.window.tabGroups.onDidChangeTabGroups(() => this.update()),
      vscode.window.onDidChangeActiveTextEditor(() => this.update()),
    ];
    this.update();
  }

  dispose(): void {
    vscode.Disposable.from(...this.disposables).dispose();
  }

  private update(): void {
    const value = activeVersionDiff() !== undefined;
    if (value !== this.value) {
      this.value = value;
      void vscode.commands.executeCommand(
        'setContext',
        'scribbles.versionDiff',
        value,
      );
    }
  }
}
