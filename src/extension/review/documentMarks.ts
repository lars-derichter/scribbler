import type * as vscode from 'vscode';
import type { CriticScan } from '../../core/critic';
import { MarkCache } from '../../core/markCache';

/** The one cache the decorations, warnings and light bulb share. */
export const markCache = new MarkCache();

/**
 * The marks of an open scribble or Scroll (`scroll`: no front matter), one
 * scan per version of the document. Shared: do not change it.
 */
export function documentMarks(
  document: vscode.TextDocument,
  scroll: boolean,
): CriticScan {
  return markCache.marks(document, !scroll);
}
