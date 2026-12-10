import { versionAtLeast } from './parse';

/**
 * The environment git runs with. Git reads many `GIT_*` variables that
 * redirect it to another repository, index, object store or config
 * (`GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE`, `GIT_OBJECT_DIRECTORY`,
 * `GIT_CONFIG_*`, `GIT_CEILING_DIRECTORIES`, ...). VS Code started from a
 * terminal inside some repository, or from a git hook, can pass them on,
 * so none of them are inherited: Scribbler sets the ones it needs itself.
 */

/** `GIT_*` variables that only say how to reach a remote over ssh. */
const INHERITED = new Set(['GIT_SSH', 'GIT_SSH_COMMAND', 'GIT_SSH_VARIANT']);

/**
 * The environment for one git command: `parent` without its `GIT_*`
 * variables (except those that pick an ssh client, and those in `keep`),
 * prompts off, then `extra`.
 */
export function gitEnvironment(
  parent: Readonly<Record<string, string | undefined>>,
  extra: Readonly<Record<string, string>> = {},
  keep: readonly string[] = [],
): Record<string, string> {
  const kept = new Set([...INHERITED, ...keep].map((key) => key.toUpperCase()));
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(parent)) {
    if (value === undefined) {
      continue;
    }
    // Windows variable names are case-insensitive: `git_dir` counts too.
    const upper = key.toUpperCase();
    if (upper.startsWith('GIT_') && !kept.has(upper)) {
      continue;
    }
    env[key] = value;
  }
  return { ...env, GIT_TERMINAL_PROMPT: '0', ...extra };
}

/**
 * What the e2e tests isolate git with; kept from the parent only when the
 * extension runs its tests.
 */
export const TEST_GIT_ENV = ['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM'];

/** The only address the GitHub sign-in is ever sent to. */
export const GITHUB_ORIGIN = 'https://github.com/';

/** `GIT_CONFIG_COUNT` and friends, which carry the sign-in, need git 2.31. */
export const SIGN_IN_GIT_VERSION: readonly [number, number, number] = [
  2, 31, 0,
];

/** The git commands that talk to a server and may carry the sign-in. */
const SIGN_IN_COMMANDS = new Set(['push', 'fetch', 'ls-remote', 'clone']);

/** The git command in `args`, after any `-c key=value` options. */
export function gitSubcommand(args: readonly string[]): string {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-c') {
      i++;
    } else {
      return args[i] ?? '';
    }
  }
  return '';
}

/**
 * Whether `url` is a GitHub address over https, without a user name, a
 * password or a port: the only kind the GitHub sign-in goes to.
 */
export function isGitHubHttps(url: string): boolean {
  return /^https:\/\/github\.com\/\S+$/i.test(url);
}

/**
 * The environment that signs git in to GitHub with `token`, for one
 * command: an `Authorization` header scoped to `origin` (git matches its
 * host exactly), and hooks pointed at the empty folder `hooksPath`, so no
 * hook of the repository or of the writer's config runs with the token in
 * its environment. Both ride on `GIT_CONFIG_*` (the same rank as `-c`), so
 * the token never shows in the command line or in a config file. `origin`
 * is changed by tests only.
 */
export function githubAuthEnv(
  token: string,
  { hooksPath, origin = GITHUB_ORIGIN }: { hooksPath: string; origin?: string },
): Record<string, string> {
  return {
    GIT_CONFIG_COUNT: '2',
    GIT_CONFIG_KEY_0: `http.${origin}.extraheader`,
    GIT_CONFIG_VALUE_0: `Authorization: Basic ${btoa(`x-access-token:${token}`)}`,
    GIT_CONFIG_KEY_1: 'core.hooksPath',
    GIT_CONFIG_VALUE_1: hooksPath,
  };
}

/**
 * The sign-in environment for one git command, or undefined when the
 * command may not carry it: only a network command the core marked for
 * the GitHub sign-in (`signIn`), only `push`, `fetch`, `ls-remote` or
 * `clone`, only with git 2.31 or newer (older git ignores the variables:
 * no sign-in, and nothing to rely on), and only with a token that is one
 * run of visible ASCII characters.
 */
export function signInEnv(
  args: readonly string[],
  options: { network?: boolean; signIn?: string },
  {
    version,
    token,
    hooksPath,
  }: {
    version: readonly number[] | undefined;
    token: string | undefined;
    hooksPath: string;
  },
): Record<string, string> | undefined {
  if (!options.network || options.signIn !== 'github') {
    return undefined;
  }
  if (!SIGN_IN_COMMANDS.has(gitSubcommand(args))) {
    return undefined;
  }
  if (!version || !versionAtLeast(version, SIGN_IN_GIT_VERSION)) {
    return undefined;
  }
  if (!token || !/^[\x21-\x7e]+$/.test(token)) {
    return undefined;
  }
  return githubAuthEnv(token, { hooksPath });
}
