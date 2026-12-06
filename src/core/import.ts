/**
 * Import: turns markdown files and folders from outside the outline into
 * scribbles. The extension reads the picked files into a tree of
 * `ImportEntry`s; `planImport` decides, without touching anything, which
 * scribbles that gives (titles, file names, text, nesting), what is
 * skipped and why, and what the writer should check afterwards. Folders
 * become scribbles with their contents as children; the text of a folder
 * comes from its `index.md`, `README.md` or `_index.md`.
 */
import { isMarkerLike } from './composite';
import { BOM } from './encoding';
import { Document } from 'yaml';
import {
  FrontMatterError,
  frontMatterBlock,
  readScribbleMeta,
  setFrontMatter,
  splitFrontMatter,
} from './frontmatter';
import { newId, type RandomSource } from './ids';
import { normalizePath, relativeDestinations } from './links';
import type { ScribbleNode, TitleMode } from './manifest/types';
import { getTitleHeading, setTitle } from './markdown';
import { newScribbleText } from './project';
import { slugify, uniqueFileName } from './slug';
import { deepEqual, detectEol, displaySafe } from './util';
import { stringifyYaml } from './yamlText';

/**
 * What the extension reads before it gives up with a message, so a
 * mistaken pick (a home folder, a disk) never reads gigabytes.
 */
export const IMPORT_LIMITS = {
  /** Markdown files to read. */
  files: 5000,
  /** Files and folders to look at, markdown or not. */
  entries: 50_000,
  /** Folders inside folders. */
  depth: 32,
  /** One markdown file; a larger one is skipped. */
  fileBytes: 10 * 1024 * 1024,
  /** All markdown files together. */
  totalBytes: 200 * 1024 * 1024,
} as const;

/** Above this many files the preview tells the writer to check the plan. */
export const MANY_FILES = 500;

/** A file or folder to import, as the extension read it. */
export interface ImportEntry {
  name: string;
  /** Absolute path with `/` between segments. */
  path: string;
  kind: 'file' | 'folder';
  /** A markdown file's text, byte order mark included. */
  text?: string;
  /** Set for a markdown file that is not valid UTF-8. */
  encodingError?: true;
  /** Why the reader left the entry out: a link, too large, unreadable. */
  skipped?: string;
  children?: ImportEntry[];
}

/**
 * Where the import goes, for links and messages. The labels go into
 * messages as they are: make names in them safe with `displaySafe`.
 */
export interface ImportTarget {
  /** How messages name it: `Draft`, or `'Chapter One'` for a scribble. */
  label: string;
  /** The section folder, absolute with `/` between segments. */
  folderPath: string;
  /** The section folder as messages show it: `draft/`. */
  folderLabel: string;
}

export interface ImportOptions {
  titleMode: TitleMode;
  mode: 'copy' | 'move';
  target: ImportTarget;
  /** Every file name in the target section's folder: manifest and disk. */
  existingNames: ReadonlySet<string>;
  /** Every id in the project. */
  takenIds: ReadonlySet<string>;
  random?: RandomSource;
}

/** One scribble an import creates. */
export interface PlannedScribble {
  id: string;
  /** The new file name in the section folder. */
  file: string;
  title: string;
  /** The new file's whole text, byte order mark included. */
  text: string;
  /**
   * The file the text comes from (absolute path), with its text as read;
   * undefined for a folder without an index file, which gets a new file.
   */
  source?: { path: string; text: string };
  /** The file or folder it comes from, as the plan shows it. */
  from: string;
  /** True when the title was added to the text (heading or front matter). */
  titleAdded: boolean;
  children: PlannedScribble[];
}

export interface SkippedEntry {
  /** As the plan shows it; folders end in `/`. */
  path: string;
  kind: 'file' | 'folder';
  reason: string;
}

export interface ImportPlan {
  mode: ImportOptions['mode'];
  target: ImportTarget;
  /** The top-level scribbles, with their children. */
  scribbles: PlannedScribble[];
  skipped: SkippedEntry[];
  /** Hidden files and folders and `node_modules`, left out silently. */
  hidden: number;
  /** Things to check after the import, one sentence each. */
  warnings: string[];
  /** Markdown files imported (index files included). */
  files: number;
}

