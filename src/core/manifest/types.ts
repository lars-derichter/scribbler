/**
 * Types for `scribbler.yaml`, the project manifest. See
 * docs/agents/manifest-schema.md for the on-disk format.
 */

/** How a scribble's title is found: first heading, or `title` in front matter. */
export type TitleMode = 'heading' | 'frontmatter';

export const TITLE_MODES: readonly TitleMode[] = ['heading', 'frontmatter'];

/** Metadata keys that cascade from project to section to ancestors to node. */
export interface CascadingMeta {
  status?: string;
  label?: string;
  include?: boolean;
}

export interface StatusDef {
  id: string;
  label: string;
  /** Codicon id, e.g. `circle-outline`. */
  icon: string;
}

export interface LabelDef {
  id: string;
  label: string;
  /** ThemeColor id, e.g. `charts.red`. */
  color: string;
}

/** Where a trashed node came from, so it can be restored. */
export interface TrashOrigin {
  section: string;
  /** Parent node id, or null when the node was a direct child of the section. */
  parent: string | null;
  index: number;
}

export interface ScribbleNode {
  /** Stable id, unique within the project (sections included). */
  id: string;
  /** File name inside the section's folder (sections are flat). */
  file: string;
  children?: ScribbleNode[];
  /** Set on nodes moved into the trash section. */
  trashedFrom?: TrashOrigin;
}

export interface Section {
  id: string;
  title: string;
  /** Folder relative to the project root that holds this section's files. */
  folder: string;
  kind?: 'trash';
  defaults?: CascadingMeta;
  children: ScribbleNode[];
}

export interface ExportHeadings {
  /** Heading level for depth-1 titles. Default 1. */
  baseLevel?: number;
  /** Per depth: `false` drops the title heading at that depth. */
  emit?: Record<number, boolean>;
  /**
   * Emit the title of a selected section as a heading at `baseLevel`, with
   * its scribbles one level deeper.
   */
  sectionTitles?: boolean;
}

/**
 * What an export makes of CriticMarkup. `word` writes the pandoc spans
 * of Word tracked changes and comments; only for a .docx pandoc step.
 */
export type CriticExport = 'accept' | 'reject' | 'keep' | 'word';

/** The values of `critic`, in the order the export offers them. */
export const CRITIC_EXPORTS: readonly CriticExport[] = [
  'accept',
  'reject',
  'keep',
  'word',
];

export interface ExportPreset {
  name: string;
  /** Section or node ids, exported in outline order. */
  select: string[];
  /** Output path relative to the project root. */
  output: string;
  headings?: ExportHeadings;
  /**
   * The pandoc YAML header: `false` leaves it out, `true` writes it even
   * without metadata; unset writes it when there is metadata.
   */
  yamlHeader?: boolean;
  /**
   * What wikilinks become: `crossref` (the default when unset) links to
   * the title heading of their scribble, `text` keeps only their text.
   */
  links?: 'crossref' | 'text';
  /**
   * What CriticMarkup becomes: `accept` or `reject` all changes (comments
   * dropped, highlighted text kept), `keep` the marks as written, or
   * `word`: tracked changes and comments in the .docx pandoc writes.
   * Unset: the export asks when the text holds marks.
   */
  critic?: CriticExport;
  /** Merged over the manifest's `metadata`, key by key, for this export. */
  metadata?: Record<string, unknown>;
  /** Runs pandoc on the output with these arguments after the export. */
  pandoc?: { args: string[] };
}

/** Word count targets for the whole project. */
export interface ProjectTargets {
  /** Words for the project's word count (`countedSections`). */
  project?: number;
  /** Words to add in one day (a session). */
  session?: number;
}

export interface GitSettings {
  autosave: boolean;
  intervalMinutes: number;
  pushOnSavePoint: boolean;
  pullOnOpen: boolean;
}

export interface Manifest {
  version: number;
  title: string;
  titleMode: TitleMode;
  /** Written verbatim as the pandoc YAML header on export. */
  metadata: Record<string, unknown>;
  defaults: CascadingMeta;
  statuses: StatusDef[];
  labels: LabelDef[];
  sections: Section[];
  exports: ExportPreset[];
  targets: ProjectTargets;
  /**
   * The ids of the sections whose words make the project's word count.
   * Unset: the section with id `draft` (see `countedSections`).
   */
  inWordCount?: string[];
  git: GitSettings;
  /**
   * The width scribbles are hard-wrapped at, in columns. Scribbler writes it
   * to `.editorconfig`, where Prettier reads it. Unset: no width.
   */
  wrap?: number;
  /** Unknown top-level keys, kept for forward compatibility. */
  extra: Record<string, unknown>;
}

/** The manifest schema version this code reads and writes. */
export const MANIFEST_VERSION = 1;

export const DEFAULT_STATUSES: readonly StatusDef[] = [
  { id: 'todo', label: 'To do', icon: 'circle-outline' },
  { id: 'draft', label: 'Draft', icon: 'edit' },
  { id: 'revised', label: 'Revised', icon: 'check' },
  { id: 'final', label: 'Final', icon: 'pass-filled' },
];

/** The range of the wrap width, in columns. */
export const WRAP_COLUMNS = { min: 20, max: 200 } as const;

/** The wrap width a new project gets. */
export const DEFAULT_WRAP = 76;

/** The autosave interval's range in minutes: a minute to a day. */
export const INTERVAL_MINUTES = { min: 1, max: 1440 } as const;

export const DEFAULT_GIT_SETTINGS: Readonly<GitSettings> = {
  autosave: true,
  intervalMinutes: 10,
  pushOnSavePoint: false,
  pullOnOpen: false,
};

/** Icon used for a status that does not name one. */
export const DEFAULT_STATUS_ICON = 'circle-outline';

/**
 * The reserved label id that means "no label": `label: none` clears a label
 * the scribble would otherwise inherit. No label in the manifest may use it.
 */
export const NO_LABEL = 'none';

/**
 * Status and label ids may not start with this: pickers use such ids for
 * their own entries (Inherit, New Label…).
 */
export const RESERVED_ID_PREFIX = '$';

/** True for ids no status or label may have. */
export function isReservedId(id: string): boolean {
  return id.startsWith(RESERVED_ID_PREFIX);
}

/** Colour used for a label that does not name one. */
export const DEFAULT_LABEL_COLOR = 'foreground';
