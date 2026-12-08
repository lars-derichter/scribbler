/** The parts of a URI that say which file or folder it names. */
export interface UriParts {
  scheme: string;
  authority: string;
  path: string;
}

/**
 * `uri` spelled so that two URIs of one file or folder compare equal on
 * `platform`. On Windows a file URI is folded to lower case, authority and
 * path, since Windows file names ignore case: `Uri.file` keeps the case it
 * is given (`\\NAS\Share`, `C:\Users`, as `os.tmpdir()` and other programs
 * write them) while a URI that went through `toString()`, like the
 * workspace folders, has a lower-case authority and drive letter. A long
 * path (`\\?\C:\x`, `\\?\UNC\nas\share\x`), which `Uri.file` reads as the
 * authority `?`, becomes the plain path it names (`C:\x`, `\\nas\share\x`).
 * Other schemes and other platforms are left as they are.
 */
export function comparableUri(uri: UriParts, platform: string): UriParts {
  if (uri.scheme !== 'file' || platform !== 'win32') {
    return { scheme: uri.scheme, authority: uri.authority, path: uri.path };
  }
  let authority = uri.authority.toLowerCase();
  let path = uri.path.toLowerCase();
  if (authority === '?' || authority === '.') {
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
 * `comparableUri`), for a Set or a Map.
 */
export function uriKey(uri: UriParts, platform: string): string {
  const { scheme, authority, path } = comparableUri(uri, platform);
  return `${scheme}://${authority}${path}`;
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
