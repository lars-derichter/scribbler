/**
 * Open documents found by the file they show, as `fileKey` compares files:
 * on Windows and macOS letter case aside. VS Code keeps one document per
 * file under the first spelling it saw, which can differ in case from the
 * one Scribbler builds from the manifest.
 */
import * as vscode from 'vscode';
import { uriKey } from '../core/uriCompare';

/** True when `a` and `b` name the same file (see `comparableUri`). */
export function sameFile(a: vscode.Uri, b: vscode.Uri): boolean {
  return uriKey(a, process.platform) === uriKey(b, process.platform);
}

/** The open document of `uri`, if any; one with unsaved changes first. */
export function documentFor(uri: vscode.Uri): vscode.TextDocument | undefined {
  const matching = vscode.workspace.textDocuments.filter((document) =>
    sameFile(document.uri, uri),
  );
  return matching.find((document) => document.isDirty) ?? matching[0];
}

/** True when `uri` is open in an editor with unsaved changes. */
export function isDirtyAt(uri: vscode.Uri): boolean {
  return vscode.workspace.textDocuments.some(
    (document) => document.isDirty && sameFile(document.uri, uri),
  );
}
