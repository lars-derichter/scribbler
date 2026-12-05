import * as vscode from 'vscode';
import {
  readScribbleMeta,
  type ScribbleMeta,
  splitFrontMatter,
} from '../../core/frontmatter';
import {
  type Manifest,
  type ManifestError,
  parseManifest,
  type Section,
} from '../../core/manifest';
import { deriveTitle } from '../../core/markdown';
import { explicitTitle } from '../../core/naming';
import { unlistedFiles } from '../../core/outlineFiles';
import { walk } from '../../core/tree';
import { deepEqual } from '../../core/util';
import { countWords } from '../../core/wordcount';
import { listFiles, readText } from '../fsUtil';

export const MANIFEST_FILE = 'scribbles.yaml';

/** What the extension knows about one scribble's file. */
export interface ScribbleFile {
  id: string;
  sectionId: string;
  fileName: string;
  uri: vscode.Uri;
  exists: boolean;
  /** Derived title: heading or front matter, else from the file name. */
  title: string;
  /** The title the file sets itself, if any. */
  explicitTitle: string | undefined;
  meta: ScribbleMeta;
  words: number;
  frontMatterError?: string;
}

export type ManifestState = 'unchanged' | 'loaded' | 'error';

/**
 * One Scribbles project: a workspace folder with a `scribbles.yaml`. Holds
 * the last valid manifest and what was read from each scribble's file.
 */
export class Project implements vscode.Disposable {
  readonly manifestUri: vscode.Uri;
  /** The last valid manifest; undefined until one was read. */
  manifest: Manifest | undefined;
  /** The text `manifest` was parsed from. */
  manifestText: string | undefined;
  /** Problems in the manifest on disk; empty when it is valid. */
  errors: readonly ManifestError[] = [];
  /** By node id. */
  readonly scribbles = new Map<string, ScribbleFile>();
  /** File names on disk per section id. */
  readonly folderFiles = new Map<string, string[]>();

  private brokenText: string | undefined;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(readonly folder: vscode.WorkspaceFolder) {
    this.manifestUri = vscode.Uri.joinPath(folder.uri, MANIFEST_FILE);
  }

  get key(): string {
    return this.folder.uri.toString();
  }

  get title(): string {
    return this.manifest?.title ?? this.folder.name;
  }

  dispose(): void {
    this.scribbles.clear();
  }

