import { applyEdits, modify, parse, type ParseError } from 'jsonc-parser';

/**
 * The project's `.vscode/extensions.json`: the extensions VS Code offers to
 * install to anyone who opens the folder. It has no API, so Scribbler edits
 * the text, keeping comments and the entries already there.
 */

/** The path of the file, relative to the project folder. */
export const EXTENSIONS_FILE = '.vscode/extensions.json';

const FORMAT = {
  formattingOptions: { insertSpaces: true, tabSize: 2, eol: '\n' },
};

/** The recommendations in `text`; empty when there are none or it is broken. */
export function readRecommendations(text: string | undefined): string[] {
  const value = parseJsonc(text);
  const list =
    typeof value === 'object' && value !== null
      ? (value as { recommendations?: unknown }).recommendations
      : undefined;
  return Array.isArray(list)
    ? list.filter((id): id is string => typeof id === 'string')
    : [];
}

/**
 * `text` with `ids` added to its recommendations, each once (extension ids
 * compare without case). Undefined `text` gives a new file. Throws when
 * `text` is not valid JSON with comments, rather than overwrite it.
 */
export function addRecommendations(
  text: string | undefined,
  ids: readonly string[],
): string {
  if (text === undefined || text.trim() === '') {
    return `${JSON.stringify({ recommendations: unique(ids) }, null, 2)}\n`;
  }
  assertValid(text);
  let result = text;
  const present = new Set(readRecommendations(text).map(lower));
  const listed = Array.isArray(
    (parseJsonc(text) as { recommendations?: unknown }).recommendations,
  );
  if (!listed) {
    return applyEdits(
      text,
      modify(text, ['recommendations'], unique(ids), FORMAT),
    );
  }
  for (const id of ids) {
    if (present.has(lower(id))) {
      continue;
    }
    present.add(lower(id));
    result = applyEdits(
      result,
      modify(result, ['recommendations', -1], id, {
        ...FORMAT,
        isArrayInsertion: true,
      }),
    );
  }
  return result;
}

/** `text` without `ids` among its recommendations; the rest stays. */
export function removeRecommendations(
  text: string,
  ids: readonly string[],
): string {
  assertValid(text);
  const remove = new Set(ids.map(lower));
  let result = text;
  for (;;) {
    const index = readRecommendations(result).findIndex((id) =>
      remove.has(lower(id)),
    );
    if (index < 0) {
      return result;
    }
    result = applyEdits(
      result,
      modify(result, ['recommendations', index], undefined, FORMAT),
    );
  }
}

function parseJsonc(text: string | undefined): unknown {
  if (text === undefined) {
    return undefined;
  }
  const errors: ParseError[] = [];
  const value: unknown = parse(text, errors, { allowTrailingComma: true });
  return errors.length > 0 ? undefined : value;
}

function assertValid(text: string): void {
  const errors: ParseError[] = [];
  const value: unknown = parse(text, errors, { allowTrailingComma: true });
  if (errors.length > 0 || typeof value !== 'object' || value === null) {
    throw new Error(`${EXTENSIONS_FILE} is not valid JSON`);
  }
}

function unique(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  return ids.filter((id) => {
    const key = lower(id);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function lower(id: string): string {
  return id.toLowerCase();
}

/**
 * The ids of `picked` that `installed` says are missing, each once (ids
 * compare without case), in the order picked.
 */
export function missingExtensions(
  picked: readonly string[],
  installed: (id: string) => boolean,
): string[] {
  return unique(picked).filter((id) => !installed(id));
}
