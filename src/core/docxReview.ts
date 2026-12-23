/**
 * A reviewed Word document, as pandoc reads it
 * (`pandoc -f docx --track-changes=all -t json`), turned into a stream of
 * words with what the reviewer did to them: tracked insertions and
 * deletions, and comments. See docs/review.md.
 *
 * Formatting (emphasis, links, styles) is read as plain text. Footnotes,
 * tables, lists and block quotes are walked in document order; a note's
 * paragraphs come where its reference is, as blocks of their own. The
 * pandoc AST differs between versions (pandoc 3.7 calls a comment's id
 * `id`, 3.14 `comment-id`; tables changed shape in 2.10), so it is read
 * defensively: unknown nodes are searched for text, and no field is
 * required that a version may lack.
 */
import { UNKNOWN_AUTHOR } from './critic';
import { isPlainObject } from './util';

/** Who made a tracked change or comment, and when. */
export interface Revision {
  author?: string;
  date?: string;
}

/** One word of the document. */
export interface DocWord {
  /** As in the document. */
  text: string;
  /** The paragraph, heading, cell or note paragraph it is in. */
  block: number;
  /** Set when the reviewer inserted it, tracked. */
  inserted?: Revision;
  /** Set when the reviewer deleted it, tracked. */
  deleted?: Revision;
  /** In code (a code span), where nothing can be marked. */
  code?: boolean;
}

/** A comment of the document. */
export interface DocComment {
  /** Its id in the document. */
  id: string;
  author?: string;
  date?: string;
  /** Its text, formatting read as plain text, whitespace collapsed. */
  note: string;
  /**
   * The words it covers, `[start, end)` in `words`. Equal for a comment at
   * a point: before word `start`.
   */
  start: number;
  end: number;
}

/** A paragraph-like block of the document. */
export interface DocBlock {
  /** A footnote's paragraph. */
  note?: boolean;
  /**
   * The reviewer added the paragraph break at its end (tracked): a split,
   * or the start of a new paragraph.
   */
  breakInserted?: Revision;
  /** The reviewer removed the paragraph break at its end (tracked). */
  breakDeleted?: Revision;
}

/**
 * A code block of the document. Its words are not among the document's:
 * nothing in code can be marked, and pandoc reads no tracked change or
 * comment there.
 */
export interface DocCode {
  /** Its text, as `codeText` gives it. */
  text: string;
  /** Where it is: the index of the first word after it. */
  at: number;
}

export interface ReviewedDocument {
  words: DocWord[];
  comments: DocComment[];
  blocks: DocBlock[];
  /** Its code blocks, in order; unset in a document read without them. */
  code?: DocCode[];
}

/**
 * A code block's text as it is compared: line endings as `\n`, without
 * the spaces at the end of a line or the empty lines at the end, which
 * Word may add or drop.
 */
export function codeText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\u00a0]+$/gm, '')
    .replace(/\n+$/, '');
}

/** Thrown for JSON that is not a pandoc document. */
export class NotADocument extends Error {}

type Node = { t: string; c?: unknown };

function isNode(value: unknown): value is Node {
  return isPlainObject(value) && typeof value.t === 'string';
}

const BLOCK_TYPES = new Set([
  'Plain',
  'Para',
  'LineBlock',
  'CodeBlock',
  'RawBlock',
  'BlockQuote',
  'OrderedList',
  'BulletList',
  'DefinitionList',
  'Header',
  'HorizontalRule',
  'Table',
  'Figure',
  'Div',
  'Null',
]);

const INLINE_TYPES = new Set([
  'Str',
  'Space',
  'SoftBreak',
  'LineBreak',
  'Emph',
  'Underline',
  'Strong',
  'Strikeout',
  'Superscript',
  'Subscript',
  'SmallCaps',
  'Quoted',
  'Cite',
  'Code',
  'Math',
  'RawInline',
  'Link',
  'Image',
  'Note',
  'Span',
]);

/** The state of the text being read: what applies to it. */
interface Context {
  inserted?: Revision;
  deleted?: Revision;
  code?: boolean;
}

/** A run of text in a block, with what applies to it. */
interface Run {
  text: string;
  context: Context;
}