/** `.md` and `.markdown`, any case. */
export function isMarkdownName(name: string): boolean {
  return /\.(?:md|markdown)$/i.test(name);
}

/** Hidden files and folders (`.git`, `.obsidian`, `.DS_Store`) and `node_modules`. */
export function isIgnoredName(name: string): boolean {
  return name.startsWith('.') || name.toLowerCase() === 'node_modules';
}

/** Names of a folder's own text, in order of preference. */
const INDEX_NAMES = ['index', 'readme', '_index'];

const collator = new Intl.Collator('en', {
  numeric: true,
  sensitivity: 'base',
});

/** Natural order by name: `2-x` before `10-x`, folders and files mixed. */
export function naturalCompare(a: string, b: string): number {
  return collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
}

/**
 * A title from a file or folder name: without the markdown extension and a
 * numeric prefix (`01-`, `01_`, `1. `), dashes and underscores as spaces,
 * the first letter capitalized. `Untitled` when nothing is left.
 */
export function titleFromName(name: string, kind: 'file' | 'folder'): string {
  const base = kind === 'file' ? name.replace(/\.(?:md|markdown)$/i, '') : name;
  const clean = (text: string) => text.replace(/[-_\s]+/g, ' ').trim();
  const words =
    clean(base.replace(/^\d+(?:[-_]+|\.(?:[ \t]+|(?=\D)))/, '')) || clean(base);
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Untitled';
}

interface Context {
  options: ImportOptions;
  names: Set<string>;
  ids: Set<string>;
  skipped: SkippedEntry[];
  hidden: number;
  files: number;
  linkWarnings: string[];
  unreadableFrontMatter: string[];
  wiki: string[];
}

/**
 * Plans an import of `entries` (the picked files and folders): the
 * scribbles to add in outline order, with ids, file names unique in the
 * target folder and their text; what is skipped and why; and warnings.
 * Each picked entry becomes a top-level scribble; the order is natural by
 * name.
 */
export function planImport(
  entries: readonly ImportEntry[],
  options: ImportOptions,
): ImportPlan {
  const context: Context = {
    options,
    names: new Set(options.existingNames),
    ids: new Set(options.takenIds),
    skipped: [],
    hidden: 0,
    files: 0,
    linkWarnings: [],
    unreadableFrontMatter: [],
    wiki: [],
  };
  const scribbles = sorted(entries).flatMap((entry) =>
    visit(entry, parentPath(entry.path), context),
  );

  const warnings = [...context.linkWarnings];
  for (const name of context.unreadableFrontMatter) {
    warnings.push(
      `${name} has front matter Scribbles can't read, so its title was not written to it: fix the front matter, then set the title`,
    );
  }
  if (context.wiki.length > 0) {
    warnings.push(
      `${count(context.wiki.length, 'file')} ${context.wiki.length === 1 ? 'uses' : 'use'} wiki links ([[...]]), which stay as plain text: ${list(context.wiki)}`,
    );
  }
  const ids = new Set([...options.takenIds, ...allIds(scribbles)]);
  for (const scribble of flattenPlanned(scribbles)) {
    if (!scribble.source) {
      continue;
    }
    const line = scribble.source.text
      .split(/\r\n|\r|\n/)
      .findIndex((text) => isMarkerLike(text, ids));
    if (line >= 0) {
      warnings.push(
        `${scribble.from} can't be shown in Scrivenings until its line ${line + 1} is changed: it looks like a Scrivenings marker (<!-- scribble...)`,
      );
    }
  }

  return {
    mode: options.mode,
    target: options.target,
    scribbles,
    skipped: context.skipped,
    hidden: context.hidden,
    warnings,
    files: context.files,
  };
}

function visit(
  entry: ImportEntry,
  base: string,
  context: Context,
): PlannedScribble[] {
  const shown = displayPath(entry, base);
  if (isIgnoredName(entry.name)) {
    context.hidden++;
    return [];
  }
  if (entry.skipped !== undefined) {
    context.skipped.push({
      path: shown,
      kind: entry.kind,
      reason: entry.skipped,
    });
    return [];
  }
  if (entry.kind === 'folder') {
    return visitFolder(entry, base, shown, context);
  }
  if (!isMarkdownName(entry.name)) {
    context.skipped.push({ path: shown, kind: 'file', reason: 'not markdown' });
    return [];
  }
  if (entry.encodingError) {
    context.skipped.push({ path: shown, kind: 'file', reason: 'not UTF-8' });
    return [];
  }
  if (entry.text === undefined) {
    context.skipped.push({
      path: shown,
      kind: 'file',
      reason: 'could not be read',
    });
    return [];
  }
  const scribble = fromText(
    entry.text,
    titleFromName(entry.name, 'file'),
    { path: entry.path, shown },
    context,
  );
  return [scribble];
}

