import { describe, expect, it } from 'vitest';
import {
  isAutosave,
  displayUrl,
  sendConsentKey,
  remoteHost,
  serverName,
  autosaveMessage,
  beforeDeleteMessage,
  cleanName,
  decodeBinary,
  description,
  isIndexLocked,
  isRefRace,
  parseBatch,
  parseLog,
  parseNameStatus,
  parseStatus,
  parseVersion,
  remoteProblem,
  savePointMessage,
  trailerValues,
  versionAtLeast,
} from './parse';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const C = 'c'.repeat(40);

describe('parseVersion', () => {
  it('reads plain, Apple and Windows version strings', () => {
    expect(parseVersion('git version 2.56.1\n')).toEqual([2, 56, 1]);
    expect(parseVersion('git version 2.39.3 (Apple Git-145)')).toEqual([
      2, 39, 3,
    ]);
    expect(parseVersion('git version 2.41.0.windows.1')).toEqual([2, 41, 0]);
    expect(parseVersion('git version 3.0')).toEqual([3, 0, 0]);
    expect(parseVersion('nonsense')).toBeUndefined();
  });

  it('compares versions', () => {
    expect(versionAtLeast([2, 25, 0], [2, 25, 0])).toBe(true);
    expect(versionAtLeast([2, 30, 0], [2, 25, 0])).toBe(true);
    expect(versionAtLeast([2, 24, 9], [2, 25, 0])).toBe(false);
    expect(versionAtLeast([3], [2, 25, 0])).toBe(true);
  });
});

describe('parseLog', () => {
  const record = (fields: string[]) => fields.map((f) => `${f}\0`).join('');

  it('reads records separated by NUL (-z) or by newlines', () => {
    const one = record([A, B, '100', 'First', '', '', '', '']);
    const two = record([B, '', '50', 'Root', 'Body', '', '', 'book\n']);
    const expected = [
      {
        sha: A,
        parents: [B],
        time: 100,
        subject: 'First',
        body: '',
        savePoint: [],
        autosave: [],
        beforeDelete: [],
      },
      {
        sha: B,
        parents: [],
        time: 50,
        subject: 'Root',
        body: 'Body',
        savePoint: [],
        autosave: [],
        beforeDelete: ['book'],
      },
    ];
    expect(parseLog(`${one}\0${two}`)).toEqual(expected);
    expect(parseLog(`${one}\n${two}`)).toEqual(expected);
    expect(parseLog('')).toEqual([]);
  });

  it('keeps names with newlines, quotes and non-ASCII, and merges', () => {
    const output = record([
      A,
      `${B} ${C}`,
      '1',
      'Hoofdstuk "één" – klaar',
      'Line one\nLine "two"\n\nScribbler-Save-Point: boek\n',
      'boek\n',
      '',
      '',
    ]);
    const [commit] = parseLog(output);
    expect(commit?.parents).toEqual([B, C]);
    expect(commit?.subject).toBe('Hoofdstuk "één" – klaar');
    expect(commit?.body).toContain('Line "two"');
    expect(commit?.savePoint).toEqual(['boek']);
  });

  it('refuses output it does not understand', () => {
    expect(() => parseLog('not a sha\0')).toThrow(/Unexpected git log output/);
    expect(() => parseLog(`${A}\0${B}\0`)).toThrow(/Unexpected/);
  });
});

describe('trailers and messages', () => {
  it('splits trailer values', () => {
    expect(trailerValues('book\n\n other \n')).toEqual(['book', 'other']);
    expect(trailerValues('')).toEqual([]);
  });

  it('builds autosave and save point messages', () => {
    expect(autosaveMessage('.')).toBe('Autosave\n\nScribbler-Autosave: .\n');
    expect(savePointMessage('  Chapter\n3 done ', '', 'novel')).toBe(
      'Chapter 3 done\n\nScribbler-Save-Point: novel\n',
    );
    expect(savePointMessage('Name', 'Line 1\r\nLine 2\0\n', '.')).toBe(
      'Name\n\nLine 1\nLine 2\n\nScribbler-Save-Point: .\n',
    );
    expect(cleanName('a\0b\tc')).toBe('ab c');
    expect(beforeDeleteMessage("'Storm'\nand more", 'book')).toBe(
      "Before deleting 'Storm' and more\n\nScribbler-Before-Delete: book\n",
    );
  });

  it('takes the trailer paragraph out of a description', () => {
    expect(description('What I did\n\nScribbler-Save-Point: .\n')).toBe(
      'What I did',
    );
    expect(description('Scribbler-Autosave: .\n')).toBe('');
    expect(description('Scribbler-Before-Delete: book\n')).toBe('');
    expect(description('Para 1\n\nKey: value\n')).toBe('Para 1\n\nKey: value');
    expect(description('')).toBe('');
  });
});

