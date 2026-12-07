import type * as vscode from 'vscode';
import type { Project } from '../project/project';
import type { Prompter } from '../prompts';

/** Where the writer's yes to a repository above a project is kept. */
const KEY = 'scribbler.git.outerRepository';

/**
 * Whether a project may keep its history in a repository that starts
 * above its folder. Scribbler asks once; only a yes is kept, per
 * workspace and project, together with the repository it was for.
 */
export interface OuterRepositories {
  approved(project: Project, top: string): boolean;
  /** Asks the writer; true for a yes, which is then kept. */
  ask(project: Project, top: string): Promise<boolean>;
}

export function outerRepositories(
  state: vscode.Memento,
  prompter: Prompter,
): OuterRepositories {
  const key = (project: Project) => `${KEY}:${project.key}`;
  return {
    approved: (project, top) => state.get<string>(key(project)) === top,
    async ask(project, top) {
      const yes = await prompter.confirm({
        message: `Keep the history of ${project.title} in the repository around it?`,
        detail: `${project.title} is inside a git repository that starts higher up, in ${top}. Scribbler can keep save points there, limited to the project folder; git then also runs that repository's own settings and hooks. If you say no, ${project.title} has no history until you start one in its own folder. Scribbler asks this once in this workspace.`,
        action: 'Use That Repository',
      });
      if (yes) {
        await state.update(key(project), top);
      }
      return yes;
    },
  };
}

/** Never uses a repository above a project, and never asks. */
export const NO_OUTER_REPOSITORIES: OuterRepositories = {
  approved: () => false,
  ask: () => Promise.resolve(false),
};
