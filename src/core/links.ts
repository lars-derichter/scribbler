/**
 * Relative link and image destinations, rewritten for a file in another
 * folder: a scribble's `![](img/map.png)` must still find its image from
 * the export's folder. Destinations are found through markdown-it, so code
 * spans and code blocks are left alone.
 */
import MarkdownIt, { type Env, type Token } from 'markdown-it';
import { splitFrontMatter } from './frontmatter';
import { applyLineEdits } from './wikilinks';

const md = new MarkdownIt({ html: true });

/** The destination of a link or image token, else null. */
function destinationOf(token: Token): string | null {
  const value =
    token.type === 'link_open'
      ? token.attrGet('href')
      : token.type === 'image'
        ? token.attrGet('src')
        : null;
  return typeof value === 'string' ? value : null;
}

/** True for a destination relative to the file: no scheme, `/` or `#`. */
export function isRelativeDestination(dest: string): boolean {
  return (
    dest !== '' &&
    !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(dest) &&
    !/^[#/\\?]/.test(dest)
  );
}

/** `path` with `.` and `..` segments resolved; keeps a leading `/`. */
export function normalizePath(path: string): string {
  const absolute = path.startsWith('/');
  const segments: string[] = [];
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.') {
      continue;
    }
    if (segment === '..' && segments.length > 0 && segments.at(-1) !== '..') {
      segments.pop();
    } else if (segment !== '..' || !absolute) {
      segments.push(segment);
    }
  }
  return (absolute ? '/' : '') + segments.join('/');
}

/** The path from folder `from` to `to`, both absolute with `/`. */
export function relativePath(from: string, to: string): string {
  const a = normalizePath(from).split('/').filter(Boolean);
  const b = normalizePath(to).split('/').filter(Boolean);
  let common = 0;
  while (common < a.length && common < b.length && a[common] === b[common]) {
    common++;
  }
  const up = a.slice(common).map(() => '..');
  return [...up, ...b.slice(common)].join('/') || '.';
}

/**
 * The relative destinations of the links, images and reference definitions
 * in `body`, each once, in order of appearance (references last). Code
 * spans and code blocks do not count.
 */
export function relativeDestinations(body: string): string[] {
  const env: Env = {};
  const found = new Set<string>();
  for (const token of md.parse(body, env)) {
    for (const child of token.children ?? []) {
      const href = destinationOf(child);
      if (href !== null && isRelativeDestination(href)) {
        found.add(href);
      }
    }
  }
  for (const reference of Object.values(env.references ?? {})) {
    if (isRelativeDestination(reference.href)) {
      found.add(reference.href);
    }
  }
  return [...found];
}

/**
 * Gives a destination's path part (without `?query` or `#fragment` and
 * backslash escapes) its new value; `bracketed` when it is written in
 * `<…>`. Returning the path unchanged keeps the destination as written.
 */
export type Rebase = (path: string, form: { bracketed: boolean }) => string;

/** A replacement in one line; lines and columns are 0-based. */
export interface LinkEdit {
  line: number;
  start: number;
  end: number;
  text: string;
}

/**
 * Rewrites the relative destinations of inline links, images and reference
 * definitions in `body` (`\n` line endings) with `rebase`, which gets the
 * path part (without `?query` or `#fragment`) and returns the new one.
 * A destination that cannot be told apart in the source (the same text in
 * a code span, a destination split over lines) is left as written and
 * listed in `unlocated`.
 */
export function rebaseLinks(
  body: string,
  rebase: Rebase,
): { text: string; unlocated: string[] } {
  const lines = body.split('\n');
  const { edits, unlocated } = linkEdits(body, rebase);
  edits
    .sort((a, b) => b.line - a.line || b.start - a.start)
    .forEach((edit) => {
      const text = lines[edit.line] ?? '';
      lines[edit.line] =
        text.slice(0, edit.start) + edit.text + text.slice(edit.end);
    });
  return { text: lines.join('\n'), unlocated };
}

