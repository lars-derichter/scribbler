/**
 * What the git status bar item and the autosave timer say about a project:
 * whether autosave runs, and if not, why.
 */
import {
  DEFAULT_GIT_SETTINGS,
  type GitSettings,
  INTERVAL_MINUTES,
} from '../manifest/types';
import type { RefusalReason } from './runner';

/** The facts the autosave decision is made from. */
export interface AutosaveInput {
  settings: GitSettings;
  /** The project has a repository git can read. */
  ready: boolean;
  /** The project has at least one save point in its history. */
  hasSavePoint: boolean;
  /** Why writes are refused right now, if they are. */
  blocked?: RefusalReason;
}

/**
 * Why the timer does not autosave, in the writer's words, or undefined
 * when it does. Autosave starts after the first save point: a project
 * inside someone's existing repository never gets commits it did not ask
 * for.
 */
export function autosavePause(input: AutosaveInput): string | undefined {
  if (!input.settings.autosave) {
    return 'Autosave is off for this project (git: autosave in scribbler.yaml).';
  }
  if (!input.ready) {
    return 'Autosave is waiting for the project to have a history.';
  }
  if (!input.hasSavePoint) {
    return 'Autosave starts after your first save point.';
  }
  if (input.blocked === undefined) {
    return undefined;
  }
  const extra =
    input.blocked === 'noIdentity' ? ' Create a save point to enter them.' : '';
  return `Autosave is paused: ${blockedText(input.blocked)}.${extra}`;
}

/** Why git refuses to write, as the end of a sentence. */
function blockedText(reason: RefusalReason): string {
  switch (reason) {
    case 'noIdentity':
      return "git doesn't know your name and email yet";
    case 'detached':
      return "the project's history is showing an earlier version";
    case 'inProgress':
      return 'another git tool is in the middle of combining changes';
    default:
      return 'Scribbler cannot write to the history right now';
  }
}

/** The state of a project's history, as the extension tracks it. */
export type HistoryStateKind =
  'disabled' | 'untrusted' | 'loading' | 'noGit' | 'noRepo' | 'error' | 'ready';

/**
 * Why Scribbler keeps no copy in the history before a permanent delete, as
 * the start of a sentence, or undefined when it does. The rules of
 * autosave, except its setting (the copy is no autosave): a project inside
 * someone's existing repository gets no commit before its first save point.
 */
export function keepCopyPause(input: {
  state: HistoryStateKind;
  hasSavePoint: boolean;
  blocked?: RefusalReason;
}): string | undefined {
  switch (input.state) {
    case 'noRepo':
      return 'This project keeps no history yet';
    case 'disabled':
      return 'Save points are turned off in your settings';
    case 'untrusted':
      return 'Save points are off in an untrusted workspace';
    case 'noGit':
      return 'Save points need git, which Scribbler could not find';
    case 'error':
      return "Scribbler can't read this project's history";
    case 'loading':
      return 'Scribbler is still reading the history';
    case 'ready':
      break;
  }
  if (!input.hasSavePoint) {
    return 'This project has no save point yet';
  }
  if (input.blocked) {
    const text = blockedText(input.blocked);
    return text.charAt(0).toUpperCase() + text.slice(1);
  }
  return undefined;
}

/** How often autosave runs: `every 10 min`, `every minute`, `every 30 s`. */
export function intervalText(minutes: number): string {
  if (minutes < 1) {
    return `every ${Math.max(1, Math.round(minutes * 60))} s`;
  }
  const rounded = Math.round(minutes);
  return rounded === 1 ? 'every minute' : `every ${rounded} min`;
}

/**
 * The autosave timer's period in milliseconds, kept to 1 to 1440 minutes:
 * a manifest edited by hand must never make it 0, or more than a timer
 * holds (above 2^31 - 1 ms, `setInterval` fires every millisecond).
 */
export function autosaveIntervalMs(minutes: number): number {
  const { min, max } = INTERVAL_MINUTES;
  const clamped = Number.isFinite(minutes)
    ? Math.min(Math.max(minutes, min), max)
    : DEFAULT_GIT_SETTINGS.intervalMinutes;
  return clamped * 60_000;
}
