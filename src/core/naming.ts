/**
 * Decisions about scribble titles and file names: which title a file sets
 * explicitly, and whether a file needs a new name after its title changed.
 */
import { readScribbleMeta } from './frontmatter';
import type { TitleMode } from './manifest/types';
import { getTitleHeading, titleText } from './markdown';
import { slugify, uniqueFileName } from './slug';
import { markdownExtension } from './util';

/**
 * The title the file itself sets (title heading or front matter `title`), or
 * undefined when the title would come from the file name.
 */
export function explicitTitle(input: {
  titleMode: TitleMode;
  body: string;
  data: Record<string, unknown>;
}): string | undefined {
  const heading =
    input.titleMode === 'heading' ? getTitleHeading(input.body) : undefined;
  const title = heading
    ? titleText(heading.text)
    : input.titleMode === 'heading'
      ? undefined
      : readScribbleMeta(input.data).title;
  const trimmed = title?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * True when `fileName` already belongs to `slug`: `slug.md` (or
 * `slug.markdown`), or a collision variant such as `slug-2.md`. Case is ignored. With `taken` (the other names
 * in the folder), a variant only counts while `slug.md` is taken: otherwise
 * the plain name is free and the file should have it.
 */
export function fileNameFitsSlug(
  fileName: string,
  slug: string,
  taken?: ReadonlySet<string>,
): boolean {
  const lower = fileName.toLowerCase();
  const extension = markdownExtension(lower);
  if (!extension) {
    return false;
  }
  const base = lower.slice(0, -extension.length);
  if (base === slug) {
    return true;
  }
  if (!new RegExp(`^${slug}-\\d+$`).test(base)) {
    return false;
  }
  if (!taken) {
    return true;
  }
  const plain = `${slug}${extension}`;
  return [...taken].some(
    (name) => name.toLowerCase() === plain && name.toLowerCase() !== lower,
  );
}

/**
 * The file name a scribble titled `title` should have, or undefined when its
 * current name already fits. `taken` holds the names in the section folder
 * (manifest and disk); the scribble's own name is ignored in it.
 */
export function renameTarget(input: {
  fileName: string;
  title: string;
  taken: ReadonlySet<string>;
}): string | undefined {
  const slug = slugify(input.title);
  if (fileNameFitsSlug(input.fileName, slug, input.taken)) {
    return undefined;
  }
  const own = input.fileName.toLowerCase();
  const taken = new Set(
    [...input.taken].filter((name) => name.toLowerCase() !== own),
  );
  // A `.markdown` scribble keeps its extension.
  return uniqueFileName(slug, taken, markdownExtension(input.fileName));
}

/**
 * Auto-rename on save: a new file name when the explicit title changed since
 * the last save and the file name no longer fits it. Only files that
 * Scribbler named, whose name fits the previous title (`the-storm.md`,
 * `the-storm-2.md` for "The Storm"), are renamed: a name the writer chose,
 * such as `01-opening.md`, stays. A title that falls back to the file name
 * never triggers a rename.
 */
export function autoRenameTarget(input: {
  previousTitle: string | undefined;
  title: string | undefined;
  fileName: string;
  taken: ReadonlySet<string>;
}): string | undefined {
  if (
    input.title === undefined ||
    input.previousTitle === undefined ||
    input.title === input.previousTitle ||
    !fileNameFitsSlug(input.fileName, slugify(input.previousTitle))
  ) {
    return undefined;
  }
  return renameTarget({
    fileName: input.fileName,
    title: input.title,
    taken: input.taken,
  });
}
