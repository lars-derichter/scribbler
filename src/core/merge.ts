/**
 * Merging scribbles: their texts into the first one's, and their places in
 * the outline. Pure: the extension reads and writes the files.
 */
import { uniqueFootnotes } from './footnoteLabels';
import { splitFrontMatter, withoutFrontMatterFence } from './frontmatter';
import type { Section, TitleMode } from './manifest/types';
import {
  escapeHeadingText,
  getTitleHeading,
  removeTitleHeading,
  shiftHeadings,
} from './markdown';
import { closeText, openText } from './split';
import {
  findNode,
  findSection,
  moveNodes,
  type MoveOptions,
  sectionChanges,
  trashNodes,
  type TreeResult,
  walk,
} from './tree';
import { detectEol, type Eol } from './util';

/** A scribble merged into the target. */
export interface MergeSource {
  /** Its body (front matter already split off). */
  body: string;
  /** Its title, used when the body has no title heading of its own. */
  title: string;
}

export interface MergeOptions {
  /** Keep each merged scribble's title as a heading. */
  keepTitles: boolean;
  titleMode: TitleMode;
  /** The whole file's line ending; detected on the target when not given. */
  eol?: Eol;
}

/**
 * The target body followed by each other body, separated by one blank line,
 * in the target's line endings. With `keepTitles`, each other scribble's
 * title becomes a heading one level below the target's title (level 1 in
 * frontmatter mode or without a title heading) and its own headings shift
 * by the same amount, at most to level 6. Without, title headings are
 * dropped and the other headings stay as they are. A footnote name that is
 * taken gets a suffix (`uniqueFootnotes`). Empty bodies add nothing.
 */
export function mergeBodies(
  target: string,
  others: readonly MergeSource[],
  options: MergeOptions,
): string {
  const eol = options.eol ?? detectEol(target);
  const targetLevel =
    options.titleMode === 'heading' ? (getTitleHeading(target)?.level ?? 1) : 1;
  const level = Math.min(targetLevel + 1, 6);
  const pieces = [closeText(target, eol)];
  // Two notes `[^1]` in one file would be one note to pandoc.
  const footnotes = uniqueFootnotes(
    [target, ...others.map(({ body }) => body)].map((body, index) => ({
      id: `${index}`,
      body: body.replace(/\r\n?/g, '\n'),
    })),
  );
  for (const [index, other] of others.entries()) {
    const body = (footnotes.bodies.get(`${index + 1}`) ?? other.body).replace(
      /\r\n|\r|\n/g,
      eol,
    );
    const heading =
      options.titleMode === 'heading' ? getTitleHeading(body) : undefined;
    let piece: string;
    if (!options.keepTitles) {
      piece = heading ? removeTitleHeading(body) : body;
    } else if (heading) {
      piece = shiftHeadings(body, level - heading.level);
    } else {
      const title = escapeHeadingText(other.title.replace(/\s+/g, ' ').trim());
      const shifted = openText(shiftHeadings(body, level - 1), false, eol);
      piece = `${'#'.repeat(level)} ${title}${eol}${shifted ? eol + shifted : ''}`;
    }
    pieces.push(openText(piece, false, eol));
  }
  // Each piece ends in one line break; a second one makes the blank line.
  return pieces.filter((piece) => piece !== '').join(eol);
}

/**
 * Merges whole scribble texts: the target keeps its front matter, the
 * others' front matter is dropped. Refused when a text has front matter
 * without a closing fence, because its body cannot be told apart.
 */
export function mergeTexts(
  target: string,
  others: readonly { text: string; title: string; name: string }[],
  options: MergeOptions,
): { ok: true; text: string } | { ok: false; message: string } {
  const unclosed = [{ text: target, name: '' }, ...others].find(({ text }) => {
    const { error, raw } = splitFrontMatter(text);
    return error !== undefined && raw === null;
  });
  if (unclosed) {
    return {
      ok: false,
      message: `The front matter of ${unclosed.name || 'the first scribble'} has no closing --- line. Add the closing --- line first.`,
    };
  }
  const { body } = splitFrontMatter(target);
  const head = target.slice(0, target.length - body.length);
  const eol = detectEol(target);
  const merged = mergeBodies(
    body,
    others.map((other) => ({
      body: splitFrontMatter(other.text).body,
      title: other.title,
    })),
    { ...options, eol },
  );
  return {
    ok: true,
    // Without front matter, a merged text that opens with a `---` scene
    // break would turn into front matter.
    text: head === '' ? withoutFrontMatterFence(merged, eol) : head + merged,
  };
}

/**
 * The outline after merging `otherIds` into `targetId`. A merged scribble
 * inside the target or inside another merged scribble makes way for its
 * children: they take its place, so the reading order stays. The children
 * of the other merged scribbles become the target's last children, in
 * outline order. Then the merged scribbles move to the trash (recording
 * where they came from). Children that move to another section are renamed
 * when their file name is taken there.
 */
export function mergeNodes(
  sections: readonly Section[],
  targetId: string,
  otherIds: readonly string[],
  options: MoveOptions = {},
): TreeResult {
  const target = findNode(sections, targetId);
  if (!target) {
    return { ok: false, error: `Unknown scribble '${targetId}'` };
  }
  const merged = new Set(otherIds.filter((id) => id !== targetId));
  for (const id of merged) {
    const location = findNode(sections, id);
    if (!location) {
      return { ok: false, error: `Unknown scribble '${id}'` };
    }
    if (findSection(sections, location.sectionId)?.kind === 'trash') {
      return { ok: false, error: 'Scribbles in the Trash cannot be merged' };
    }
    if (target.path.some((node) => node.id === id)) {
      return {
        ok: false,
        error: 'A scribble cannot be merged into one of its own children',
      };
    }
  }

  let current: Section[] = sections as Section[];
  const nested: string[] = [];
  walk(sections, ({ node, path }) => {
    if (
      merged.has(node.id) &&
      path.slice(0, -1).some((up) => up.id === targetId || merged.has(up.id))
    ) {
      nested.push(node.id);
    }
  });
  // In outline order, so a lifted merged child is lifted again in turn.
  for (const id of nested) {
    const location = findNode(current, id);
    const children = location?.node.children ?? [];
    if (!location || children.length === 0) {
      continue;
    }
    const result = moveNodes(
      current,
      children.map((child) => child.id),
      {
        sectionId: location.sectionId,
        parentId: location.parentId,
        index: location.index + 1,
      },
      options,
    );
    if (!result.ok) {
      return result;
    }
    current = result.sections;
  }

  const moving: string[] = [];
  walk(current, ({ node, parentId }) => {
    if (parentId !== null && merged.has(parentId) && !merged.has(node.id)) {
      moving.push(node.id);
    }
  });
  for (const id of moving) {
    const result = moveNodes(
      current,
      [id],
      { sectionId: target.sectionId, parentId: targetId, index: Infinity },
      options,
    );
    if (!result.ok) {
      return result;
    }
    current = result.sections;
  }
  const trashed = trashNodes(current, [...merged], options);
  if (!trashed.ok) {
    return trashed;
  }
  return {
    ok: true,
    sections: trashed.sections,
    changes: sectionChanges(sections, trashed.sections),
  };
}
