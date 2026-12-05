/**
 * Metadata as the UI shows it: which status and label ids a scribble's front
 * matter names that the project does not know, the cascade with those ids
 * ignored, and phrases that say where an inherited value comes from.
 */
import {
  type MetaSource,
  type Resolved,
  resolveMeta,
  type ResolvedMeta,
} from './cascade';
import { type CascadingMeta, type Manifest, NO_LABEL } from './manifest/types';
import { cascadeInputFor } from './project';

type Lists = Pick<Manifest, 'statuses' | 'labels'>;

/** A status or label id in front matter that the manifest does not list. */
export interface UnknownId {
  key: 'status' | 'label';
  id: string;
}

export function isKnownStatus(lists: Lists, id: string): boolean {
  return lists.statuses.some((status) => status.id === id);
}

/** True for the project's labels and the reserved `none` (no label). */
export function isKnownLabel(lists: Lists, id: string): boolean {
  return id === NO_LABEL || lists.labels.some((label) => label.id === id);
}

/** The status and label ids in `meta` that the project does not know. */
export function unknownIds(meta: CascadingMeta, lists: Lists): UnknownId[] {
  const unknown: UnknownId[] = [];
  if (meta.status !== undefined && !isKnownStatus(lists, meta.status)) {
    unknown.push({ key: 'status', id: meta.status });
  }
  if (meta.label !== undefined && !isKnownLabel(lists, meta.label)) {
    unknown.push({ key: 'label', id: meta.label });
  }
  return unknown;
}

/**
 * Only the cascading keys of `meta`, without unknown status and label ids:
 * an id the project does not know counts as not set, so the value is
 * inherited instead.
 */
export function knownMeta(meta: CascadingMeta, lists: Lists): CascadingMeta {
  const known: CascadingMeta = {};
  if (meta.status !== undefined && isKnownStatus(lists, meta.status)) {
    known.status = meta.status;
  }
  if (meta.label !== undefined && isKnownLabel(lists, meta.label)) {
    known.label = meta.label;
  }
  if (meta.include !== undefined) {
    known.include = meta.include;
  }
  return known;
}

/**
 * Resolves the cascading metadata of every node at once. `metaById` holds
 * each file's own metadata; unknown ids are ignored (see `knownMeta`).
 */
export class MetaResolver {
  private readonly known = new Map<string, CascadingMeta>();
  private readonly cache = new Map<string, ResolvedMeta | undefined>();

  constructor(
    private readonly manifest: Pick<
      Manifest,
      'statuses' | 'labels' | 'defaults' | 'sections'
    >,
    metaById: ReadonlyMap<string, CascadingMeta>,
  ) {
    for (const [id, meta] of metaById) {
      this.known.set(id, knownMeta(meta, manifest));
    }
  }

  /** The resolved metadata of a node; undefined for unknown ids. */
  resolve(nodeId: string): ResolvedMeta | undefined {
    if (!this.cache.has(nodeId)) {
      this.cache.set(nodeId, this.compute(nodeId));
    }
    return this.cache.get(nodeId);
  }

  /**
   * What the node would get for `key` without its own value: the value the
   * "Inherit" choice stands for.
   */
  inherited(nodeId: string, key: 'include'): Resolved<boolean> | undefined;
  inherited(
    nodeId: string,
    key: 'status' | 'label',
  ): Resolved<string | undefined> | undefined;
  inherited(
    nodeId: string,
    key: 'status' | 'label' | 'include',
  ): Resolved<string | undefined> | Resolved<boolean> | undefined {
    const input = cascadeInputFor(this.manifest, this.known, nodeId);
    if (!input) {
      return undefined;
    }
    const self = { ...input.self };
    delete self[key];
    return resolveMeta({ ...input, self })[key];
  }

  private compute(nodeId: string): ResolvedMeta | undefined {
    const input = cascadeInputFor(this.manifest, this.known, nodeId);
    return input && resolveMeta(input);
  }
}

/**
 * Where an inherited value comes from, as a phrase to put after the value:
 * "inherited from Chapter 1", "from the section defaults". `name` turns a
 * node id into its display name (for example an emphasized title).
 * Undefined for the node's own values.
 */
export function sourcePhrase(
  source: MetaSource,
  name: (nodeId: string) => string,
): string | undefined {
  switch (source.kind) {
    case 'self':
      return undefined;
    case 'ancestor':
      return `inherited from ${name(source.nodeId ?? '')}`;
    case 'section':
      return 'from the section defaults';
    case 'project':
      return 'from the project defaults';
    case 'builtin':
      return 'by default';
  }
}

/**
 * Why a node is excluded from export: "Excluded from export" (its own
 * front matter), "Excluded from export by Part 2" (an ancestor), "by the
 * section defaults" or "by the project defaults". Undefined when the node
 * is exported.
 */
export function exclusionPhrase(
  resolved: ResolvedMeta,
  name: (nodeId: string) => string,
): string | undefined {
  if (resolved.exported) {
    return undefined;
  }
  const source = resolved.excludedVia ?? resolved.include.source;
  switch (source.kind) {
    case 'self':
      return 'Excluded from export';
    case 'ancestor':
      return `Excluded from export by ${name(source.nodeId ?? '')}`;
    case 'section':
      return 'Excluded from export by the section defaults';
    default:
      return 'Excluded from export by the project defaults';
  }
}

/** Theme colours offered for labels, in the order new labels get them. */
export const LABEL_COLORS: readonly string[] = [
  'charts.red',
  'charts.orange',
  'charts.yellow',
  'charts.green',
  'charts.blue',
  'charts.purple',
];

/** The first label colour no label uses yet, or the least used one. */
export function nextLabelColor(labels: readonly { color: string }[]): string {
  const uses = (color: string) =>
    labels.filter((label) => label.color === color).length;
  return LABEL_COLORS.reduce((best, color) =>
    uses(color) < uses(best) ? color : best,
  );
}
