/**
 * Pure outline operations on the manifest's `Section[]`. Every operation
 * returns new arrays and never mutates its input. Operations that cannot do
 * anything (unknown ids, moving the first sibling up) return the input array
 * itself, so `result === sections` means "no change". Unknown ids are ignored.
 */
import type { ScribbleNode, Section } from './manifest/types';
import { freeFileName } from './slug';

export interface NodeLocation {
  node: ScribbleNode;
  sectionId: string;
  /** Parent node id, or null for a direct child of the section. */
  parentId: string | null;
  /** Position among its siblings. */
  index: number;
  /** 1 for a direct child of a section. */
  depth: number;
  /** The chain from the depth-1 ancestor down to the node itself. */
  path: ScribbleNode[];
}

/** A place in the outline: before `index` among the parent's children. */
export interface InsertTarget {
  sectionId: string;
  /** Parent node id, or null to insert directly into the section. */
  parentId: string | null;
  /** Clamped to the valid range; use `Infinity` to append. */
  index: number;
}

export type TreeResult =
  | {
      ok: true;
      sections: Section[];
      /** Nodes whose file has to move or be renamed on disk. */
      changes: SectionChange[];
    }
  | { ok: false; error: string };

export interface MoveOptions {
  /**
   * File names on disk in a section's folder that the manifest does not list
   * (unlisted files). Moved files are renamed to avoid them too.
   */
  extraTaken?: (sectionId: string) => ReadonlySet<string>;
}

/**
 * A node whose file moved: to another section's folder, or to a new name
 * because the old one was taken there. `from` and `to` are section ids.
 */
export interface SectionChange {
  id: string;
  from: string;
  to: string;
  fromFile: string;
  toFile: string;
}

// ---------------------------------------------------------------------------
// Queries

export function findSection(
  sections: readonly Section[],
  id: string,
): Section | undefined {
  return sections.find((section) => section.id === id);
}

export function trashSection(
  sections: readonly Section[],
): Section | undefined {
  return sections.find((section) => section.kind === 'trash');
}

/**
 * Visits every node in outline order (pre-order: a node, then its children).
 * Return `false` from `visit` to skip a node's children.
 */
export function walk(
  sections: readonly Section[],
  visit: (location: NodeLocation) => boolean | void,
): void {
  const visitNodes = (
    nodes: readonly ScribbleNode[],
    sectionId: string,
    parent: ScribbleNode | null,
    path: ScribbleNode[],
  ): void => {
    nodes.forEach((node, index) => {
      const nodePath = [...path, node];
      const location: NodeLocation = {
        node,
        sectionId,
        parentId: parent ? parent.id : null,
        index,
        depth: nodePath.length,
        path: nodePath,
      };
      if (visit(location) !== false && node.children) {
        visitNodes(node.children, sectionId, node, nodePath);
      }
    });
  };
  for (const section of sections) {
    visitNodes(section.children, section.id, null, []);
  }
}

/** Every node in outline order. */
export function flatten(sections: readonly Section[]): NodeLocation[] {
  const locations: NodeLocation[] = [];
  walk(sections, (location) => {
    locations.push(location);
  });
  return locations;
}

/** Every node's location by id, to look many up without walking each time. */
export function nodeLocations(
  sections: readonly Section[],
): Map<string, NodeLocation> {
  return new Map(
    flatten(sections).map((location) => [location.node.id, location]),
  );
}

export function findNode(
  sections: readonly Section[],
  id: string,
): NodeLocation | undefined {
  let found: NodeLocation | undefined;
  walk(sections, (location) => {
    if (found) {
      return false;
    }
    if (location.node.id === id) {
      found = location;
    }
    return undefined;
  });
  return found;
}

/** The node's ancestors, root first; empty for unknown ids. */
export function ancestors(
  sections: readonly Section[],
  id: string,
): ScribbleNode[] {
  return findNode(sections, id)?.path.slice(0, -1) ?? [];
}

/** The node's id and all its descendants' ids in outline order. */
export function subtreeIds(sections: readonly Section[], id: string): string[] {
  const location = findNode(sections, id);
  return location ? nodeIds([location.node]) : [];
}

