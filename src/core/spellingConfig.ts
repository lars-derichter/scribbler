import { applyEdits, modify, parse, type ParseError } from 'jsonc-parser';

/**
 * The spelling language of a project, in its `cspell.json`: Code Spell
 * Checker reads it in VS Code and on the command line, and it travels with
 * the project, word list and all.
 */

/** The file Scribbler writes. */
export const CSPELL_FILE = 'cspell.json';

/**
 * Every file Code Spell Checker takes its project settings from. Scribbler
 * edits only `cspell.json` and leaves a project with another one alone.
 */
export const CSPELL_FILES = [
  'cspell.json',
  '.cspell.json',
  'cSpell.json',
  '.cSpell.json',
  'cspell.config.json',
  'cspell.config.jsonc',
  'cspell.jsonc',
  '.cspell.jsonc',
  'cspell.yaml',
  'cspell.yml',
  'cspell.config.yaml',
  'cspell.config.yml',
  'cspell.config.js',
  'cspell.config.cjs',
  'cspell.config.mjs',
] as const;

export interface SpellingLanguage {
  /** cspell's `language`: one locale, or several separated by commas. */
  id: string;
  label: string;
}

export const SPELLING_LANGUAGES: readonly SpellingLanguage[] = [
  { id: 'en', label: 'English (US)' },
  { id: 'en-GB', label: 'English (UK)' },
  { id: 'nl', label: 'Nederlands' },
  { id: 'nl,en-GB', label: 'Nederlands and English (UK)' },
  { id: 'de', label: 'Deutsch' },
  { id: 'fr', label: 'Français' },
];

/** The dictionary extension each locale needs; English (US) is built in. */
const DICTIONARIES: Record<string, string> = {
  'en-gb': 'streetsidesoftware.code-spell-checker-british-english',
  nl: 'streetsidesoftware.code-spell-checker-dutch',
  de: 'streetsidesoftware.code-spell-checker-german',
  fr: 'streetsidesoftware.code-spell-checker-french',
  es: 'streetsidesoftware.code-spell-checker-spanish',
};

/** Every dictionary extension the setup can recommend. */
export const DICTIONARY_EXTENSIONS: readonly string[] =
  Object.values(DICTIONARIES);

/** The dictionary extensions a cspell `language` needs, in order. */
export function dictionaryExtensions(language: string): string[] {
  const ids: string[] = [];
  for (const locale of language.split(',')) {
    const key = locale.trim().toLowerCase();
    const id = DICTIONARIES[key] ?? DICTIONARIES[key.split('-')[0] ?? ''];
    if (id && !ids.includes(id)) {
      ids.push(id);
    }
  }
  return ids;
}

/**
 * The spelling language that fits pandoc's `lang` from the manifest's
 * metadata (`nl-BE`, `en-GB`), if one does.
 */
export function spellingLanguageFor(lang: unknown): string | undefined {
  if (typeof lang !== 'string') {
    return undefined;
  }
  const [base, region] = lang.trim().toLowerCase().split(/[-_]/);
  if (base === 'en') {
    return region === 'gb' || region === 'uk' ? 'en-GB' : 'en';
  }
  return SPELLING_LANGUAGES.find((language) => language.id === base)?.id;
}

/** The `language` set in a `cspell.json` text, if any. */
export function readSpellingLanguage(
  text: string | undefined,
): string | undefined {
  if (text === undefined) {
    return undefined;
  }
  const errors: ParseError[] = [];
  const value: unknown = parse(text, errors, { allowTrailingComma: true });
  const language =
    errors.length === 0 && typeof value === 'object' && value !== null
      ? (value as { language?: unknown }).language
      : undefined;
  return typeof language === 'string' ? language : undefined;
}

/**
 * `text` (a `cspell.json`, or undefined for a new one) with `language` set.
 * Words and other settings stay; comments too. Throws on a file that is not
 * valid JSON with comments, rather than overwrite it.
 */
export function setSpellingLanguage(
  text: string | undefined,
  language: string,
): string {
  if (text === undefined || text.trim() === '') {
    return `${JSON.stringify({ version: '0.2', language }, null, 2)}\n`;
  }
  const errors: ParseError[] = [];
  const value: unknown = parse(text, errors, { allowTrailingComma: true });
  if (errors.length > 0 || typeof value !== 'object' || value === null) {
    throw new Error(`${CSPELL_FILE} is not valid JSON`);
  }
  return applyEdits(
    text,
    modify(text, ['language'], language, {
      formattingOptions: { insertSpaces: true, tabSize: 2, eol: '\n' },
    }),
  );
}
