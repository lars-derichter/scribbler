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
import { getTitleHeading, titleText, withTitleHeading } from './markdown';
import { newScribbleText } from './project';
import { FileNameSet, slugify, uniqueFileName } from './slug';
import {
  deepEqual,
  detectEol,
  displaySafe,
  isMarkdownName,
  markdownSafe,
} from './util';
import { findWikilinks, normalizeTitle } from './wikilinks';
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
  /**
   * Picked by the writer: read and imported even with a hidden name (a
   * `~/.notes` folder picked on purpose). Only for top-level entries.
   */
  picked?: true;
  children?: ImportEntry[];
}

/**
 * Where the import goes, for links and messages. The labels are plain
 * text, made safe where they are shown: `displaySafe` in a notification,
 * `markdownSafe` in the plan.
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
  /**
   * The titles of the project's scribbles, the Trash included: wikilinks
   * to them are fine.
   */
  existingTitles?: readonly string[];
  random?: RandomSource;
  /**
   * What earlier plans worked out from the files, to reuse: from
   * `newImportScan`, filled by `scanImport` or by planning. Ignored when
   * it was made for another title mode or target folder.
   */
  scan?: ImportScan;
}

/** What planning works out from one file's text: the slow part. */
interface ScannedFile {
  /** The title the file's name gave, which the scan depends on. */
  nameTitle: string;
  title: string;
  /** The new text, byte order mark included. */
  text: string;
  titleAdded: boolean;
  /** The front matter could not be read, so the title was not added. */
  unreadableFrontMatter: boolean;
  /** The targets of its wikilinks, as typed. */
  wikiTargets: string[];
  /** Relative link destinations that break in the target folder. */
  broken: string[];
  /**
   * The lines that mention "scribble", by line index: whether one looks
   * like a marker depends on the ids, which are only known per plan.
   */
  markerCandidates: { line: number; text: string }[];
}

/**
 * Per file, what planning worked out from its text, so that planning
 * again (copy or move, and once more when writing) only redoes names and
 * ids. Valid for one title mode and target folder.
 */
export interface ImportScan {
  readonly titleMode: TitleMode;
  readonly folderPath: string;
  readonly files: Map<ImportEntry, ScannedFile>;
  /** Test hook: called for each file whose text is scanned. */
  readonly onScan?: (entry: ImportEntry) => void;
}

export function newImportScan(
  titleMode: TitleMode,
  folderPath: string,
  onScan?: (entry: ImportEntry) => void,
): ImportScan {
  return { titleMode, folderPath, files: new Map(), onScan };
}

/**
 * Scans the files of `entries` that an import would read into `scan`,
 * giving way to other work every so often: false when `isCancelled`
 * said to stop. `progress` hears how many files are done.
 */
export async function scanImport(
  entries: readonly ImportEntry[],
  scan: ImportScan,
  control: {
    isCancelled: () => boolean;
    progress?: (done: number, total: number) => void;
  },
): Promise<boolean> {
  const files = [...importedFiles(entries)];
  let pause = Date.now();
  for (const [done, file] of files.entries()) {
    if (Date.now() - pause > 50) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (control.isCancelled()) {
        return false;
      }
      control.progress?.(done, files.length);
      pause = Date.now();
    }
    scanned(file.entry, file.nameTitle, scan);
  }
  return !control.isCancelled();
}

/**
 * The markdown files an import turns into scribbles, with the title their
 * name gives (a folder's index file takes the folder's name): the files
 * `visit` reads, in no particular order.
 */
