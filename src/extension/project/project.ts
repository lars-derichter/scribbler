import * as vscode from 'vscode';
import type { ResolvedMeta } from '../../core/cascade';
import {
  frontMatterKeyLines,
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
import { MetaResolver } from '../../core/metadata';
import { explicitTitle } from '../../core/naming';
import { unlistedFiles } from '../../core/outlineFiles';
import { type MarkSummary, markSummaries } from '../../core/critic';
import { type NodeLocation, nodeLocations, walk } from '../../core/tree';
import { deepEqual, mapLimited } from '../../core/util';
import { findWikilinks, linkTargets, TitleIndex } from '../../core/wikilinks';
import { countWords } from '../../core/wordcount';
import { projectWords, wordTotals } from '../../core/words';
import { fileKey, listFiles, readText } from '../fsUtil';
import { documentFor } from '../openDocuments';

export const MANIFEST_FILE = 'scribbler.yaml';

/** How many scribble files a refresh reads at once. */
const READ_LIMIT = 8;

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
  /**
   * Front matter metadata. Like `words`, `keyLines` and `frontMatterError`,
   * it comes from the editor's text while the file has unsaved changes;
   * the titles always come from the file on disk.
   */
  meta: ScribbleMeta;
  words: number;
  /**
   * The normalised targets of the scribble's wikilinks, each once, sorted.
   * Like `words`, they follow unsaved changes.
   */
  links: string[];
  /**
   * The scribble's CriticMarkup marks, for the Review view. Like `words`,
   * they follow unsaved changes.
   */
  marks: MarkSummary[];
  /** 0-based lines of the front matter keys, for diagnostics. */
  keyLines: Record<string, number>;
  frontMatterError?: string;
}

/** The text of an editor with unsaved changes to `uri`, if any. */
export function unsavedText(uri: vscode.Uri): string | undefined {
  const document = documentFor(uri);
  return document?.isDirty ? document.getText() : undefined;
}

export type ManifestState = 'unchanged' | 'loaded' | 'error';

