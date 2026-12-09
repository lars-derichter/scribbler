/**
 * `findMarks` once per version of a document: the decorations, the
 * warnings and the light bulb (asked on every cursor move) all read the
 * marks of the same text, and share one scan of it.
 */
import { type CriticScan, findMarks } from './critic';

/** What the cache needs of a document; an editor's document has both. */
export interface VersionedText {
  readonly version: number;
  getText(): string;
}

interface Entry {
  version: number;
  scan: CriticScan;
}

interface Readings {
  /** Per reading: front matter skipped or not. */
  entries: Map<boolean, Entry>;
  /** How many scans of the document it made, for tests. */
  scans: number;
}

export class MarkCache {
  private readonly documents = new WeakMap<VersionedText, Readings>();

  /**
   * The marks of `document` as `findMarks` reads them. The scan is shared:
   * callers must not change it.
   */
  marks(document: VersionedText, frontMatter: boolean): CriticScan {
    let readings = this.documents.get(document);
    if (!readings) {
      readings = { entries: new Map(), scans: 0 };
      this.documents.set(document, readings);
    }
    const known = readings.entries.get(frontMatter);
    if (known?.version === document.version) {
      return known.scan;
    }
    const scan = findMarks(document.getText(), { frontMatter });
    readings.scans++;
    readings.entries.set(frontMatter, { version: document.version, scan });
    return scan;
  }

  /** How many times it scanned `document`, for tests. */
  scansOf(document: VersionedText): number {
    return this.documents.get(document)?.scans ?? 0;
  }
}
