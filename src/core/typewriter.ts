import { QUIET_PADDING } from './writingSetup';

/**
 * Typewriter scrolling, as editor settings in a project's `[markdown]`
 * block. `editor.cursorSurroundingLines` at more lines than fit makes the
 * editor centre the cursor line. The editor can't scroll above the first
 * line, so a top padding of about half the editor lets the first lines of
 * a scribble sit in the middle too. VS Code doesn't tell an extension how
 * tall the editor is, so the padding is a fixed height: on a taller editor
 * the first lines sit a little above the middle, on a lower one the first
 * keystroke scrolls them up to it.
 */

/** `editor.cursorSurroundingLines`: more lines than fit, so centred. */
export const CENTRED = 999;

/** `editor.padding.top` while typewriter scrolling is on, in pixels. */
export const TYPEWRITER_PADDING = 400;

/**
 * The `editor.padding.top` to write when typewriter scrolling turns on or
 * off, given the project's own top and bottom padding; `keep` writes
 * nothing, undefined removes the setting. On takes the top padding over.
 * Off gives it back only where it is still Scribbler's value: the writing
 * setup's value when the setup's bottom padding shows it wrote that
 * group, otherwise none.
 */
export function topPadding(
  on: boolean,
  top: unknown,
  bottom: unknown,
): number | undefined | 'keep' {
  if (on) {
    return top === TYPEWRITER_PADDING ? 'keep' : TYPEWRITER_PADDING;
  }
  if (top !== TYPEWRITER_PADDING) {
    return 'keep';
  }
  return bottom === QUIET_PADDING ? QUIET_PADDING : undefined;
}
