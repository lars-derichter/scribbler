/**
 * Export: compiles a selection of the outline into one markdown document,
 * with heading levels that follow the outline. See docs/export-and-pandoc.md.
 */
import { stringify } from 'yaml';
import {
  applyMarks,
  countMarks,
  type CriticMark,
  exportResult,
  findMarks,
  mayHoldMarks,
  wordMarkSpans,
  type WordReview,
  type WordSpan,
} from './critic';
import { uniqueFootnotes } from './footnoteLabels';
import { readScribbleMeta, splitFrontMatter } from './frontmatter';
import type {
  CascadingMeta,
  CriticExport,
  Manifest,
  ScribbleNode,
} from './manifest/types';
import {
  blankBeforeHeadings,
  deriveTitle,
  escapeHeadingText,
  getHeadings,
  getTitleHeading,
  inlineText,
  removeScribbleMarkers,
  removeTitleHeading,
  setHeadingLevel,
  shiftHeadings,
  titleFromFileName,
} from './markdown';
import { normalizePath, rebaseLinks, relativePath } from './links';
import { MetaResolver } from './metadata';
import { slugify } from './slug';
import { walk } from './tree';
import {
  bodyWikilinks,
  type LinkCandidate,
  TitleIndex,
  type Wikilink,
} from './wikilinks';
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
  /**
   * What wikilinks become: `crossref` (the default) links them to the
   * title heading of the scribble they lead to, `text` keeps only their
   * text.
   */
  links?: 'crossref' | 'text';
  /**
   * What CriticMarkup becomes: `accept` or `reject` every change (and
   * drop comments, keeping highlighted text), `keep` it as written (the
   * default), or `word`: the spans pandoc makes Word tracked changes and
   * comments of, with `CompileInput.review`.
   */
  critic?: CriticExport;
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
    /**
     * The CriticMarkup in the exported scribbles as written, whatever the
     * export made of it: changes, comments (highlights included), and
     * marks that are not marks (not closed, nested), written as text.
     */
    critic: { changes: number; comments: number; broken: number };
  };
  warnings: string[];
  /**
   * Each scribble whose text is in the output, in order: where its text
   * is in `markdown` (`[start, end)`), and its body (the file without
   * front matter, `\n` line endings) as the export read it, before
   * `critic` changed anything. What a record of the export keeps.
   */
  parts: ExportedPart[];
  /**
   * For `critic: word`: every tracked change and comment written, with
   * offsets in `markdown`.
   */
  spans: WordSpan[];
}

/** Where a scribble's text went in an export. */
export interface ExportedPart {
  id: string;
  /** The scribble's file, `folder/file`. */
  path: string;
  start: number;
  end: number;
  body: string;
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
  /**
   * The title of every scribble of the project, to resolve wikilinks as
   * the editor does. Unset: the titles of the scribbles in `files`, and
   * the file names of the others.
   */
  titles?: readonly LinkCandidate[];
  /** Who made the changes, and when, for `critic: word`. */
  review?: WordReview;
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
    stats: {
      scribbles: 0,
      words: 0,
      skipped: [],
      critic: { changes: 0, comments: 0, broken: 0 },
    },
    warnings: [],
    parts: [],
    spans: [],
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