/** Every id in use: sections and nodes. Pass it to `newId`. */
export function collectIds(sections: readonly Section[]): Set<string> {
  const ids = new Set(sections.map((section) => section.id));
  walk(sections, ({ node }) => {
    ids.add(node.id);
  });
  return ids;
}

/**
 * File names the manifest lists in a section. The folder may hold unlisted
 * files too: merge the folder listing in before passing this to
 * `uniqueFileName`.
 */
export function sectionFiles(section: Section): Set<string> {
  const files = new Set<string>();
  walk([section], ({ node }) => {
    files.add(node.file);
  });
  return files;
}

/**
 * Nodes whose section or file name differs between `before` and `after`, in
 * the outline order of `after`: the files to move on disk.
 */
export function sectionChanges(
  before: readonly Section[],
  after: readonly Section[],
): SectionChange[] {
  const previous = new Map<string, { section: string; file: string }>();
  walk(before, ({ node, sectionId }) => {
    previous.set(node.id, { section: sectionId, file: node.file });
  });
  const changes: SectionChange[] = [];
  walk(after, ({ node, sectionId }) => {
    const old = previous.get(node.id);
    if (old && (old.section !== sectionId || old.file !== node.file)) {
      changes.push({
        id: node.id,
        from: old.section,
        to: sectionId,
        fromFile: old.file,
        toFile: node.file,
      });
    }
  });
  return changes;
}

// ---------------------------------------------------------------------------
// Edits

/** Replaces one node (keep its id) with the result of `update`. */
export function updateNode(
  sections: readonly Section[],
  id: string,
  update: (node: ScribbleNode) => ScribbleNode,
): Section[] {
  if (!findNode(sections, id)) {
    return sections as Section[];
  }
  const copy = clone(sections);
  const location = findNode(copy, id) as NodeLocation;
  const siblings = siblingsOf(copy, location);
  siblings[location.index] = update(structuredClone(location.node));
  return copy;
}

/** Inserts nodes (with their subtrees) at `target`, in the given order. */
export function insertNodes(
  sections: readonly Section[],
  nodes: readonly ScribbleNode[],
  target: InsertTarget,
): TreeResult {
  const targetError = checkTarget(sections, target);
  if (targetError) {
    return { ok: false, error: targetError };
  }
  const taken = collectIds(sections);
  for (const id of nodeIds(nodes)) {
    if (taken.has(id)) {
      return { ok: false, error: `The id '${id}' is already in use` };
    }
    taken.add(id);
  }
  const copy = clone(sections);
  insertAt(copy, structuredClone([...nodes]), target);
  return { ok: true, sections: keepRootOrigins(copy), changes: [] };
}

/** Removes nodes with their subtrees; `removed` is in outline order. */
export function removeNodes(
  sections: readonly Section[],
  ids: readonly string[],
): { sections: Section[]; removed: ScribbleNode[] } {
  const selected = selection(sections, ids);
  if (selected.length === 0) {
    return { sections: sections as Section[], removed: [] };
  }
  const copy = clone(sections);
  const removed = selected.map(({ node }) => detach(copy, node.id));
  return { sections: copy, removed };
}

/**
 * Moves nodes to `target`, keeping their relative outline order. When a node
 * and one of its descendants are both selected, only the ancestor moves (the
 * descendant comes along). `target.index` refers to the outline before the
 * move. Moving into the trash records `trashedFrom`; moving out clears it.
 * Files moving to another section that collide with a name there are renamed
 * (`-2`, `-3`); `changes` lists every file to move or rename.
 */
