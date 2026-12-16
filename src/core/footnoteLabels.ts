/**
 * The names of footnotes (`[^1]`) over several scribbles. Pandoc knows one
 * list of notes per document, and of two notes with one name it keeps the
 * last, in both places. A scribble numbers its notes on its own, so an
 * export gives a name that is taken a suffix: `[^1]` becomes `[^1-2]`, in
 * the note and in every reference to it in that scribble.
 *
 * References and notes are found as pandoc reads them: not in code, not
 * behind a backslash, but in link texts and image captions as well.
 */
import MarkdownIt from 'markdown-it';
import { footnotePlugin } from './footnotes';
import { codeSpanEnd, inlineBlocks } from './inlineSource';

/** A scribble's text, by id. */
export interface FootnoteText {
  id: string;
  body: string;
}

export interface UniqueFootnotes {
  /** The new text of the scribbles whose notes got another name. */
  bodies: Map<string, string>;
  /** Names that were taken but could not be changed safely, by scribble. */
  kept: Map<string, string[]>;
}

/** One `[^label]`, in a reference or at the start of a note. */
interface Occurrence {
  label: string;
  line: number;
  /** The column of the label, after `[^`. */
  start: number;
}

interface Scan {
  /** The labels the text has a note for. */
  defined: Set<string>;
  occurrences: Occurrence[];
  /** Labels with a place that could not be told apart in the source. */
  unlocated: Set<string>;
}

const md = new MarkdownIt({ html: true });
footnotePlugin(md, { wrap: true });

/** `[^label]`; pandoc takes no spaces in a label. */
const LABEL = /\[\^([^\]\s]+)\]/y;

/**
 * Gives every note in `texts` a name of its own, in the order given: the
 * first scribble with a name keeps it. A reference without a note in its
 * own scribble leads to the note with that name in the nearest scribble
 * after it, else before it: a split leaves the notes at the end of a file
 * in the next scribble.
 */
export function uniqueFootnotes(
  texts: readonly FootnoteText[],
): UniqueFootnotes {
  const result: UniqueFootnotes = { bodies: new Map(), kept: new Map() };
  const scans = texts
    .filter(({ body }) => body.includes('[^'))
    .map((text) => ({
      ...text,
      scan: scan(text.body),
      /** The name each of its notes has in the end. */
      names: new Map<string, string>(),
    }));
  // New names avoid every name in the export, also that of a reference to
  // a note that does not exist: it must not find one now.
  const reserved = new Set(
    scans.flatMap(({ scan: { defined, occurrences } }) => [
      ...defined,
      ...occurrences.map(({ label }) => label),
    ]),
  );
  const taken = new Set<string>();
  for (const { id, scan: found, names } of scans) {
    for (const label of found.defined) {
      let name = label;
      if (taken.has(label)) {
        if (found.unlocated.has(label)) {
          result.kept.set(id, [...(result.kept.get(id) ?? []), label]);
        } else {
          for (let n = 2; reserved.has(name); n++) {
            name = `${label}-${n}`;
          }
          reserved.add(name);
        }
      }
      taken.add(name);
      names.set(label, name);
    }
  }
  scans.forEach(({ id, body, scan: found, names }, index) => {
    const changed = new Map<string, string>();
    for (const { label } of found.occurrences) {
      const has = (other: { names: Map<string, string> }): boolean =>
        other.names.has(label);
      const name =
        names.get(label) ??
        (
          scans.slice(index + 1).find(has) ??
          scans.slice(0, index).reverse().find(has)
        )?.names.get(label);
      if (name !== undefined && name !== label) {
        changed.set(label, name);
      }
    }
    if (changed.size > 0) {
      result.bodies.set(id, rename(body, found.occurrences, changed));
    }
  });
  return result;
}

function rename(
  body: string,
  occurrences: readonly Occurrence[],
  names: ReadonlyMap<string, string>,
): string {
  const lines = body.split('\n');
  const edits = occurrences
    .filter(({ label }) => names.has(label))
    .sort((a, b) => b.line - a.line || b.start - a.start);
  for (const { label, line, start } of edits) {
    const text = lines[line] ?? '';
    lines[line] =
      text.slice(0, start) +
      (names.get(label) ?? label) +
      text.slice(start + label.length);
  }
  return lines.join('\n');
}

function scan(body: string): Scan {
  const lines = body.split('\n');
  const found: Scan = {
    defined: new Set(),
    occurrences: [],
    unlocated: new Set(),
  };
  /** Adds a place, unless the source does not say the label there. */
  const add = (label: string, line?: number, start?: number): void => {
    if (
      line === undefined ||
      start === undefined ||
      !lines[line]?.startsWith(`[^${label}]`, start - 2)
    ) {
      found.unlocated.add(label);
    } else {
      found.occurrences.push({ label, line, start });
    }
  };
  // The notes: their name is not in the text of any block.
  for (const token of md.parse(body, {})) {
    if (token.type === 'footnote_open') {
      const { label } = token.meta as { label: string };
      if (/\s/.test(label)) {
        continue;
      }
      found.defined.add(label);
      const line = token.map?.[0];
      const at =
        line === undefined ? -1 : (lines[line] ?? '').indexOf(`[^${label}]:`);
      add(label, line, at < 0 ? undefined : at + 2);
    }
  }
  for (const { token, point, parents } of inlineBlocks(md, lines)) {
    const inNote = parents.some(({ type }) => type === 'footnote_open');
    for (const { label, offset, note } of labelsIn(token.content)) {
      // Right under another note, without a blank line between them, a
      // note is one to pandoc, but text of the first to markdown-it.
      if (inNote && note) {
        found.defined.add(label);
      }
      const at = point(offset);
      add(label, at?.line, at && at.column + 2);
    }
  }
  return found;
}

/**
 * The `[^label]`s in a block's text, with their offsets: code spans and
 * escaped brackets hold none. `note` says it opens a line and has a colon.
 */
function labelsIn(
  text: string,
): { label: string; offset: number; note: boolean }[] {
  const found: { label: string; offset: number; note: boolean }[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '`') {
      const run = /^`+/.exec(text.slice(i))?.[0].length ?? 1;
      i = codeSpanEnd(text, i + run, text.length, run) ?? i + run;
      continue;
    }
    if (ch === '[') {
      LABEL.lastIndex = i;
      const match = LABEL.exec(text);
      if (match) {
        const end = i + match[0].length;
        found.push({
          label: match[1] ?? '',
          offset: i,
          note: text[end] === ':' && (i === 0 || text[i - 1] === '\n'),
        });
        i = end;
        continue;
      }
    }
    i++;
  }
  return found;
}