  // First what goes in, in order; then the text. Links need to know which
  // scribbles the export holds before any of them is written.
  const items: Item[] = [];
  const visit = (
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
      items.push({ kind: 'node', node, folder, depth, offset, part });
    } else {
      result.stats.skipped.push({ id: node.id, reason: 'missing' });
      items.push({
        kind: 'warning',
        text: `Skipped ${folder}/${node.file}: the file is missing`,
      });
    }
    for (const child of node.children ?? []) {
      visit(child, folder, depth + 1, offset);
    }
  };
  for (const root of selectionRoots(manifest.sections, input.selection)) {
    if (root.kind === 'unknown') {
      items.push({
        kind: 'warning',
        text: `The selection names '${root.id}', which is not in the outline`,
      });
      continue;
    }
    const section = root.section;
    if (root.kind === 'node' && section.kind === 'trash') {
      // Deleted writing stays out unless the Trash itself is selected.
      result.stats.skipped.push({ id: root.node.id, reason: 'trash' });
      items.push({
        kind: 'warning',
        text: `Skipped ${section.folder}/${root.node.file}: it is in the Trash`,
      });
      continue;
    }
    if (root.kind === 'section') {
      let offset = 0;
      if (options.sectionTitles) {
        items.push({
          kind: 'sectionTitle',
          heading: heading(baseLevel, section.title),
        });
        offset = 1;
      }
      for (const child of section.children) {
        visit(child, section.folder, 1, offset);
      }
      items.push({ kind: 'sectionEnd' });
    } else {
      visit(root.node, section.folder, 1, 0);
    }
  }

  const mode = options.critic ?? 'keep';
  criticPass(items, mode, result);
  // Word spans are written last, on the rendered text: links run on text
  // where the marks are still marks, so `{++[[X]]++}` keeps its link and
  // a span's brackets are never read as a wikilink or a citation.
  const review = input.review ?? { date: '' };
  const commentIds = { next: 0 };
  const links = planLinks(input, items, parts);
  const footnotes = uniqueFootnotes(
    items.flatMap((item) =>
      item.kind === 'node' ? [{ id: item.node.id, body: item.part.body }] : [],
    ),
  );
  const blocks: string[] = [];
  /** The scribble each block of `blocks` holds, with its spans. */
  const owners = new Map<
    number,
    { id: string; path: string; body: string; spans: WordSpan[] }
  >();
  /** A section title, written once its section exports something. */
  let pendingTitle: string | undefined;
  for (const item of items) {
    if (item.kind === 'warning') {
      result.warnings.push(item.text);
      continue;
    }
    if (item.kind === 'sectionTitle') {
      pendingTitle = item.heading;
      continue;
    }
    if (item.kind === 'sectionEnd') {
      pendingTitle = undefined;
      continue;
    }
    const { node, folder, depth, offset, part } = item;
    const paths = input.paths;
    const body = footnotes.bodies.get(node.id) ?? part.body;
    const rendered = render({ ...part, body }, node.file, {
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
      emitTitle: emitsTitle(options, depth),
      links,
      anchor: links.anchors.get(node.id),
    });
    let spans: WordSpan[] = [];
    if (mode === 'word' && mayHoldMarks(rendered.text)) {
      const written = wordMarkSpans(
        rendered.text,
        findMarks(rendered.text, { frontMatter: false }).marks,
        review,
        commentIds,
      );
      rendered.text = written.text;
      spans = written.spans;
    }
    if (rendered.text !== '') {
      if (pendingTitle !== undefined) {
        blocks.push(pendingTitle);
        pendingTitle = undefined;
      }
      owners.set(blocks.length, {
        id: node.id,
        path: `${folder}/${node.file}`,
        body: parts.get(node.id)?.body ?? part.body,
        spans,
      });
      blocks.push(rendered.text);
    }
    if (part.problem) {
      result.warnings.push(`${folder}/${node.file}: ${part.problem}`);
    }
    result.warnings.push(...rendered.warnings);
    for (const label of footnotes.kept.get(node.id) ?? []) {
      result.warnings.push(
        `${folder}/${node.file}: another scribble has a footnote [^${label}] too, and this one could not be renamed: give it another name`,
      );
    }
    result.stats.scribbles++;
    result.stats.words += countWords(part.text);
  }
  result.warnings.push(...linkWarnings(links.plain));

  const header = yamlHeader(manifest, options);
  let offset = header === '' ? 0 : header.length + 2;
  blocks.forEach((block, index) => {
    const owner = owners.get(index);
    if (owner) {
      result.parts.push({
        id: owner.id,
        path: owner.path,
        start: offset,
        end: offset + block.length,
        body: owner.body,
      });
      for (const span of owner.spans) {
        result.spans.push({
          ...span,
          start: span.start + offset,
          end: span.end + offset,
        });
      }
    }
    offset += block.length + 2;
  });
  if (header !== '') {
    blocks.unshift(header);
  }
  result.markdown = blocks.length > 0 ? `${blocks.join('\n\n')}\n` : '';
  return result;
}

