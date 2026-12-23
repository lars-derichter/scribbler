/** The parts of a URI that say which file or folder it names. */
export interface UriParts {
  scheme: string;
  authority: string;
  path: string;
  /** Part of the name for other schemes: a Scroll carries its roots here. */
  query?: string;
}

/**
 * Platforms whose file systems ignore case by default: Windows, and macOS
 * (APFS and HFS+ as installed). A volume formatted case-sensitive is rare,
 * and a writer who has one is still better served by one rule.
 */
const FOLDS_CASE = new Set(['win32', 'darwin']);

/**
 * `uri` spelled so that two URIs of one file or folder compare equal on
 * `platform`. On Windows and macOS a file URI is folded to lower case,
 * authority and path, since file names there ignore case: a manifest can
 * say `Draft` for the folder `draft`, and on Windows `Uri.file` keeps the
 * case it is given (`\\NAS\Share`, `C:\Users`, as `os.tmpdir()` and other
 * programs write them) while a URI that went through `toString()`, like the
 * workspace folders, has a lower-case authority and drive letter. On
 * Windows a long path (`\\?\C:\x`, `\\?\UNC\nas\share\x`), which
 * `Uri.file` reads as the authority `?`, becomes the plain path it names
 * (`C:\x`, `\\nas\share\x`). Other schemes, and file URIs on other
 * platforms, are left as they are; a file URI has no query.
 */
export function comparableUri(uri: UriParts, platform: string): UriParts {
  if (uri.scheme !== 'file') {
    return {
      scheme: uri.scheme,
      authority: uri.authority,
      path: uri.path,
      ...(uri.query ? { query: uri.query } : {}),
    };
  }
  if (!FOLDS_CASE.has(platform)) {
    return { scheme: uri.scheme, authority: uri.authority, path: uri.path };
  }
  let authority = uri.authority.toLowerCase();
  let path = uri.path.toLowerCase();
  if (platform === 'win32' && (authority === '?' || authority === '.')) {
    const unc = /^\/unc\/([^/]+)(\/.*)?$/.exec(path);
    if (unc) {
      authority = unc[1] ?? '';
      path = unc[2] ?? '/';
    } else if (/^\/[a-z]:(\/|$)/.test(path)) {
      authority = '';
    }
  }
  return { scheme: uri.scheme, authority, path };
}

/**
 * A key that two URIs of one file or folder share on `platform` (see
 * `comparableUri`), for a Set or a Map. The query of another scheme is part
 * of the key: two Scrolls with one label differ only there.
 */
export function uriKey(uri: UriParts, platform: string): string {
  const { scheme, authority, path, query } = comparableUri(uri, platform);
  return `${scheme}://${authority}${path}${query ? `?${query}` : ''}`;
}

/** True when `child` is `parent` or lies inside it, on `platform`. */
export function uriInside(
  child: UriParts,
  parent: UriParts,
  platform: string,
): boolean {
  const inner = comparableUri(child, platform);
  const outer = comparableUri(parent, platform);
  if (inner.scheme !== outer.scheme || inner.authority !== outer.authority) {
    return false;
  }
  const base = outer.path.endsWith('/') ? outer.path : `${outer.path}/`;
  return inner.path === outer.path || inner.path.startsWith(base);
}