/**
 * The edits `rebaseLinks` makes, in order of appearance, without the ones
 * that would write what is there already; `unlocated` as there.
 */
export function linkEdits(
  body: string,
  rebase: Rebase,
): { edits: LinkEdit[]; unlocated: string[] } {
  const env: Env = {};
  const tokens = md.parse(body, env);
  const lines = body.split('\n');
  const edits: LinkEdit[] = [];
  const unlocated = new Set<string>();
  // Without a footnote plugin markdown-it reads `[^1]: [c](calm.md)` as a
  // reference definition with the destination `[c](calm.md)`, and `[^1]`
  // in the text as a link to it. Pandoc reads a footnote: its links are
  // found below, line by line.
  const definitions = Object.entries(env.references ?? {});
  const footnotes = new Set(
    definitions
      .filter(([label]) => label.startsWith('^'))
      .map(([, reference]) => reference.href),
  );
  const references = new Set(
    definitions
      .filter(([label]) => !label.startsWith('^'))
      .map(([, reference]) => reference.href)
      .filter(isRelativeDestination),
  );

  const covered = new Set<number>();
  /** Lines of indented code: a footnote's further paragraphs to pandoc. */
  const indented = new Set<number>();
  for (const token of tokens) {
    if (token.map) {
      for (let line = token.map[0]; line < token.map[1]; line++) {
        covered.add(line);
        if (token.type === 'code_block') {
          indented.add(line);
        }
      }
    }
    if (token.type !== 'inline') {
      continue;
    }
    const counts = new Map<string, number>();
    const codes: string[] = [];
    for (const child of token.children ?? []) {
      const href = destinationOf(child);
      if (
        href !== null &&
        isRelativeDestination(href) &&
        !footnotes.has(href)
      ) {
        counts.set(href, (counts.get(href) ?? 0) + 1);
      }
      if (child.type === 'code_inline') {
        codes.push(child.content);
      }
    }
    if (counts.size === 0) {
      continue;
    }
    if (!token.map) {
      // Table cells: no lines to look in.
      counts.forEach((_, href) => unlocated.add(href));
      continue;
    }
    const found = new Map<string, LinkEdit[]>();
    for (let line = token.map[0]; line < token.map[1]; line++) {
      for (const { href, edit } of destinationsIn(lines[line] ?? '', line)) {
        if (counts.has(href)) {
          found.set(href, [...(found.get(href) ?? []), edit]);
        }
      }
    }
    for (const [href, count] of counts) {
      const matches = found.get(href) ?? [];
      const inCode = codes.some((code) =>
        matches.some((edit) => code.includes(`](${edit.text}`)),
      );
      const explained =
        matches.length === count ||
        (matches.length < count && references.has(href));
      if (inCode || !explained) {
        unlocated.add(href);
        continue;
      }
      for (const edit of matches) {
        edits.push({ ...edit, text: rewrite(edit.text, rebase) });
      }
    }
  }

  // Reference definitions leave no token: they are on lines no block covers.
  const defined = new Set<string>();
  lines.forEach((text, line) => {
    if (covered.has(line)) {
      return;
    }
    const match = /^( {0,3}\[(?:[^\]\\]|\\.)+\]:[ \t]*)(<[^<>\n]*>|\S+)/.exec(
      text,
    );
    if (!match) {
      return;
    }
    const raw = match[2] ?? '';
    const href = hrefOf(raw);
    if (!references.has(href)) {
      return;
    }
    defined.add(href);
    const start = (match[1] ?? '').length;
    edits.push({
      line,
      start,
      end: start + raw.length,
      text: rewrite(raw, rebase),
    });
  });
  for (const href of references) {
    if (!defined.has(href)) {
      unlocated.add(href);
    }
  }

  // Footnotes: the definition line, unless markdown-it made it a paragraph
  // (then the inline pass had it), and the indented paragraphs below it.
  let inFootnote = false;
  lines.forEach((text, line) => {
    const definition = /^ {0,3}\[\^[^\]\s]+\]:/.exec(text);
    let from: number | undefined;
    if (definition) {
      inFootnote = true;
      from = covered.has(line) ? undefined : definition[0].length;
    } else if (inFootnote && text.trim() !== '') {
      inFootnote = indented.has(line);
      from = inFootnote ? 0 : undefined;
    }
    if (from === undefined) {
      return;
    }
    const rest = text.slice(from);
    for (const { href, edit } of destinationsIn(rest, line)) {
      if (!isRelativeDestination(href)) {
        continue;
      }
      if (rest.includes('`')) {
        // A code span may hold it: not told apart here.
        unlocated.add(href);
        continue;
      }
      edits.push({
        ...edit,
        start: edit.start + from,
        end: edit.end + from,
        text: rewrite(edit.text, rebase),
      });
    }
  });

  return {
    edits: edits
      .filter(
        (edit) =>
          edit.text !== (lines[edit.line] ?? '').slice(edit.start, edit.end),
      )
      .sort((a, b) => a.line - b.line || a.start - b.start),
    unlocated: [...unlocated],
  };
}

