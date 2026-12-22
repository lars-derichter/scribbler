import {
  type Document,
  isMap,
  isScalar,
  isSeq,
  type Node,
  stringify,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml';
import { deepEqual, isPlainObject } from '../util';
import { convertYaml, stringifyYaml } from '../yamlText';
import { documentLocator, KNOWN_KEYS, manifestFromValue } from './parse';
import {
  DEFAULT_WRAP,
  type Manifest,
  type ScribbleNode,
  type Section,
} from './types';

/** Lines longer than this switch from flow (`{ ... }`) to block style. */
const MAX_WIDTH = 80;

type Path = unknown[];

/** Where a value sits in the output, for line-width decisions. */
interface Layout {
  /** Column where the value's block content (keys or dashes) starts. */
  indent: number;
  /** Column where the value starts when written inline after its key. */
  prefix: number;
}

/**
 * Writes `manifest` into the `document` it was parsed from and returns the new
 * text. Only values that changed are touched, so comments and key order
 * survive everywhere except in the parts of `sections` that were rewritten.
 * Mutates `document`.
 */
export function updateManifestDocument(
  document: Document,
  manifest: Manifest,
): string {
  const converted = convertYaml(document);
  if (!converted.ok) {
    throw new Error(`Cannot update scribbler.yaml: ${converted.message}`);
  }
  // Same locator as parseManifest, so `id: 0012` reads as "0012" here too.
  const { manifest: current } = manifestFromValue(
    converted.value,
    documentLocator(document),
  );
  const before = manifestToValue(current);
  const after = manifestToValue(manifest);
  const writer = new Writer(document);
  writer.registerOutline(before.sections as unknown[]);
  writer.sync([], before, after, { indent: 0, prefix: 0 });
  return stringifyYaml(document);
}

/** The manifest as a plain object in canonical key order, without defaults. */
export function manifestToValue(manifest: Manifest): Record<string, unknown> {
  const value: Record<string, unknown> = {
    version: manifest.version,
    title: manifest.title,
    titleMode: manifest.titleMode,
    metadata: manifest.metadata,
    defaults: manifest.defaults,
    statuses: manifest.statuses.map(({ id, label, icon }) => ({
      id,
      label,
      icon,
    })),
    labels: manifest.labels.map(({ id, label, color }) => ({
      id,
      label,
      color,
    })),
    sections: manifest.sections.map(sectionToValue),
    exports: manifest.exports.map((preset) => ({
      name: preset.name,
      select: preset.select,
      output: preset.output,
      headings: preset.headings,
      yamlHeader: preset.yamlHeader,
      links: preset.links,
      critic: preset.critic,
      metadata: preset.metadata,
      pandoc: preset.pandoc,
    })),
    targets: { ...manifest.targets },
    inWordCount: manifest.inWordCount && [...manifest.inWordCount],
    git: { ...manifest.git },
    wrap: manifest.wrap,
  };
  for (const [key, extra] of Object.entries(manifest.extra)) {
    if (!(KNOWN_KEYS as readonly string[]).includes(key)) {
      value[key] = extra;
    }
  }
  return value;
}

function sectionToValue(section: Section): Record<string, unknown> {
  return {
    id: section.id,
    title: section.title,
    folder: section.folder,
    kind: section.kind,
    defaults: section.defaults,
    children: section.children.map(nodeToValue),
  };
}

function nodeToValue(node: ScribbleNode): Record<string, unknown> {
  return {
    id: node.id,
    file: node.file,
    trashedFrom: node.trashedFrom && { ...node.trashedFrom },
    children:
      node.children && node.children.length > 0
        ? node.children.map(nodeToValue)
        : undefined,
  };
}

/** An existing YAML item and the value it held, for reuse after a move. */
interface Reusable {
  node: YAMLMap;
  before: unknown;
}

class Writer {
  /** Existing list items by list kind and identity (`node\0k3f9`). */
  private readonly pool = new Map<string, Reusable>();
  private readonly reused = new Set<YAMLMap>();

  constructor(private readonly doc: Document) {}

  /**
   * Remembers every section and node item up front, so a node that moves to
   * another parent or section keeps its YAML: comments and unknown keys.
   */
  registerOutline(sections: unknown[]): void {
    const register = (kind: string, path: Path, value: unknown): void => {
      const node: unknown = this.doc.getIn(path, true);
      const id = identity(value);
      if (isMap(node) && id !== undefined) {
        this.pool.set(poolKey(kind, id), { node, before: value });
      }
      const children = isPlainObject(value) ? value.children : undefined;
      if (Array.isArray(children)) {
        children.forEach((child, i) => {
          register('node', [...path, 'children', i], child);
        });
      }
    };
    sections.forEach((section, i) => {
      register('section', ['sections', i], section);
    });
  }

  sync(path: Path, before: unknown, after: unknown, at: Layout): void {
    if (deepEqual(before, after)) {
      return;
    }
    const node: unknown = this.doc.getIn(path, true);

    if (isScalar(node) && !isCollection(after)) {
      // Keeps the scalar's comment and quoting style.
      node.value = after;
      return;
    }
    if (isMap(node) && isPlainObject(before) && isPlainObject(after)) {
      const written = {
        ...unknownEntries(node, after),
        ...withoutUnchangedDefaults(node, before, after),
      };
      // Restyle by switching flow on or off, never by rebuilding the node,
      // so its comments and unknown keys survive.
      const leaf = isOutlineNode(path) && fitsFlow(written, at.prefix);
      if (
        path.length > 0 &&
        (needsRestyle(node, before, written, at) || (leaf && !node.flow))
      ) {
        node.flow = !node.flow;
      }
      this.syncMap(path, node, before, after, at);
      return;
    }
    if (isSeq(node) && Array.isArray(before) && Array.isArray(after)) {
      if (needsRestyle(node, before, after, at)) {
        node.flow = !node.flow;
      }
      this.syncList(path, node, before, after, at);
      return;
    }
    if (node === undefined && Array.isArray(after) && after.some(identity)) {
      // A new list of items (a node's first children): items that moved
      // here from elsewhere keep their YAML.
      const seq = this.doc.createNode([]) as YAMLSeq;
      this.doc.setIn(path, seq);
      this.syncList(path, seq, [], after, at);
      return;
    }
    if (node === undefined && isPlainObject(before) && isPlainObject(after)) {
      // A key the file left to its defaults: write only what changed.
      this.doc.setIn(path, this.styled(changedKeys(before, after), at));
      return;
    }
    this.doc.setIn(path, this.styled(after, at));
  }

  private syncMap(
    path: Path,
    node: YAMLMap,
    before: Record<string, unknown>,
    after: Record<string, unknown>,
    at: Layout,
  ): void {
    for (const [key, value] of Object.entries(after)) {
      if (value !== undefined) {
        const keyPath = [...path, mapKey(node, key)];
        this.sync(keyPath, before[key], value, mapEntry(at, key));
      }
    }
    for (const [key, value] of Object.entries(before)) {
      if (value !== undefined && after[key] === undefined) {
        node.delete(mapKey(node, key));
      }
    }
  }

  /**
   * Keeps the unchanged items at both ends (matched by `id`, `name` or
   * equality) and syncs them in place. In the middle, items that exist
   * elsewhere (moved or reordered) reuse their YAML node; only new items
   * are built from scratch.
   */
  private syncList(
    path: Path,
    node: YAMLSeq,
    before: unknown[],
    after: unknown[],
    at: Layout,
  ): void {
    const item = seqItem(at);
    const shortest = Math.min(before.length, after.length);
    let head = 0;
    while (head < shortest && sameItem(before[head], after[head])) {
      head++;
    }
    let tail = 0;
    while (
      tail < shortest - head &&
      sameItem(before[before.length - 1 - tail], after[after.length - 1 - tail])
    ) {
      tail++;
    }

    for (let i = 0; i < head; i++) {
      this.sync([...path, i], before[i], after[i], item);
    }

    const oldMiddle = before.slice(head, before.length - tail);
    const newMiddle = after.slice(head, after.length - tail);
    if (
      oldMiddle.length === newMiddle.length &&
      !oldMiddle.some((value) => identity(value) !== undefined)
    ) {
      newMiddle.forEach((value, i) => {
        this.sync([...path, head + i], oldMiddle[i], value, item);
      });
    } else {
      const kind = listKind(path);
      oldMiddle.forEach((value, i) => {
        const id = identity(value);
        const yamlItem = node.items[head + i];
        if (id !== undefined && isMap(yamlItem)) {
          const key = poolKey(kind, id);
          if (!this.pool.has(key)) {
            this.pool.set(key, { node: yamlItem, before: value });
          }
        }
      });
      const moved: { index: number; before: unknown; after: unknown }[] = [];
      const items = newMiddle.map((value, i) => {
        const id = identity(value);
        const old =
          id === undefined ? undefined : this.pool.get(poolKey(kind, id));
        if (!old || this.reused.has(old.node)) {
          return this.styled(value, item);
        }
        this.reused.add(old.node);
        moved.push({ index: head + i, before: old.before, after: value });
        return old.node;
      });
      node.items.splice(head, oldMiddle.length, ...items);
      for (const { index, before: was, after: now } of moved) {
        this.sync([...path, index], was, now, item);
      }
    }

    for (let k = 0; k < tail; k++) {
      this.sync(
        [...path, after.length - tail + k],
        before[before.length - tail + k],
        after[after.length - tail + k],
        item,
      );
    }
  }

  /**
   * Builds a node for `value`: flow style when it is shallow and fits on the
   * line, block style otherwise.
   */
  private styled(value: unknown, at: Layout, inFlow = false): Node {
    if (!isCollection(value)) {
      return this.doc.createNode(value);
    }
    const flow = inFlow || fitsFlow(value, at.prefix);
    if (Array.isArray(value)) {
      const seq = this.doc.createNode([]) as YAMLSeq;
      seq.flow = flow;
      for (const item of value) {
        seq.items.push(this.styled(item, seqItem(at), flow));
      }
      return seq;
    }
    const map = this.doc.createNode({}) as YAMLMap;
    map.flow = flow;
    for (const [key, item] of Object.entries(value)) {
      if (item !== undefined) {
        const itemNode = this.styled(item, mapEntry(at, key), flow);
        map.items.push(this.doc.createPair(yamlKey(key), itemNode));
      }
    }
    return map;
  }
}

function poolKey(kind: string, id: unknown): string {
  return `${kind}\u0000${String(id)}`;
}

/** True for a scribble item in the outline: `sections.0.children.3`. */
function isOutlineNode(path: Path): boolean {
  return (
    path[0] === 'sections' &&
    path.length >= 4 &&
    path[path.length - 2] === 'children'
  );
}

/** Which kind of list a path points at: sections, node children, or other. */
function listKind(path: Path): string {
  if (path[0] === 'sections') {
    if (path.length === 1) {
      return 'section';
    }
    if (path[path.length - 1] === 'children') {
      return 'node';
    }
  }
  return path.map(String).join('.');
}

/** Keys in the YAML map that the manifest does not know (kept as they are). */
function unknownEntries(
  node: YAMLMap,
  after: Record<string, unknown>,
): Record<string, unknown> {
  const json = node.toJSON() as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(json).filter(([key]) => !(key in after)),
  );
}

