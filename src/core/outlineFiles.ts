/**
 * How the outline relates to the files on disk: markdown files the manifest
 * does not list, and removing a node whose file is gone.
 */
import type { Section } from './manifest/types';
import { findNode, insertNodes, removeNodes, sectionFiles } from './tree';
import { isMarkdownName } from './util';

/**
 * Markdown files in a section's folder that the section does not list,
 * sorted by name. Names are compared ignoring case, as on macOS and Windows.
 * Hidden names (a leading dot, like macOS's `._chapter.md`) are left out:
 * the manifest can't list them.
 */
export function unlistedFiles(
  section: Section,
  fileNames: readonly string[],
): string[] {
  const listed = new Set(
    [...sectionFiles(section)].map((name) => name.toLowerCase()),
  );
  return fileNames
    .filter(
      (name) =>
        isMarkdownName(name) &&
        !name.startsWith('.') &&
        !listed.has(name.toLowerCase()),
    )
    .sort((a, b) => a.localeCompare(b));
}

/**
 * Removes one node from the outline but keeps its children: they take its
 * place among its siblings. For "Remove from Project" on a missing file,
 * whose children still have files of their own.
 */
export function unwrapNode(
  sections: readonly Section[],
  id: string,
): Section[] {
  const location = findNode(sections, id);
  if (!location) {
    return sections as Section[];
  }
  const { sections: without } = removeNodes(sections, [id]);
  const children = location.node.children ?? [];
  if (children.length === 0) {
    return without;
  }
  const result = insertNodes(without, children, {
    sectionId: location.sectionId,
    parentId: location.parentId,
    index: location.index,
  });
  // The children came out of `sections`, so their ids are free again.
  return result.ok ? result.sections : without;
}