/** A comment's start or end, at an offset of its block's text. */
interface Anchor {
  id: string;
  offset: number;
  kind: 'start' | 'end';
}

/** A block being read: its runs, and the comment anchors in it. */
interface Pending {
  index: number;
  runs: Run[];
  length: number;
  anchors: Anchor[];
}

/**
 * Reads pandoc's JSON of a reviewed document. Throws `NotADocument` when
 * the value is not one.
 */
export function readReviewedDocument(json: unknown): ReviewedDocument {
  if (!isPlainObject(json) || !Array.isArray(json.blocks)) {
    throw new NotADocument('This is not a document pandoc read.');
  }
  return new Reader().read(json.blocks);
}

/** Pandoc's JSON as text, read; throws `NotADocument` for bad JSON. */
export function parseReviewedDocument(text: string): ReviewedDocument {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new NotADocument(
      'Pandoc did not give a document Scribbler can read.',
    );
  }
  return readReviewedDocument(json);
}

class Reader {
  private readonly words: DocWord[] = [];
  private readonly blocks: DocBlock[] = [];
  private readonly comments = new Map<string, DocComment>();
  private readonly code: DocCode[] = [];
  /** Where each comment starts and ends, as word indices. */
  private readonly bounds = new Map<string, { start?: number; end?: number }>();
  private pending: Pending | undefined;

  read(blocks: unknown[]): ReviewedDocument {
    this.walkBlocks(blocks, {}, false);
    const comments: DocComment[] = [];
    for (const [id, comment] of this.comments) {
      const found = this.bounds.get(id);
      const start = found?.start ?? this.words.length;
      // A comment that never ends is one at its start.
      const end =
        found?.end !== undefined && found.end >= start ? found.end : start;
      comments.push({ ...comment, start, end });
    }
    return {
      words: this.words,
      comments,
      blocks: this.blocks,
      code: this.code,
    };
  }

  // -------------------------------------------------------------------------
  // Blocks

  private walkBlocks(nodes: unknown, context: Context, note: boolean): void {
    if (!Array.isArray(nodes)) {
      return;
    }
    for (const node of nodes) {
      this.walkBlock(node, context, note);
    }
  }

  private walkBlock(node: unknown, context: Context, note: boolean): void {
    if (Array.isArray(node)) {
      // A list item, a table row: a list of blocks.
      this.walkBlocks(node, context, note);
      return;
    }
    if (!isNode(node)) {
      return;
    }
    const c = node.c;
    switch (node.t) {
      case 'Para':
      case 'Plain':
        this.inlineBlock(c, context, note);
        return;
      case 'Header':
        this.inlineBlock(
          Array.isArray(c) ? c.at(-1) : undefined,
          context,
          note,
        );
        return;
      case 'LineBlock':
        if (Array.isArray(c)) {
          this.inlineBlock(
            c.flatMap((line, i) =>
              Array.isArray(line)
                ? i === 0
                  ? (line as unknown[])
                  : [{ t: 'LineBreak' }, ...(line as unknown[])]
                : [],
            ),
            context,
            note,
          );
        }
        return;
      case 'CodeBlock':
        if (Array.isArray(c) && typeof c[1] === 'string') {
          this.code.push({ text: codeText(c[1]), at: this.words.length });
        }
        return;
      case 'RawBlock':
      case 'HorizontalRule':
      case 'Null':
        return;
      case 'BlockQuote':
        this.walkBlocks(c, context, note);
        return;
      case 'BulletList':
        this.walkBlocks(c, context, note);
        return;
      case 'OrderedList':
        this.walkBlocks(Array.isArray(c) ? c[1] : undefined, context, note);
        return;
      case 'DefinitionList':
        if (Array.isArray(c)) {
          for (const item of c) {
            if (Array.isArray(item)) {
              this.inlineBlock(item[0], context, note);
              this.walkBlocks(item[1], context, note);
            }
          }
        }
        return;
      case 'Div':
        this.walkBlocks(Array.isArray(c) ? c[1] : undefined, context, note);
        return;
      default:
        // A table, a figure, or a block of a newer pandoc: its blocks,
        // wherever they are in it.
        this.searchBlocks(c, context, note);
    }
  }

