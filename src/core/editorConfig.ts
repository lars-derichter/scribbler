/**
 * The project's `.editorconfig`, where the wrap width from `scribbler.yaml`
 * goes: Prettier reads `max_line_length` as `printWidth`, and other editors
 * honour it too. Scribbler only ever touches `max_line_length` in the
 * `[*.md]` section; everything else in the file stays as written.
 */

/** The `.editorconfig` file name. */
export const EDITORCONFIG_FILE = '.editorconfig';

/** The section Scribbler writes the width in. */
const SECTION = '[*.md]';

/** The comment a new `.editorconfig` starts with. */
const HEADER = `# Prettier reads max_line_length as printWidth. No root = true, so
# ~/.editorconfig still applies. Scribbler keeps the width in step with
# wrap in scribbler.yaml.
`;

const SECTION_LINE = /^\s*\[.*\]\s*(?:[#;].*)?$/;
const LENGTH_LINE = /^(\s*max_line_length\s*=\s*)([^#;]*?)(\s*(?:[#;].*)?)$/i;

/**
 * `text` (an `.editorconfig`, or undefined when there is none) with
 * `max_line_length` set to `width` in its `[*.md]` section. A missing key is
 * added at the end of the section; a missing section at the end of the file,
 * where it wins over earlier sections. Line endings, comments and other
 * sections and keys are kept, and `root = true` is never added, so the
 * writer's own `~/.editorconfig` still applies.
 */
export function setMarkdownLineLength(
  text: string | undefined,
  width: number,
): string {
  const value = String(width);
  if (text === undefined || text.trim() === '') {
    return `${HEADER}${SECTION}\nmax_line_length = ${value}\n`;
  }
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const finalNewline = lines[lines.length - 1] === '';
  if (finalNewline) {
    lines.pop();
  }
  const start = lastSectionStart(lines);
  if (start === undefined) {
    while (lines.length > 0 && lines[lines.length - 1]!.trim() === '') {
      lines.pop();
    }
    lines.push('', SECTION, `max_line_length = ${value}`);
    return lines.join(eol) + eol;
  }
  let end = start + 1;
  while (end < lines.length && !SECTION_LINE.test(lines[end]!)) {
    end++;
  }
  let lastProperty = start;
  for (let index = start + 1; index < end; index++) {
    const line = lines[index]!;
    const match = LENGTH_LINE.exec(line);
    if (match) {
      lines[index] = `${match[1]}${value}${match[3]}`;
      return lines.join(eol) + (finalNewline ? eol : '');
    }
    if (line.trim() !== '' && !/^\s*[#;]/.test(line)) {
      lastProperty = index;
    }
  }
  lines.splice(lastProperty + 1, 0, `max_line_length = ${value}`);
  return lines.join(eol) + (finalNewline ? eol : '');
}

/** The line index of the last `[*.md]` section header, if there is one. */
function lastSectionStart(lines: readonly string[]): number | undefined {
  for (let index = lines.length - 1; index >= 0; index--) {
    if (lines[index]!.replace(/\s*[#;].*$/, '').trim() === SECTION) {
      return index;
    }
  }
  return undefined;
}
