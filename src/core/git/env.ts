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
