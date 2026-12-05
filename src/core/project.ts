/**
 * Glue between the manifest and the scribble files: building cascade inputs,
 * picking default places in the outline and the text of new scribbles.
 */
import type { CascadeInput } from './cascade';
import { setFrontMatter } from './frontmatter';
import type { CascadingMeta, Manifest, Section } from './manifest/types';
import { setTitle } from './markdown';
import { findNode, findSection } from './tree';

/**
 * The `resolveMeta` input for one node: project and section defaults, the
 * ancestors' own metadata (root first) and the node's own metadata. `metaById`
 * maps node ids to the metadata read from each file's front matter; nodes
 * without an entry count as having none. Returns undefined for unknown ids.
 */
export function cascadeInputFor(
  manifest: Pick<Manifest, 'statuses' | 'defaults' | 'sections'>,
  metaById: ReadonlyMap<string, CascadingMeta>,
  nodeId: string,
): CascadeInput | undefined {
  const location = findNode(manifest.sections, nodeId);
  if (!location) {
    return undefined;
  }
  const section = findSection(manifest.sections, location.sectionId);
  return {
    statuses: manifest.statuses,
    project: manifest.defaults,
    section: section?.defaults ?? {},
    ancestors: location.path.slice(0, -1).map((node) => ({
      id: node.id,
      meta: cascading(metaById.get(node.id)),
    })),
    self: cascading(metaById.get(nodeId)),
    selfId: nodeId,
  };
}

/** Only the cascading keys, so titles and targets never leak into a cascade. */
function cascading(meta: CascadingMeta | undefined): CascadingMeta {
  const result: CascadingMeta = {};
  if (meta?.status !== undefined) {
    result.status = meta.status;
  }
  if (meta?.label !== undefined) {
    result.label = meta.label;
  }
  if (meta?.include !== undefined) {
    result.include = meta.include;
  }
  return result;
}

/**
 * Where new scribbles go when nothing is selected: the section with id
 * `draft`, else the first section that is not the trash.
 */
export function defaultSection(
  sections: readonly Section[],
): Section | undefined {
  const live = sections.filter((section) => section.kind !== 'trash');
  return live.find((section) => section.id === 'draft') ?? live[0];
}

/**
 * The text of a new scribble with `title`, and the 0-based line where the
 * cursor goes: the empty line below the title heading or front matter.
 */
export function newScribbleText(
  titleMode: Manifest['titleMode'],
  title: string,
  eol = '\n',
): { text: string; cursorLine: number } {
  const text =
    titleMode === 'heading'
      ? setTitle('', title).replace(/\n$/, '') + eol + eol
      : setFrontMatter(eol, { title: title.replace(/\s+/g, ' ').trim() });
  return { text, cursorLine: text.split(eol).length - 1 };
}
