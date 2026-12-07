import * as vscode from 'vscode';
import { formatDate, type HistoryEntry } from '../../core/git/history';
import type { ProjectGit } from './projectGit';

/**
 * How a history entry is named in messages: `'Chapter 3'`, an autosave, or
 * the copy before a delete (whose name holds quoted titles already).
 */
export function entryLabel(entry: HistoryEntry): string {
  switch (entry.kind) {
    case 'autosave':
      return `the autosave of ${formatDate(entry.time * 1000, vscode.env.language)}`;
    case 'beforeDelete':
      return `the copy from ${lowerFirst(entry.name)}`;
    default:
      return `'${entry.name}'`;
  }
}

/** The name of the save point a restore of `entry` makes. */
export function restoredTitle(entry: HistoryEntry): string {
  switch (entry.kind) {
    case 'autosave':
      return `Restored the autosave of ${formatDate(entry.time * 1000, 'en')}`;
    case 'beforeDelete':
      return `Restored the copy from ${lowerFirst(entry.name)}`;
    default:
      return `Restored '${entry.name}'`;
  }
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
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
    ...(history?.recentSavePoints ?? []),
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