export function moveNodes(
  sections: readonly Section[],
  ids: readonly string[],
  target: InsertTarget,
  options: MoveOptions = {},
): TreeResult {
  const targetError = checkTarget(sections, target);
  if (targetError) {
    return { ok: false, error: targetError };
  }
  const selected = selection(sections, ids);
  if (selected.length === 0) {
    return { ok: true, sections: sections as Section[], changes: [] };
  }
  if (target.parentId !== null) {
    const moved = new Set(selected.flatMap(({ node }) => nodeIds([node])));
    if (moved.has(target.parentId)) {
      return {
        ok: false,
        error: 'A scribble cannot be moved into itself or its own children',
      };
    }
  }

  const before = selected.filter(
    (location) =>
      location.sectionId === target.sectionId &&
      location.parentId === target.parentId &&
      location.index < target.index,
  ).length;

  // Only a direct child of the trash section records where it came from.
  const toTrashRoot =
    findSection(sections, target.sectionId)?.kind === 'trash' &&
    target.parentId === null;
  const origins = trashOrigins(selected);
  const copy = clone(sections);
  const nodes = selected.map(({ node, sectionId }) => {
    const detached = detach(copy, node.id);
    const fromTrash = findSection(sections, sectionId)?.kind === 'trash';
    if (!toTrashRoot) {
      delete detached.trashedFrom;
    } else if (!fromTrash) {
      detached.trashedFrom = origins.get(node.id);
    }
    return detached;
  });

  // Files staying in the target folder keep their names; the others yield.
  const taken = takenFiles(copy, target.sectionId, options);
  const arriving = nodes.filter((node, i) => {
    const staying = selected[i]?.sectionId === target.sectionId;
    if (staying) {
      nodeFiles([node]).forEach((file) => taken.add(file));
    }
    return !staying;
  });
  renameColliding(arriving, taken);

  insertAt(copy, nodes, { ...target, index: target.index - before });
  keepRootOrigins(copy);
  return { ok: true, sections: copy, changes: sectionChanges(sections, copy) };
}

/** Moves each node one place up among its siblings; stops at the top. */
export function moveUp(
  sections: readonly Section[],
  ids: readonly string[],
): Section[] {
  return shiftAmongSiblings(sections, ids, -1);
}

/** Moves each node one place down among its siblings; stops at the bottom. */
export function moveDown(
  sections: readonly Section[],
  ids: readonly string[],
): Section[] {
  return shiftAmongSiblings(sections, ids, 1);
}

/**
 * Makes each node the last child of its previous sibling (as in Scrivener).
 * The first sibling cannot be indented. Nodes are handled in outline order,
 * so a run of selected siblings ends up under the same new parent.
 */
export function indent(
  sections: readonly Section[],
  ids: readonly string[],
): Section[] {
  const copy = clone(sections);
  let changed = false;
  for (const { node } of selection(sections, ids)) {
    const location = findNode(copy, node.id) as NodeLocation;
    if (location.index === 0) {
      continue;
    }
    const siblings = siblingsOf(copy, location);
    const previous = siblings[location.index - 1] as ScribbleNode;
    siblings.splice(location.index, 1);
    previous.children = [...(previous.children ?? []), location.node];
    changed = true;
  }
  return changed ? keepRootOrigins(copy) : (sections as Section[]);
}

/**
 * Makes each node the sibling right after its former parent. Its later
 * siblings stay with the parent. Direct children of a section cannot be
 * outdented.
 */
export function outdent(
  sections: readonly Section[],
  ids: readonly string[],
): Section[] {
  const copy = clone(sections);
  let changed = false;
  // Reverse outline order keeps outdented siblings in their original order.
  for (const { node } of selection(sections, ids).reverse()) {
    const location = findNode(copy, node.id) as NodeLocation;
    if (location.parentId === null) {
      continue;
    }
    const parent = findNode(copy, location.parentId) as NodeLocation;
    detach(copy, node.id);
    siblingsOf(copy, parent).splice(parent.index + 1, 0, location.node);
    changed = true;
  }
  return changed ? keepRootOrigins(copy) : (sections as Section[]);
}

/**
 * Moves nodes to the end of the trash section, recording where they came
 * from. Nodes already in the trash are left alone.
 */
export function trashNodes(
  sections: readonly Section[],
  ids: readonly string[],
  options: MoveOptions = {},
): TreeResult {
  const trash = trashSection(sections);
  if (!trash) {
    return { ok: false, error: 'This project has no trash section' };
  }
  const live = selection(sections, ids).filter(
    (location) => location.sectionId !== trash.id,
  );
  return moveNodes(
    sections,
    live.map(({ node }) => node.id),
    { sectionId: trash.id, parentId: null, index: Infinity },
    options,
  );
}

/**
 * Moves trashed nodes back to where they came from. When that parent is gone
 * (or itself in the trash), the node goes to the end of its original section,
 * or of the first non-trash section if that section is gone too. Nodes are
 * restored last-trashed first, so recorded indexes stay valid.
 */
