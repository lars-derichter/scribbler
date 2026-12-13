/**
 * A markdownlint config tuned for prose, as Scribbler writes it into a
 * project: Prettier formats on save, so the style rules rarely fire, and
 * the few that would fight a writer are off.
 */

/** The file Scribbler writes. */
export const MARKDOWNLINT_FILE = '.markdownlint.jsonc';

/**
 * Every file markdownlint takes a project's settings from. Scribbler writes
 * its own only when none of these is there, and never over one.
 */
export const MARKDOWNLINT_FILES = [
  '.markdownlint.jsonc',
  '.markdownlint.json',
  '.markdownlint.yaml',
  '.markdownlint.yml',
  '.markdownlintrc',
  '.markdownlint-cli2.jsonc',
  '.markdownlint-cli2.yaml',
  '.markdownlint-cli2.cjs',
  '.markdownlint-cli2.mjs',
] as const;

export const PROSE_MARKDOWNLINT = `// markdownlint for a Scribbler project, tuned for prose. Prettier formats on
// save, so the style rules rarely fire; what's left is tuned for writing.
{
  "default": true,

  // Prettier wraps at the project's width, but can't break long URLs or tables
  "MD013": false,

  // Headings are titles you choose: allow "Why?" or "At last!"
  "MD026": false,

  // A paragraph in bold or italics is often an epigraph or a pause, not a
  // missing heading
  "MD036": false,

  // Spell names the same way everywhere in prose (code is skipped). List
  // them, for example: "names": ["GitHub", "macOS", "VS Code"]
  "MD044": { "names": [], "code_blocks": false }
}
`;

/** Whether `text` is the config exactly as Scribbler wrote it. */
export function isProseMarkdownlint(text: string): boolean {
  return text.replace(/\r\n/g, '\n') === PROSE_MARKDOWNLINT;
}