/**
 * Counts the CriticMarkup of the exported scribbles in `result.stats`,
 * warns about marks that are not marks, and gives each item the body
 * `mode` makes of it, before links or headings are read from it.
 */
function criticPass(
  items: Item[],
  mode: CriticExport,
  result: CompileResult,
): void {
  const { critic } = result.stats;
  const resolve = (text: string, marks: readonly CriticMark[]): string =>
    applyMarks(text, marks, (mark) =>
      exportResult(mark, mode === 'reject' ? 'reject' : 'accept'),
    );
  items.forEach((item, index) => {
    if (item.kind !== 'node') {
      return;
    }
    const { body } = item.part;
    if (!mayHoldMarks(body)) {
      return;
    }
    const scan = findMarks(body, { frontMatter: false });
    const counts = countMarks(scan.marks);
    critic.changes += counts.changes;
    critic.comments += counts.comments;
    critic.broken += scan.broken.length;
    if ((mode === 'accept' || mode === 'reject') && scan.marks.length > 0) {
      items[index] = {
        ...item,
        part: {
          ...item.part,
          body: resolve(body, scan.marks),
        },
      };
    }
  });
  if (critic.broken > 0) {
    result.warnings.push(
      critic.broken === 1
        ? '1 CriticMarkup mark is not closed or holds another mark, so it was exported as written'
        : `${critic.broken} CriticMarkup marks are not closed or hold another mark, so they were exported as written`,
    );
  }
}

/** What goes into an export, in order, before its text is written. */
type Item =
  | {
      kind: 'node';
      node: ScribbleNode;
      folder: string;
      depth: number;
      offset: number;
      part: Part;
    }
  /** A selected section's title, written once the section holds text. */
  | { kind: 'sectionTitle'; heading: string }
  | { kind: 'sectionEnd' }
  | { kind: 'warning'; text: string };

function emitsTitle(options: CompileOptions, depth: number): boolean {
  return options.emit?.[depth] !== false;
}

/** Why a wikilink became plain text in a `crossref` export. */
type PlainReason = 'unknown' | 'ambiguous' | 'trash' | 'outside' | 'untitled';

/** What each wikilink of an export becomes. */
interface LinkPlan {
  mode: 'crossref' | 'text';
  index: TitleIndex;
  /** The heading id of each scribble that links lead to. */
  anchors: Map<string, string>;
  /** The scribbles written with a title heading. */
  titled: Set<string>;
  /** The scribbles in the export. */
  exported: Set<string>;
  /** Links that became plain text, per reason; counted while writing. */
  plain: Map<PlainReason, number>;
}

/**
 * Which scribbles links lead to, and the heading id each gets: the id its
 * title heading has already (`{#id}`), else a slug of its title, unique in
 * the document.
 */
function planLinks(
  input: CompileInput,
  items: readonly Item[],
  parts: ReadonlyMap<string, Part>,
): LinkPlan {
  const { manifest, options = {} } = input;
  const nodes = items.filter(
    (item): item is Extract<Item, { kind: 'node' }> => item.kind === 'node',
  );
  const plan: LinkPlan = {
    mode: options.links ?? 'crossref',
    index: new TitleIndex(input.titles ?? fileTitles(manifest, parts)),
    anchors: new Map(),
    titled: new Set(
      nodes
        .filter((item) => emitsTitle(options, item.depth))
        .map((item) => item.node.id),
    ),
    exported: new Set(nodes.map((item) => item.node.id)),
    plain: new Map(),
  };
  if (plan.mode !== 'crossref') {
    return plan;
  }
  const targets = new Set<string>();
  for (const { part } of nodes) {
    for (const link of bodyWikilinks(removeScribbleMarkers(part.body))) {
      const resolved = plan.index.resolve(link.target);
      if (resolved.kind === 'unique' && plan.titled.has(resolved.id)) {
        targets.add(resolved.id);
      }
    }
  }
  const used = new Set<string>();
  const wanted = nodes.filter((item) => targets.has(item.node.id));
  // Ids the writer gave come first: a slug must not take one of them.
  const given = new Map(
    wanted.flatMap((item) => {
      const id = givenId(item.part.body, manifest.titleMode);
      return id === undefined ? [] : [[item.node.id, id] as const];
    }),
  );
  for (const id of given.values()) {
    used.add(id);
  }
  // Nor one pandoc gives a heading of its own accord: two headings with
  // one id, and the link goes to the first.
  if (wanted.length > 0) {
    const anchored = new Set(wanted.map((item) => item.node.id));
    for (const id of pandocIds(items, anchored, manifest.titleMode, options)) {
      used.add(id);
    }
  }
  for (const { node, part } of wanted) {
    const own = given.get(node.id);
    if (own !== undefined) {
      plan.anchors.set(node.id, own);
      continue;
    }
    const title = deriveTitle({
      titleMode: manifest.titleMode,
      body: part.body,
      data: part.data,
      fileName: node.file,
    });
    let slug = slugify(withoutAttributes(title));
    // Pandoc wants an identifier to start with a letter.
    if (!/^[a-z]/.test(slug)) {
      slug = `scribble-${slug}`;
    }
    let anchor = slug;
    for (let n = 2; used.has(anchor); n++) {
      anchor = `${slug}-${n}`;
    }
    used.add(anchor);
    plan.anchors.set(node.id, anchor);
  }
  return plan;
}

