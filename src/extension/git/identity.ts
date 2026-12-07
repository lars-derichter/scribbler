import * as os from 'node:os';
import * as vscode from 'vscode';
import {
  type Identity,
  IDENTITY_HELP_URL,
  identityEmailProblem,
  identityNameProblem,
  REFUSALS,
  type RepoLocation,
  repositoryScope,
} from '../../core/git/project';
import { UserError } from '../notify';
import type { Services } from '../services';
import type { ProjectGit } from './projectGit';

/** Where the writer wants git to keep the name and email. */
export type IdentityScope = 'global' | 'repository';

export interface ChosenIdentity extends Identity {
  scope: IdentityScope;
}

const GLOBAL = 'global';
const REPOSITORY = 'repository';

/**
 * Asks for the name and email that go on save points, and where git keeps
 * them: for every project on this computer (the writer's global git
 * config) or in the config of the repository at `location` only, which
 * for a project inside a larger repository is that repository's. Writes
 * nothing; undefined when the writer cancels.
 */
export async function askIdentity(
  services: Services,
  location?: RepoLocation,
): Promise<ChosenIdentity | undefined> {
  const name = await services.prompter.input({
    title: 'Name and Email for Save Points (1/3)',
    prompt: 'Your name, as it appears on your save points',
    placeHolder: 'e.g. Anna De Smet',
    value: osUserName(),
    validateInput: identityNameProblem,
  });
  if (name === undefined) {
    return undefined;
  }
  const email = await services.prompter.input({
    title: 'Name and Email for Save Points (2/3)',
    prompt:
      'Your email, stored with your save points. It stays on this computer unless you send save points to a server.',
    placeHolder: 'e.g. anna@example.com',
    value: '',
    validateInput: identityEmailProblem,
  });
  if (email === undefined) {
    return undefined;
  }
  const scope = await services.prompter.pick(
    [
      {
        id: GLOBAL,
        label: 'Use for all projects on this computer',
        description: 'Recommended',
        detail: 'Git keeps them in your own git settings.',
      },
      { id: REPOSITORY, ...repositoryScope(location) },
    ],
    {
      title: 'Name and Email for Save Points (3/3)',
      placeHolder: 'Where should git keep your name and email?',
    },
  );
  if (!scope) {
    return undefined;
  }
  return {
    name: name.trim(),
    email: email.trim(),
    scope: scope.id === GLOBAL ? 'global' : 'repository',
  };
}

/**
 * The message for a project whose save points git can't sign: it offers
 * to enter the name and email, then calls `retry` with them, and links to
 * the git book.
 */
export function noIdentityError(
  services: Services,
  retry: (identity: ChosenIdentity) => Promise<unknown>,
  location?: RepoLocation,
): UserError {
  return new UserError(REFUSALS.noIdentity, [
    {
      title: 'Enter Name and Email…',
      run: async () => {
        const identity = await askIdentity(services, location);
        return identity ? retry(identity) : undefined;
      },
    },
    {
      title: 'How to Set Them',
      run: () => vscode.env.openExternal(vscode.Uri.parse(IDENTITY_HELP_URL)),
    },
  ]);
}

/**
 * Before a write that makes a save point: when git doesn't know the
 * writer's name and email, a message that asks for them, stores them
 * where the writer chose and then runs `retry`.
 */
export async function requireIdentity(
  services: Services,
  git: ProjectGit,
  retry: () => Promise<unknown>,
): Promise<void> {
  if (await git.core.hasIdentity().catch(() => true)) {
    return;
  }
  const location = await git.core.locate().catch(() => undefined);
  throw noIdentityError(
    services,
    async (identity) => {
      await git.core.setIdentity(identity, identity.scope);
      return retry();
    },
    location,
  );
}

/** The account name of the person logged in, as a first guess. */
function osUserName(): string {
  try {
    return os.userInfo().username;
  } catch {
    return '';
  }
}