  /** Walks every block found anywhere in `value`. */
  private searchBlocks(value: unknown, context: Context, note: boolean): void {
    if (Array.isArray(value)) {
      if (
        value.length > 0 &&
        value.every((item) => isNode(item) && INLINE_TYPES.has(item.t))
      ) {
        // A list of inlines (a short caption): a block of its own.
        this.inlineBlock(value, context, note);
        return;
      }
      for (const item of value) {
        this.searchBlocks(item, context, note);
      }
      return;
    }
    if (isNode(value)) {
      if (BLOCK_TYPES.has(value.t)) {
        this.walkBlock(value, context, note);
      } else {
        this.searchBlocks(value.c, context, note);
      }
    } else if (isPlainObject(value)) {
      for (const item of Object.values(value)) {
        this.searchBlocks(item, context, note);
      }
    }
  }

  /** A block of inlines: a paragraph, a heading, a cell's text. */
  private inlineBlock(inlines: unknown, context: Context, note: boolean): void {
    const outer = this.pending;
    const index = this.blocks.length;
    this.blocks.push(note ? { note: true } : {});
    this.pending = { index, runs: [], length: 0, anchors: [] };
    this.walkInlines(inlines, context);
    this.flush();
    this.pending = outer;
  }

  // -------------------------------------------------------------------------
  // Inlines

  private walkInlines(nodes: unknown, context: Context): void {
    if (!Array.isArray(nodes)) {
      return;
    }
    for (const node of nodes) {
      this.walkInline(node, context);
    }
  }

  private walkInline(node: unknown, context: Context): void {
    if (!isNode(node)) {
      return;
    }
    const c = node.c;
    switch (node.t) {
      case 'Str':
        this.text(typeof c === 'string' ? c : '', context);
        return;
      case 'Space':
      case 'SoftBreak':
      case 'LineBreak':
        this.text(' ', context);
        return;
      case 'Emph':
      case 'Underline':
      case 'Strong':
      case 'Strikeout':
      case 'Superscript':
      case 'Subscript':
      case 'SmallCaps':
        this.walkInlines(c, context);
        return;
      case 'Quoted': {
        const single =
          Array.isArray(c) && isNode(c[0]) && c[0].t === 'SingleQuote';
        this.text(single ? '‘' : '“', context);
        this.walkInlines(Array.isArray(c) ? c[1] : undefined, context);
        this.text(single ? '’' : '”', context);
        return;
      }
      case 'Cite':
        this.walkInlines(Array.isArray(c) ? c[1] : undefined, context);
        return;
      case 'Code':
        this.text(Array.isArray(c) && typeof c[1] === 'string' ? c[1] : '', {
          ...context,
          code: true,
        });
        return;
      case 'Math':
        this.text(
          Array.isArray(c) && typeof c[1] === 'string' ? c[1] : '',
          context,
        );
        return;
      case 'RawInline':
      case 'Image':
        return;
      case 'Link':
        this.walkInlines(Array.isArray(c) ? c[1] : undefined, context);
        return;
      case 'Note':
        this.note(c, context);
        return;
      case 'Span':
        this.span(c, context);
        return;
      default:
        // An inline of a newer pandoc: the inlines in it.
        this.searchInlines(c, context);
    }
  }

  private searchInlines(value: unknown, context: Context): void {
    if (Array.isArray(value)) {
      for (const item of value) {
        this.searchInlines(item, context);
      }
    } else if (isNode(value)) {
      this.walkInline(value, context);
    }
  }

  /**
   * A footnote: its paragraphs as blocks of their own, where its
   * reference is. The words around the reference end there.
   */
  private note(blocks: unknown, context: Context): void {
    const outer = this.pending;
    if (outer) {
      this.flush();
    }
    this.pending = undefined;
    this.walkBlocks(blocks, context, true);
    if (outer) {
      outer.runs = [];
      outer.length = 0;
      outer.anchors = [];
    }
    this.pending = outer;
  }