/** The titles of the scribbles read, and the file names of the others. */
function fileTitles(
  manifest: CompileInput['manifest'],
  parts: ReadonlyMap<string, Part>,
): LinkCandidate[] {
  const candidates: LinkCandidate[] = [];
  walk(manifest.sections, ({ node, sectionId }) => {
    const part = parts.get(node.id);
    const section = manifest.sections.find(({ id }) => id === sectionId);
    candidates.push({
      id: node.id,
      title: part
        ? deriveTitle({
            titleMode: manifest.titleMode,
            body: part.body,
            data: part.data,
            fileName: node.file,
          })
        : titleFromFileName(node.file),
      trash: section?.kind === 'trash',
    });
  });
  return candidates;
}

/** The id a scribble's title heading has already: `# Title {#id}`. */
function givenId(
  body: string,
  titleMode: Manifest['titleMode'],
): string | undefined {
  const titleHeading =
    titleMode === 'heading' ? getTitleHeading(body) : undefined;
  return titleHeading && headingId(titleHeading.text);
}

/** The id in the attribute block at the end of a heading's text. */
function headingId(text: string): string | undefined {
  return /\{[^}]*#([A-Za-z][\w:.-]*)[^}]*\}[ \t]*$/.exec(text)?.[1];
}

/**
 * Every id the headings of an export will have in pandoc: the ones they
 * have (`{#id}`), and the ones pandoc makes up for the others, in order
 * and with its `-1`, `-2` for repeats. The title headings of `anchored`
 * scribbles are left out: the export gives them an id.
 */
function pandocIds(
  items: readonly Item[],
  anchored: ReadonlySet<string>,
  titleMode: Manifest['titleMode'],
  options: CompileOptions,
): Set<string> {
  const explicit: string[] = [];
  const auto: string[] = [];
  const add = (text: string): void => {
    const id = headingId(text);
    if (id === undefined) {
      auto.push(autoIdentifier(inlineText(withoutAttributes(text))));
    } else {
      explicit.push(id);
    }
  };
  for (const item of items) {
    if (item.kind === 'sectionTitle') {
      const [first] = getHeadings(item.heading);
      if (first) {
        add(first.text);
      }
      continue;
    }
    if (item.kind !== 'node') {
      continue;
    }
    const { node, part } = item;
    const body = wikilinksAsText(removeScribbleMarkers(part.body));
    const titleHeading =
      titleMode === 'heading' ? getTitleHeading(body) : undefined;
    if (emitsTitle(options, item.depth) && !anchored.has(node.id)) {
      if (titleHeading) {
        add(titleHeading.text);
      } else {
        const title = deriveTitle({
          titleMode,
          body,
          data: part.data,
          fileName: node.file,
        });
        auto.push(autoIdentifier(title));
      }
    }
    for (const heading of getHeadings(body, { nested: true })) {
      if (heading.startLine !== titleHeading?.startLine) {
        add(heading.text);
      }
    }
  }
  const ids = new Set(explicit);
  for (const base of auto) {
    let id = base;
    for (let n = 1; ids.has(id); n++) {
      id = `${base}-${n}`;
    }
    ids.add(id);
  }
  return ids;
}

