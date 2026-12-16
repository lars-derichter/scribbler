/** The files in the exports folder, as the Exports view lists them. */

/** A file in the exports folder. */
export interface ExportFile {
  /** Relative to the exports folder, with `/` between segments. */
  path: string;
  /** When it was last written, in milliseconds. */
  time: number;
}

/**
 * Whether the view leaves a file or folder out: hidden ones, pandoc's and
 * Scribbler's temporary files among them, and the `~$novel.docx` Word keeps
 * next to a document while it is open.
 */
export function isHiddenExport(name: string): boolean {
  return name.startsWith('.') || name.startsWith('~$');
}

/**
 * The names the file Word keeps next to an open document can have: `~$`
 * before the document's name, or for a longer name instead of its first
 * one or two characters (`~$nuscript.docx`).
 */
export function wordLockNames(name: string): string[] {
  return [0, 1, 2].map((cut) => `~$${name.slice(cut)}`);
}

/** Newest first; files written at the same moment by name. */
export function sortExports(files: readonly ExportFile[]): ExportFile[] {
  return [...files].sort(
    (a, b) => b.time - a.time || a.path.localeCompare(b.path),
  );
}

/** What kind of export a file is, for its icon, menu and screen readers. */
export interface ExportKind {
  id: 'markdown' | 'docx' | 'other';
  name: string;
  /** A codicon. */
  icon: string;
}

const KINDS: Record<string, ExportKind> = {
  md: { id: 'markdown', name: 'Markdown', icon: 'markdown' },
  markdown: { id: 'markdown', name: 'Markdown', icon: 'markdown' },
  docx: { id: 'docx', name: 'Word document', icon: 'file-text' },
  epub: { id: 'other', name: 'EPUB e-book', icon: 'book' },
  pdf: { id: 'other', name: 'PDF', icon: 'file-pdf' },
  html: { id: 'other', name: 'Web page', icon: 'globe' },
  odt: { id: 'other', name: 'OpenDocument text', icon: 'file-text' },
};

/** The kind of the file at `path`, by its extension. */
export function exportKind(path: string): ExportKind {
  const extension = /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? '';
  return KINDS[extension] ?? { id: 'other', name: 'File', icon: 'file' };
}