  private span(c: unknown, context: Context): void {
    const [attr, inlines] = Array.isArray(c) ? (c as unknown[]) : [];
    const { id, classes, values } = readAttr(attr);
    const revision = (): Revision =>
      authored(values.get('author'), values.get('date'));
    if (classes.includes('insertion')) {
      this.walkInlines(inlines, { ...context, inserted: revision() });
      return;
    }
    if (classes.includes('deletion')) {
      this.walkInlines(inlines, { ...context, deleted: revision() });
      return;
    }
    const commentId = values.get('comment-id') ?? values.get('id') ?? id;
    if (classes.includes('comment-start')) {
      if (commentId !== undefined && !this.comments.has(commentId)) {
        this.comments.set(commentId, {
          id: commentId,
          ...revision(),
          note: plainText(inlines),
          start: 0,
          end: 0,
        });
        this.anchor(commentId, 'start');
      }
      return;
    }
    if (classes.includes('comment-end')) {
      if (commentId !== undefined) {
        this.anchor(commentId, 'end');
      }
      // Pandoc nests the end of a comment that ends at the same place.
      this.walkInlines(inlines, context);
      return;
    }
    if (classes.includes('paragraph-insertion')) {
      const block = this.pending && this.blocks[this.pending.index];
      if (block) {
        block.breakInserted = revision();
      }
      return;
    }
    if (classes.includes('paragraph-deletion')) {
      const block = this.pending && this.blocks[this.pending.index];
      if (block) {
        block.breakDeleted = revision();
      }
      return;
    }
    this.walkInlines(inlines, context);
  }

  private anchor(id: string, kind: 'start' | 'end'): void {
    if (this.pending) {
      this.pending.anchors.push({ id, offset: this.pending.length, kind });
    } else {
      this.place(id, kind, this.words.length);
    }
  }

  private place(id: string, kind: 'start' | 'end', at: number): void {
    const bounds = this.bounds.get(id) ?? {};
    if (kind === 'start') {
      bounds.start ??= at;
    } else if (bounds.start !== undefined && bounds.end === undefined) {
      bounds.end = at;
    }
    this.bounds.set(id, bounds);
  }

  private text(text: string, context: Context): void {
    const pending = this.pending;
    if (!pending || text === '') {
      return;
    }
    pending.runs.push({ text, context });
    pending.length += text.length;
  }

  /**
   * The words of the pending block so far: split at whitespace (a
   * non-breaking space too). A word partly inserted or deleted becomes
   * two: the word as it was, deleted, and as it is, inserted.
   */
  private flush(): void {
    const pending = this.pending;
    if (!pending) {
      return;
    }
    const chars: { char: string; context: Context }[] = [];
    for (const run of pending.runs) {
      for (const char of run.text) {
        for (const unit of char) {
          chars.push({ char: unit, context: run.context });
        }
      }
    }
    const anchors = [...pending.anchors];
    /** Word index of each char offset's word, filled as words come. */
    const ranges: { from: number; to: number; first: number; count: number }[] =
      [];
    let i = 0;
    while (i < chars.length) {
      if (/\s/.test(chars[i]?.char ?? '')) {
        i++;
        continue;
      }
      let j = i;
      while (j < chars.length && !/\s/.test(chars[j]?.char ?? '')) {
        j++;
      }
      const first = this.words.length;
      this.pushWord(chars.slice(i, j), pending.index);
      ranges.push({ from: i, to: j, first, count: this.words.length - first });
      i = j;
    }
    /** A comment that starts and ends at one offset is at a point. */
    const points = new Set(
      anchors
        .filter(
          (anchor) =>
            anchor.kind === 'start' &&
            anchors.some(
              (other) =>
                other.kind === 'end' &&
                other.id === anchor.id &&
                other.offset === anchor.offset,
            ),
        )
        .map((anchor) => anchor.id),
    );
    for (const anchor of anchors) {
      let at: number;
      if (points.has(anchor.id)) {
        // After the word it is in, or before the next one.
        const range = ranges.find((r) => r.to > anchor.offset);
        at = !range
          ? this.words.length
          : range.from < anchor.offset
            ? range.first + range.count
            : range.first;
      } else if (anchor.kind === 'start') {
        // The first word that ends after the start.
        const range = ranges.find((r) => r.to > anchor.offset);
        at = range ? range.first : this.words.length;
      } else {
        // After the last word that starts before the end.
        const before = ranges.filter((r) => r.from < anchor.offset).at(-1);
        const firstAfter = ranges.find((r) => r.to > anchor.offset);
        at = before
          ? before.first + before.count
          : firstAfter
            ? firstAfter.first
            : this.words.length;
      }
      this.place(anchor.id, anchor.kind, at);
    }
    pending.runs = [];
    pending.length = 0;
    pending.anchors = [];
  }