/**
 * The id pandoc's `auto_identifiers` makes of a heading's plain text,
 * before it makes it unique: lower case, only letters, digits, spaces and
 * `_-.`, hyphens between words, nothing before the first letter, and
 * `section` when nothing is left.
 */
export function autoIdentifier(text: string): string {
  const id = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_.-]/gu, '')
    .split(/\s+/)
    .filter((word) => word !== '')
    .join('-')
    .replace(/^\P{L}+/u, '');
  return id === '' ? 'section' : id;
}

/** `body` with each wikilink as its shown text, as in a `text` export. */
function wikilinksAsText(body: string): string {
  const wikilinks = bodyWikilinks(body);
  if (wikilinks.length === 0) {
    return body;
  }
  const lines = body.split('\n');
  for (const link of [...wikilinks].reverse()) {
    const line = lines[link.line] ?? '';
    lines[link.line] =
      line.slice(0, link.start) +
      escapeBrackets(link.shown ?? link.target) +
      line.slice(link.end);
  }
  return lines.join('\n');
}

/** What a wikilink becomes in the export. */
function exportLink(link: Wikilink, plan: LinkPlan): string {
  const shown = escapeBrackets(link.shown ?? link.target);
  // A link in a link's text is not a link in pandoc either.
  if (plan.mode === 'text' || link.inLink) {
    return shown;
  }
  const resolved = plan.index.resolve(link.target);
  let reason: PlainReason | undefined;
  if (resolved.kind === 'missing') {
    reason = 'unknown';
  } else if (resolved.kind === 'ambiguous') {
    reason = 'ambiguous';
  } else if (resolved.kind === 'trash') {
    reason = 'trash';
  } else if (!plan.exported.has(resolved.id)) {
    reason = 'outside';
  } else if (!plan.titled.has(resolved.id)) {
    reason = 'untitled';
  }
  const anchor =
    resolved.kind === 'unique' ? plan.anchors.get(resolved.id) : undefined;
  if (reason !== undefined || anchor === undefined) {
    const why = reason ?? 'untitled';
    plan.plain.set(why, (plan.plain.get(why) ?? 0) + 1);
    return shown;
  }
  return `[${shown}](#${anchor})`;
}

/**
 * `text` with its brackets escaped, and a backslash before a bracket or
 * at the end too: `a \` must not escape the `]` that closes the link.
 */
function escapeBrackets(text: string): string {
  return text.replace(/\\(?=[[\]]|$)/g, '\\\\').replace(/[[\]]/g, '\\$&');
}

/** A warning per reason why wikilinks became plain text, with a count. */
function linkWarnings(plain: ReadonlyMap<PlainReason, number>): string[] {
  const why: Record<PlainReason, [string, string]> = {
    unknown: ['leads to no scribble', 'lead to no scribble'],
    ambiguous: [
      'names a title that several scribbles share',
      'name a title that several scribbles share',
    ],
    trash: [
      'leads to a scribble in the Trash',
      'lead to scribbles in the Trash',
    ],
    outside: [
      'leads to a scribble outside this export',
      'lead to scribbles outside this export',
    ],
    untitled: [
      'leads to a scribble exported without its title heading',
      'lead to scribbles exported without their title heading',
    ],
  };
  const order: PlainReason[] = [
    'unknown',
    'ambiguous',
    'trash',
    'outside',
    'untitled',
  ];
  return order.flatMap((reason) => {
    const count = plain.get(reason) ?? 0;
    if (count === 0) {
      return [];
    }
    const [one, many] = why[reason];
    return [
      count === 1
        ? `1 wikilink ${one}, so it became plain text`
        : `${count} wikilinks ${many}, so they became plain text`,
    ];
  });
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
  stats: Pick<CompileResult['stats'], 'scribbles' | 'skipped'>,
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
  stats: Pick<CompileResult['stats'], 'scribbles' | 'skipped'>,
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
  stats: Pick<CompileResult['stats'], 'scribbles' | 'skipped'>,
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
    links: LinkPlan;
    /** The id for the title heading, when links lead here. */
    anchor: string | undefined;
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
  const wikilinks = bodyWikilinks(body);
  if (wikilinks.length > 0) {
    const lines = body.split('\n');
    for (const link of [...wikilinks].reverse()) {
      const line = lines[link.line] ?? '';
      lines[link.line] =
        line.slice(0, link.start) +
        exportLink(link, opts.links) +
        line.slice(link.end);
    }
    body = lines.join('\n');
  }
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
      ? withAnchor(
          setHeadingLevel(text, titleHeading.startLine, level),
          titleHeading.startLine,
          opts.anchor,
        )
      : removeTitleHeading(text);
    text = trimBlankLines(text);
  } else {
    text = trimBlankLines(shiftHeadings(body, delta, { nested: true }));
    if (emitTitle) {
      const generated =
        opts.anchor === undefined
          ? heading(level, title)
          : `${heading(level, title)} {#${opts.anchor}}`;
      text = text === '' ? generated : `${generated}\n\n${text}`;
    }
  }
  return { text: blankBeforeHeadings(text), title, warnings };
}

