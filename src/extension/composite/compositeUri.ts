import * as vscode from 'vscode';
import type { Project } from '../project/project';

/** The scheme of Scrivenings documents, served by `CompositeFileSystem`. */
export const COMPOSITE_SCHEME = 'scribbles-composite';
/** Read-only: a Scrivenings view's text as saved now, for Compare. */
export const COMPOSITE_SAVED_SCHEME = 'scribbles-composite-saved';

/** What a Scrivenings uri names: a project and the selected ids. */
export interface CompositeKey {
  projectKey: string;
  /** Section and scribble ids, as selected. */
  roots: string[];
}

/**
 * The uri of a Scrivenings view: `/<project folder>/<label>.md`, so the tab
 * reads well and markdown applies, with the project and the selection in
 * the query.
 */
export function compositeUri(
  project: Project,
  roots: readonly string[],
  label: string,
): vscode.Uri {
  // The project's folder uri in base64url, so the query holds no
  // characters that uri encoding could change on a round trip.
  const query = new URLSearchParams({
    project: Buffer.from(project.key, 'utf8').toString('base64url'),
  });
  for (const root of roots) {
    query.append('root', root);
  }
  return vscode.Uri.from({
    scheme: COMPOSITE_SCHEME,
    path: `/${safeName(project.folder.name)}/${safeName(label)}.md`,
    query: query.toString(),
  });
}

/** The project and selection of a Scrivenings uri, either scheme. */
export function parseCompositeUri(uri: vscode.Uri): CompositeKey | undefined {
  if (
    uri.scheme !== COMPOSITE_SCHEME &&
    uri.scheme !== COMPOSITE_SAVED_SCHEME
  ) {
    return undefined;
  }
  const query = new URLSearchParams(uri.query);
  const project = query.get('project');
  const roots = query.getAll('root');
  if (!project || roots.length === 0) {
    return undefined;
  }
  return {
    projectKey: Buffer.from(project, 'base64url').toString('utf8'),
    roots,
  };
}

/**
 * A key for a Scrivenings uri that does not depend on how its query was
 * encoded: the path, the project and the selection.
 */
export function compositeKey(uri: vscode.Uri): string {
  const key = parseCompositeUri(uri);
  return JSON.stringify([uri.path, key?.projectKey, key?.roots]);
}

/** Whether a uri of the scheme is the folder above a view, not a view. */
export function isCompositeFolder(uri: vscode.Uri): boolean {
  return uri.path.split('/').filter((part) => part !== '').length < 2;
}

export function isComposite(uri: vscode.Uri): boolean {
  return uri.scheme === COMPOSITE_SCHEME;
}

/** The Scrivenings label in a uri: the file name without `.md`. */
export function compositeLabel(uri: vscode.Uri): string {
  return (uri.path.split('/').pop() ?? '').replace(/\.md$/, '');
}

/** A path segment: no slashes or characters file names cannot hold. */
function safeName(name: string): string {
  const clean = name
    .replace(/[/\\:*?"<>|\p{Cc}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean === '' || clean === '.' || clean === '..'
    ? 'Scrivenings'
    : clean;
}
