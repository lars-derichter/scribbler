/**
 * Export: compiles a selection of the outline into one markdown document,
 * with heading levels that follow the outline. See docs/export-and-pandoc.md.
 */
import { stringify } from 'yaml';
import { readScribbleMeta, splitFrontMatter } from './frontmatter';
import type { CascadingMeta, Manifest, ScribbleNode } from './manifest/types';
import {
  blankBeforeHeadings,
  deriveTitle,
  escapeHeadingText,
  getHeadings,
  getTitleHeading,
  removeScribbleMarkers,
  removeTitleHeading,
  setHeadingLevel,
  shiftHeadings,
} from './markdown';
import { normalizePath, rebaseLinks, relativePath } from './links';
import { MetaResolver } from './metadata';
import { countWords } from './wordcount';
import { formatNumber, formatWords } from './words';

/** The text of one scribble's file, as the extension read it. */
export interface CompileFile {
  /** The whole file, front matter included. */
  text: string;
  exists: boolean;
}

export interface CompileOptions {
  /** Heading level of the titles at depth 1. Default 1. */
  baseLevel?: number;
  /** Per depth: `false` drops the title headings at that depth. */
  emit?: Readonly<Record<number, boolean>>;
  /**
   * Emit a selected section's title as a heading at `baseLevel`, with
   * everything below it one level deeper.
   */
  sectionTitles?: boolean;
  /**
   * The pandoc YAML metadata block: `false` never writes it, `true` always
   * does, unset writes it when there is metadata.
   */
  yamlHeader?: boolean;
  /** Merged over the manifest's `metadata`, key by key. */
  metadata?: Readonly<Record<string, unknown>>;
}

/**
 * Why a scribble in the selection was left out: excluded from export, its
 * file missing, or (a selected root only) it sits in the Trash.
 */
export type SkipReason = 'excluded' | 'missing' | 'trash';

export interface CompileResult {
  markdown: string;
  stats: {
    /** Scribbles whose text is in the output. */
    scribbles: number;
    /** Their words, counted as the outline counts them. */
    words: number;
    /** Scribbles in the selection that were left out, in outline order. */
    skipped: { id: string; reason: SkipReason }[];
  };
  warnings: string[];
}

export interface CompileInput {
  manifest: Pick<
    Manifest,
    | 'title'
    | 'titleMode'
    | 'metadata'
    | 'statuses'
    | 'labels'
    | 'defaults'
    | 'sections'
  >;
  /** By node id. Nodes without an entry count as missing files. */
  files: ReadonlyMap<string, CompileFile>;
  /** Section and node ids; each brings its subtree. Order does not matter. */
  selection: readonly string[];
  options?: CompileOptions;
  /**
   * The project folder and the output's folder, absolute with `/`. When
   * set, relative link and image destinations are rewritten to work from
   * the output's folder.
   */
  paths?: { project: string; output: string };
}

/** Deepest markdown heading level. */
const MAX_LEVEL = 6;

interface Part {
  data: Record<string, unknown>;
  body: string;
  text: string;
  /** What was wrong with the front matter, for a warning. */
  problem?: string;
}

/**
 * Compiles the selection in outline order. A selected section contributes
 * its scribbles, a selected scribble itself and its subtree; what is
 * selected twice (a chapter and one of its scenes) is emitted once.
 * Scribbles that are not exported (the include exception) are skipped with
 * their subtrees; missing files are skipped with a warning, their children
 * are not. A selected scribble in the Trash is skipped with its subtree and
 * a warning; the Trash section selected as a whole exports its scribbles.
 */