/**
 * `text` with `{#anchor}` after the title heading (its last line for a
 * setext heading; closing `#`s go), unless the heading has that id
 * already.
 */
function withAnchor(
  text: string,
  startLine: number,
  anchor: string | undefined,
): string {
  // Found again: a setext heading moved to another level is ATX now.
  const found = getHeadings(text).find((h) => h.startLine === startLine);
  if (anchor === undefined || !found) {
    return text;
  }
  const lines = text.split('\n');
  const at = found.kind === 'setext' ? found.endLine - 1 : found.startLine;
  const line = lines[at] ?? '';
  const quoted = anchor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (new RegExp(`\\{[^}]*#${quoted}[\\s}]`).test(line)) {
    return text;
  }
  const bare =
    found.kind === 'atx'
      ? line.replace(/[ \t]+#+[ \t]*$/, '').replace(/[ \t]+$/, '')
      : line.replace(/[ \t]+$/, '');
  // A second attribute block would be text to pandoc: the id goes into
  // the one there is (`{.unnumbered #appendix}`), unless it has an id.
  const block = ATTRIBUTE_BLOCK.exec(bare);
  if (block) {
    const inside = block[1]?.trim() ?? '';
    if (/(?:^|\s)#[^\s}]/.test(inside)) {
      return text;
    }
    lines[at] = `${bare.slice(0, block.index)}{${inside} #${anchor}}`;
  } else {
    lines[at] = `${bare} {#${anchor}}`;
  }
  return lines.join('\n');
}

/** One attribute of a pandoc attribute block: `#id`, `.class`, `-`, `k=v`. */
const ATTRIBUTE = String.raw`(?:#[^\s{}]+|\.[^\s{}]+|-|[A-Za-z_][\w.:-]*=(?:"[^"]*"|'[^']*'|[^\s"'{}]+))`;

/** A pandoc attribute block at the end of a heading line: `{.unnumbered}`. */
const ATTRIBUTE_BLOCK = new RegExp(
  String.raw`\{([ \t]*${ATTRIBUTE}(?:[ \t]+${ATTRIBUTE})*[ \t]*)\}$`,
);

/** A heading's text without the attribute block at its end. */
function withoutAttributes(text: string): string {
  const block = ATTRIBUTE_BLOCK.exec(text);
  return block ? text.slice(0, block.index).trimEnd() : text;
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

/** "Exported 12 scribbles (4,321 words) to exports/novel.md". */
export function exportSummary(
  stats: Pick<CompileResult['stats'], 'scribbles' | 'words'>,
  output: string,
  locale: string,
): string {
  const scribbles = `${formatNumber(stats.scribbles, locale)} ${stats.scribbles === 1 ? 'scribble' : 'scribbles'}`;
  return `Exported ${scribbles} (${formatWords(stats.words, locale)}) to ${output}`;
}
