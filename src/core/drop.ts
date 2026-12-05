/**
 * What a drop in the outline does. The tree view reports only the item that
 * was dropped on (no position, no modifier keys), so the rules are simple:
 * dropping on a scribble places the dragged scribbles right before it as
 * siblings, dropping on a section appends them to it. Dropping live
 * scribbles into the Trash trashes them, so they keep where they came from.
 */
import type { Section } from './manifest/types';
import { ancestors, findNode, findSection, type InsertTarget } from './tree';

export type DropTarget =
  { kind: 'scribble'; id: string } | { kind: 'section'; id: string };

export type DropPlan =
  | { kind: 'none' }
  | { kind: 'move'; ids: string[]; target: InsertTarget }
  | { kind: 'trash'; ids: string[] };

/** The place a drop on `target` inserts at; undefined for unknown targets. */
export function dropInsertTarget(
  sections: readonly Section[],
  target: DropTarget,
): InsertTarget | undefined {
  if (target.kind === 'section') {
    return findSection(sections, target.id)
      ? { sectionId: target.id, parentId: null, index: Infinity }
      : undefined;
  }
  const location = findNode(sections, target.id);
  return location
    ? {
        sectionId: location.sectionId,
        parentId: location.parentId,
        index: location.index,
      }
    : undefined;
}

/**
 * Plans dropping the scribbles `ids` on `target`. Unknown ids, and ids whose
 * ancestor is dragged too, are left out. Dropping scribbles on themselves or
 * inside their own subtree does nothing.
 */
export function planDrop(
  sections: readonly Section[],
  ids: readonly string[],
  target: DropTarget,
): DropPlan {
  const dragged = new Set(ids);
  const roots = ids.filter(
    (id) =>
      findNode(sections, id) &&
      !ancestors(sections, id).some((node) => dragged.has(node.id)),
  );
  const insert = dropInsertTarget(sections, target);
  if (roots.length === 0 || !insert) {
    return { kind: 'none' };
  }
  if (target.kind === 'scribble') {
    const onDragged =
      dragged.has(target.id) ||
      ancestors(sections, target.id).some((node) => dragged.has(node.id));
    if (onDragged) {
      return { kind: 'none' };
    }
  }
  const isTrash = (sectionId: string) =>
    findSection(sections, sectionId)?.kind === 'trash';
  if (isTrash(insert.sectionId)) {
    const live = roots.filter(
      (id) => !isTrash(findNode(sections, id)?.sectionId ?? ''),
    );
    if (live.length > 0) {
      return { kind: 'trash', ids: live };
    }
  }
  return { kind: 'move', ids: roots, target: insert };
}
