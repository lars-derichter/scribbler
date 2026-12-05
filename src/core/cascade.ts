import { type CascadingMeta, NO_LABEL, type StatusDef } from './manifest/types';

/** Where an effective value comes from, nearest level first. */
export type MetaSourceKind =
  'self' | 'ancestor' | 'section' | 'project' | 'builtin';

export interface MetaSource {
  kind: MetaSourceKind;
  /** The node that set the value, for `self` (when known) and `ancestor`. */
  nodeId?: string;
}

export interface Resolved<T> {
  value: T;
  source: MetaSource;
}

export interface CascadeInput {
  /** The project's statuses; the first one is the built-in default status. */
  statuses?: readonly Pick<StatusDef, 'id'>[];
  /** `defaults` from the manifest. */
  project?: CascadingMeta;
  /** `defaults` of the node's section. */
  section?: CascadingMeta;
  /** The ancestors' own metadata (front matter), root first. */
  ancestors?: readonly { id: string; meta: CascadingMeta }[];
  /** The node's own metadata (front matter). */
  self?: CascadingMeta;
  selfId?: string;
}

export interface ResolvedMeta {
  status: Resolved<string | undefined>;
  label: Resolved<string | undefined>;
  include: Resolved<boolean>;
  /** False when the node or any ancestor is effectively excluded. */
  exported: boolean;
  /**
   * The outermost ancestor whose own metadata says `include: false`. Unset
   * when the exclusion comes only from section or project defaults.
   */
  excludedBy?: string;
  /**
   * Why an ancestor excludes this node: the source of the outermost
   * effectively excluded ancestor's `include` (`ancestor` with its id,
   * `section` or `project`). Unset when no ancestor excludes the node.
   */
  excludedVia?: MetaSource;
}

type Key = keyof CascadingMeta;

/**
 * Resolves the cascading keys (`status`, `label`, `include`) for one node:
 * its own value wins, then the nearest ancestor, the section defaults, the
 * project defaults, and finally the built-in fallback (first status, no
 * label, included). The reserved label `none` resolves to no label, with the
 * source that set it, so it clears an inherited label. Other values are
 * passed through as they are; checking that a status or label id exists is
 * the caller's job.
 */
export function resolveMeta(input: CascadeInput): ResolvedMeta {
  const ancestors = input.ancestors ?? [];
  const excluding = ancestors
    .map((_, index) => resolveKey(sliceFor(input, index), 'include', true))
    .find((resolved) => !resolved.value);
  const include = resolveKey(input, 'include', true);
  const label = resolveKey<string | undefined>(input, 'label', undefined);
  if (label.value === NO_LABEL) {
    label.value = undefined;
  }
  const resolved: ResolvedMeta = {
    status: resolveKey(input, 'status', input.statuses?.[0]?.id),
    label,
    include,
    exported: excluding === undefined && include.value,
  };
  const excludedBy = ancestors.find(({ meta }) => meta.include === false)?.id;
  if (excludedBy !== undefined) {
    resolved.excludedBy = excludedBy;
  }
  if (excluding) {
    const { kind, nodeId } = excluding.source;
    resolved.excludedVia =
      kind === 'self' && nodeId !== undefined
        ? { kind: 'ancestor', nodeId }
        : { kind };
  }
  return resolved;
}

/**
 * Whether the node ends up in an export. An ancestor that is effectively
 * excluded excludes its whole subtree, even when the node itself says
 * `include: true` ("included when its parent is").
 */
export function isExported(input: CascadeInput): boolean {
  return resolveMeta(input).exported;
}

/** The cascade input as seen by the ancestor at `index`. */
function sliceFor(input: CascadeInput, index: number): CascadeInput {
  const ancestors = input.ancestors ?? [];
  const ancestor = ancestors[index];
  return {
    project: input.project,
    section: input.section,
    ancestors: ancestors.slice(0, index),
    self: ancestor?.meta,
    selfId: ancestor?.id,
  };
}

function resolveKey<T>(
  input: CascadeInput,
  key: Key,
  fallback: T,
): Resolved<T> {
  const own = input.self?.[key];
  if (own !== undefined) {
    const source: MetaSource = { kind: 'self' };
    if (input.selfId !== undefined) {
      source.nodeId = input.selfId;
    }
    return { value: own as T, source };
  }
  const ancestors = input.ancestors ?? [];
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const ancestor = ancestors[i];
    const value = ancestor?.meta[key];
    if (ancestor && value !== undefined) {
      return {
        value: value as T,
        source: { kind: 'ancestor', nodeId: ancestor.id },
      };
    }
  }
  const section = input.section?.[key];
  if (section !== undefined) {
    return { value: section as T, source: { kind: 'section' } };
  }
  const project = input.project?.[key];
  if (project !== undefined) {
    return { value: project as T, source: { kind: 'project' } };
  }
  return { value: fallback, source: { kind: 'builtin' } };
}