export function compile(input: CompileInput): CompileResult {
  const { manifest, files, options = {} } = input;
  const baseLevel = options.baseLevel ?? 1;
  const result: CompileResult = {
    markdown: '',
    stats: { scribbles: 0, words: 0, skipped: [] },
    warnings: [],
  };

  const parts = new Map<string, Part>();
  const meta = new Map<string, CascadingMeta>();
  for (const [id, file] of files) {
    if (!file.exists) {
      continue;
    }
    const part = readPart(normalize(file.text), manifest.titleMode);
    parts.set(id, part);
    meta.set(id, readScribbleMeta(part.data));
  }
  const resolver = new MetaResolver(manifest, meta);

  const blocks: string[] = [];
  /** A section title, written once its section exports something. */
  let pendingTitle: string | undefined;
  const push = (block: string): void => {
    if (pendingTitle !== undefined) {
      blocks.push(pendingTitle);
      pendingTitle = undefined;
    }
    blocks.push(block);
  };
  const emitNode = (
    node: ScribbleNode,
    folder: string,
    depth: number,
    offset: number,
  ): void => {
    if (resolver.resolve(node.id)?.exported === false) {
      skipSubtree(node, result);
      return;
    }
    const part = parts.get(node.id);
    if (part) {
      const paths = input.paths;
      const rendered = render(part, node.file, {
        rebase:
          paths &&
          ((path) =>
            relativePath(
              paths.output,
              normalizePath(`${paths.project}/${folder}/${path}`),
            )),
        label: `${folder}/${node.file}`,
        titleMode: manifest.titleMode,
        level: baseLevel + depth - 1 + offset,
        emitTitle: options.emit?.[depth] !== false,
      });
      if (rendered.text !== '') {
        push(rendered.text);
      }
      if (part.problem) {
        result.warnings.push(`${folder}/${node.file}: ${part.problem}`);
      }
      result.warnings.push(...rendered.warnings);
      result.stats.scribbles++;
      result.stats.words += countWords(part.text);
    } else {
      result.stats.skipped.push({ id: node.id, reason: 'missing' });
      result.warnings.push(
        `Skipped ${folder}/${node.file}: the file is missing`,
      );
    }
    for (const child of node.children ?? []) {
      emitNode(child, folder, depth + 1, offset);
    }
  };

  for (const root of selectionRoots(manifest.sections, input.selection)) {
    if (root.kind === 'unknown') {
      result.warnings.push(
        `The selection names '${root.id}', which is not in the outline`,
      );
      continue;
    }
    const section = root.section;
    if (root.kind === 'node' && section.kind === 'trash') {
      // Deleted writing stays out unless the Trash itself is selected.
      result.stats.skipped.push({ id: root.node.id, reason: 'trash' });
      result.warnings.push(
        `Skipped ${section.folder}/${root.node.file}: it is in the Trash`,
      );
      continue;
    }
    if (root.kind === 'section') {
      let offset = 0;
      if (options.sectionTitles) {
        pendingTitle = heading(baseLevel, section.title);
        offset = 1;
      }
      for (const child of section.children) {
        emitNode(child, section.folder, 1, offset);
      }
      pendingTitle = undefined;
    } else {
      emitNode(root.node, section.folder, 1, 0);
    }
  }

  const header = yamlHeader(manifest, options);
  if (header !== '') {
    blocks.unshift(header);
  }
  result.markdown = blocks.length > 0 ? `${blocks.join('\n\n')}\n` : '';
  return result;
}

/**
 * The pandoc YAML metadata block, without a line ending after the closing
 * fence; '' when there is none. The project's `metadata` with the options'
 * `metadata` merged over it; `title` is the project title unless the
 * metadata sets one.
 */
export function yamlHeader(
  manifest: Pick<Manifest, 'title' | 'metadata'>,
  options: Pick<CompileOptions, 'yamlHeader' | 'metadata'> = {},
): string {
  if (options.yamlHeader === false) {
    return '';
  }
  const metadata = { ...manifest.metadata, ...options.metadata };
  if (Object.keys(metadata).length === 0 && options.yamlHeader !== true) {
    return '';
  }
  const value =
    'title' in metadata ? metadata : { title: manifest.title, ...metadata };
  // No line width: long values stay on one line instead of being folded.
  return `---\n${stringify(value, { lineWidth: 0 })}---`;
}

export type Root =
  | { kind: 'section'; section: Manifest['sections'][number] }
  | {
      kind: 'node';
      section: Manifest['sections'][number];
      node: ScribbleNode;
    }
  | { kind: 'unknown'; id: string };

/**
 * The selected items that no other selected item contains, in outline order;
 * unknown ids last.
 */
export function selectionRoots(
  sections: Manifest['sections'],
  selection: readonly string[],
): Root[] {
  const wanted = new Set(selection);
  const found = new Set<string>();
  const roots: Root[] = [];
  for (const section of sections) {
    const sectionWanted = wanted.has(section.id);
    if (sectionWanted) {
      found.add(section.id);
      roots.push({ kind: 'section', section });
    }
    const visit = (node: ScribbleNode, covered: boolean): void => {
      const selected = wanted.has(node.id);
      if (selected) {
        found.add(node.id);
        if (!covered) {
          roots.push({ kind: 'node', section, node });
        }
      }
      for (const child of node.children ?? []) {
        visit(child, covered || selected);
      }
    };
    for (const node of section.children) {
      visit(node, sectionWanted);
    }
  }
  for (const id of wanted) {
    if (!found.has(id)) {
      roots.push({ kind: 'unknown', id });
    }
  }
  return roots;
}

/**
 * Why a compiled export holds none of its scribbles, or undefined when it
 * holds one: every root it names is gone from the outline (`unknown`), no
 * scribble could be read (`unreadable`), every root it names is in the
 * Trash (`trash`), every scribble is excluded from export (`excluded`), the
 * selection holds no scribble (`empty`), or more than one of these
 * (`mixed`). Writing such an export would replace a usable output with
 * nothing.
 */
