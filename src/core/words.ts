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

/** The words of all sections except the trash. */
export function projectWords(
  sections: readonly Section[],
  sectionTotals: ReadonlyMap<string, number>,
): number {
  return sections
    .filter((section) => section.kind !== 'trash')
    .reduce((sum, section) => sum + (sectionTotals.get(section.id) ?? 0), 0);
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