function visitFolder(
  entry: ImportEntry,
  base: string,
  shown: string,
  context: Context,
): PlannedScribble[] {
  const children = sorted(entry.children ?? []);
  if (!hasMarkdown(entry)) {
    // Its files still show up as skipped, with their reasons.
    for (const child of children) {
      visit(child, base, context);
    }
    context.skipped.push({
      path: shown,
      kind: 'folder',
      reason: 'no markdown files inside',
    });
    return [];
  }
  const index = indexFile(children);
  const nameTitle = titleFromName(entry.name, 'folder');
  let scribble: PlannedScribble;
  if (index?.text !== undefined) {
    scribble = fromText(
      index.text,
      nameTitle,
      { path: index.path, shown: displayPath(index, base) },
      context,
    );
  } else {
    const { text } = newScribbleText(context.options.titleMode, nameTitle);
    scribble = {
      ...named(nameTitle, context),
      title: nameTitle,
      text,
      from: shown,
      titleAdded: true,
      children: [],
    };
  }
  scribble.children = children
    .filter((child) => child !== index)
    .flatMap((child) => visit(child, base, context));
  return [scribble];
}

/** Whether a folder holds a markdown file to import, at any depth. */
function hasMarkdown(entry: ImportEntry): boolean {
  return (entry.children ?? []).some((child) => {
    if (isIgnoredName(child.name) || child.skipped !== undefined) {
      return false;
    }
    return child.kind === 'folder' ? hasMarkdown(child) : importable(child);
  });
}

function importable(entry: ImportEntry): boolean {
  return (
    entry.kind === 'file' &&
    isMarkdownName(entry.name) &&
    !entry.encodingError &&
    entry.skipped === undefined &&
    entry.text !== undefined &&
    !isIgnoredName(entry.name)
  );
}

/** The folder's own text: `index.md`, else `README.md`, else `_index.md`. */
function indexFile(children: readonly ImportEntry[]): ImportEntry | undefined {
  for (const wanted of INDEX_NAMES) {
    const found = children.find(
      (child) =>
        importable(child) &&
        child.name.replace(/\.(?:md|markdown)$/i, '').toLowerCase() === wanted,
    );
    if (found) {
      return found;
    }
  }
  return undefined;
}

/** A free id and file name for a scribble titled `title`. */
function named(title: string, context: Context): { id: string; file: string } {
  const id = newId(context.ids, context.options.random);
  context.ids.add(id);
  const file = uniqueFileName(slugify(title), context.names);
  context.names.add(file);
  return { id, file };
}

/** A scribble from a markdown file's text, with its title made explicit. */
function fromText(
  text: string,
  nameTitle: string,
  source: { path: string; shown: string },
  context: Context,
): PlannedScribble {
  context.files++;
  const { titleMode } = context.options;
  const bom = text.startsWith(BOM) ? BOM : '';
  const content = text.slice(bom.length);
  const split = splitFrontMatter(content);
  const headingTitle = getTitleHeading(split.body)?.text.trim() || undefined;

  let title: string;
  let result = content;
  if (titleMode === 'heading') {
    title = headingTitle ?? nameTitle;
    if (!headingTitle) {
      result = withTitleHeading(content, split.body, title);
    }
  } else {
    const own = split.error
      ? undefined
      : readScribbleMeta(split.data).title?.trim() || undefined;
    title = own ?? headingTitle ?? nameTitle;
    if (!own) {
      try {
        result =
          withFrontMatterTitle(content, split.data, title) ??
          setFrontMatter(content, { title });
      } catch (error) {
        if (!(error instanceof FrontMatterError)) {
          throw error;
        }
        context.unreadableFrontMatter.push(source.shown);
      }
    }
  }

  const body = split.body.replace(/\r\n?/g, '\n');
  if (/\[\[[^\]\n]+\]\]/.test(body)) {
    context.wiki.push(source.shown);
  }
  const broken = brokenLinks(body, parentPath(source.path), context);
  if (broken.length > 0) {
    context.linkWarnings.push(
      `${source.shown}: the ${broken.length === 1 ? 'link' : 'links'} to ${list(broken.map(displaySafe))} will not resolve from ${context.options.target.folderLabel}; copy what ${broken.length === 1 ? 'it points' : 'they point'} to or fix the ${broken.length === 1 ? 'link' : 'links'}`,
    );
  }

  return {
    ...named(title, context),
    title,
    text: bom + result,
    source: { path: source.path, text },
    from: source.shown,
    titleAdded: result !== content,
    children: [],
  };
}

