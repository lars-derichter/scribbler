/**
 * What the metadata pickers offer: every status or label with its icon and
 * colour, "Inherit (currently: …)" and "No label", with the current choice
 * marked. Also the include toggle and word target input rules.
 */
import type { MetaSource, Resolved } from './cascade';
import { type LabelDef, NO_LABEL, type StatusDef } from './manifest/types';
import { slugify } from './slug';

/**
 * Choice ids besides status and label ids. They start with `$`, which no
 * status or label id may (the manifest refuses them) and `slugify` never
 * produces, so a status called "inherit" or a label called "new" stays
 * itself.
 */
export const INHERIT = '$inherit';
export const NEW_LABEL = '$new';

/** One entry of a picker. */
export interface Choice {
  /** `INHERIT`, `NO_LABEL`, `NEW_LABEL` or a status or label id. */
  id: string;
  label: string;
  description?: string;
  /** Codicon id. */
  icon?: string;
  /** ThemeColor id for the icon. */
  color?: string;
  /** The choice that matches what the scribbles have now. */
  current?: boolean;
}

/** One scribble a picker applies to. */
export interface ChoiceTarget {
  /** The value its own front matter sets, if any. */
  own: string | undefined;
  /** What it gets without its own value. */
  inherited: Resolved<string | undefined>;
}

/**
 * How a source reads after a value: "from Chapter 1", "from the section
 * defaults", "by default". Empty for the node's own value.
 */
export function fromPhrase(
  source: MetaSource,
  name: (nodeId: string) => string,
): string {
  switch (source.kind) {
    case 'self':
      return '';
    case 'ancestor':
      return `from ${name(source.nodeId ?? '')}`;
    case 'section':
      return 'from the section defaults';
    case 'project':
      return 'from the project defaults';
    case 'builtin':
      return 'by default';
  }
}

/**
 * The current-value marks: `current` when every target has the value,
 * "current for 2 of 3" when some do.
 */
function mark(choice: Choice, count: number, total: number): Choice {
  if (count === 0) {
    return choice;
  }
  return count === total
    ? { ...choice, description: 'current', current: true }
    : { ...choice, description: `current for ${count} of ${total}` };
}

function inheritChoice(
  targets: readonly ChoiceTarget[],
  show: (value: string | undefined) => string,
  name: (nodeId: string) => string,
): Choice {
  const phrases = new Set(
    targets.map(({ inherited }) =>
      [show(inherited.value), fromPhrase(inherited.source, name)]
        .filter(Boolean)
        .join(' '),
    ),
  );
  const [phrase] = phrases;
  const label =
    phrases.size === 1 && phrase !== undefined
      ? `Inherit (currently: ${phrase})`
      : 'Inherit (differs per scribble)';
  const count = targets.filter(({ own }) => own === undefined).length;
  return mark(
    { id: INHERIT, label, icon: 'type-hierarchy-super' },
    count,
    targets.length,
  );
}

function count(targets: readonly ChoiceTarget[], id: string): number {
  return targets.filter(({ own }) => own === id).length;
}

/** "Inherit", then every status with its icon. */
export function statusChoices(
  statuses: readonly StatusDef[],
  targets: readonly ChoiceTarget[],
  name: (nodeId: string) => string,
): Choice[] {
  const labelOf = (id: string | undefined) =>
    statuses.find((status) => status.id === id)?.label ?? id ?? 'none';
  return [
    inheritChoice(targets, labelOf, name),
    ...statuses.map((status) =>
      mark(
        { id: status.id, label: status.label, icon: status.icon },
        count(targets, status.id),
        targets.length,
      ),
    ),
  ];
}

/** "Inherit", "No label", every label in its colour and "New Label…". */
export function labelChoices(
  labels: readonly LabelDef[],
  targets: readonly ChoiceTarget[],
  name: (nodeId: string) => string,
): Choice[] {
  const labelOf = (id: string | undefined) =>
    labels.find((label) => label.id === id)?.label ?? 'no label';
  return [
    inheritChoice(targets, labelOf, name),
    mark(
      { id: NO_LABEL, label: 'No label', icon: 'circle-slash' },
      count(targets, NO_LABEL),
      targets.length,
    ),
    ...labels.map((label) =>
      mark(
        {
          id: label.id,
          label: label.label,
          icon: 'circle-filled',
          color: label.color,
        },
        count(targets, label.id),
        targets.length,
      ),
    ),
    { id: NEW_LABEL, label: 'New Label…', icon: 'add' },
  ];
}

/** One scribble for Toggle Include in Export. */
export interface IncludeTarget {
  /** Whether it ends up in an export now. */
  exported: boolean;
  /** `include` in its own front matter. */
  own: boolean | undefined;
  /** The `include` it gets without its own value. */
  inherited: boolean;
}

/**
 * The `include` value to write for each target (`undefined` removes the
 * key), or `'keep'` to leave it alone. When any target is exported, the
 * exported ones are excluded, so a mixed selection is excluded first.
 * Otherwise all are included, by removing the key where the inherited
 * value already includes. A scribble excluded by an ancestor stays
 * excluded either way.
 */
export function toggleInclude(
  targets: readonly IncludeTarget[],
): (boolean | undefined | 'keep')[] {
  if (targets.some((target) => target.exported)) {
    return targets.map((target) => (target.exported ? false : 'keep'));
  }
  return targets.map((target) => {
    const effective = target.own ?? target.inherited;
    if (effective) {
      return 'keep';
    }
    return target.inherited ? undefined : true;
  });
}

/**
 * Reads a word target typed by the writer: a whole number above 0, with
 * optional thousands separators. Empty means no target (`null`).
 */
export function parseTarget(
  text: string,
): { ok: true; value: number | null } | { ok: false; error: string } {
  const clean = text.trim().replace(/[\s,.'’_]/g, '');
  if (clean === '') {
    return { ok: true, value: null };
  }
  if (!/^\d+$/.test(clean) || Number(clean) <= 0) {
    return {
      ok: false,
      error: 'Enter a whole number of words, such as 1500, or leave it empty.',
    };
  }
  const value = Number(clean);
  if (!Number.isSafeInteger(value)) {
    return { ok: false, error: 'That number is too large.' };
  }
  return { ok: true, value };
}

/**
 * An id for a new label named `name`: its slug, free and not reserved
 * (`none`, the picker's own ids).
 */
export function labelIdFor(
  name: string,
  labels: readonly Pick<LabelDef, 'id'>[],
): string {
  const base = slugify(name);
  const taken = new Set([
    NO_LABEL,
    INHERIT,
    NEW_LABEL,
    ...labels.map((label) => label.id),
  ]);
  let id = base;
  for (let n = 2; taken.has(id); n++) {
    id = `${base}-${n}`;
  }
  return id;
}