/** A file that moved: paths relative to the project folder, with `/`. */
export interface PathMove {
  from: string;
  to: string;
}

/**
 * The edits that keep the relative links and images of a file working
 * after `moves`, all the moves of one change. `file` is the file's own
 * path before and after (the same when it stayed). Destinations are
 * resolved from the folder the file was in; one that led to a moved file
 * leads to its new place, and a moved file's other destinations are
 * written from its new folder. `#fragment` and `?query` stay, and so does
 * every destination that still works. `text` is the whole file: front
 * matter is skipped, lines count from the top, the byte order mark does
 * not count. With `foldCase` (Windows) paths match whatever their case.
 * `unlocated` counts the destinations that needed a change but could not
 * be told apart in the text (see `rebaseLinks`), so they stay as written.
 */
export function relinkEdits(
  text: string,
  file: PathMove,
  moves: readonly PathMove[],
  { foldCase = false }: { foldCase?: boolean } = {},
): { edits: LinkEdit[]; unlocated: number } {
  const key = (path: string) => {
    const normalized = normalizePath(path);
    return foldCase ? normalized.toLowerCase() : normalized;
  };
  const moved = new Map(
    moves.map((move) => [key(move.from), normalizePath(move.to)]),
  );
  const oldFolder = parentFolder(normalizePath(file.from));
  const newFolder = parentFolder(normalizePath(file.to));
  if (oldFolder === newFolder && !mentionsAny(text, moves)) {
    return { edits: [], unlocated: 0 };
  }
  const rebase: Rebase = (path, { bracketed }) => {
    const decoded = decodePath(path);
    const target = normalizePath(joinPath(oldFolder, decoded));
    const now = moved.get(key(target));
    if (now === undefined) {
      if (key(joinPath(newFolder, decoded)) === key(target)) {
        return path;
      }
    } else if (now === target && oldFolder === newFolder) {
      return path;
    }
    const slash = decoded.endsWith('/') ? '/' : '';
    const relative = relativePath(newFolder || '.', now ?? target) + slash;
    return encodePath(relative, decoded !== path, bracketed);
  };

  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const offset = splitFrontMatter(normalized).bodyOffsetLines;
  const body = normalized.split('\n').slice(offset).join('\n');
  const { edits, unlocated } = linkEdits(body, rebase);
  return {
    edits: edits.map((edit) => ({ ...edit, line: edit.line + offset })),
    unlocated: unlocated.filter((href) => rewrite(href, rebase) !== href)
      .length,
  };
}

/**
 * `text`, a whole file at `from`, with its relative links and images
 * written as seen from `to`, so they still lead where they did once the
 * text is there (a merge into a scribble in another folder). Paths are
 * absolute, with `/`; on paths with different Windows drives the text
 * stays as it is. `unlocated` as in `relinkEdits`.
 */
