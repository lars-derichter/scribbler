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
 * Turns a title into a file-name-safe slug: accents stripped, lowercase ASCII
 * letters and digits, dashes between words, at most 60 characters (cut at a
 * dash when there is one). Falls back to `untitled`.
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
  return slug === '' ? 'untitled' : slug;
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
 * `slug.md`, or `slug-2.md`, `slug-3.md`, ... when taken. The comparison
 * ignores case, because macOS and Windows file systems do.
 */
export function uniqueFileName(
  slug: string,
  taken: ReadonlySet<string>,
): string {
  const lower = new Set([...taken].map((name) => name.toLowerCase()));
  let candidate = `${slug}.md`;
  for (let n = 2; lower.has(candidate.toLowerCase()); n++) {
    candidate = `${slug}-${n}.md`;
  }
  return candidate;
}