export function restoreNodes(
  sections: readonly Section[],
  ids: readonly string[],
  options: MoveOptions = {},
): TreeResult {
  const trash = trashSection(sections);
  const pending = selection(sections, ids)
    .filter((location) => location.sectionId === trash?.id)
    .map(({ node }) => node)
    .reverse();
  if (pending.length === 0) {
    return { ok: true, sections: sections as Section[], changes: [] };
  }
  const fallback = sections.find((section) => section.kind !== 'trash');
  if (!fallback) {
    return { ok: false, error: 'There is no section to restore into' };
  }

  const copy = clone(sections);
  const waiting = new Set(pending.flatMap((node) => nodeIds([node])));
  let queue = pending;
  while (queue.length > 0) {
    const later: ScribbleNode[] = [];
    for (const node of queue) {
      const origin = node.trashedFrom;
      // Wait for a parent that is restored in this same call.
      if (origin?.parent && waiting.has(origin.parent)) {
        later.push(node);
        continue;
      }
      restoreOne(copy, node, fallback.id, options);
      for (const id of nodeIds([node])) {
        waiting.delete(id);
      }
    }
    if (later.length === queue.length) {
      // Parents that never come back: restore with the fallback rules.
      for (const node of later) {
        restoreOne(copy, node, fallback.id, options, true);
      }
      break;
    }
    queue = later;
  }
  keepRootOrigins(copy);
  return { ok: true, sections: copy, changes: sectionChanges(sections, copy) };
}

// ---------------------------------------------------------------------------
// Internals

function clone(sections: readonly Section[]): Section[] {
  return structuredClone([...sections]);
}

function nodeIds(nodes: readonly ScribbleNode[]): string[] {
  return nodes.flatMap((node) => [node.id, ...nodeIds(node.children ?? [])]);
}

/**
 * The selected nodes in outline order, without unknown ids, duplicates and
 * nodes whose ancestor is selected too.
 */
function selection(
  sections: readonly Section[],
  ids: readonly string[],
): NodeLocation[] {
  const wanted = new Set(ids);
  const selected: NodeLocation[] = [];
  walk(sections, (location) => {
    if (wanted.has(location.node.id)) {
      selected.push(location);
      return false;
    }
    return undefined;
  });
  return selected;
}

function checkTarget(
  sections: readonly Section[],
  target: InsertTarget,
): string | undefined {
  if (!findSection(sections, target.sectionId)) {
    return `Unknown section '${target.sectionId}'`;
  }
  if (target.parentId !== null) {
    const parent = findNode(sections, target.parentId);
    if (!parent) {
      return `Unknown scribble '${target.parentId}'`;
    }
    if (parent.sectionId !== target.sectionId) {
      return `Scribble '${target.parentId}' is not in section '${target.sectionId}'`;
    }
  }
  return undefined;
}

/** The mutable array that holds the node at `location`. */
function siblingsOf(
  sections: Section[],
  location: NodeLocation,
): ScribbleNode[] {
  if (location.parentId === null) {
    return (findSection(sections, location.sectionId) as Section).children;
  }
  const parent = location.path[location.path.length - 2] as ScribbleNode;
  return parent.children as ScribbleNode[];
}

/** Takes a node (with subtree) out of `sections`, which it mutates. */
function detach(sections: Section[], id: string): ScribbleNode {
  const location = findNode(sections, id) as NodeLocation;
  const siblings = siblingsOf(sections, location);
  siblings.splice(location.index, 1);
  if (siblings.length === 0 && location.parentId !== null) {
    delete (location.path[location.path.length - 2] as ScribbleNode).children;
  }
  return location.node;
}

/** Inserts into `sections`, which it mutates; the target must exist. */
function insertAt(
  sections: Section[],
  nodes: ScribbleNode[],
  target: InsertTarget,
): void {
  let siblings: ScribbleNode[];
  if (target.parentId === null) {
    siblings = (findSection(sections, target.sectionId) as Section).children;
  } else {
    const parent = (findNode(sections, target.parentId) as NodeLocation).node;
    parent.children ??= [];
    siblings = parent.children;
  }
  const index = Math.min(Math.max(target.index, 0), siblings.length);
  siblings.splice(index, 0, ...nodes);
}

/**
 * Where each selected node sits, counted as if the nodes were removed one by
 * one in outline order. Restoring in reverse order then lands every node back
 * in its place.
 */
