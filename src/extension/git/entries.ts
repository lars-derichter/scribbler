import * as vscode from 'vscode';
import { formatDate, type HistoryEntry } from '../../core/git/history';
import type { ProjectGit } from './projectGit';

/** How a history entry is named in messages: `'Chapter 3'`, or an autosave. */
export function entryLabel(entry: HistoryEntry): string {
  return entry.kind === 'autosave'
    ? `the autosave of ${formatDate(entry.time * 1000, vscode.env.language)}`
    : `'${entry.name}'`;
}

/** The entry with `sha` in a project's history, if it is shown there. */
export function findEntry(
  git: ProjectGit,
  sha: string,
): HistoryEntry | undefined {
  const history = git.state.history;
  for (const entry of [
    ...(history?.pending ?? []),
    ...(history?.entries ?? []),
  ]) {
    if (entry.sha === sha) {
      return entry;
    }
    const autosave = entry.autosaves.find((candidate) => candidate.sha === sha);
    if (autosave) {
      return autosave;
    }
  }
  return undefined;
}

/**
 * The commit an entry's changes are measured against: for a save point or
 * an outside commit the next older one in the view, otherwise (and for the
 * oldest) its parent. Undefined for the very first commit.
 */
export function previousOf(
  git: ProjectGit,
  entry: HistoryEntry,
): string | undefined {
  if (entry.kind !== 'autosave') {
    const entries = git.state.history?.entries ?? [];
    const index = entries.findIndex((candidate) => candidate.sha === entry.sha);
    const older = index >= 0 ? entries[index + 1] : undefined;
    if (older) {
      return older.sha;
    }
  }
  return entry.parent;
}
