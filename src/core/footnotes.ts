/**
 * Footnote definitions for the markdown-it instances that look into running
 * text (word counts, wikilinks, CriticMarkup). Without this rule markdown-it
 * reads a one-word note (`[^1]: [[Calm]]`, `[^1]: {++x++}`) as a reference
 * definition and drops it, and a note's further paragraphs, indented under
 * it as pandoc expects, as indented code.
 */
import type { MarkdownIt as Parser, StateBlock } from 'markdown-it';

const FOOTNOTE_DEFINITION = /^\[\^[^\]\n]+\]:/;

/**
 * Registers the footnote rule on `md`. With `wrap`, a definition's blocks
 * come between a `footnote_open` token (its `meta.label` the note's label)
 * and a `footnote_close`.
 */
export function footnotePlugin(md: Parser, { wrap = false } = {}): void {
  md.block.ruler.before(
    'reference',
    'footnote_text',
    (state, startLine, endLine, silent) =>
      footnoteDefinition(state, startLine, endLine, silent, wrap),
  );
}

/**
 * A footnote definition (`[^1]: The note.`): the note after the marker is
 * parsed as blocks of its own, so its first paragraph runs to the next
 * blank line and the lines indented under it are further paragraphs of
 * the note. The tokens are those of the blocks alone, without a wrapper.
 */
function footnoteDefinition(
  state: StateBlock,
  startLine: number,
  endLine: number,
  silent: boolean,
  wrap: boolean,
): boolean {
  if ((state.sCount[startLine] ?? 0) - state.blkIndent >= 4) {
    return false;
  }
  const start = (state.bMarks[startLine] ?? 0) + (state.tShift[startLine] ?? 0);
  const max = state.eMarks[startLine] ?? start;
  const marker = FOOTNOTE_DEFINITION.exec(state.src.slice(start, max));
  if (!marker) {
    return false;
  }
  if (silent) {
    return true;
  }
  const afterColon = start + marker[0].length;
  const initial = (state.sCount[startLine] ?? 0) + marker[0].length;
  let offset = initial;
  let pos = afterColon;
  while (pos < max) {
    const ch = state.src.charCodeAt(pos);
    if (ch === 0x09) {
      offset += 4 - (offset % 4);
    } else if (ch === 0x20) {
      offset++;
    } else {
      break;
    }
    pos++;
  }
  const oldBMark = state.bMarks[startLine] ?? 0;
  const oldTShift = state.tShift[startLine] ?? 0;
  const oldSCount = state.sCount[startLine] ?? 0;
  const oldParentType = state.parentType;
  // The first line now starts after the marker, and the note's own blocks
  // sit four columns in: the indent pandoc asks of further paragraphs.
  state.bMarks[startLine] = afterColon;
  state.tShift[startLine] = pos - afterColon;
  state.sCount[startLine] = offset - initial;
  state.blkIndent += 4;
  state.parentType = 'footnote';
  if ((state.sCount[startLine] ?? 0) < state.blkIndent) {
    state.sCount[startLine] = (state.sCount[startLine] ?? 0) + state.blkIndent;
  }
  if (wrap) {
    const open = state.push('footnote_open', '', 1);
    open.meta = { label: marker[0].slice(2, -2) };
    open.map = [startLine, startLine + 1];
  }
  state.md.block.tokenize(state, startLine, endLine);
  if (wrap) {
    state.push('footnote_close', '', -1);
  }
  state.parentType = oldParentType;
  state.blkIndent -= 4;
  state.bMarks[startLine] = oldBMark;
  state.tShift[startLine] = oldTShift;
  state.sCount[startLine] = oldSCount;
  return true;
}
