import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { comparableUri, type UriParts, uriInside, uriKey } from './uriCompare';

/**
 * The parts VS Code's `Uri.file` makes of a Windows path: `\` becomes `/`,
 * a leading `//host` is the authority, and a drive path gets a leading `/`.
 */
function fileUri(fsPath: string): UriParts {
  let rest = fsPath.replace(/\\/g, '/');
  let authority = '';
  if (rest.startsWith('//')) {
    const slash = rest.indexOf('/', 2);
    authority = slash === -1 ? rest.slice(2) : rest.slice(2, slash);
    rest = slash === -1 ? '/' : rest.slice(slash);
  }
  return {
    scheme: 'file',
    authority,
    path: rest.startsWith('/') ? rest : `/${rest}`,
  };
}

/** The same URI after `toString()` and back: lower-case authority and drive. */
function roundTripped(uri: UriParts): UriParts {
  return {
    ...uri,
    authority: uri.authority.toLowerCase(),
    path: uri.path.replace(
      /^\/([A-Z]):/,
      (_, d: string) => `/${d.toLowerCase()}:`,
    ),
  };
}

const win = path.win32;

describe('uriInside on Windows', () => {
  const project = roundTripped(
    fileUri(win.join('C:\\', 'Users', 'Ann', 'Novel')),
  );

  it('ignores the case of the drive letter', () => {
    const file = fileUri(
      win.join('C:\\', 'Users', 'Ann', 'Novel', 'draft', 'a.md'),
    );
    expect(uriInside(file, project, 'win32')).toBe(true);
  });

  it('ignores the case of the rest of the path', () => {
    const file = fileUri(
      win.join('c:\\', 'USERS', 'ann', 'NOVEL', 'Draft', 'a.md'),
    );
    expect(uriInside(file, project, 'win32')).toBe(true);
    expect(uriInside(project, fileUri('C:\\Users\\Ann\\novel'), 'win32')).toBe(
      true,
    );
  });

  it('ignores the case of a network share', () => {
    const share = roundTripped(fileUri('\\\\NAS\\Books\\Novel'));
    expect(share.authority).toBe('nas');
    const file = fileUri(win.join('\\\\NAS\\Books\\Novel', 'draft', 'a.md'));
    expect(file.authority).toBe('NAS');
    expect(uriInside(file, share, 'win32')).toBe(true);
    expect(
      uriInside(fileUri('\\\\OTHER\\Books\\Novel\\a.md'), share, 'win32'),
    ).toBe(false);
  });

  it('reads a long path as the path it names', () => {
    const long = fileUri('\\\\?\\C:\\Users\\Ann\\Novel\\draft\\a.md');
    expect(long.authority).toBe('?');
    expect(uriInside(long, project, 'win32')).toBe(true);
    const unc = fileUri('\\\\?\\UNC\\nas\\Books\\Novel\\a.md');
    expect(comparableUri(unc, 'win32')).toEqual({
      scheme: 'file',
      authority: 'nas',
      path: '/books/novel/a.md',
    });
    expect(
      uriInside(unc, roundTripped(fileUri('\\\\NAS\\Books\\Novel')), 'win32'),
    ).toBe(true);
  });

  it('keeps a sibling with a longer name outside', () => {
    const file = fileUri('C:\\Users\\Ann\\Novel two\\a.md');
    expect(uriInside(file, project, 'win32')).toBe(false);
  });

  it('leaves other schemes as they are', () => {
    const scroll = {
      scheme: 'scribbler-scroll',
      authority: 'Key',
      path: '/A/b',
    };
    expect(comparableUri(scroll, 'win32')).toEqual(scroll);
    expect(
      uriInside(
        { ...scroll, path: '/a/b/c' },
        { ...scroll, path: '/A/b' },
        'win32',
      ),
    ).toBe(false);
  });
});

describe('uriInside on macOS', () => {
  const folder = { scheme: 'file', authority: '', path: '/Users/ann/Novel' };

  it('ignores case, as APFS does by default', () => {
    expect(
      uriInside({ ...folder, path: '/users/ann/novel/a.md' }, folder, 'darwin'),
    ).toBe(true);
    expect(comparableUri(folder, 'darwin')).toEqual({
      ...folder,
      path: '/users/ann/novel',
    });
  });

  it('keeps a sibling with a longer name outside', () => {
    expect(
      uriInside({ ...folder, path: '/Users/ann/Novel two' }, folder, 'darwin'),
    ).toBe(false);
  });

  it('reads no long path: that is Windows only', () => {
    const odd = { scheme: 'file', authority: '?', path: '/C:/x' };
    expect(comparableUri(odd, 'darwin')).toEqual({ ...odd, path: '/c:/x' });
  });
});

describe('uriInside on Linux', () => {
  it('compares file paths as written', () => {
    const folder = { scheme: 'file', authority: '', path: '/Users/ann/Novel' };
    expect(
      uriInside({ ...folder, path: '/Users/ann/Novel/a.md' }, folder, 'linux'),
    ).toBe(true);
    expect(
      uriInside({ ...folder, path: '/users/ann/novel/a.md' }, folder, 'linux'),
    ).toBe(false);
    expect(comparableUri(folder, 'linux')).toEqual(folder);
  });
});

describe('uriKey', () => {
  it('is one key for two spellings of a file on Windows and macOS', () => {
    const typed = fileUri('C:\\Users\\Ann\\Novel\\a.md');
    const listed = roundTripped(typed);
    expect(uriKey(typed, 'win32')).toBe(uriKey(listed, 'win32'));
    expect(uriKey(typed, 'win32')).toBe('file:///c:/users/ann/novel/a.md');
    expect(uriKey(typed, 'linux')).not.toBe(uriKey(listed, 'linux'));
    const manifest = { scheme: 'file', authority: '', path: '/n/Draft/a.md' };
    const disk = { ...manifest, path: '/n/draft/a.md' };
    expect(uriKey(manifest, 'darwin')).toBe(uriKey(disk, 'darwin'));
    expect(uriKey(manifest, 'linux')).not.toBe(uriKey(disk, 'linux'));
    const share = fileUri('\\\\NAS\\Share\\a.md');
    expect(uriKey(share, 'win32')).toBe('file://nas/share/a.md');
  });

  it('keeps the query of another scheme, so two Scrolls stay apart', () => {
    const scroll = {
      scheme: 'scribbler-scroll',
      authority: '',
      path: '/Draft',
    };
    const one = uriKey({ ...scroll, query: 'project=a' }, 'darwin');
    const two = uriKey({ ...scroll, query: 'project=b' }, 'darwin');
    expect(one).toBe('scribbler-scroll:///Draft?project=a');
    expect(one).not.toBe(two);
    expect(uriKey({ ...scroll, query: 'x' }, 'win32')).toBe(
      'scribbler-scroll:///Draft?x',
    );
  });
});