export type EmptyExport =
  'unknown' | 'unreadable' | 'trash' | 'excluded' | 'empty' | 'mixed';

/** How many roots or scribbles each cause kept out of an export. */
interface EmptyCauses {
  /** Roots the outline no longer has. */
  gone: number;
  /** Roots in all. */
  roots: number;
  missing: number;
  trash: number;
  excluded: number;
}

function emptyCauses(
  sections: Manifest['sections'],
  selection: readonly string[],
  stats: CompileResult['stats'],
): EmptyCauses {
  const roots = selectionRoots(sections, selection);
  const count = (reason: SkipReason) =>
    stats.skipped.filter((skip) => skip.reason === reason).length;
  return {
    gone: roots.filter((root) => root.kind === 'unknown').length,
    roots: roots.length,
    missing: count('missing'),
    trash: count('trash'),
    excluded: count('excluded'),
  };
}

export function emptyExport(
  sections: Manifest['sections'],
  selection: readonly string[],
  stats: CompileResult['stats'],
): EmptyExport | undefined {
  if (stats.scribbles > 0) {
    return undefined;
  }
  const causes = emptyCauses(sections, selection, stats);
  const found: EmptyExport[] = [];
  if (causes.gone > 0) {
    // Roots that are there but hold nothing are a cause of their own.
    found.push(causes.gone === causes.roots ? 'unknown' : 'mixed');
  }
  if (causes.missing > 0) {
    found.push('unreadable');
  }
  if (causes.trash > 0) {
    found.push('trash');
  }
  if (causes.excluded > 0) {
    found.push('excluded');
  }
  if (found.length === 0) {
    return 'empty';
  }
  return found.length === 1 ? found[0] : 'mixed';
}

/**
 * Why an export holds none of its scribbles, in the writer's words, as the
 * start of a sentence: with counts per cause when there is more than one.
 */
export function emptyExportReason(
  sections: Manifest['sections'],
  selection: readonly string[],
  stats: CompileResult['stats'],
): string | undefined {
  const why = emptyExport(sections, selection, stats);
  switch (why) {
    case undefined:
      return undefined;
    case 'unknown':
      return 'None of the scribbles or sections this export names is in the outline anymore';
    case 'unreadable':
      return 'None of the scribbles in this export could be read: their files are missing';
    case 'trash':
      return 'Every scribble this export names is in the Trash';
    case 'excluded':
      return 'Every scribble in this export is excluded from export (include: false)';
    case 'empty':
      return 'This export holds no scribbles';
    case 'mixed':
      break;
  }
  const causes = emptyCauses(sections, selection, stats);
  const scribbles = (n: number) => `${n} ${n === 1 ? 'scribble' : 'scribbles'}`;
  const is = (n: number) => (n === 1 ? 'is' : 'are');
  const parts: string[] = [];
  if (causes.gone > 0) {
    parts.push(
      `${causes.gone} ${causes.gone === 1 ? 'scribble or section it names is' : 'scribbles or sections it names are'} no longer in the outline`,
    );
  }
  if (causes.missing > 0) {
    parts.push(
      `${scribbles(causes.missing)} could not be read (the file is missing)`,
    );
  }
  if (causes.trash > 0) {
    parts.push(`${scribbles(causes.trash)} ${is(causes.trash)} in the Trash`);
  }
  if (causes.excluded > 0) {
    parts.push(
      `${scribbles(causes.excluded)} ${is(causes.excluded)} excluded from export (include: false)`,
    );
  }
  if (parts.length === 1) {
    parts.push('the rest holds no scribbles');
  }
  const last = parts.pop() ?? '';
  return `This export holds none of its scribbles: ${parts.join(', ')} and ${last}`;
}

function skipSubtree(node: ScribbleNode, result: CompileResult): void {
  result.stats.skipped.push({ id: node.id, reason: 'excluded' });
  for (const child of node.children ?? []) {
    skipSubtree(child, result);
  }
}

/**
 * One scribble's text at title level `level`. In heading mode the title
 * heading is moved to that level and the body headings by the same amount;
 * without a title heading (and in frontmatter mode) a heading is generated
 * from the derived title, and the body headings move as if the title had
 * been a level 1 heading. `emitTitle: false` drops the title, the body
 * moves all the same.
 */
