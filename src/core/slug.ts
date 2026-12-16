/** Longest slug, in characters, before the `.md` extension. */
export const MAX_SLUG_LENGTH = 60;

/** Letters that Unicode normalization does not split into base + accent. */
const TRANSLITERATIONS: Record<string, string> = {
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  ø: 'o',
  ł: 'l',
  đ: 'd',
  ð: 'd',
  þ: 'th',
  ı: 'i',
};

/**
 * Device names Windows reserves: `con.md` can't be created there, whatever
 * the extension.
 */
const RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/;

/** Whether Windows reserves `name` (with any extension, in any case). */
export function isReservedName(name: string): boolean {
  return RESERVED.test((name.split('.')[0] ?? '').trim().toLowerCase());
}

/**
 * Turns a title into a file-name-safe slug: accents stripped, lowercase ASCII
 * letters and digits, dashes between words, at most 60 characters (cut at a
 * dash when there is one). Falls back to `untitled`. A name Windows reserves
 * gets `-1`: `con-1`.
 */
export function slugify(title: string): string {
  const ascii = title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[ßæœøłđðþı]/g, (char) => TRANSLITERATIONS[char] ?? char);
  const slug = truncate(
    ascii.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''),
  );
  if (slug === '') {
    return 'untitled';
  }
  return RESERVED.test(slug) ? `${slug}-1` : slug;
}

function truncate(slug: string): string {
  if (slug.length <= MAX_SLUG_LENGTH) {
    return slug;
  }
  const cut = slug.slice(0, MAX_SLUG_LENGTH);
  if (slug[MAX_SLUG_LENGTH] === '-') {
    return cut;
  }
  const dash = cut.lastIndexOf('-');
  return (dash > 0 ? cut.slice(0, dash) : cut).replace(/-+$/, '');
}

/**
 * File names compared without case, as macOS and Windows compare them.
 * Names are only ever added, so `unique` remembers per name how far the
 * `-2`, `-3`, ... suffixes are taken: naming many files from one title
 * stays linear.
 */
export class FileNameSet {
  private readonly names = new Set<string>();
  /** Per lowercase `slug + extension`: the lowest suffix maybe still free. */
  private readonly next = new Map<string, number>();

  constructor(names: Iterable<string> = []) {
    for (const name of names) {
      this.add(name);
    }
  }

  add(name: string): void {
    this.names.add(name.toLowerCase());
  }

  has(name: string): boolean {
    return this.names.has(name.toLowerCase());
  }

  /** See `uniqueFileName`. */
  unique(slug: string, extension: string): string {
    const plain = `${slug}${extension}`;
    if (!this.has(plain)) {
      return plain;
    }
    const key = plain.toLowerCase();
    let n = this.next.get(key) ?? 2;
    while (this.has(`${slug}-${n}${extension}`)) {
      n++;
    }
    this.next.set(key, n);
    return `${slug}-${n}${extension}`;
  }
}

/**
 * `slug.md`, or `slug-2.md`, `slug-3.md`, ... when taken. The comparison
 * ignores case, because macOS and Windows file systems do. `taken` must hold
 * every name in the folder: the manifest's files and unlisted files on disk.
 * Pass a `FileNameSet` to name many files in a row.
 */
export function uniqueFileName(
  slug: string,
  taken: ReadonlySet<string> | FileNameSet,
  extension = '.md',
): string {
  const names = taken instanceof FileNameSet ? taken : new FileNameSet(taken);
  return names.unique(slug, extension);
}

/**
 * `fileName` itself when free, else the same name with `-2`, `-3`, ...
 * before its extension (`notes.txt` → `notes-2.txt`).
 */
export function freeFileName(
  fileName: string,
  taken: ReadonlySet<string>,
): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0
    ? uniqueFileName(fileName.slice(0, dot), taken, fileName.slice(dot))
    : uniqueFileName(fileName, taken, '');
}