function changedKeys(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(after).filter(
      ([key, value]) => !deepEqual(before[key], value),
    ),
  );
}

/**
 * The keys of `after` that end up in the file: those already there plus those
 * whose value changed. Defaults the file never spelled out stay out.
 */
function withoutUnchangedDefaults(
  node: YAMLMap,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): Record<string, unknown> {
  const written: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(after)) {
    if (node.has(mapKey(node, key)) || !deepEqual(before[key], value)) {
      written[key] = value;
    }
  }
  return written;
}

function isCollection(
  value: unknown,
): value is unknown[] | Record<string, unknown> {
  return Array.isArray(value) || isPlainObject(value);
}

/**
 * The key as stored in the YAML map. `toJS` turns every key into a string, so
 * `emit: { 3: false }` has the number 3 in the document but "3" in JS.
 */
function mapKey(node: YAMLMap, key: string): unknown {
  for (const pair of node.items) {
    const raw: unknown = isScalar(pair.key) ? pair.key.value : pair.key;
    if (String(raw) === key) {
      return raw;
    }
  }
  return yamlKey(key);
}

/** Writes numeric keys (heading depths) as numbers, not quoted strings. */
function yamlKey(key: string): string | number {
  return /^[1-9]\d*$/.test(key) ? Number(key) : key;
}

