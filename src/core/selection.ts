/**
 * Facts about the Scribbler view's selection, published as context keys so
 * keybindings and the Command Palette can offer only what works.
 */

export interface SelectedItem {
  kind:
    'project' | 'section' | 'scribble' | 'unlisted' | 'unlistedFile' | 'error';
  /** A scribble in the trash, or the trash section itself. */
  trash?: boolean;
  /** A scribble whose file is missing. */
  missing?: boolean;
}

export interface SelectionFlags {
  /**
   * Anything is selected. Without a selection, palette commands act on the
   * active editor's scribble instead.
   */
  any: boolean;
  /** Something is selected and all of it is scribbles in the trash. */
  inTrash: boolean;
  /** At least one scribble is selected. */
  scribble: boolean;
  /** Two or more scribbles are selected (for Merge Scribbles). */
  multipleScribbles: boolean;
  /** At least one scribble outside the trash is selected. */
  liveScribble: boolean;
  /** At least one scribble in the trash is selected. */
  trashed: boolean;
  /** At least one scribble with a missing file is selected. */
  missing: boolean;
  /** At least one unlisted file is selected. */
  unlisted: boolean;
  /** At least one section other than the trash is selected. */
  section: boolean;
}

export function selectionFlags(items: readonly SelectedItem[]): SelectionFlags {
  const scribbles = items.filter((item) => item.kind === 'scribble');
  return {
    any: items.length > 0,
    inTrash:
      items.length > 0 &&
      items.every((item) => item.kind === 'scribble' && item.trash === true),
    scribble: scribbles.length > 0,
    multipleScribbles: scribbles.length > 1,
    liveScribble: scribbles.some((item) => item.trash !== true),
    trashed: scribbles.some((item) => item.trash === true),
    missing: scribbles.some((item) => item.missing === true),
    unlisted: items.some((item) => item.kind === 'unlistedFile'),
    section: items.some(
      (item) => item.kind === 'section' && item.trash !== true,
    ),
  };
}
