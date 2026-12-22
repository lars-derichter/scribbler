/**
 * Comments resolved in Word. Pandoc's docx reader gives every comment, open
 * or resolved, the same way; Word keeps the resolved state in
 * `word/commentsExtended.xml` (`w15:done="1"`), keyed by the paraId of the
 * comment's last paragraph in `word/comments.xml`. Read from the .docx
 * itself, with node's zlib.
 */
import { inflateRawSync } from 'node:zlib';
import type { ReviewedDocument } from './docxReview';

const decoder = new TextDecoder('utf-8');

/**
 * The text of the entries `names` of a zip archive (a .docx) that are in
 * it: stored or deflated entries, found through the central directory.
 * Empty when the bytes are no zip archive it can read.
 */
export function zipTexts(
  bytes: Uint8Array,
  names: readonly string[],
): Map<string, string> {
  const found = new Map<string, string>();
  try {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    let end = -1;
    // The end of central directory record, after at most a 64 KiB comment.
    for (let at = bytes.length - 22; at >= 0; at--) {
      if (view.getUint32(at, true) === 0x06054b50) {
        end = at;
        break;
      }
      if (bytes.length - at > 22 + 0xffff) {
        break;
      }
    }
    if (end < 0) {
      return found;
    }
    const wanted = new Set(names);
    let at = view.getUint32(end + 16, true);
    for (let i = 0; i < view.getUint16(end + 10, true); i++) {
      if (view.getUint32(at, true) !== 0x02014b50) {
        break;
      }
      const nameLength = view.getUint16(at + 28, true);
      const name = decoder.decode(
        bytes.subarray(at + 46, at + 46 + nameLength),
      );
      if (wanted.has(name)) {
        const method = view.getUint16(at + 10, true);
        const size = view.getUint32(at + 20, true);
        const local = view.getUint32(at + 42, true);
        const start =
          local +
          30 +
          view.getUint16(local + 26, true) +
          view.getUint16(local + 28, true);
        const data = bytes.subarray(start, start + size);
        if (method === 0) {
          found.set(name, decoder.decode(data));
        } else if (method === 8) {
          found.set(name, decoder.decode(inflateRawSync(data)));
        }
      }
      at +=
        46 +
        nameLength +
        view.getUint16(at + 30, true) +
        view.getUint16(at + 32, true);
    }
  } catch {
    // A damaged archive: pandoc says so when it reads it.
  }
  return found;
}

/** An element's attributes by local name (`w15:done` → `done`). */
function attributes(tag: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const match of tag.matchAll(
    /([\w.-]+:)?([\w.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
  )) {
    result.set(match[2] ?? '', match[3] ?? match[4] ?? '');
  }
  return result;
}

/**
 * The ids (`w:id`, which pandoc calls `comment-id`) of the comments
 * resolved in Word: those marked done, and replies to them.
 */
export function resolvedCommentIds(
  comments: string,
  extended: string,
): Set<string> {
  const done = new Set<string>();
  const parent = new Map<string, string>();
  for (const match of extended.matchAll(/<(?:[\w.-]+:)?commentEx\b([^>]*)>/g)) {
    const attrs = attributes(match[1] ?? '');
    const paraId = attrs.get('paraId');
    if (paraId === undefined) {
      continue;
    }
    if (attrs.get('done') === '1') {
      done.add(paraId);
    }
    const up = attrs.get('paraIdParent');
    if (up !== undefined) {
      parent.set(paraId, up);
    }
  }
  const resolved = (paraId: string): boolean => {
    const seen = new Set<string>();
    for (let at: string | undefined = paraId; at !== undefined;) {
      if (done.has(at)) {
        return true;
      }
      if (seen.has(at)) {
        return false;
      }
      seen.add(at);
      at = parent.get(at);
    }
    return false;
  };
  const ids = new Set<string>();
  for (const match of comments.matchAll(
    /<(?:[\w.-]+:)?comment\b([^>]*)>([\s\S]*?)<\/(?:[\w.-]+:)?comment>/g,
  )) {
    const id = attributes(match[1] ?? '').get('id');
    const paragraphs = [
      ...(match[2] ?? '').matchAll(/<(?:[\w.-]+:)?p\b([^>]*)>/g),
    ];
    const last = paragraphs.at(-1);
    const paraId = last && attributes(last[1] ?? '').get('paraId');
    if (id !== undefined && paraId !== undefined && resolved(paraId)) {
      ids.add(id);
    }
  }
  return ids;
}

/** The ids of the comments resolved in a .docx, from its bytes. */
export function resolvedComments(docx: Uint8Array): Set<string> {
  const COMMENTS = 'word/comments.xml';
  const EXTENDED = 'word/commentsExtended.xml';
  const texts = zipTexts(docx, [COMMENTS, EXTENDED]);
  const comments = texts.get(COMMENTS);
  const extended = texts.get(EXTENDED);
  return comments === undefined || extended === undefined
    ? new Set()
    : resolvedCommentIds(comments, extended);
}

/** `document` without the comments in `resolved`, and how many went. */
export function withoutResolved(
  document: ReviewedDocument,
  resolved: ReadonlySet<string>,
): { document: ReviewedDocument; resolved: number } {
  const comments = document.comments.filter(
    (comment) => !resolved.has(comment.id),
  );
  return {
    document: { ...document, comments },
    resolved: document.comments.length - comments.length,
  };
}