/**
 * One Scribbler project: a workspace folder with a `scribbler.yaml`. Holds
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
  private resolver: MetaResolver | undefined;
  private totals: ReturnType<typeof wordTotals> | undefined;
  private titles: TitleIndex | undefined;
  /** Per scribble id: the scribbles whose links lead to it. */
  private linkedFrom: Map<string, string[]> | undefined;
  /** Node locations of one manifest version, looked up by `locate`. */
  private locations:
    { manifest: Manifest; byId: Map<string, NodeLocation> } | undefined;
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
   * The resolved cascading metadata of a node, with status and label ids
   * the manifest does not know ignored. Undefined for unknown nodes.
   */
  resolve(nodeId: string): ResolvedMeta | undefined {
    return this.metaResolver()?.resolve(nodeId);
  }

  /**
   * Where a node is in the outline. Computed once per manifest version:
   * the outline asks for every item it draws.
   */
  locate(nodeId: string): NodeLocation | undefined {
    const manifest = this.manifest;
    if (!manifest) {
      return undefined;
    }
    if (this.locations?.manifest !== manifest) {
      this.locations = { manifest, byId: nodeLocations(manifest.sections) };
    }
    return this.locations.byId.get(nodeId);
  }

  /** Words including descendants, per node and per section. */
  wordTotals(): ReturnType<typeof wordTotals> {
    this.totals ??= wordTotals(
      this.manifest?.sections ?? [],
      (id) => this.scribbles.get(id)?.words ?? 0,
    );
    return this.totals;
  }

  /** The project's word count: its counted sections (`countedSections`). */
  projectWords(): number {
    return projectWords(
      this.manifest ?? { sections: [] },
      this.wordTotals().sections,
    );
  }

  /**
   * The scribbles by title, to resolve wikilinks: every scribble of the
   * outline, those in the Trash marked as such. Titles are those on disk.
   */
  titleIndex(): TitleIndex {
    if (!this.titles) {
      const trash = new Set(
        (this.manifest?.sections ?? [])
          .filter((section) => section.kind === 'trash')
          .map((section) => section.id),
      );
      this.titles = new TitleIndex(
        [...this.scribbles.values()].map((scribble) => ({
          id: scribble.id,
          title: scribble.title,
          trash: trash.has(scribble.sectionId),
        })),
      );
    }
    return this.titles;
  }

  /**
   * The scribbles with a wikilink that leads to `nodeId` (in or out of the
   * Trash, not an ambiguous one), in outline order, itself included when
   * it links to itself.
   */
  backlinks(nodeId: string): string[] {
    if (!this.linkedFrom) {
      const index = this.titleIndex();
      const map = new Map<string, string[]>();
      walk(this.manifest?.sections ?? [], ({ node }) => {
        for (const target of this.scribbles.get(node.id)?.links ?? []) {
          const id = index.target(target);
          if (id !== undefined) {
            map.set(id, [...(map.get(id) ?? []), node.id]);
          }
        }
      });
      this.linkedFrom = map;
    }
    return this.linkedFrom.get(nodeId) ?? [];
  }

  /** Drops what is computed from the manifest and the files. */
  private forgetDerived(): void {
    this.resolver = undefined;
    this.totals = undefined;
    this.titles = undefined;
    this.linkedFrom = undefined;
  }

  /** Drops what words and links change, but not the cascade or titles. */
  private forgetCounts(): void {
    this.totals = undefined;
    this.linkedFrom = undefined;
  }

  /** The cascade over the current manifest and files; see `MetaResolver`. */
  metaResolver(): MetaResolver | undefined {
    if (!this.manifest) {
      return undefined;
    }
    if (!this.resolver) {
      const meta = new Map(
        [...this.scribbles.values()].map((scribble) => [
          scribble.id,
          scribble.meta,
        ]),
      );
      this.resolver = new MetaResolver(this.manifest, meta);
    }
    return this.resolver;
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

  /** Reads `scribbler.yaml`. A broken manifest keeps the last valid one. */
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
    this.forgetDerived();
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

  /** The scribble of `uri`, letter case aside where the disk ignores it. */
  findByUri(uri: vscode.Uri): ScribbleFile | undefined {
    const wanted = fileKey(uri);
    for (const scribble of this.scribbles.values()) {
      if (fileKey(scribble.uri) === wanted) {
        return scribble;
      }
    }
    return undefined;
  }

  /**
   * Takes an editor's unsaved text for the scribble at `uri`: its words,
   * links, marks and metadata (not its title, which stays as saved). Says
   * what changed: nothing, only the word count, links or marks, or more.
   */
  applyUnsavedText(
    uri: vscode.Uri,
    text: string,
  ): { changed: 'nothing' | 'words' | 'all'; nodeId?: string } {
    const scribble = this.findByUri(uri);
    if (!scribble?.exists) {
      return { changed: 'nothing' };
    }
    const { data, error } = splitFrontMatter(text);
    const next: ScribbleFile = {
      ...scribble,
      meta: readScribbleMeta(data),
      words: countWords(text),
      links: linkTargets(findWikilinks(text)),
      marks: markSummaries(text),
      keyLines: frontMatterKeyLines(text),
    };
    delete next.frontMatterError;
    if (error) {
      next.frontMatterError = error;
    }
    if (deepEqual(next, scribble)) {
      return { changed: 'nothing' };
    }
    this.scribbles.set(scribble.id, next);
    if (
      deepEqual(
        {
          ...next,
          words: scribble.words,
          links: scribble.links,
          marks: scribble.marks,
        },
        scribble,
      )
    ) {
      // The cascade and the titles depend on neither words, links nor marks.
      this.forgetCounts();
      return { changed: 'words', nodeId: scribble.id };
    }
    this.forgetDerived();
    return { changed: 'all', nodeId: scribble.id };
  }

  /**
   * Lists the section folders and reads the scribbles' files. Files are read
   * again when `all` is set, when their uri is in `changed`, or when their
   * place or existence changed. Says what changed: nothing, only the word
   * counts or links of some scribbles (by id), or more. A bounded number
   * of files is read at a time.
   */
  async refreshFiles(
    options: { all?: boolean; changed?: ReadonlySet<string> } = {},
  ): Promise<'none' | { words: string[] } | 'all'> {
    const manifest = this.manifest;
    if (!manifest) {
      return 'none';
    }
    // The uris as `fileKey` spells them: the watcher and the manifest may
    // differ in letter case.
    const changedKeys =
      options.changed &&
      new Set(
        [...options.changed].map((key) => fileKey(vscode.Uri.parse(key))),
      );
    let changed = false;
    const words: string[] = [];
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

    const reads: (() => Promise<ScribbleFile>)[] = [];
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
        !changedKeys?.has(fileKey(uri)) &&
        cached.fileName === node.file &&
        cached.sectionId === sectionId &&
        cached.exists === exists;
      if (!fresh) {
        reads.push(() =>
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
    const read = await mapLimited(reads, READ_LIMIT, (start) => start());
    for (const scribble of read) {
      const previous = this.scribbles.get(scribble.id);
      if (!sameFile(previous, scribble)) {
        this.scribbles.set(scribble.id, scribble);
        if (
          previous &&
          sameFile(
            {
              ...previous,
              words: scribble.words,
              links: scribble.links,
              marks: scribble.marks,
            },
            scribble,
          )
        ) {
          words.push(scribble.id);
        } else {
          changed = true;
        }
      }
    }
    for (const id of [...this.scribbles.keys()]) {
      if (!seen.has(id)) {
        this.scribbles.delete(id);
        changed = true;
      }
    }
    if (changed) {
      this.forgetDerived();
      return 'all';
    }
    if (words.length > 0) {
      // The cascade and the titles depend on neither words nor links.
      this.forgetCounts();
      return { words };
    }
    return 'none';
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
    // Metadata and words follow unsaved changes; titles stay as saved.
    const live = text === undefined ? undefined : unsavedText(uri);
    const current = live === undefined ? undefined : splitFrontMatter(live);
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
      meta: readScribbleMeta(current?.data ?? data),
      words: countWords(live ?? text ?? ''),
      links: linkTargets(findWikilinks(live ?? text ?? '')),
      marks: markSummaries(live ?? text ?? ''),
      keyLines: frontMatterKeyLines(live ?? text ?? ''),
    };
    const problem = current ? current.error : error;
    if (problem) {
      scribble.frontMatterError = problem;
    }
    return scribble;
  }
}

/**
 * Whether two reads of a scribble agree. Uris compare as strings: two Uri
 * objects for the same file can differ in their cached fields, which made
 * every re-read of an unchanged file look like a change.
 */
function sameFile(a: ScribbleFile | undefined, b: ScribbleFile): boolean {
  return (
    a !== undefined &&
    a.uri.toString() === b.uri.toString() &&
    deepEqual({ ...a, uri: undefined }, { ...b, uri: undefined })
  );
}
