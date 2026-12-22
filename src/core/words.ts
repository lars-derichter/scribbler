/**
 * Word count aggregation and formatting: totals over subtrees and sections,
 * progress toward targets, and the numbers as the UI shows them.
 */
import type { ScribbleNode, Section } from './manifest/types';

/**
 * The words of every node including its descendants, by node id, and of
 * every section, by section id. `wordsOf` gives a node's own words.
 */
export function wordTotals(
  sections: readonly Section[],
  wordsOf: (nodeId: string) => number,
): { nodes: Map<string, number>; sections: Map<string, number> } {
  const nodes = new Map<string, number>();
  const visit = (node: ScribbleNode): number => {
    const total = (node.children ?? []).reduce(
      (sum, child) => sum + visit(child),
      wordsOf(node.id),
    );
    nodes.set(node.id, total);
    return total;
  };
  const totals = new Map<string, number>();
  for (const section of sections) {
    totals.set(
      section.id,
      section.children.reduce((sum, node) => sum + visit(node), 0),
    );
  }
  return { nodes, sections: totals };
}

/** What decides which sections the project's word count covers. */
export interface WordCountScope {
  sections: readonly Section[];
  /** `inWordCount` in scribbler.yaml: the ids of the counted sections. */
  inWordCount?: readonly string[];
}

/** The id of the section a project without `inWordCount` counts. */
export const DEFAULT_COUNTED_SECTION = 'draft';

/**
 * The sections whose words make the project's word count, in outline
 * order. With `inWordCount` exactly those (unknown ids and the trash left
 * out); without it the section with id `draft`, or, when there is none,
 * every section except the trash.
 */
export function countedSections(scope: WordCountScope): Section[] {
  const live = scope.sections.filter((section) => section.kind !== 'trash');
  if (scope.inWordCount) {
    const ids = new Set(scope.inWordCount);
    return live.filter((section) => ids.has(section.id));
  }
  const draft = live.find((section) => section.id === DEFAULT_COUNTED_SECTION);
  return draft ? [draft] : live;
}

/**
 * `inWordCount` with section `id` added (`counted`) or taken out, in
 * outline order, starting from the sections counted now. Undefined when
 * that changes nothing, and for the trash or an unknown section.
 */
export function withSectionCounted(
  scope: WordCountScope,
  id: string,
  counted: boolean,
): string[] | undefined {
  const section = scope.sections.find((candidate) => candidate.id === id);
  if (!section || section.kind === 'trash') {
    return undefined;
  }
  const ids = new Set(countedSections(scope).map((candidate) => candidate.id));
  if (ids.has(id) === counted) {
    return undefined;
  }
  if (counted) {
    ids.add(id);
  } else {
    ids.delete(id);
  }
  return scope.sections
    .filter((candidate) => ids.has(candidate.id))
    .map((candidate) => candidate.id);
}

/** The project's word count: the words of its counted sections. */
export function projectWords(
  scope: WordCountScope,
  sectionTotals: ReadonlyMap<string, number>,
): number {
  return countedSections(scope).reduce(
    (sum, section) => sum + (sectionTotals.get(section.id) ?? 0),
    0,
  );
}

/**
 * How far `words` are toward `target`, from 0 up (1 is the target reached;
 * more is over it). Undefined without a positive target.
 */
export function progress(
  words: number,
  target: number | undefined,
): number | undefined {
  if (target === undefined || target <= 0) {
    return undefined;
  }
  return Math.max(words, 0) / target;
}

/**
 * What the project's word count covers, to follow its number: ` in Draft`,
 * ` in Draft, Part Two`, or `, no section counts` for none.
 */
export function countedSuffix(titles: readonly string[]): string {
  return titles.length === 0
    ? ', no section counts'
    : ` in ${titles.join(', ')}`;
}

/** A number with the locale's digit grouping: `1,234`. */
export function formatNumber(count: number, locale: string): string {
  try {
    return count.toLocaleString(locale);
  } catch {
    // An invalid locale tag: fall back to English grouping.
    return count.toLocaleString('en');
  }
}

/** A progress fraction as a whole percentage: `35%`. */
export function formatPercent(fraction: number, locale: string): string {
  return `${formatNumber(Math.floor(fraction * 100), locale)}%`;
}

/** "1 word", "1,234 words". */
export function formatWords(count: number, locale: string): string {
  return `${formatNumber(count, locale)} ${count === 1 ? 'word' : 'words'}`;
}

/** What a scribble's description in the outline is made of. */
export interface DescriptionInput {
  /** Its own words. */
  words: number;
  target?: number;
  /** Words including its children; only for scribbles with children. */
  total?: number;
  excluded?: boolean;
}

/**
 * A scribble's description: `1,234 words`, `350 / 1,000 words` with a
 * target, `· 5,600 total` for a scribble with children and `· excluded`
 * last. Zero counts are left out (a target always shows). Undefined when
 * there is nothing to say.
 */
export function scribbleDescription(
  input: DescriptionInput,
  locale: string,
): string | undefined {
  const parts: string[] = [];
  if (input.target !== undefined) {
    parts.push(
      `${formatNumber(input.words, locale)} / ${formatWords(input.target, locale)}`,
    );
  } else if (input.words > 0) {
    parts.push(formatWords(input.words, locale));
  }
  if (input.total !== undefined && input.total > 0) {
    parts.push(`${formatNumber(input.total, locale)} total`);
  }
  if (input.excluded) {
    parts.push('excluded');
  }
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

/** What a screen reader hears for a scribble in the outline. */
export interface AccessibleInput extends DescriptionInput {
  title: string;
  /** The status label it has or inherits. */
  status?: string;
  /** The label it has or inherits. */
  label?: string;
  missing?: boolean;
}

/**
 * A scribble's accessible name: everything the outline shows by icon and
 * colour, in words, such as `The Storm, status Draft, label POV Anna, 350
 * of 1,000 words, excluded from export`. The markdown tooltip is not read
 * by screen readers, and the label's colour shows nowhere for an excluded
 * scribble.
 */
export function scribbleAccessibleLabel(
  input: AccessibleInput,
  locale: string,
): string {
  if (input.missing) {
    return `${input.title}, file missing`;
  }
  const parts = [input.title];
  if (input.status) {
    parts.push(`status ${input.status}`);
  }
  if (input.label) {
    parts.push(`label ${input.label}`);
  }
  parts.push(
    input.target !== undefined
      ? `${formatNumber(input.words, locale)} of ${formatWords(input.target, locale)}`
      : formatWords(input.words, locale),
  );
  if (input.total !== undefined) {
    parts.push(`${formatWords(input.total, locale)} with its children`);
  }
  if (input.excluded) {
    parts.push('excluded from export');
  }
  return parts.join(', ');
}

/** A section's description: its total words, or undefined for none. */
export function sectionDescription(
  total: number,
  locale: string,
): string | undefined {
  return total > 0 ? formatWords(total, locale) : undefined;
}