function mapEntry(at: Layout, key: string): Layout {
  return { indent: at.indent + 2, prefix: at.indent + key.length + 2 };
}

function seqItem(at: Layout): Layout {
  return { indent: at.indent + 2, prefix: at.indent + 2 };
}

function identity(value: unknown): unknown {
  if (!isPlainObject(value)) {
    return undefined;
  }
  return value.id ?? value.name;
}

function sameItem(a: unknown, b: unknown): boolean {
  const id = identity(a);
  return (id !== undefined && id === identity(b)) || deepEqual(a, b);
}

/**
 * A value may be written in flow style unless it contains a non-empty list of
 * maps (section or scribble children, statuses, presets).
 */
function flowEligible(value: unknown): boolean {
  if (Array.isArray(value)) {
    return !value.some(isPlainObject) && value.every(flowEligible);
  }
  if (isPlainObject(value)) {
    return Object.values(value).every(flowEligible);
  }
  return true;
}

function fitsFlow(value: unknown, prefix: number): boolean {
  if (!flowEligible(value)) {
    return false;
  }
  const text = stringify(value, { collectionStyle: 'flow', lineWidth: 0 });
  return prefix + text.trimEnd().length <= MAX_WIDTH;
}

/**
 * True when an existing collection should switch style: a flow collection
 * that no longer fits, or a block collection whose content became simple
 * enough for flow style (a scribble that lost its children).
 */