  private pushWord(
    chars: { char: string; context: Context }[],
    block: number,
  ): void {
    const text = chars.map((c) => c.char).join('');
    const code = chars.every((c) => c.context.code) ? true : undefined;
    const inserted = chars.find((c) => c.context.inserted)?.context.inserted;
    const deleted = chars.find((c) => c.context.deleted)?.context.deleted;
    const word = (value: string, extra: Partial<DocWord>): void => {
      if (value === '') {
        return;
      }
      this.words.push({
        text: value,
        block,
        ...(code ? { code } : {}),
        ...extra,
      });
    };
    if (!inserted && !deleted) {
      word(text, {});
      return;
    }
    const allInserted = chars.every(
      (c) => c.context.inserted && !c.context.deleted,
    );
    const allDeleted = chars.every((c) => c.context.deleted);
    if (allInserted && inserted) {
      word(text, { inserted });
      return;
    }
    if (allDeleted && deleted) {
      word(text, { deleted });
      return;
    }
    // Partly changed: the word as it was, then as it is.
    const before = chars
      .filter((c) => !c.context.inserted || c.context.deleted)
      .map((c) => c.char)
      .join('');
    const after = chars
      .filter((c) => !c.context.deleted)
      .map((c) => c.char)
      .join('');
    const revision = deleted ?? inserted ?? {};
    word(before, { deleted: deleted ?? revision });
    word(after, { inserted: inserted ?? revision });
  }
}

/** The id, classes and key-value pairs of a pandoc attribute. */
function readAttr(attr: unknown): {
  id: string | undefined;
  classes: string[];
  values: Map<string, string>;
} {
  const [id, classes, pairs] = Array.isArray(attr) ? (attr as unknown[]) : [];
  const values = new Map<string, string>();
  if (Array.isArray(pairs)) {
    for (const pair of pairs) {
      if (
        Array.isArray(pair) &&
        typeof pair[0] === 'string' &&
        typeof pair[1] === 'string'
      ) {
        values.set(pair[0], pair[1]);
      }
    }
  }
  return {
    id: typeof id === 'string' && id !== '' ? id : undefined,
    classes: Array.isArray(classes)
      ? classes.filter((name): name is string => typeof name === 'string')
      : [],
    values,
  };
}

/**
 * A revision with an author and date; the author a Word export writes
 * when it has none (`Unknown`) is no author.
 */
function authored(
  author: string | undefined,
  date: string | undefined,
): Revision {
  const revision: Revision = {};
  const name = author?.trim();
  if (name && name !== UNKNOWN_AUTHOR) {
    revision.author = name;
  }
  if (date) {
    revision.date = date;
  }
  return revision;
}

/** The text of inlines (a comment's), whitespace collapsed. */
function plainText(inlines: unknown): string {
  const parts: string[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!isNode(value)) {
      return;
    }
    switch (value.t) {
      case 'Str':
        parts.push(typeof value.c === 'string' ? value.c : '');
        return;
      case 'Space':
      case 'SoftBreak':
      case 'LineBreak':
        parts.push(' ');
        return;
      case 'Code':
      case 'Math':
        if (Array.isArray(value.c) && typeof value.c[1] === 'string') {
          parts.push(value.c[1]);
        }
        return;
      case 'Para':
      case 'Plain':
        visit(value.c);
        parts.push(' ');
        return;
      case 'RawInline':
      case 'Image':
      case 'Note':
        return;
      default:
        visit(value.c);
    }
  };
  visit(inlines);
  return parts.join('').replace(/\s+/g, ' ').trim();
}
