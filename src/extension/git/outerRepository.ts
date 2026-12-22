import type * as vscode from 'vscode';
import type { Project } from '../project/project';
import type { Prompter } from '../prompts';

/** Where the writer's yes to a repository above a project is kept. */
const KEY = 'scribbler.git.outerRepository';
/** Where a Don't Ask Again is kept. */
const DECLINED = 'scribbler.git.outerRepositoryDeclined';

export const USE_OUTER = 'Use That Repository';
export const NEVER_ASK = "Don't Ask Again";
export const SEPARATE = 'Start a Separate History';

/**
 * Whether a project may keep its history in a repository that starts
 * above its folder. Scribbler asks once a session. A yes, and a Don't Ask
 * Again, are kept per workspace and project, together with the repository
 * they were for.
 */
export interface OuterRepositories {
  approved(project: Project, top: string): boolean;
  /** The writer chose Don't Ask Again for this repository. */
  declined(project: Project, top: string): boolean;
  /**
   * Asks the writer; true for a yes, which is then kept. A Don't Ask Again
   * is kept too. `again`: asked by Turn On Save Points after a Don't Ask
   * Again, with a button for a separate history instead; undefined then
   * when the writer cancels.
   */
  ask(
    project: Project,
    top: string,
    again?: boolean,
  ): Promise<boolean | undefined>;
}

export function outerRepositories(
  state: vscode.Memento,
  prompter: Prompter,
): OuterRepositories {
  const key = (project: Project) => `${KEY}:${project.key}`;
  const declinedKey = (project: Project) => `${DECLINED}:${project.key}`;
  return {
    approved: (project, top) => state.get<string>(key(project)) === top,
    declined: (project, top) => state.get<string>(declinedKey(project)) === top,
    async ask(project, top, again = false) {
      const where = `${project.title} is inside a git repository that starts higher up, in ${top}. Scribbler can keep save points there, limited to the project folder; git then also runs that repository's own settings and hooks.`;
      const answer = await prompter.choose({
        message: `Keep the history of ${project.title} in the repository around it?`,
        detail: again
          ? `${where} Or it can start a separate history in the project folder.`
          : `${where} If you say no, ${project.title} has no history until you start one in its own folder.`,
        actions: again ? [USE_OUTER, SEPARATE] : [USE_OUTER, NEVER_ASK],
      });
      if (answer === USE_OUTER) {
        await state.update(declinedKey(project), undefined);
        await state.update(key(project), top);
        return true;
      }
      if (answer === NEVER_ASK) {
        await state.update(declinedKey(project), top);
      }
      return again && answer === undefined ? undefined : false;
    },
  };
}

/** Never uses a repository above a project, and never asks. */
export const NO_OUTER_REPOSITORIES: OuterRepositories = {
  approved: () => false,
  declined: () => false,
  ask: () => Promise.resolve(false),
};
