import { parse } from 'yaml';
import { isPlainObject } from './util';

/**
 * Whether a project needs a Prettier config of its own. The wrap width
 * reaches Prettier through `.editorconfig`, but `max_line_length` only
 * rewraps prose with `proseWrap: always` (Prettier's default, `preserve`,
 * leaves line breaks alone), and `.editorconfig` has no key for that. When
 * Prettier finds no config at all, the project gets a `.prettierrc` that
 * sets only `proseWrap`; when it finds one, Scribbler leaves it alone and at
 * most says why the width may not apply.
 */

/** The file name of the config Scribbler writes. */
export const PRETTIERRC_FILE = '.prettierrc';

/** The `.prettierrc` Scribbler writes: YAML, so it can explain itself. */
export const PROJECT_PRETTIERRC = `# Prettier rewraps prose at max_line_length from .editorconfig, which
# Scribbler keeps in step with wrap in scribbler.yaml.
proseWrap: always
`;

/**
 * The files Prettier takes its config from, in the order it looks for them
 * in each folder, from the file's own folder up. The first folder that has
 * one wins (`package.json` and `package.yaml` only with a `prettier` key).
 */
export const PRETTIER_CONFIG_FILES = [
  'package.json',
  'package.yaml',
  '.prettierrc',
  '.prettierrc.json',
  '.prettierrc.yaml',
  '.prettierrc.yml',
  '.prettierrc.json5',
  '.prettierrc.js',
  '.prettierrc.mjs',
  '.prettierrc.cjs',
  '.prettierrc.ts',
  '.prettierrc.mts',
  '.prettierrc.cts',
  'prettier.config.js',
  'prettier.config.mjs',
  'prettier.config.cjs',
  'prettier.config.ts',
  'prettier.config.mts',
  'prettier.config.cts',
  '.prettierrc.toml',
] as const;

/** A config file Prettier would use: its path, as shown, and its text. */
export interface FoundConfig {
  path: string;
  name: string;
  text: string;
}

/** What to do about the Prettier config for a project's markdown. */
export type PrettierAdvice =
  /** No config anywhere: write `PROJECT_PRETTIERRC`. */
  | { kind: 'write' }
  /** The config rewraps prose and leaves the width to `.editorconfig`. */
  | { kind: 'fine' }
  /** The config doesn't set `proseWrap: always`: the width does nothing. */
  | { kind: 'noProseWrap'; path: string }
  /** The config sets its own `printWidth`, which wins over `.editorconfig`. */
  | { kind: 'printWidth'; path: string; width: unknown }
  /** A config Scribbler can't read (JavaScript, TOML, a shared config). */
  | { kind: 'unknown'; path: string };

/**
 * Whether `name` in a folder is a Prettier config: every name in
 * `PRETTIER_CONFIG_FILES` is, except a `package.json` or `package.yaml`
 * without a `prettier` key.
 */
export function isPrettierConfig(name: string, text: string): boolean {
  if (name !== 'package.json' && name !== 'package.yaml') {
    return (PRETTIER_CONFIG_FILES as readonly string[]).includes(name);
  }
  const value = readData(name, text);
  return isPlainObject(value) && value.prettier !== undefined;
}

/** What to do, given the config Prettier would use (undefined: none). */
export function prettierAdvice(found: FoundConfig | undefined): PrettierAdvice {
  if (!found) {
    return { kind: 'write' };
  }
  const options = markdownOptions(found);
  if (!options) {
    return { kind: 'unknown', path: found.path };
  }
  if (options.printWidth !== undefined) {
    return { kind: 'printWidth', path: found.path, width: options.printWidth };
  }
  if (options.proseWrap !== 'always') {
    return { kind: 'noProseWrap', path: found.path };
  }
  return { kind: 'fine' };
}

/**
 * The options that apply to a markdown file: the top level, with each
 * override whose `files` name markdown laid over it in order. Undefined
 * when the config can't be read as data.
 */
function markdownOptions(
  found: FoundConfig,
): Record<string, unknown> | undefined {
  let config = readData(found.name, found.text);
  if (found.name === 'package.json' || found.name === 'package.yaml') {
    config = isPlainObject(config) ? config.prettier : undefined;
  }
  if (!isPlainObject(config)) {
    return undefined;
  }
  const { overrides, ...options } = config;
  if (Array.isArray(overrides)) {
    for (const override of overrides) {
      if (
        isPlainObject(override) &&
        namesMarkdown(override.files) &&
        isPlainObject(override.options)
      ) {
        Object.assign(options, override.options);
      }
    }
  }
  return options;
}

/** Whether an override's `files` pattern (or list of them) matches `.md`. */
function namesMarkdown(files: unknown): boolean {
  const patterns = Array.isArray(files) ? files : [files];
  return patterns.some(
    (pattern) =>
      typeof pattern === 'string' &&
      (/\.md\b|[{,]md[,}]/.test(pattern) || /^(\*\*\/)?\*$/.test(pattern)),
  );
}

/** A config file as data, or undefined for code, TOML or a parse error. */
function readData(name: string, text: string): unknown {
  if (!/(^|\.)(prettierrc|json|json5|yaml|yml)$/.test(name)) {
    return undefined;
  }
  try {
    // YAML reads JSON too, and `.prettierrc` may be either.
    return parse(text) as unknown;
  } catch {
    return undefined;
  }
}
