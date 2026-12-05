/**
 * Facts about the Outline view's selection, published as context keys so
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
  /** Something is selected and all of it is scribbles in the trash. */
  inTrash: boolean;
}

export function selectionFlags(items: readonly SelectedItem[]): SelectionFlags {
  return {
    inTrash:
      items.length > 0 &&
      items.every((item) => item.kind === 'scribble' && item.trash === true),
  };
}