/**
 * `content` with a title heading for `title` at the top of its body (after
 * any front matter), in the file's own line endings.
 */
function withTitleHeading(
  content: string,
  body: string,
  title: string,
): string {
  const prefix = content.slice(0, content.length - body.length);
  if (body !== '') {
    return prefix + setTitle(body, title);
  }
  // Front matter only: the heading takes the file's line ending, and goes
  // on a line of its own when the closing fence has none after it.
  const eol = detectEol(content);
  const fenceEnd = prefix === '' || /[\r\n]$/.test(prefix) ? '' : eol;
  return prefix + fenceEnd + setTitle('', title).replace(/\n$/, eol);
}

/**
 * `content` with a `title` key for `title` added as one line at the end of
 * its front matter (or in a new block), in the block's line ending, every
 * other byte left as it is. Undefined when that would not give valid front
 * matter with exactly that title added: a `title` key without a usable
 * value, YAML that does not parse, a flow map. `setFrontMatter` handles
 * those, rewriting the block.
 */
function withFrontMatterTitle(
  content: string,
  data: Record<string, unknown>,
  title: string,
): string | undefined {
  const line = stringifyYaml(new Document({ title })).replace(/\r?\n$/, '');
  const block = frontMatterBlock(content);
  if (block === 'unclosed' || line.includes('\n') || 'title' in data) {
    return undefined;
  }
  let result: string;
  if (block === undefined) {
    // Fences end in LF or CRLF: a CR-only file gets LF fences.
    const eol = detectEol(content) === '\r\n' ? '\r\n' : '\n';
    result = `---${eol}${line}${eol}---${eol}${content}`;
  } else {
    const eol = block.open.endsWith('\r\n') ? '\r\n' : '\n';
    const raw =
      block.raw === '' || /\n$/.test(block.raw) ? block.raw : block.raw + eol;
    result =
      block.bom + block.open + raw + line + eol + block.close + block.body;
  }
  const check = splitFrontMatter(result);
  const { title: added, ...rest } = check.data;
  return check.error === undefined &&
    readScribbleMeta({ title: added }).title === title &&
    deepEqual(rest, data)
    ? result
    : undefined;
}

/**
 * The relative destinations in `body` that point somewhere else once the
 * file is in the target folder.
 */
