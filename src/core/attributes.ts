/**
 * Pandoc attribute blocks at the end of a heading: `# Appendix {-}`,
 * `# Credits {.unnumbered #credits}`. They belong to the heading, not to
 * its title: a title read from a heading leaves the block out, and a title
 * written back into the heading keeps it.
 */

/** One attribute of a pandoc attribute block: `#id`, `.class`, `-`, `k=v`. */
const ATTRIBUTE = String.raw`(?:#[^\s{}]+|\.[^\s{}]+|-|[A-Za-z_][\w.:-]*=(?:"[^"]*"|'[^']*'|[^\s"'{}]+))`;

/** A pandoc attribute block at the end of a heading's text: `{.unnumbered}`. */
export const ATTRIBUTE_BLOCK = new RegExp(
  String.raw`\{([ \t]*${ATTRIBUTE}(?:[ \t]+${ATTRIBUTE})*[ \t]*)\}$`,
);

/**
 * A heading's text split into its title and the attribute block at its
 * end (`{-}`, as written), or no block.
 */
export function splitAttributes(text: string): {
  title: string;
  block?: string;
} {
  const trimmed = text.trimEnd();
  const found = ATTRIBUTE_BLOCK.exec(trimmed);
  return found
    ? {
        title: trimmed.slice(0, found.index).trimEnd(),
        block: found[0],
      }
    : { title: text };
}

/** A heading's text without the attribute block at its end. */
export function withoutAttributes(text: string): string {
  return splitAttributes(text).title;
}