function trashOrigins(selected: readonly NodeLocation[]) {
  const origins = new Map<
    string,
    { section: string; parent: string | null; index: number }
  >();
  selected.forEach((location, i) => {
    const earlierSiblings = selected
      .slice(0, i)
      .filter(
        (other) =>
          other.sectionId === location.sectionId &&
          other.parentId === location.parentId &&
          other.index < location.index,
      ).length;
    origins.set(location.node.id, {
      section: location.sectionId,
      parent: location.parentId,
      index: location.index - earlierSiblings,
    });
  });
  return origins;
}

function restoreOne(
  sections: Section[],
  node: ScribbleNode,
  fallbackSectionId: string,
  options: MoveOptions,
  parentGone = false,
): void {
  const detached = detach(sections, node.id);
  const origin = detached.trashedFrom;
  delete detached.trashedFrom;

  const section = origin && findSection(sections, origin.section);
  const liveSection = section?.kind === 'trash' ? undefined : section;
  const parent =
    origin?.parent && !parentGone ? findNode(sections, origin.parent) : null;
  const parentLive =
    origin?.parent === null || parent?.sectionId === liveSection?.id;

  const target: InsertTarget =
    origin && liveSection && parentLive
      ? {
          sectionId: liveSection.id,
          parentId: origin.parent,
          index: origin.index,
        }
      : {
          sectionId: liveSection?.id ?? fallbackSectionId,
          parentId: null,
          index: Infinity,
        };
  renameColliding([detached], takenFiles(sections, target.sectionId, options));
  insertAt(sections, [detached], target);
}

/**
 * Drops `trashedFrom` from every node that is not a direct child of the trash
 * section: descendants of trashed nodes, nodes indented inside the trash,
 * restored subtrees. Mutates and returns `sections`.
 */
function keepRootOrigins(sections: Section[]): Section[] {
  walk(sections, ({ node, sectionId, depth }) => {
    const trash = findSection(sections, sectionId)?.kind === 'trash';
    if (node.trashedFrom && (!trash || depth > 1)) {
      delete node.trashedFrom;
    }
  });
  return sections;
}

function nodeFiles(nodes: readonly ScribbleNode[]): string[] {
  return nodes.flatMap((node) => [
    node.file,
    ...nodeFiles(node.children ?? []),
  ]);
}

/** Names in use in a section's folder: listed files plus `extraTaken`. */
function takenFiles(
  sections: readonly Section[],
  sectionId: string,
  options: MoveOptions,
): Set<string> {
  const section = findSection(sections, sectionId) as Section;
  return new Set([
    ...sectionFiles(section),
    ...(options.extraTaken?.(sectionId) ?? []),
  ]);
}

/** Renames files (whole subtrees, outline order) that collide with `taken`. */
function renameColliding(nodes: readonly ScribbleNode[], taken: Set<string>) {
  for (const node of nodes) {
    node.file = freeFileName(node.file, taken);
    taken.add(node.file);
    renameColliding(node.children ?? [], taken);
  }
}

function shiftAmongSiblings(
  sections: readonly Section[],
  ids: readonly string[],
  direction: -1 | 1,
): Section[] {
  const groups = new Map<string, NodeLocation[]>();
  for (const location of selection(sections, ids)) {
    const key = `${location.sectionId}\u0000${location.parentId ?? ''}`;
    groups.set(key, [...(groups.get(key) ?? []), location]);
  }
  const copy = clone(sections);
  let changed = false;
  for (const group of groups.values()) {
    const first = (group[0] as NodeLocation).node.id;
    const siblings = siblingsOf(copy, findNode(copy, first) as NodeLocation);
    const indexes = group.map((location) => location.index);
    if (direction === 1) {
      indexes.reverse();
    }
    // A node blocked at the edge also blocks the selected nodes behind it.
    let edge = direction === -1 ? 0 : siblings.length - 1;
    for (const index of indexes) {
      if (index === edge) {
        edge = index - direction;
        continue;
      }
      const other = index + direction;
      [siblings[index], siblings[other]] = [
        siblings[other] as ScribbleNode,
        siblings[index] as ScribbleNode,
      ];
      changed = true;
    }
  }
  return changed ? keepRootOrigins(copy) : (sections as Section[]);
}