export function rebaseFileText(
  text: string,
  from: string,
  to: string,
  options: { foldCase?: boolean } = {},
): { text: string; unlocated: number } {
  const drive = (path: string) =>
    /^\/?([a-zA-Z]):\//.exec(path)?.[1]?.toLowerCase() ?? '';
  if (drive(from) !== drive(to)) {
    return { text, unlocated: 0 };
  }
  const { edits, unlocated } = relinkEdits(text, { from, to }, [], options);
  return { text: applyLineEdits(text, edits), unlocated };
}

/** Whether `text` may hold a link to one of the moved files. */
function mentionsAny(text: string, moves: readonly PathMove[]): boolean {
  if (!/\]\(|\]:/.test(text)) {
    return false;
  }
  // Hex digits in `%c3%a9` may be written in either case, and `\(` for `(`.
  const lower = [text, unescapePunctuation(text)].map((form) =>
    form.toLowerCase(),
  );
  return moves.some((move) => {
    const name = move.from.split('/').pop() ?? '';
    return (
      name !== '' &&
      [name, encodePath(name, true), encodePath(name, false)].some((form) =>
        lower.some((written) => written.includes(form.toLowerCase())),
      )
    );
  });
}

function parentFolder(path: string): string {
  const cut = path.lastIndexOf('/');
  return cut < 0 ? '' : path.slice(0, cut);
}

function joinPath(folder: string, path: string): string {
  return folder === '' ? path : `${folder}/${path}`;
}

/** The path as a file name: `%20` is a space. Kept when not valid. */
function decodePath(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/**
 * A path as a link destination: every segment percent-encoded when the
 * link was written that way, else only the characters a destination
 * cannot hold as they are.
 */
function encodePath(path: string, encoded: boolean, bracketed = false): string {
  if (encoded) {
    return path
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');
  }
  // In `<…>` spaces, brackets and parentheses may stay as they are.
  return path.replace(
    bracketed ? /[\n%#?<>\\]/g : /[\s%#?<>()[\]\\]/g,
    (char) =>
      `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`,
  );
}

/**
 * The inline link and image destinations written in `text` (`](dest`),
 * with what markdown-it makes of each and an edit that keeps it.
 */
function destinationsIn(
  text: string,
  line: number,
): { href: string; edit: LinkEdit }[] {
  const pattern =
    /\]\([ \t]*(<[^<>\n]*>|[^\s()<>]*(?:\([^\s()]*\)[^\s()<>]*)*)/g;
  return [...text.matchAll(pattern)].map((match) => {
    const raw = match[1] ?? '';
    const start = (match.index ?? 0) + match[0].length - raw.length;
    return {
      href: hrefOf(raw),
      edit: { line, start, end: start + raw.length, text: raw },
    };
  });
}

/** A destination as written (maybe in `<>`) as markdown-it reads it. */
function hrefOf(raw: string): string {
  const dest = raw.startsWith('<') ? raw.slice(1, -1) : raw;
  return md.normalizeLink(unescapePunctuation(dest));
}

/** `calm\(1\).md` as `calm(1).md`: backslash escapes taken out. */
function unescapePunctuation(text: string): string {
  return text.replace(/\\([!-/:-@[-`{-~])/g, '$1');
}

/**
 * A raw destination (maybe in `<>`) with its path part rebased; as written
 * when `rebase` keeps the path. `rebase` gets the path without backslash
 * escapes.
 */
function rewrite(raw: string, rebase: Rebase): string {
  const bracketed = raw.startsWith('<');
  const dest = bracketed ? raw.slice(1, -1) : raw;
  const cut = dest.search(/[?#]/);
  const path = unescapePunctuation(cut < 0 ? dest : dest.slice(0, cut));
  const suffix = cut < 0 ? '' : dest.slice(cut);
  const next = rebase(path, { bracketed });
  if (next === path) {
    return raw;
  }
  return bracketed ? `<${next}${suffix}>` : `${next}${suffix}`;
}
