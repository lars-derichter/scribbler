/**
 * Tracked changes and comments inside the code blocks of a .docx. Pandoc
 * leaves them out when it reads the document: of a tracked change in a
 * code block it keeps neither the deleted nor the inserted text, and a
 * comment there is gone. So Scribbler counts them from the document's own
 * XML, to say what it could not read.
 *
 * A code block is a run of paragraphs whose style is pandoc's code style:
 * named `Source Code` (or `SourceCode`, `source_code`, any case), or based
 * on one that is, as pandoc's docx reader finds it.
 */
import { zipTexts } from './docxResolved';

/** The parts of a .docx that hold text with tracked changes. */
const PARTS = ['word/document.xml', 'word/footnotes.xml', 'word/endnotes.xml'];
const STYLES = 'word/styles.xml';

/** The names pandoc reads as a code block's style, in lower case. */
const CODE_NAMES = new Set(['source code', 'sourcecode', 'source_code']);

/** A paragraph: self-closing (no text), or with its content. */
const PARAGRAPH = /<w:p\b[^>]*\/>|<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
/** A tracked insertion, deletion or move. */
const REVISION = /<w:(?:ins|del|moveFrom|moveTo)\b/g;

function value(xml: string, element: string): string | undefined {
  return new RegExp(`<w:${element}\\b[^>]*\\bw:val="([^"]*)"`).exec(xml)?.[1];
}

/**
 * Whether a paragraph style is a code style, from `word/styles.xml`: its
 * name, or that of a style it is based on.
 */
export function codeStyles(styles: string): (id: string) => boolean {
  const byId = new Map<string, { name?: string; basedOn?: string }>();
  for (const match of styles.matchAll(
    /<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g,
  )) {
    const id = /\bw:styleId="([^"]*)"/.exec(match[1] ?? '')?.[1];
    if (id !== undefined) {
      const content = match[2] ?? '';
      byId.set(id, {
        name: value(content, 'name'),
        basedOn: value(content, 'basedOn'),
      });
    }
  }
  return (id) => {
    const seen = new Set<string>();
    for (let at: string | undefined = id; at !== undefined;) {
      if (seen.has(at)) {
        return false;
      }
      seen.add(at);
      const style = byId.get(at);
      if (CODE_NAMES.has((style?.name ?? at).toLowerCase())) {
        return true;
      }
      at = style?.basedOn;
    }
    return false;
  };
}

/**
 * The tracked changes in the code paragraphs of one part of a .docx, and
 * the ids of the comments that start there (or, at a point, are there).
 */
export function codeMarksIn(
  xml: string,
  isCode: (id: string) => boolean,
): { revisions: number; comments: Set<string> } {
  let revisions = 0;
  const comments = new Set<string>();
  const ids = (text: string, element: string): string[] =>
    [
      ...text.matchAll(
        new RegExp(`<w:${element}\\b[^>]*\\bw:id="([^"]*)"`, 'g'),
      ),
    ].map((match) => match[1] ?? '');
  const started = new Set(ids(xml, 'commentRangeStart'));
  for (const match of xml.matchAll(PARAGRAPH)) {
    const content = match[1];
    const style = content === undefined ? undefined : value(content, 'pStyle');
    if (content === undefined || style === undefined || !isCode(style)) {
      continue;
    }
    revisions += [...content.matchAll(REVISION)].length;
    for (const id of ids(content, 'commentRangeStart')) {
      comments.add(id);
    }
    for (const id of ids(content, 'commentReference')) {
      if (!started.has(id)) {
        comments.add(id);
      }
    }
  }
  return { revisions, comments };
}

/**
 * How many tracked changes and comments the code blocks of a .docx hold,
 * the comments in `resolved` left out (they are left out anyway). 0 when
 * the bytes are no .docx it can read.
 */
export function codeMarks(
  docx: Uint8Array,
  resolved: ReadonlySet<string> = new Set(),
): number {
  const texts = zipTexts(docx, [...PARTS, STYLES]);
  const isCode = codeStyles(texts.get(STYLES) ?? '');
  let count = 0;
  for (const part of PARTS) {
    const xml = texts.get(part);
    if (xml === undefined) {
      continue;
    }
    const found = codeMarksIn(xml, isCode);
    count += found.revisions;
    for (const id of found.comments) {
      if (!resolved.has(id)) {
        count++;
      }
    }
  }
  return count;
}
