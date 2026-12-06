/**
 * What the git status bar item and the autosave timer say about a project:
 * whether autosave runs, and if not, why.
 */
import type { GitSettings } from '../manifest/types';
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
    return 'Autosave is off for this project (git: autosave in scribbles.yaml).';
  }
  if (!input.ready) {
    return 'Autosave is waiting for the project to have a history.';
  }
  if (!input.hasSavePoint) {
    return 'Autosave starts after your first save point.';
  }
  switch (input.blocked) {
    case undefined:
      return undefined;
    case 'noIdentity':
      return 'Autosave is paused: set your name and email for git first.';
    case 'detached':
      return "Autosave is paused: the project's history is showing an earlier version.";
    case 'inProgress':
      return 'Autosave is paused: another git tool is in the middle of combining changes.';
    default:
      return 'Autosave is paused: Scribbles cannot write to the history right now.';
  }
}

/** How often autosave runs: `every 10 min`, `every minute`, `every 30 s`. */
export function intervalText(minutes: number): string {
  if (minutes < 1) {
    return `every ${Math.max(1, Math.round(minutes * 60))} s`;
  }
  const rounded = Math.round(minutes);
  return rounded === 1 ? 'every minute' : `every ${rounded} min`;
}
