import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { SignInSource } from './runner';

/**
 * GitHub through VS Code's built-in GitHub account: a session with the
 * `repo` scope (the scope VS Code's own Publish to GitHub asks for), the
 * REST calls Scribbler needs, and nothing stored by Scribbler itself: VS
 * Code keeps the session in its secret storage.
 */

/** A repository as Scribbler uses it. */
export interface GitHubRepo {
  /** `owner/name`. */
  fullName: string;
  /** The https address git uses, without credentials. */
  cloneUrl: string;
  /** The repository's page. */
  htmlUrl: string;
  private: boolean;
  description: string;
}

export interface GitHubSession {
  token: string;
  /** The account's name, for messages. */
  account: string;
}

export type CreateRepoResult =
  | { kind: 'created'; repo: GitHubRepo }
  | { kind: 'taken' }
  | { kind: 'failed'; message: string };

export interface GitHubClient {
  /** The token of a session that exists already; never shows anything. */
  token(): Promise<string | undefined>;
  /**
   * Signs in, with VS Code's sign-in when there is no session yet (or,
   * with `again`, always); undefined when the writer cancels.
   */
  signIn(again?: boolean): Promise<GitHubSession | undefined>;
  /** A new private repository, without any file in it. */
  createRepo(
    token: string,
    name: string,
    description: string,
  ): Promise<CreateRepoResult>;
  /** The writer's repositories, most recently changed first. */
  listRepos(token: string): Promise<GitHubRepo[]>;
}

const PROVIDER = 'github';
const SCOPES = ['repo'];
const API = 'https://api.github.com';

function headers(token: string): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'User-Agent': 'Scribbler-VSCode',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

interface ApiRepo {
  full_name: string;
  clone_url: string;
  html_url: string;
  private: boolean;
  description: string | null;
}

function toRepo(repo: ApiRepo): GitHubRepo {
  return {
    fullName: repo.full_name,
    cloneUrl: repo.clone_url,
    htmlUrl: repo.html_url,
    private: repo.private,
    description: repo.description ?? '',
  };
}

/**
 * What GitHub said went wrong: its message and the messages of its
 * `errors`, such as "name already exists on this account".
 */
async function apiMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as {
      message?: unknown;
      errors?: { message?: unknown }[];
    };
    const parts = [
      body.message,
      ...(Array.isArray(body.errors) ? body.errors.map((e) => e.message) : []),
    ].filter((part): part is string => typeof part === 'string');
    if (parts.length > 0) {
      return `${parts.join(': ')} (${response.status})`;
    }
  } catch {
    // Not JSON: the status says enough.
  }
  return `GitHub answered ${response.status}`;
}

/** The real client, for everyone but the tests. */
export const vscodeGitHub: GitHubClient = {
  async token() {
    const session = await vscode.authentication.getSession(PROVIDER, SCOPES, {
      silent: true,
    });
    return session?.accessToken;
  },

  async signIn(again = false) {
    try {
      const session = again
        ? await vscode.authentication.getSession(PROVIDER, SCOPES, {
            forceNewSession: {
              detail:
                'Scribbler uses your GitHub account to send and get save points.',
            },
          })
        : await vscode.authentication.getSession(PROVIDER, SCOPES, {
            createIfNone: true,
          });
      return { token: session.accessToken, account: session.account.label };
    } catch {
      // Cancelled, or the writer did not allow it.
      return undefined;
    }
  },

  async createRepo(token, name, description) {
    let response: Response;
    try {
      response = await fetch(`${API}/user/repos`, {
        method: 'POST',
        headers: { ...headers(token), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          description,
          private: true,
          auto_init: false,
        }),
      });
    } catch (error) {
      return {
        kind: 'failed',
        message: error instanceof Error ? error.message : String(error),
      };
    }
    if (response.status === 201) {
      return {
        kind: 'created',
        repo: toRepo((await response.json()) as ApiRepo),
      };
    }
    const message = await apiMessage(response);
    if (response.status === 422 && /name already exists/i.test(message)) {
      return { kind: 'taken' };
    }
    return { kind: 'failed', message };
  },

  async listRepos(token) {
    const response = await fetch(
      `${API}/user/repos?sort=updated&per_page=100`,
      { headers: headers(token) },
    );
    if (!response.ok) {
      throw new Error(await apiMessage(response));
    }
    return ((await response.json()) as ApiRepo[]).map(toRepo);
  },
};

/**
 * Where the git runner gets the sign-in: the token of an existing session
 * (never a prompt: sends and gets run in the background), and an empty
 * folder for hooks. A folder that somehow got files is not used: a new
 * empty one is made instead.
 */
export function signInSource(
  github: () => GitHubClient,
  storage: vscode.Uri,
): SignInSource {
  return {
    token: () => github().token(),
    async hooksPath() {
      const dir = path.join(storage.fsPath, 'no-hooks');
      await fs.mkdir(dir, { recursive: true });
      if ((await fs.readdir(dir)).length === 0) {
        return dir;
      }
      return fs.mkdtemp(path.join(os.tmpdir(), 'scribbler-no-hooks-'));
    },
  };
}

/** A repository name GitHub accepts, from a project title. */
export function repoNameFor(title: string): string {
  const name = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 100);
  return name || 'novel';
}

/** What is wrong with a repository name, for the input box. */
export function repoNameProblem(value: string): string | undefined {
  const name = value.trim();
  if (name === '') {
    return 'Type a name for the repository.';
  }
  if (name.length > 100) {
    return 'GitHub allows at most 100 characters.';
  }
  if (!/^[A-Za-z0-9._-]+$/.test(name)) {
    return 'Use letters, digits, dots, dashes and underscores only.';
  }
  if (name === '.' || name === '..') {
    return 'GitHub keeps that name for itself.';
  }
  return undefined;
}
