/**
 * Parsers for git output and builders for Scribbler's commit messages.
 * Everything here is pure.
 */

/** The trailer on a named save point; its value is the project path. */
export const SAVE_POINT_TRAILER = 'Scribbler-Save-Point';
/** The trailer on a timer commit; its value is the project path. */
export const AUTOSAVE_TRAILER = 'Scribbler-Autosave';
/**
 * The trailer on the copy kept before a permanent delete; its value is the
 * project path. A save point never replaces such a commit.
 */
export const BEFORE_DELETE_TRAILER = 'Scribbler-Before-Delete';

/** The oldest git Scribbler works with (`git restore`, trailer formats). */
export const MIN_GIT_VERSION: readonly [number, number, number] = [2, 25, 0];

/** `git version 2.39.3 (Apple Git-145)` → `[2, 39, 3]`. */
export function parseVersion(
  output: string,
): [number, number, number] | undefined {
  const match = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(output);
  if (!match) {
    return undefined;
  }
  return [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];
}

/** Whether `version` is at least `minimum`. */
export function versionAtLeast(
  version: readonly number[],
  minimum: readonly number[],
): boolean {
  for (let i = 0; i < minimum.length; i++) {
    const a = version[i] ?? 0;
    const b = minimum[i] ?? 0;
    if (a !== b) {
      return a > b;
    }
  }
  return true;
}

/** One commit as `git log` reports it with `LOG_FORMAT`. */
export interface CommitInfo {
  sha: string;
  parents: string[];
  /** Committer time, seconds since the epoch. */
  time: number;
  subject: string;
  /** The message after the subject, trailers included. */
  body: string;
  /** Values of the `Scribbler-Save-Point` trailers. */
  savePoint: string[];
  /** Values of the `Scribbler-Autosave` trailers. */
  autosave: string[];
  /** Values of the `Scribbler-Before-Delete` trailers. */
  beforeDelete: string[];
}

/**
 * The `--format` for `git log -z`: NUL after every field, so subjects and
 * bodies may hold newlines, quotes and anything else but NUL (which git
 * does not allow in messages).
 */
export const LOG_FORMAT = [
  '%H',
  '%P',
  '%ct',
  '%s',
  '%b',
  `%(trailers:key=${SAVE_POINT_TRAILER},valueonly)`,
  `%(trailers:key=${AUTOSAVE_TRAILER},valueonly)`,
  `%(trailers:key=${BEFORE_DELETE_TRAILER},valueonly)`,
]
  .map((field) => `${field}%x00`)
  .join('');

const FIELDS = 8;
const SHA = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

/**
 * Parses `git log -z --format=format:<LOG_FORMAT>`. Records are separated by
 * an extra NUL (with `-z`) or a newline (without); both are accepted.
 */
export function parseLog(output: string): CommitInfo[] {
  const tokens = output.split('\0');
  const commits: CommitInfo[] = [];
  let i = 0;
  while (i < tokens.length) {
    const first = (tokens[i] ?? '').replace(/^\n/, '');
    if (first === '') {
      i++;
      continue;
    }
    if (!SHA.test(first) || i + FIELDS > tokens.length) {
      throw new Error(`Unexpected git log output near '${first.slice(0, 40)}'`);
    }
    const [, parents, time, subject, body, savePoint, autosave, beforeDelete] =
      tokens.slice(i, i + FIELDS);
    commits.push({
      sha: first,
      parents: (parents ?? '').split(' ').filter(Boolean),
      time: Number(time),
      subject: subject ?? '',
      body: body ?? '',
      savePoint: trailerValues(savePoint ?? ''),
      autosave: trailerValues(autosave ?? ''),
      beforeDelete: trailerValues(beforeDelete ?? ''),
    });
    i += FIELDS;
  }
  return commits;
}

/** The values `%(trailers:key=...,valueonly)` prints, one per line. */
export function trailerValues(output: string): string[] {
  return output
    .split('\n')
    .map((value) => value.trim())
    .filter((value) => value !== '');
}

/**
 * The body without Scribbler's trailer paragraph: what the writer typed as
 * the description.
 */
export function description(body: string): string {
  const paragraphs = body
    .replace(/\r\n/g, '\n')
    .trimEnd()
    .split(/\n\s*\n/);
  const last = paragraphs.at(-1) ?? '';
  const ours = new RegExp(
    `^(${SAVE_POINT_TRAILER}|${AUTOSAVE_TRAILER}|${BEFORE_DELETE_TRAILER}):`,
  );
  if (last !== '' && last.split('\n').every((line) => ours.test(line.trim()))) {
    paragraphs.pop();
  }
  return paragraphs.join('\n\n').trim();
}