  /**
   * Runs `task` after every task queued before it, so edits to the manifest
   * and the files never interleave.
   */
  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task, task);
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  /** Reads `scribbles.yaml`. A broken manifest keeps the last valid one. */
  async reloadManifest(): Promise<ManifestState> {
    let text: string;
    try {
      text = await readText(this.manifestUri);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.errors = [{ message: `Cannot read ${MANIFEST_FILE}: ${message}` }];
      return 'error';
    }
    return this.setManifestText(text);
  }

  /** Takes `text` as the manifest's content, as read from or written to disk. */
  setManifestText(text: string): ManifestState {
    if (text === this.manifestText && this.errors.length === 0) {
      return 'unchanged';
    }
    if (text === this.brokenText) {
      return 'unchanged';
    }
    const result = parseManifest(text);
    if (!result.ok) {
      this.errors = result.errors;
      this.brokenText = text;
      return 'error';
    }
    this.manifest = result.manifest;
    this.manifestText = text;
    this.brokenText = undefined;
    this.errors = [];
    return 'loaded';
  }

  sectionUri(section: Pick<Section, 'folder'>): vscode.Uri {
    return vscode.Uri.joinPath(this.folder.uri, ...section.folder.split('/'));
  }

  fileUri(section: Pick<Section, 'folder'>, fileName: string): vscode.Uri {
    return vscode.Uri.joinPath(this.sectionUri(section), fileName);
  }

  section(id: string): Section | undefined {
    return this.manifest?.sections.find((section) => section.id === id);
  }

  /** Markdown files in a section's folder that the outline does not list. */
  unlisted(sectionId: string): string[] {
    const section = this.section(sectionId);
    return section
      ? unlistedFiles(section, this.folderFiles.get(sectionId) ?? [])
      : [];
  }

  findByUri(uri: vscode.Uri): ScribbleFile | undefined {
    const wanted = uri.toString();
    for (const scribble of this.scribbles.values()) {
      if (scribble.uri.toString() === wanted) {
        return scribble;
      }
    }
    return undefined;
  }

  /**
   * Lists the section folders and reads the scribbles' files. Files are read
   * again when `all` is set, when their uri is in `changed`, or when their
   * place or existence changed. Returns true when anything changed.
   */
  async refreshFiles(
    options: { all?: boolean; changed?: ReadonlySet<string> } = {},
  ): Promise<boolean> {
    const manifest = this.manifest;
    if (!manifest) {
      return false;
    }
    let changed = false;
    const listings = await Promise.all(
      manifest.sections.map(async (section) => {
        const files = await listFiles(this.sectionUri(section));
        return [section, files] as const;
      }),
    );
    const sectionIds = new Set<string>();
    for (const [section, files] of listings) {
      sectionIds.add(section.id);
      if (!deepEqual(this.folderFiles.get(section.id), files)) {
        this.folderFiles.set(section.id, files);
        changed = true;
      }
    }
    for (const id of [...this.folderFiles.keys()]) {
      if (!sectionIds.has(id)) {
        this.folderFiles.delete(id);
        changed = true;
      }
    }

    const reads: Promise<ScribbleFile>[] = [];
    const seen = new Set<string>();
    const sections = new Map(manifest.sections.map((s) => [s.id, s]));
    walk(manifest.sections, ({ node, sectionId }) => {
      seen.add(node.id);
      const section = sections.get(sectionId) as Section;
      const uri = this.fileUri(section, node.file);
      const listing = this.folderFiles.get(sectionId) ?? [];
      // Case-insensitive: the read below decides on case-sensitive disks.
      const lower = node.file.toLowerCase();
      const exists = listing.some((name) => name.toLowerCase() === lower);
      const cached = this.scribbles.get(node.id);
      const fresh =
        cached !== undefined &&
        !options.all &&
        !options.changed?.has(uri.toString()) &&
        cached.fileName === node.file &&
        cached.sectionId === sectionId &&
        cached.exists === exists;
      if (!fresh) {
        reads.push(
          this.readScribble(
            manifest,
            node.id,
            sectionId,
            node.file,
            uri,
            exists,
          ),
        );
      }
    });
    for (const scribble of await Promise.all(reads)) {
      if (!deepEqual(this.scribbles.get(scribble.id), scribble)) {
        this.scribbles.set(scribble.id, scribble);
        changed = true;
      }
    }
    for (const id of [...this.scribbles.keys()]) {
      if (!seen.has(id)) {
        this.scribbles.delete(id);
        changed = true;
      }
    }
    return changed;
  }

  private async readScribble(
    manifest: Manifest,
    id: string,
    sectionId: string,
    fileName: string,
    uri: vscode.Uri,
    exists: boolean,
  ): Promise<ScribbleFile> {
    let text: string | undefined;
    if (exists) {
      try {
        text = await readText(uri);
      } catch {
        text = undefined;
      }
    }
    const { data, body, error } = splitFrontMatter(text ?? '');
    const scribble: ScribbleFile = {
      id,
      sectionId,
      fileName,
      uri,
      exists: text !== undefined,
      title: deriveTitle({
        titleMode: manifest.titleMode,
        body,
        data,
        fileName,
      }),
      explicitTitle: explicitTitle({
        titleMode: manifest.titleMode,
        body,
        data,
      }),
      meta: readScribbleMeta(data),
      words: text === undefined ? 0 : countWords(text),
    };
    if (error) {
      scribble.frontMatterError = error;
    }
    return scribble;
  }
}