function* importedFiles(
  entries: readonly ImportEntry[],
): Generator<{ entry: ImportEntry; nameTitle: string }> {
  for (const entry of entries) {
    if (leftOut(entry) || entry.skipped !== undefined) {
      continue;
    }
    if (entry.kind === 'file') {
      if (importable(entry)) {
        yield { entry, nameTitle: titleFromName(entry.name, 'file') };
      }
      continue;
    }
    const children = entry.children ?? [];
    const index = indexFile(children);
    if (index) {
      yield { entry: index, nameTitle: titleFromName(entry.name, 'folder') };
    }
    yield* importedFiles(children.filter((child) => child !== index));
  }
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

/** Hidden files and folders (`.git`, `.obsidian`, `.DS_Store`) and `node_modules`. */
export function isIgnoredName(name: string): boolean {
  return name.startsWith('.') || name.toLowerCase() === 'node_modules';
}

/** Left out silently: an ignored name, unless the writer picked it. */
function leftOut(entry: ImportEntry): boolean {
  return entry.picked !== true && isIgnoredName(entry.name);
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
 * numeric prefix (`01-`, `01_`, `1. `, and `01 ` with a leading zero),
 * dashes and underscores as spaces, the first letter capitalized. An ISO
 * date at the start stays whole: `2024-05-03-meeting` gives `2024-05-03
 * meeting`. A number that reads as part of the title stays (`1984 notes`,
 * `100 days`). The dot of a hidden name goes too. `Untitled` when nothing
 * is left.
 */
export function titleFromName(name: string, kind: 'file' | 'folder'): string {
  const base = (
    kind === 'file' ? name.replace(/\.(?:md|markdown)$/i, '') : name
  ).replace(/^\.+/, '');
  const clean = (text: string) => text.replace(/[-_\s]+/g, ' ').trim();
  const date = /^\d{4}-\d{2}-\d{2}(?=$|[-_\s])/.exec(base)?.[0];
  if (date) {
    return `${date} ${clean(base.slice(date.length))}`.trim();
  }
  const words =
    clean(
      base.replace(/^(?:\d+(?:[-_]+|\.(?:[ \t]+|(?=\D)))|0\d*[ \t]+)/, ''),
    ) || clean(base);
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Untitled';
}

interface Context {
  options: ImportOptions;
  scan: ImportScan;
  names: FileNameSet;
  ids: Set<string>;
  skipped: SkippedEntry[];
  hidden: number;
  files: number;
  linkWarnings: string[];
  unreadableFrontMatter: string[];
  /** Per imported file with wikilinks: their targets. */
  wiki: { from: string; targets: string[] }[];
  /** Per imported file with lines that mention "scribble": those lines. */
  markers: { from: string; lines: ScannedFile['markerCandidates'] }[];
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
  const scan =
    options.scan?.titleMode === options.titleMode &&
    options.scan.folderPath === options.target.folderPath
      ? options.scan
      : newImportScan(options.titleMode, options.target.folderPath);
  const context: Context = {
    options,
    scan,
    names: new FileNameSet(options.existingNames),
    ids: new Set(options.takenIds),
    skipped: [],
    hidden: 0,
    files: 0,
    linkWarnings: [],
    unreadableFrontMatter: [],
    wiki: [],
    markers: [],
  };
  const scribbles = sorted(entries).flatMap((entry) =>
    visit(entry, parentPath(entry.path), context),
  );

  const warnings = [...context.linkWarnings];
  for (const name of context.unreadableFrontMatter) {
    warnings.push(
      `${name} has front matter Scribbler can't read, so its title was not written to it: fix the front matter, then set the title`,
    );
  }
  // Wikilinks work once their target is a scribble of the project, one
  // already there or one this import brings.
  const titles = new Set(
    [
      ...(options.existingTitles ?? []),
      ...[...flattenPlanned(scribbles)].map((scribble) => scribble.title),
    ].map(normalizeTitle),
  );
  warnings.push(...wikiWarnings(context.wiki, titles));
  const ids = new Set([...options.takenIds, ...allIds(scribbles)]);
  for (const { from, lines } of context.markers) {
    const marker = lines.find(({ text }) => isMarkerLike(text, ids));
    if (marker) {
      warnings.push(
        `${from} can't be shown in the Scroll until its line ${marker.line + 1} is changed: it looks like a Scroll marker (<!-- scribble...)`,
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
  if (leftOut(entry)) {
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
    entry,
    titleFromName(entry.name, 'file'),
    shown,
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
  if (index) {
    scribble = fromText(index, nameTitle, displayPath(index, base), context);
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
    if (leftOut(child) || child.skipped !== undefined) {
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
    !leftOut(entry)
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

/** A scribble from a markdown file, with its title made explicit. */
function fromText(
  entry: ImportEntry,
  nameTitle: string,
  shown: string,
  context: Context,
): PlannedScribble {
  context.files++;
  const file = scanned(entry, nameTitle, context.scan);
  if (file.unreadableFrontMatter) {
    context.unreadableFrontMatter.push(shown);
  }
  if (file.wikiTargets.length > 0) {
    context.wiki.push({ from: shown, targets: file.wikiTargets });
  }
  if (file.markerCandidates.length > 0) {
    context.markers.push({ from: shown, lines: file.markerCandidates });
  }
  const { broken } = file;
  if (broken.length > 0) {
    context.linkWarnings.push(
      `${shown}: the ${broken.length === 1 ? 'link' : 'links'} to ${list(broken.map(markdownSafe))} will not resolve from ${markdownSafe(context.options.target.folderLabel)}; copy what ${broken.length === 1 ? 'it points' : 'they point'} to or fix the ${broken.length === 1 ? 'link' : 'links'}`,
    );
  }
  return {
    ...named(file.title, context),
    title: file.title,
    text: file.text,
    source: { path: entry.path, text: entry.text ?? '' },
    from: shown,
    titleAdded: file.titleAdded,
    children: [],
  };
}

/** The scan of `entry` (an importable file), from `scan` or made now. */
function scanned(
  entry: ImportEntry,
  nameTitle: string,
  scan: ImportScan,
): ScannedFile {
  let file = scan.files.get(entry);
  if (file?.nameTitle !== nameTitle) {
    scan.onScan?.(entry);
    file = scanText(entry, nameTitle, scan);
    scan.files.set(entry, file);
  }
  return file;
}

function scanText(
  entry: ImportEntry,
  nameTitle: string,
  scan: ImportScan,
): ScannedFile {
  const text = entry.text ?? '';
  const { titleMode } = scan;
  let unreadableFrontMatter = false;
  const bom = text.startsWith(BOM) ? BOM : '';
  const content = text.slice(bom.length);
  const split = splitFrontMatter(content);
  const heading = getTitleHeading(split.body);
  const headingTitle = (heading && titleText(heading.text)) || undefined;

  // A `title` in the front matter, in either mode.
  const own = split.error
    ? undefined
    : readScribbleMeta(split.data).title?.trim() || undefined;
  let title: string;
  let result = content;
  if (titleMode === 'heading') {
    // The heading is written; the front matter stays as it is.
    title = headingTitle ?? own ?? nameTitle;
    if (!headingTitle) {
      result = withTitleHeading(content, title);
    }
  } else {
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
        unreadableFrontMatter = true;
      }
    }
  }

  const body = split.body.replace(/\r\n?/g, '\n');
  const markerCandidates: ScannedFile['markerCandidates'] = [];
  if (/scribble/i.test(text)) {
    for (const [line, lineText] of text.split(/\r\n|\r|\n/).entries()) {
      if (/scribble/i.test(lineText)) {
        markerCandidates.push({ line, text: lineText });
      }
    }
  }
  return {
    nameTitle,
    title,
    text: bom + result,
    titleAdded: result !== content,
    unreadableFrontMatter,
    wikiTargets: findWikilinks(result).map((link) => link.target),
    broken: brokenLinks(body, parentPath(entry.path), scan.folderPath),
    markerCandidates,
  };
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
 * file is in `target`. Text without `](` or `]:` has no link or link
 * definition to parse.
 */
function brokenLinks(body: string, folder: string, target: string): string[] {
  if (!/\]\(|\]:/.test(body)) {
    return [];
  }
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
 * show in the plan, a markdown document: names come from anywhere.
 */
function displayPath(entry: ImportEntry, base: string): string {
  const prefix = `${base}/`;
  const relative = markdownSafe(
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

/**
 * Whether two plans of one import do what the writer was shown: the same
 * mode and target, the same files under the same new names and nesting,
 * and the same warnings. Ids, which the preview does not show, may differ.
 */
export function samePlan(a: ImportPlan, b: ImportPlan): boolean {
  const shown = (plan: ImportPlan) => {
    const tree = (scribbles: readonly PlannedScribble[]): unknown[] =>
      scribbles.map((scribble) => [
        scribble.source?.path ?? scribble.from,
        scribble.file,
        scribble.title,
        tree(scribble.children),
      ]);
    return JSON.stringify([
      plan.mode,
      plan.target.folderPath,
      tree(plan.scribbles),
      plan.warnings,
    ]);
  };
  return shown(a) === shown(b);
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
 * 19 nested scribbles. 2 files will be skipped." Nested scribbles are all
 * those below the top-level ones, at any depth. `safe` makes the target's
 * label safe for where the text goes: a notification by default.
 */
export function describeImport(
  plan: ImportPlan,
  safe: (text: string) => string = displaySafe,
): string {
  const total = plannedScribbles(plan).length;
  const top = plan.scribbles.length;
  const nested = total - top;
  const verb = plan.mode === 'move' ? 'Move' : 'Import';
  let text = `${verb} ${count(plan.files, 'file')} into ${safe(plan.target.label)} as ${count(top, 'scribble')}`;
  if (nested > 0) {
    text += ` with ${count(nested, 'nested scribble')}`;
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

/** The question once the plan is open: "Import 23 files into Draft?" */
export function importQuestion(plan: ImportPlan): string {
  const verb = plan.mode === 'move' ? 'Move' : 'Import';
  return `${verb} ${count(plan.files, 'file')} into ${displaySafe(plan.target.label)}?`;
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
  const lines = ['# Import plan', '', describeImport(plan, markdownSafe), ''];
  const folder = markdownSafe(plan.target.folderLabel);
  lines.push(
    plan.mode === 'move'
      ? `The files move into ${folder} and get new names; the folders they were in stay where they are.`
      : `New files go into ${folder}; the originals are not changed.`,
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
        `${'  '.repeat(depth)}- ${markdownSafe(scribble.title)}: ${scribble.file} (${notes.join(', ')})`,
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
/**
 * A warning per imported file whose wikilinks lead nowhere; past three
 * files, one warning for all of them, so the rest still shows.
 */
function wikiWarnings(
  wiki: readonly { from: string; targets: string[] }[],
  titles: ReadonlySet<string>,
): string[] {
  const quoted = (target: string) => `'${markdownSafe(target)}'`;
  /** Each title once, as first written. */
  const unknownIn = (
    targets: readonly string[],
    seen = new Map<string, string>(),
  ) => {
    for (const target of targets) {
      const key = normalizeTitle(target);
      if (!titles.has(key) && !seen.has(key)) {
        seen.set(key, target.replace(/\s+/g, ' ').trim());
      }
    }
    return seen;
  };
  const files = wiki
    .map(({ from, targets }) => ({
      from,
      missing: [...unknownIn(targets).values()],
    }))
    .filter(({ missing }) => missing.length > 0);
  if (files.length > 3) {
    const all = new Map<string, string>();
    for (const { targets } of wiki) {
      unknownIn(targets, all);
    }
    return [
      `Wikilinks in ${files.length} files lead nowhere: no scribble is called ${list([...all.values()].map(quoted))} (in ${list(files.map(({ from }) => from))})`,
    ];
  }
  return files.map(
    ({ from, missing }) =>
      `${from}: no scribble is called ${list(missing.map(quoted))}, so ${missing.length === 1 ? 'the wikilink to it leads' : 'the wikilinks to them lead'} nowhere`,
  );
}

function list(items: readonly string[], max = 3): string {
  if (items.length > max) {
    return `${items.slice(0, max).join(', ')} and ${items.length - max} more`;
  }
  if (items.length <= 1) {
    return items.join('');
  }
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1] ?? ''}`;
}