/** One changed path from `git status --porcelain=v2 -z`. */
export interface StatusEntry {
  /** `changed`, `renamed`, `unmerged`, `untracked` or `ignored`. */
  kind: 'changed' | 'renamed' | 'unmerged' | 'untracked' | 'ignored';
  /** Path relative to the repository root. */
  path: string;
  /** The old path of a rename. */
  from?: string;
  /**
   * A folder with a git repository of its own inside the project: a
   * submodule entry, or an untracked folder git lists as `dir/`.
   */
  nested?: true;
}

/** Whether a `1` or `2` record is a submodule (its `<sub>` field). */
function isSubmodule(token: string): boolean {
  return (token.split(' ')[2] ?? '').startsWith('S');
}

/** Parses `git status --porcelain=v2 -z`; headers (`#`) are skipped. */
export function parseStatus(output: string): StatusEntry[] {
  const tokens = output.split('\0');
  const entries: StatusEntry[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i] ?? '';
    if (token === '' || token.startsWith('# ')) {
      continue;
    }
    const type = token[0];
    if (type === '?' || type === '!') {
      const entry: StatusEntry = {
        kind: type === '?' ? 'untracked' : 'ignored',
        path: token.slice(2),
      };
      if (type === '?' && entry.path.endsWith('/')) {
        entry.nested = true;
      }
      entries.push(entry);
    } else if (type === '1') {
      const entry: StatusEntry = {
        kind: 'changed',
        path: afterFields(token, 8),
      };
      if (isSubmodule(token)) {
        entry.nested = true;
      }
      entries.push(entry);
    } else if (type === '2') {
      const from = tokens[i + 1] ?? '';
      const entry: StatusEntry = {
        kind: 'renamed',
        path: afterFields(token, 9),
        from,
      };
      if (isSubmodule(token)) {
        entry.nested = true;
      }
      entries.push(entry);
      i++;
    } else if (type === 'u') {
      entries.push({ kind: 'unmerged', path: afterFields(token, 10) });
    }
  }
  return entries;
}

/** The rest of `line` after `count` space-separated fields (a path). */
function afterFields(line: string, count: number): string {
  let index = 0;
  for (let n = 0; n < count; n++) {
    index = line.indexOf(' ', index) + 1;
    if (index === 0) {
      return '';
    }
  }
  return line.slice(index);
}

/** One path from `git diff --name-status -z --no-renames`. */
export interface FileChange {
  status: 'added' | 'deleted' | 'modified';
  /** Path relative to the repository root. */
  path: string;
}

/** Parses `git diff --name-status -z --no-renames`. */
export function parseNameStatus(output: string): FileChange[] {
  const tokens = output.split('\0');
  const changes: FileChange[] = [];
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    const code = tokens[i] ?? '';
    const path = tokens[i + 1] ?? '';
    if (code === '' || path === '') {
      continue;
    }
    changes.push({
      status: code.startsWith('A')
        ? 'added'
        : code.startsWith('D')
          ? 'deleted'
          : 'modified',
      path,
    });
  }
  return changes;
}

/** The text of a binary string (one character per byte) as UTF-8. */
export function decodeBinary(
  binary: string,
  { fatal = false }: { fatal?: boolean } = {},
): string | undefined {
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0) & 0xff);
  try {
    return new TextDecoder('utf-8', { fatal }).decode(bytes);
  } catch {
    return undefined;
  }
}

/** One object from `git cat-file --batch`. */
export interface BatchObject {
  /** The name it was asked for. */
  name: string;
  /** Undefined when the object does not exist. */
  oid?: string;
  type?: string;
  /** Its content as a binary string (one character per byte). */
  content?: string;
}

/**
 * Parses `git cat-file --batch` output (read as a binary string, so sizes
 * are character counts) for the object names asked for, in order.
 */
export function parseBatch(
  output: string,
  names: readonly string[],
): BatchObject[] {
  const objects: BatchObject[] = [];
  let index = 0;
  for (const name of names) {
    const end = output.indexOf('\n', index);
    if (end < 0) {
      throw new Error('Unexpected end of git cat-file output');
    }
    const header = output.slice(index, end);
    index = end + 1;
    const match = /^([0-9a-f]+) (\S+) (\d+)$/.exec(header);
    if (!match) {
      // `<name> missing` or `<name> ambiguous`.
      objects.push({ name });
      continue;
    }
    const size = Number(match[3]);
    objects.push({
      name,
      oid: match[1],
      type: match[2],
      content: output.slice(index, index + size),
    });
    // The content is followed by a newline.
    index += size + 1;
  }
  return objects;
}

/** The message of an autosave of the project at `projectPath`. */
export function autosaveMessage(projectPath: string): string {
  return `Autosave\n\n${AUTOSAVE_TRAILER}: ${projectPath}\n`;
}

