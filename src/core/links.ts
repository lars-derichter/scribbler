/**
 * Relative link and image destinations, rewritten for a file in another
 * folder: a scribble's `![](img/map.png)` must still find its image from
 * the export's folder. Destinations are found through markdown-it, so code
 * spans and code blocks are left alone.
 */
import MarkdownIt from 'markdown-it';

const md = new MarkdownIt({ html: true });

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
  const env: { references?: Record<string, { href: string }> } = {};
  const found = new Set<string>();
  for (const token of md.parse(body, env)) {
    for (const child of token.children ?? []) {
      const href =
        child.type === 'link_open'
          ? child.attrGet('href')
          : child.type === 'image'
            ? child.attrGet('src')
            : null;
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

interface Edit {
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
  rebase: (path: string) => string,
): { text: string; unlocated: string[] } {
  const env: { references?: Record<string, { href: string }> } = {};
  const tokens = md.parse(body, env);
  const lines = body.split('\n');
  const edits: Edit[] = [];
  const unlocated = new Set<string>();
  const references = new Set(
    Object.values(env.references ?? {})
      .map((reference) => reference.href)
      .filter(isRelativeDestination),
  );

  const covered = new Set<number>();
  for (const token of tokens) {
    if (token.map) {
      for (let line = token.map[0]; line < token.map[1]; line++) {
        covered.add(line);
      }
    }
    if (token.type !== 'inline') {
      continue;
    }
    const counts = new Map<string, number>();
    const codes: string[] = [];
    for (const child of token.children ?? []) {
      const href =
        child.type === 'link_open'
          ? child.attrGet('href')
          : child.type === 'image'
            ? child.attrGet('src')
            : null;
      if (href !== null && isRelativeDestination(href)) {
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
    const found = new Map<string, Edit[]>();
    for (let line = token.map[0]; line < token.map[1]; line++) {
      const text = lines[line] ?? '';
      const pattern =
        /\]\([ \t]*(<[^<>\n]*>|[^\s()<>]*(?:\([^\s()]*\)[^\s()<>]*)*)/g;
      for (const match of text.matchAll(pattern)) {
        const raw = match[1] ?? '';
        const dest = raw.startsWith('<') ? raw.slice(1, -1) : raw;
        const href = md.normalizeLink(dest);
        if (!counts.has(href)) {
          continue;
        }
        const start = (match.index ?? 0) + match[0].length - raw.length;
        const edit = { line, start, end: start + raw.length, text: raw };
        found.set(href, [...(found.get(href) ?? []), edit]);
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
    const href = md.normalizeLink(raw.startsWith('<') ? raw.slice(1, -1) : raw);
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

  edits
    .sort((a, b) => b.line - a.line || b.start - a.start)
    .forEach((edit) => {
      const text = lines[edit.line] ?? '';
      lines[edit.line] =
        text.slice(0, edit.start) + edit.text + text.slice(edit.end);
    });
  return { text: lines.join('\n'), unlocated: [...unlocated] };
}

/** A raw destination (maybe in `<>`) with its path part rebased. */
function rewrite(raw: string, rebase: (path: string) => string): string {
  const bracketed = raw.startsWith('<');
  const dest = bracketed ? raw.slice(1, -1) : raw;
  const cut = dest.search(/[?#]/);
  const path = cut < 0 ? dest : dest.slice(0, cut);
  const suffix = cut < 0 ? '' : dest.slice(cut);
  const rebased = rebase(path) + suffix;
  return bracketed ? `<${rebased}>` : rebased;
}