function brokenLinks(body: string, folder: string, context: Context): string[] {
  const target = context.options.target.folderPath;
  return relativeDestinations(body).filter((dest) => {
    const path = dest.replace(/[?#].*$/, '');
    let decoded = path;
    try {
      decoded = decodeURIComponent(path);
    } catch {
      // Keep it as written.
    }
    return (
      normalizePath(`${folder}/${decoded}`) !==
      normalizePath(`${target}/${decoded}`)
    );
  });
}

function sorted(entries: readonly ImportEntry[]): ImportEntry[] {
  return [...entries].sort((a, b) => naturalCompare(a.name, b.name));
}

function parentPath(path: string): string {
  const cut = path.replace(/\/+$/, '').lastIndexOf('/');
  return cut <= 0 ? '' : path.slice(0, cut);
}

/**
 * The entry's path below `base` (the folder of the picked entry), safe to
 * show: names come from anywhere.
 */
function displayPath(entry: ImportEntry, base: string): string {
  const prefix = `${base}/`;
  const relative = displaySafe(
    entry.path.startsWith(prefix)
      ? entry.path.slice(prefix.length)
      : entry.name,
  );
  return entry.kind === 'folder' ? `${relative}/` : relative;
}

function* flattenPlanned(
  scribbles: readonly PlannedScribble[],
): Generator<PlannedScribble> {
  for (const scribble of scribbles) {
    yield scribble;
    yield* flattenPlanned(scribble.children);
  }
}

function allIds(scribbles: readonly PlannedScribble[]): string[] {
  return [...flattenPlanned(scribbles)].map((scribble) => scribble.id);
}

/** Every scribble of the plan, in outline order. */
export function plannedScribbles(plan: ImportPlan): PlannedScribble[] {
  return [...flattenPlanned(plan.scribbles)];
}

/** The plan's scribbles as manifest nodes, to insert into the outline. */
export function importNodes(plan: ImportPlan): ScribbleNode[] {
  const toNode = (scribble: PlannedScribble): ScribbleNode =>
    scribble.children.length > 0
      ? {
          id: scribble.id,
          file: scribble.file,
          children: scribble.children.map(toNode),
        }
      : { id: scribble.id, file: scribble.file };
  return plan.scribbles.map(toNode);
}

/**
 * The preview's question: "Import 23 files into Draft as 4 scribbles with
 * 19 children. 2 files will be skipped."
 */
export function describeImport(plan: ImportPlan): string {
  const total = plannedScribbles(plan).length;
  const top = plan.scribbles.length;
  const children = total - top;
  const verb = plan.mode === 'move' ? 'Move' : 'Import';
  let text = `${verb} ${count(plan.files, 'file')} into ${plan.target.label} as ${count(top, 'scribble')}`;
  if (children > 0) {
    text += ` with ${count(children, 'child', 'children')}`;
  }
  text += '.';
  const skipped = skippedFiles(plan);
  if (skipped > 0) {
    text += ` ${count(skipped, 'file')} will be skipped.`;
  }
  if (plan.files > MANY_FILES) {
    text += ` That is more than ${MANY_FILES} files: check the plan before you go on.`;
  }
  return text;
}

/** Files (not folders) the import leaves out, hidden ones not counted. */
export function skippedFiles(plan: ImportPlan): number {
  return plan.skipped.filter((entry) => entry.kind === 'file').length;
}

/**
 * The plan as a markdown document, for Show Plan and the output channel:
 * the scribbles with their new file names, what is skipped and the
 * warnings.
 */
export function planDocument(plan: ImportPlan): string {
  const lines = ['# Import plan', '', describeImport(plan), ''];
  lines.push(
    plan.mode === 'move'
      ? `The files move into ${plan.target.folderLabel} and get new names; the folders they were in stay where they are.`
      : `New files go into ${plan.target.folderLabel}; the originals are not changed.`,
    '',
    '## Scribbles',
    '',
  );
  const write = (scribbles: readonly PlannedScribble[], depth: number) => {
    for (const scribble of scribbles) {
      const notes = [`from ${scribble.from}`];
      if (scribble.titleAdded) {
        notes.push(scribble.source ? 'title added' : 'new file');
      }
      lines.push(
        `${'  '.repeat(depth)}- ${displaySafe(scribble.title)}: ${scribble.file} (${notes.join(', ')})`,
      );
      write(scribble.children, depth + 1);
    }
  };
  write(plan.scribbles, 0);
  if (plan.skipped.length > 0) {
    lines.push('', '## Skipped', '');
    for (const entry of plan.skipped) {
      lines.push(`- ${entry.path}: ${entry.reason}`);
    }
  }
  if (plan.hidden > 0) {
    lines.push(
      '',
      `Left out without a mention: ${count(plan.hidden, 'hidden file or folder', 'hidden files and folders')} (names that start with a dot, and node_modules).`,
    );
  }
  if (plan.warnings.length > 0) {
    lines.push('', '## Check afterwards', '');
    for (const warning of plan.warnings) {
      lines.push(`- ${warning}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

function count(
  n: number,
  singular: string,
  pluralForm = `${singular}s`,
): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? singular : pluralForm}`;
}

/** "a, b and c"; past `max` items, "a, b, c and 2 more". */
function list(items: readonly string[], max = 3): string {
  if (items.length > max) {
    return `${items.slice(0, max).join(', ')} and ${items.length - max} more`;
  }
  if (items.length <= 1) {
    return items.join('');
  }
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1] ?? ''}`;
}
