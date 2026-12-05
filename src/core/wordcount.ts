/**
 * Word counting for markdown prose.
 *
 * A word is a whitespace-separated token that contains at least one letter or
 * digit (any script). Hyphenated words and contractions therefore count once,
 * and stray markdown syntax (`#`, `*`, `_`, `>`, `-`, `|`) never counts.
 *
 * Ignored entirely: YAML front matter, HTML comments (including Scrivenings
 * markers), HTML tags and entities, link and image URLs, reference link definitions,
 * footnote references, code fence lines, list markers and task checkboxes.
 * Visible text is counted: link text, image alt text, inline and fenced code.
 */
export function countWords(markdown: string): number {
  let text = markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

  text = stripFrontMatter(text);

  // HTML comments; an unclosed comment runs to the end of the document.
  text = text.replace(/<!--[\s\S]*?(?:-->|$)/g, ' ');

  text = text
    .split('\n')
    .map(stripBlockSyntax)
    .filter((line): line is string => line !== null)
    .join('\n');

  text = stripInlineSyntax(text);

  let count = 0;
  for (const token of text.split(/\s+/)) {
    if (WORD_CHAR.test(token)) {
      count++;
    }
  }
  return count;
}

const WORD_CHAR = /[\p{L}\p{N}]/u;

/** Removes a leading `---` block closed by `---` or `...`. */
function stripFrontMatter(text: string): string {
  const match = /^---[ \t]*\n(?:[\s\S]*?\n)?(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(
    text,
  );
  return match ? text.slice(match[0].length) : text;
}

/** Strips line-level markdown syntax; returns null to drop the line. */
function stripBlockSyntax(line: string): string | null {
  // Code fence delimiters (```js, ~~~).
  if (/^\s*(?:`{3,}|~{3,})/.test(line)) {
    return null;
  }
  // Reference link definitions: [label]: https://example.com "Title".
  if (/^\s{0,3}\[(?!\^)[^\]]+\]:\s*\S/.test(line)) {
    return null;
  }
  return (
    line
      // Footnote definition marker, keep the note text: [^1]: Text.
      .replace(/^\s{0,3}\[\^[^\]]+\]:/, '')
      // Blockquote markers, possibly nested: > > text.
      .replace(/^(?:\s*>)+/, '')
      // Headings: ## Title.
      .replace(/^\s*#{1,6}(?=\s|$)/, '')
      // List markers with optional task checkbox: - [x], 1. , 2) .
      .replace(/^\s*(?:[-*+]|\d{1,9}[.)])(?:\s+\[[ xX]\])?(?=\s|$)/, '')
  );
}

function stripInlineSyntax(text: string): string {
  return (
    text
      // Images and inline links: keep alt/link text, drop the URL and title.
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      // Reference links: [text][ref] and [text][].
      .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
      // Footnote references: [^1].
      .replace(/\[\^[^\]]+\]/g, '')
      // Autolinks: <https://example.com> counts as one word.
      .replace(/<((?:https?|ftp|mailto):[^>\s]*)>/gi, '$1')
      // HTML tags.
      .replace(/<\/?[a-zA-Z][^>]*>/g, ' ')
      // HTML entities (&amp;, &#8212;) are punctuation, not words.
      .replace(/&(?:[a-zA-Z][a-zA-Z0-9]*|#\d+|#x[0-9a-fA-F]+);/g, '')
      // Table cell separators.
      .replace(/\|/g, ' ')
  );
}