function needsRestyle(
  node: YAMLMap | YAMLSeq,
  before: unknown,
  after: unknown,
  at: Layout,
): boolean {
  if (node.flow) {
    return !fitsFlow(after, at.prefix);
  }
  return !flowEligible(before) && fitsFlow(after, at.prefix);
}

/** A fresh, commented manifest with Draft, Notes and Trash sections. */
export function createManifest({ title }: { title: string }): string {
  const clean = title.replace(/\s+/g, ' ').trim() || 'Untitled';
  const titleYaml = stringify(clean, { lineWidth: 0 }).trimEnd();
  return `# Scribbler project manifest. Scribbler updates this file when you change
# the outline. Comments outside \`sections\` are kept; comments inside
# \`sections\` may be lost.
version: 1
title: ${titleYaml}
# heading: the first heading in a file is its title.
# frontmatter: the title key in the file's front matter is its title.
titleMode: heading

# Scribbles are hard-wrapped at this many columns. Scribbler writes it to
# .editorconfig, where Prettier reads it as printWidth.
wrap: ${DEFAULT_WRAP}

# Written as the pandoc YAML header on export, e.g. author, lang, date.
metadata: {}

# Project-wide defaults. Sections and scribbles can override them.
defaults: { status: todo, include: true }

# Status icons are codicon ids, see https://microsoft.github.io/vscode-codicons/
statuses:
  - { id: todo, label: To do, icon: circle-outline }
  - { id: draft, label: Draft, icon: edit }
  - { id: revised, label: Revised, icon: check }
  - { id: final, label: Final, icon: pass-filled }

# Label colours are theme colour ids, e.g. charts.red or charts.blue:
#   - { id: anna, label: POV Anna, color: charts.red }
labels: []

# The outline. Each section is a folder; each scribble is one markdown file.
sections:
  - { id: draft, title: Draft, folder: draft, children: [] }
  - { id: notes, title: Notes, folder: notes, children: [] }
  - { id: trash, title: Trash, folder: trash, kind: trash, children: [] }

# The sections whose words make the project's word count, its target and
# today's session, by id. The outline still shows every section's own words.
inWordCount: [draft]

# Export presets, for example:
#   - name: Full manuscript
#     select: [draft]
#     output: exports/manuscript.md
#     headings: { baseLevel: 1 }
exports: []

# Save points. Autosave keeps changed project files in the history every
# intervalMinutes (after the first save point); the next named save point
# replaces those autosaves. pushOnSavePoint sends save points to the remote,
# pullOnOpen gets the remote's changes when the project opens.
git:
  autosave: true
  intervalMinutes: 10
  pushOnSavePoint: false
  pullOnOpen: false
`;
}
