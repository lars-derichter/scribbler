/**
 * The history a writer sees: save points newest first, each with the
 * autosaves that led up to it, the autosaves since the last save point,
 * and commits made outside Scribbler that touched the project.
 */
import { formatNumber } from '../words';
import { type CommitInfo, description } from './parse';

/**
 * `beforeDelete` is the copy Scribbler keeps before a permanent delete: shown
 * like a save point, but no save point (Go Back, the last save point and the
 * status bar pass it by), and never replaced by one.
 */
export type EntryKind = 'savePoint' | 'beforeDelete' | 'autosave' | 'outside';

export interface HistoryEntry {
  sha: string;
  /** The first parent, if any. */
  parent: string | undefined;
  /** Seconds since the epoch. */
  time: number;
  kind: EntryKind;
  /**
   * The save point's name, `Autosave`, `Before deleting …`, or an outside
   * commit's subject.
   */
  name: string;
  /** What the writer typed below the name, trailers left out. */
  description: string;
  /** Autosaves directly below this entry, newest first. */
  autosaves: HistoryEntry[];
}

export interface History {
  /** Autosaves newer than every other entry, newest first. */
  pending: HistoryEntry[];
  /** Save points and outside commits, newest first. */
  entries: HistoryEntry[];
  /** The newest save point. */
  lastSavePoint: HistoryEntry | undefined;
  /**
   * The newest autosave or save point: when the project was last saved. A
   * before-delete copy does not count.
   */
  lastSaved: HistoryEntry | undefined;
  /**
   * Older commits exist beyond the ones read. `lastSavePoint` and
   * `lastSaved` are looked up beyond them all the same.
   */
  truncated?: boolean;
  /**
   * When `truncated` and the commits read hold fewer: the project's newest
   * save points (up to `RECENT_SAVE_POINTS`) found through the whole
   * history, newest first, for pickers and lookups by sha.
   */
  recentSavePoints?: HistoryEntry[];
  /**
   * Where the project's earlier save points were made, when it has none
   * of its own here: a project path in Scribbler's trailers whose
   * `scribbler.yaml` is gone. A moved project can't be followed.
   */
  movedFrom?: string;
}

/** What a commit is to the project at `projectPath`, if it is shown. */
export function entryKind(
  commit: Pick<CommitInfo, 'savePoint' | 'autosave' | 'beforeDelete'>,
  projectPath: string,
  touches: boolean,
): EntryKind | undefined {
  if (commit.savePoint.includes(projectPath)) {
    return 'savePoint';
  }
  if (commit.beforeDelete.includes(projectPath)) {
    return 'beforeDelete';
  }
  if (commit.autosave.includes(projectPath)) {
    return 'autosave';
  }
  return touches ? 'outside' : undefined;
}

/**
 * Builds the history from the commits along the first-parent chain,
 * newest first. `touched` holds the commits that changed the project
 * folder; Scribbler's own commits show even when they changed nothing.
 * Autosaves group under the nearest newer save point or outside commit.
 */
export function buildHistory(
  commits: readonly CommitInfo[],
  projectPath: string,
  touched: ReadonlySet<string>,
): History {
  const pending: HistoryEntry[] = [];
  const entries: HistoryEntry[] = [];
  let lastSavePoint: HistoryEntry | undefined;
  let lastSaved: HistoryEntry | undefined;
  for (const commit of commits) {
    const kind = entryKind(commit, projectPath, touched.has(commit.sha));
    if (!kind) {
      continue;
    }
    const entry = toEntry(commit, kind);
    if (kind === 'savePoint' || kind === 'autosave') {
      lastSaved ??= entry;
    }
    if (kind === 'savePoint') {
      lastSavePoint ??= entry;
    }
    if (kind === 'autosave') {
      const owner = entries.at(-1);
      (owner ? owner.autosaves : pending).push(entry);
    } else {
      entries.push(entry);
    }
  }
  return { pending, entries, lastSavePoint, lastSaved };
}

/** A commit as the history shows it, without autosaves below it yet. */
export function toEntry(commit: CommitInfo, kind: EntryKind): HistoryEntry {
  return {
    sha: commit.sha,
    parent: commit.parents[0],
    time: commit.time,
    kind,
    name: kind === 'autosave' ? 'Autosave' : commit.subject,
    description:
      kind === 'outside' ? commit.body.trim() : description(commit.body),
    autosaves: [],
  };
}

/** How many save points a truncated history finds beyond its commits. */
export const RECENT_SAVE_POINTS = 20;

/** The save points of a history, newest first. */
export function savePoints(history: History): HistoryEntry[] {
  return history.entries.filter((entry) => entry.kind === 'savePoint');
}

/**
 * The save points to offer in a picker, newest first: those in the commits
 * read, or the recent ones found beyond them when those are more.
 */
export function pickableSavePoints(history: History): HistoryEntry[] {
  const shown = savePoints(history);
  const recent = history.recentSavePoints ?? [];
  return recent.length > shown.length ? recent : shown;
}

/**
 * A word delta as the history shows it: `+345 words`, `−20 words` (a real
 * minus sign), or undefined when nothing changed.
 */
export function formatWordDelta(
  delta: number,
  locale: string,
): string | undefined {
  if (delta === 0 || !Number.isFinite(delta)) {
    return undefined;
  }
  const number = formatNumber(Math.abs(delta), locale);
  const word = Math.abs(delta) === 1 ? 'word' : 'words';
  return `${delta > 0 ? '+' : '−'}${number} ${word}`;
}

/**
 * How long ago `then` was, from `now` (both in milliseconds): `just now`,
 * `4 min ago`, `2 hours ago`, `yesterday`, `3 days ago`, then the date.
 */
export function relativeTime(
  then: number,
  now: number,
  locale: string,
): string {
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 60) {
    return 'just now';
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes} min ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  }
  const days = Math.floor(hours / 24);
  if (days === 1) {
    return 'yesterday';
  }
  if (days < 7) {
    return `${days} days ago`;
  }
  return formatDate(then, locale, { dateOnly: true });
}

/** A date (and time) in the writer's locale. */
export function formatDate(
  time: number,
  locale: string,
  { dateOnly = false }: { dateOnly?: boolean } = {},
): string {
  const options: Intl.DateTimeFormatOptions = dateOnly
    ? { dateStyle: 'medium' }
    : { dateStyle: 'medium', timeStyle: 'short' };
  try {
    return new Intl.DateTimeFormat(locale, options).format(time);
  } catch {
    return new Intl.DateTimeFormat('en', options).format(time);
  }
}

export type GitGate = 'on' | 'disabled' | 'untrusted';

/**
 * Whether git may run at all. Running git in a folder can run code from
 * the repository's own settings (hooks, `core.fsmonitor`), so a workspace
 * the user has not trusted gets no git, not even a read.
 */
export function gitGate(options: {
  enabled: boolean;
  trusted: boolean;
}): GitGate {
  if (!options.enabled) {
    return 'disabled';
  }
  return options.trusted ? 'on' : 'untrusted';
}