/**
 * The message of the copy kept before a permanent delete: `what` names what
 * goes (`'Storm'`, `3 scribbles`), on one line.
 */
export function beforeDeleteMessage(what: string, projectPath: string): string {
  return `Before deleting ${cleanName(what)}\n\n${BEFORE_DELETE_TRAILER}: ${projectPath}\n`;
}

/**
 * Whether `commit` is an autosave of the project at `projectPath` exactly
 * as Scribbler writes it: the trailer alone is not enough, because an
 * amended commit or a hand-written message can carry it too.
 */
export function isAutosave(commit: CommitInfo, projectPath: string): boolean {
  const message = `${commit.subject}\n\n${commit.body}`.replace(/\s+$/, '');
  return (
    message === autosaveMessage(projectPath).replace(/\s+$/, '') &&
    commit.savePoint.length === 0
  );
}

/**
 * The message of a save point: the name as subject, the description as
 * body, and the trailer. The name is one line; NUL characters, which git
 * refuses, are dropped.
 */
export function savePointMessage(
  name: string,
  descriptionText: string,
  projectPath: string,
): string {
  const subject = cleanName(name);
  const body = descriptionText
    .replace(/\0/g, '')
    .replace(/\r\n?/g, '\n')
    .trim();
  return `${subject}\n\n${body ? `${body}\n\n` : ''}${SAVE_POINT_TRAILER}: ${projectPath}\n`;
}

/** A save point name as one trimmed line. */
export function cleanName(name: string): string {
  return name.replace(/\0/g, '').replace(/\s+/g, ' ').trim();
}

/** Whether a stderr says a ref update lost a race (compare-and-swap). */
export function isRefRace(stderr: string): boolean {
  return /cannot lock ref|but expected|is at [0-9a-f]+ but|reference already exists/i.test(
    stderr,
  );
}

/** Whether a stderr says another git process holds the index lock. */
export function isIndexLocked(stderr: string): boolean {
  return /index\.lock/.test(stderr);
}

/** What a failed push or fetch means, from its output. */
export type RemoteProblem = 'rejected' | 'auth' | 'network' | 'other';

export function remoteProblem(output: string): RemoteProblem {
  if (
    /\[rejected\]|non-fast-forward|fetch first|\(stale info\)|updates were rejected/i.test(
      output,
    )
  ) {
    return 'rejected';
  }
  if (
    /authentication failed|could not read (username|password)|terminal prompts disabled|permission denied|403|access denied|invalid username or password|host key verification failed/i.test(
      output,
    )
  ) {
    return 'auth';
  }
  if (
    /could not resolve host|unable to access|connection (timed out|refused)|network is unreachable|could not read from remote repository|operation timed out|repository .* does not exist|repository not found|does not appear to be a git repository/i.test(
      output,
    )
  ) {
    return 'network';
  }
  return 'other';
}

/**
 * The host name in a remote's URL, for messages: `github.com` for
 * `https://user@github.com/a/b.git`, `ssh://git@github.com:22/a/b` and
 * `git@github.com:a/b.git`. Undefined for a local path or `file://` URL.
 */
export function remoteHost(url: string): string | undefined {
  const trimmed = url.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\/([^/]*)/i.exec(trimmed);
  if (withScheme) {
    if (/^file:/i.test(trimmed)) {
      return undefined;
    }
    const authority = (withScheme[1] ?? '').replace(/^.*@/, '');
    const host = authority.startsWith('[')
      ? authority.slice(1, authority.indexOf(']'))
      : authority.replace(/:\d*$/, '');
    return host || undefined;
  }
  // scp-like `[user@]host:path`; a colon after a slash is a local path.
  const scp = /^(?:[^@/]+@)?([^:/\\]+):(?!\/\/)/.exec(trimmed);
  if (scp && !/^[a-z]$/i.test(scp[1] ?? '')) {
    return scp[1];
  }
  return undefined;
}

/**
 * A remote's address as messages show it, without a password or token:
 * `https://user:token@host/a.git` shows as `https://host/a.git`.
 */
export function displayUrl(url: string): string {
  const trimmed = url.trim();
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/]*@/i, '$1')
    : trimmed;
}

/**
 * The workspace-state key that remembers "yes, send" for a project, a push
 * address (without credentials) and a remote branch.
 */
export function sendConsentKey(
  projectKey: string,
  pushUrl: string,
  remoteRef: string,
): string {
  return `scribbler.git.sendWholeRepository:${JSON.stringify([projectKey, displayUrl(pushUrl), remoteRef])}`;
}

/** What a remote is called in messages: its host, else "the server". */
export function serverName(url: string): string {
  return remoteHost(url) ?? 'the server';
}