describe('parseStatus', () => {
  it('reads changed, renamed, unmerged, untracked and ignored entries', () => {
    const output = [
      '# branch.oid abc',
      '1 .M N... 100644 100644 100644 abc abc draft/a b.md',
      '2 R. N... 100644 100644 100644 abc abc R100 draft/new.md',
      'draft/old.md',
      'u UU N... 100644 100644 100644 100644 a b c draft/c.md',
      '? draft/new file.md',
      '! build/out.md',
      '',
    ].join('\0');
    expect(parseStatus(output)).toEqual([
      { kind: 'changed', path: 'draft/a b.md' },
      { kind: 'renamed', path: 'draft/new.md', from: 'draft/old.md' },
      { kind: 'unmerged', path: 'draft/c.md' },
      { kind: 'untracked', path: 'draft/new file.md' },
      { kind: 'ignored', path: 'build/out.md' },
    ]);
    expect(parseStatus('1 short')).toEqual([{ kind: 'changed', path: '' }]);
  });
});

describe('parseNameStatus', () => {
  it('reads added, deleted and modified paths', () => {
    expect(parseNameStatus('A\0a.md\0D\0b.md\0M\0c d.md\0\0')).toEqual([
      { status: 'added', path: 'a.md' },
      { status: 'deleted', path: 'b.md' },
      { status: 'modified', path: 'c d.md' },
    ]);
  });
});

describe('binary output', () => {
  it('decodes UTF-8 from a binary string, strictly when asked', () => {
    const binary = Buffer.from('één', 'utf8').toString('latin1');
    expect(decodeBinary(binary)).toBe('één');
    expect(decodeBinary('\xff', { fatal: true })).toBeUndefined();
    expect(decodeBinary('\xff')).toBe('�');
  });

  it('parses cat-file --batch output by byte size', () => {
    const content = Buffer.from('één\nline', 'utf8').toString('latin1');
    const output = `${A} blob ${content.length}\n${content}\nHEAD:missing.md missing\n${B} tree 0\n\n`;
    const objects = parseBatch(output, ['x', 'HEAD:missing.md', 'y']);
    expect(objects[0]).toMatchObject({ name: 'x', oid: A, type: 'blob' });
    expect(decodeBinary(objects[0]?.content ?? '')).toBe('één\nline');
    expect(objects[1]).toEqual({ name: 'HEAD:missing.md' });
    expect(objects[2]).toMatchObject({ type: 'tree', content: '' });
    expect(() => parseBatch('', ['x'])).toThrow(/Unexpected end/);
  });
});

describe('stderr classification', () => {
  it('recognises ref races and index locks', () => {
    expect(
      isRefRace("fatal: cannot lock ref 'HEAD': is at abc but expected def"),
    ).toBe(true);
    expect(isRefRace('fatal: something else')).toBe(false);
    expect(isIndexLocked("Unable to create '/r/.git/index.lock'")).toBe(true);
  });

  it('classifies remote problems', () => {
    expect(
      remoteProblem(' ! [rejected]        main -> main (fetch first)'),
    ).toBe('rejected');
    expect(
      remoteProblem(
        'fatal: could not read Username: terminal prompts disabled',
      ),
    ).toBe('auth');
    expect(remoteProblem('ssh: Could not resolve hostname x')).toBe('network');
    for (const missing of [
      "fatal: repository '/home/w/novel.git' does not exist",
      'remote: Repository not found.',
      "fatal: '/x' does not appear to be a git repository",
    ]) {
      expect(remoteProblem(missing), missing).toBe('network');
    }
    expect(remoteProblem('fatal: weird')).toBe('other');
  });
});

