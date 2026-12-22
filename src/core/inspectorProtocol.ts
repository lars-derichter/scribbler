/**
 * Messages between the Inspector webview and the extension. Shared by
 * `src/extension/inspector/` and `src/webview/inspector.ts`, so it must not import
 * anything: the webview is built for the browser.
 *
 * The extension is the source of truth. The webview renders the state it
 * receives and sends edits; after every edit the extension pushes the fresh
 * state.
 */

/** One entry of a select. */
export interface SelectOption {
  value: string;
  label: string;
}

/** A status, label or include select. */
export interface SelectField {
  /** The selected option's value; `null` when the selection is mixed. */
  value: string | null;
  options: SelectOption[];
  /** Muted line under the field: where an inherited value comes from. */
  note?: string;
  /** Codicon id shown next to the select (status). */
  icon?: string;
  /** ThemeColor id of the swatch next to the select (label). */
  color?: string;
}

/** The value of the inherit option in every select. */
export const INHERIT_VALUE = '';

export interface ProgressInfo {
  /** "350 / 1,000 words (35%)". */
  text: string;
  /** 0 to 1 for the bar (capped). */
  fraction: number;
}

/** A scribble with a wikilink to the selected one. */
export interface Backlink {
  id: string;
  title: string;
  /** Its section, and its parent when it has one: "Draft › Opening". */
  place: string;
}

/** One or more selected scribbles. */
export interface ScribblesState {
  kind: 'scribbles';
  projectKey: string;
  ids: string[];
  /**
   * The title, "3 scribbles" for a multi-selection, or "2 of 3 scribbles"
   * when some selected scribbles are left out.
   */
  title: string;
  /**
   * False for a multi-selection (titles are renamed one at a time), also
   * when one scribble is left of it.
   */
  titleEditable: boolean;
  /** `null` when the selected scribbles have different synopses. */
  synopsis: string | null;
  status: SelectField;
  label: SelectField;
  include: SelectField;
  /** `null` when mixed; `undefined` when there is no target. */
  target: number | null | undefined;
  /** "1,234" words in the scribbles themselves. */
  words: string;
  /** Words including children, when any selected scribble has children. */
  totalWords?: string;
  progress?: ProgressInfo;
  /**
   * The scribbles whose wikilinks lead to the selected one, in outline
   * order; set for a single scribble only (empty when none link to it).
   */
  linkedFrom?: Backlink[];
  /**
   * Problems to show above the fields, such as unknown status ids or
   * selected scribbles the fields leave out.
   */
  warnings: string[];
  /**
   * Set when nothing may be changed here (a selection across projects):
   * why. Every control is disabled and the extension drops edits.
   */
  disabled?: string;
}

/** Nothing selected: the project overview. */
export interface ProjectState {
  kind: 'project';
  projectKey: string;
  title: string;
  /** "12,345": the project's word count (`countedSections`). */
  words: string;
  /** The titles of the sections in the word count, in outline order. */
  counted: string[];
  projectTarget: number | undefined;
  projectProgress?: ProgressInfo;
  sessionTarget: number | undefined;
  /** "+345" words today; unset until session counting is available. */
  sessionWords?: string;
  sessionProgress?: ProgressInfo;
}

export interface EmptyState {
  kind: 'empty';
  message: string;
}

export type InspectorState = ScribblesState | ProjectState | EmptyState;

/** Front matter keys the inspector edits. */
export type MetaField = 'status' | 'label' | 'include' | 'synopsis' | 'target';

export type WebviewMessage =
  | { type: 'ready' }
  /**
   * The synopsis as typed so far, sent on every input. The extension writes
   * it after a pause in typing, or right away when the Inspector closes;
   * `setMeta` with `synopsis` (on leaving the field) writes it at once.
   */
  | { type: 'draftSynopsis'; projectKey: string; ids: string[]; value: string }
  | { type: 'setTitle'; projectKey: string; id: string; title: string }
  /** A scribble of the Linked From list was clicked: open it. */
  | { type: 'openScribble'; projectKey: string; id: string }
  /**
   * The New Label button next to the label select: the extension asks for a
   * name and colour, adds the label to the project and applies it to `ids`.
   */
  | { type: 'newLabel'; projectKey: string; ids: string[] }
  | {
      type: 'setMeta';
      projectKey: string;
      ids: string[];
      field: MetaField;
      /** A select's option value, the synopsis text, or a target number. */
      value: string | number | null;
    }
  | {
      type: 'setProjectTarget';
      projectKey: string;
      target: 'project' | 'session';
      value: number | null;
    };

export type ExtensionMessage = { type: 'state'; state: InspectorState };