function render(
  part: Part,
  fileName: string,
  opts: {
    titleMode: Manifest['titleMode'];
    level: number;
    emitTitle: boolean;
    rebase: ((path: string) => string) | undefined;
    /** The file, for warnings: `draft/a.md`. */
    label: string;
  },
): { text: string; title: string; warnings: string[] } {
  let body = removeScribbleMarkers(part.body);
  const warnings: string[] = [];
  if (opts.rebase) {
    const rebased = rebaseLinks(body, opts.rebase);
    body = rebased.text;
    for (const href of rebased.unlocated) {
      warnings.push(
        `${opts.label}: the link to ${href} could not be told apart in the text, so it was left as written`,
      );
    }
  }
  const title = deriveTitle({
    titleMode: opts.titleMode,
    body,
    data: part.data,
    fileName,
  });
  const { level, emitTitle } = opts;
  const titleHeading =
    opts.titleMode === 'heading' ? getTitleHeading(body) : undefined;
  const titleLevel = titleHeading?.level ?? 1;
  const delta = level - titleLevel;
  const others = getHeadings(body, { nested: true }).filter(
    (h) => h.startLine !== titleHeading?.startLine,
  );
  if (opts.titleMode === 'heading' && !titleHeading && others.length > 0) {
    warnings.push(
      `'${title}' has headings but does not open with one, so its title came from the file name: is a paragraph above its title heading?`,
    );
  }
  if (others.some((h) => h.level < titleLevel)) {
    warnings.push(
      `Headings in '${title}' are above its title's level, so in the export they do not sit under its title`,
    );
  }
  if (
    (emitTitle && level > MAX_LEVEL) ||
    others.some((h) => h.level + delta > MAX_LEVEL)
  ) {
    warnings.push(
      `Headings in '${title}' deeper than level ${MAX_LEVEL} were flattened`,
    );
  }

  let text: string;
  if (titleHeading) {
    const skipLines = [titleHeading.startLine];
    text = shiftHeadings(body, delta, { skipLines, nested: true });
    text = emitTitle
      ? setHeadingLevel(text, titleHeading.startLine, level)
      : removeTitleHeading(text);
    text = trimBlankLines(text);
  } else {
    text = trimBlankLines(shiftHeadings(body, delta, { nested: true }));
    if (emitTitle) {
      const generated = heading(level, title);
      text = text === '' ? generated : `${generated}\n\n${text}`;
    }
  }
  return { text: blankBeforeHeadings(text), title, warnings };
}

/** An ATX heading at `level` (clamped to 1..6) for plain-text `title`. */
function heading(level: number, title: string): string {
  const hashes = '#'.repeat(Math.min(MAX_LEVEL, Math.max(1, level)));
  const text = escapeHeadingText(title.replace(/\s+/g, ' ').trim());
  return text ? `${hashes} ${text}` : hashes;
}

/**
 * Splits a scribble's text. Front matter that cannot be read never makes
 * words disappear without a warning: without a closing fence the whole
 * text is the body; a block that is valid YAML but not a map is prose, so
 * it stays in the body, its fences as scene breaks; YAML that does not
 * parse is left out (it is metadata with a typo), and in frontmatter mode
 * its `title:` line still gives the title.
 */
function readPart(text: string, titleMode: Manifest['titleMode']): Part {
  const split = splitFrontMatter(text);
  const part: Part = { data: split.data, body: split.body, text };
  switch (split.errorKind) {
    case 'unclosed':
      part.problem =
        'the front matter has no closing --- line, so all of it was exported as text';
      break;
    case 'notMap': {
      const lines = text.split('\n');
      const close = split.bodyOffsetLines - 1;
      // The fences become scene breaks: `---` below text would make it a
      // heading, and at the top of a document pandoc reads it as YAML.
      lines[0] = '* * *';
      lines[close] = '* * *';
      if ((lines[close - 1] ?? '').trim() !== '') {
        lines.splice(close, 0, '');
      }
      part.body = lines.join('\n');
      part.problem =
        'the block between the --- lines at the top is not a map of keys and values, so it was exported as text';
      break;
    }
    case 'invalid': {
      part.problem = `the front matter is not valid YAML (${split.error ?? ''}), so it was left out and its metadata ignored`;
      const title = /^title:[ \t]*(.+?)[ \t]*$/m.exec(split.raw ?? '')?.[1];
      if (titleMode === 'frontmatter' && title) {
        part.data = { title: title.replace(/^(['"])(.*)\1$/, '$2') };
      }
      break;
    }
    default:
      break;
  }
  return part;
}

/** Without a byte order mark, with `\n` line endings. */
function normalize(text: string): string {
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

/** Drops blank lines at the start and the end; '' when nothing is left. */
function trimBlankLines(text: string): string {
  const trimmed = text
    .replace(/^(?:[ \t]*\n)+/, '')
    .replace(/(?:\n[ \t]*)+$/, '');
  return trimmed.trim() === '' ? '' : trimmed;
}

/** "Exported 12 scribbles (4,321 words) to build/novel.md". */
export function exportSummary(
  stats: Pick<CompileResult['stats'], 'scribbles' | 'words'>,
  output: string,
  locale: string,
): string {
  const scribbles = `${formatNumber(stats.scribbles, locale)} ${stats.scribbles === 1 ? 'scribble' : 'scribbles'}`;
  return `Exported ${scribbles} (${formatWords(stats.words, locale)}) to ${output}`;
}