describe('isAutosave', () => {
  const commit = (subject: string, body: string, savePoint: string[] = []) => ({
    sha: 'a'.repeat(40),
    parents: [],
    time: 0,
    subject,
    body,
    savePoint,
    autosave: ['book'],
    beforeDelete: [],
  });

  it('accepts exactly the message Scribbler writes', () => {
    expect(
      isAutosave(commit('Autosave', 'Scribbler-Autosave: book\n'), 'book'),
    ).toBe(true);
  });

  it('refuses another subject, another body, another project or a save point', () => {
    expect(
      isAutosave(commit('Fix', 'Scribbler-Autosave: book\n'), 'book'),
    ).toBe(false);
    expect(
      isAutosave(
        commit('Autosave', 'More text.\n\nScribbler-Autosave: book\n'),
        'book',
      ),
    ).toBe(false);
    expect(
      isAutosave(commit('Autosave', 'Scribbler-Autosave: book\n'), 'other'),
    ).toBe(false);
    expect(
      isAutosave(
        commit('Autosave', 'Scribbler-Autosave: book\n', ['book']),
        'book',
      ),
    ).toBe(false);
    expect(
      isAutosave(
        commit("Before deleting 'Storm'", 'Scribbler-Before-Delete: book\n'),
        'book',
      ),
    ).toBe(false);
  });
});

describe('displayUrl', () => {
  it.each([
    [
      'https://writer:token@gitlab.com/writer/novel',
      'https://gitlab.com/writer/novel',
    ],
    ['ssh://git@github.com:22/novel.git', 'ssh://github.com:22/novel.git'],
    ['git@github.com:writer/novel.git', 'git@github.com:writer/novel.git'],
    [' /Users/writer/remote.git\n', '/Users/writer/remote.git'],
  ])('shows %s without credentials', (url, shown) => {
    expect(displayUrl(url)).toBe(shown);
  });
});

describe('sendConsentKey', () => {
  it('keeps no credentials, and changes with the address and branch', () => {
    const key = sendConsentKey(
      'file:///book',
      'https://writer:secret-token@github.com/w/novel.git',
      'refs/heads/main',
    );
    expect(key).not.toContain('secret-token');
    expect(key).toContain('https://github.com/w/novel.git');
    expect(key).not.toBe(
      sendConsentKey(
        'file:///book',
        'https://github.com/w/other.git',
        'refs/heads/main',
      ),
    );
    expect(key).not.toBe(
      sendConsentKey(
        'file:///book',
        'https://github.com/w/novel.git',
        'refs/heads/draft',
      ),
    );
  });
});

describe('remoteHost', () => {
  it.each([
    ['https://github.com/writer/novel.git', 'github.com'],
    ['https://writer:token@gitlab.com:8443/writer/novel', 'gitlab.com'],
    ['ssh://git@github.com:22/writer/novel.git', 'github.com'],
    ['git@github.com:writer/novel.git', 'github.com'],
    ['bitbucket.org:writer/novel.git', 'bitbucket.org'],
    ['ssh://git@[::1]:2222/novel', '::1'],
  ])('finds the host in %s', (url, host) => {
    expect(remoteHost(url)).toBe(host);
  });

  it.each([
    '/Users/writer/remote.git',
    '../remote.git',
    'file:///Users/writer/remote.git',
    'C:\\Users\\writer\\remote.git',
    'C:/remote.git',
    '',
  ])('has none for the local %s', (url) => {
    expect(remoteHost(url)).toBeUndefined();
  });

  it('calls a remote without a host "the server"', () => {
    expect(serverName('/tmp/remote.git')).toBe('the server');
    expect(serverName('git@github.com:a/b.git')).toBe('github.com');
  });
});

describe('parseStatus and nested repositories', () => {
  it('marks submodule entries and untracked repository folders', () => {
    const output = [
      '1 .M S.M. 160000 160000 160000 abc abc book/research',
      '1 .M N... 100644 100644 100644 abc abc book/draft/a.md',
      '? book/other/',
      '? book/draft/new.md',
      '',
    ].join('\0');
    expect(parseStatus(output)).toEqual([
      { kind: 'changed', path: 'book/research', nested: true },
      { kind: 'changed', path: 'book/draft/a.md' },
      { kind: 'untracked', path: 'book/other/', nested: true },
      { kind: 'untracked', path: 'book/draft/new.md' },
    ]);
  });
});
