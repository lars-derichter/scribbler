import { describe, expect, it } from 'vitest';
import {
  gitEnvironment,
  githubAuthEnv,
  gitSubcommand,
  isGitHubHttps,
  signInEnv,
  TEST_GIT_ENV,
} from './env';

describe('gitEnvironment', () => {
  const parent = {
    PATH: '/usr/bin',
    HOME: '/home/writer',
    SSH_AUTH_SOCK: '/tmp/agent',
    GIT_DIR: '/elsewhere/.git',
    GIT_WORK_TREE: '/elsewhere',
    GIT_INDEX_FILE: '/elsewhere/index',
    GIT_OBJECT_DIRECTORY: '/elsewhere/objects',
    GIT_ALTERNATE_OBJECT_DIRECTORIES: '/elsewhere/alt',
    GIT_CONFIG_GLOBAL: '/elsewhere/config',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'core.fsmonitor',
    GIT_CONFIG_VALUE_0: 'touch /tmp/pwned',
    GIT_CEILING_DIRECTORIES: '/',
    GIT_TERMINAL_PROMPT: '1',
    git_dir: '/lowercase/.git',
    GIT_SSH_COMMAND: 'ssh -i ~/.ssh/book',
    UNSET: undefined,
  };

  it('drops every GIT_ variable but the ssh client, and turns prompts off', () => {
    expect(gitEnvironment(parent)).toEqual({
      PATH: '/usr/bin',
      HOME: '/home/writer',
      SSH_AUTH_SOCK: '/tmp/agent',
      GIT_SSH_COMMAND: 'ssh -i ~/.ssh/book',
      GIT_TERMINAL_PROMPT: '0',
    });
  });

  it('adds the command’s own variables last', () => {
    const env = gitEnvironment(parent, {
      GIT_INDEX_FILE: '/tmp/scribbles/index',
      GIT_CEILING_DIRECTORIES: '/home/writer',
    });
    expect(env.GIT_INDEX_FILE).toBe('/tmp/scribbles/index');
    expect(env.GIT_CEILING_DIRECTORIES).toBe('/home/writer');
    expect(env.GIT_DIR).toBeUndefined();
  });

  it('keeps the test isolation only when asked', () => {
    const env = gitEnvironment(parent, {}, TEST_GIT_ENV);
    expect(env.GIT_CONFIG_GLOBAL).toBe('/elsewhere/config');
    expect(env.GIT_CONFIG_NOSYSTEM).toBe('1');
    expect(env.GIT_CONFIG_KEY_0).toBeUndefined();
    expect(env.GIT_DIR).toBeUndefined();
  });
});

describe('the GitHub sign-in', () => {
  const token = 'gho_abc123';
  const hooksPath = '/storage/no-hooks';
  const header = `Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`;

  it('is a header scoped to github.com, with hooks turned off', () => {
    expect(githubAuthEnv(token, { hooksPath })).toEqual({
      GIT_CONFIG_COUNT: '2',
      GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
      GIT_CONFIG_VALUE_0: header,
      GIT_CONFIG_KEY_1: 'core.hooksPath',
      GIT_CONFIG_VALUE_1: hooksPath,
    });
  });

  it('goes only to GitHub https addresses without credentials or a port', () => {
    for (const url of [
      'https://github.com/writer/novel.git',
      'HTTPS://GitHub.com/writer/novel',
    ]) {
      expect(isGitHubHttps(url)).toBe(true);
    }
    for (const url of [
      'http://github.com/writer/novel.git',
      'https://writer@github.com/writer/novel.git',
      'https://x:y@github.com/writer/novel.git',
      'https://github.com:8443/writer/novel.git',
      'https://github.com.evil.example/writer/novel.git',
      'https://evil.example/github.com/novel.git',
      'https://gist.github.com/writer/1.git',
      'git@github.com:writer/novel.git',
      'ssh://git@github.com/writer/novel.git',
      '/home/writer/github.com/novel.git',
      'https://github.com/',
      'https://github.com/writer novel',
      '',
    ]) {
      expect(isGitHubHttps(url), url).toBe(false);
    }
  });

  const allowed = {
    version: [2, 31, 0],
    token,
    hooksPath,
  };
  const marked = { network: true, signIn: 'github' };

  it('signs in a marked network command', () => {
    for (const args of [
      ['push', '--porcelain', 'origin', 'abc:refs/heads/main'],
      ['fetch', '--quiet', 'origin'],
      ['ls-remote', '--', 'https://github.com/a/b.git'],
      ['clone', '--quiet', '--', 'https://github.com/a/b.git', '/x'],
      ['-c', 'x=y', 'push', 'origin'],
    ]) {
      expect(signInEnv(args, marked, allowed), args.join(' ')).toEqual(
        githubAuthEnv(token, { hooksPath }),
      );
    }
  });

  it('never signs in anything else', () => {
    const push = ['push', 'origin'];
    expect(signInEnv(push, { network: true }, allowed)).toBeUndefined();
    expect(signInEnv(push, { signIn: 'github' }, allowed)).toBeUndefined();
    expect(
      signInEnv(push, { network: true, signIn: 'gitlab' }, allowed),
    ).toBeUndefined();
    for (const args of [
      ['merge', '--ff-only'],
      ['checkout', '-f', 'HEAD'],
      ['status'],
      ['-c', 'push', 'status'],
      [],
    ]) {
      expect(signInEnv(args, marked, allowed), args.join(' ')).toBeUndefined();
    }
  });

  it('needs git 2.31 for the variables that carry it', () => {
    const push = ['push', 'origin'];
    expect(
      signInEnv(push, marked, { ...allowed, version: [2, 30, 9] }),
    ).toBeUndefined();
    expect(
      signInEnv(push, marked, { ...allowed, version: undefined }),
    ).toBeUndefined();
    expect(
      signInEnv(push, marked, { ...allowed, version: [3, 0, 0] }),
    ).toBeDefined();
  });

  it('refuses a missing token or one that could break the header', () => {
    const push = ['push', 'origin'];
    for (const bad of [undefined, '', 'a b', 'a\r\nX-Evil: 1', 'tökén']) {
      expect(
        signInEnv(push, marked, { ...allowed, token: bad }),
        String(bad),
      ).toBeUndefined();
    }
  });

  it('reads the command after -c options', () => {
    expect(gitSubcommand(['-c', 'a=b', '-c', 'c=d', 'fetch'])).toBe('fetch');
    expect(gitSubcommand(['-c'])).toBe('');
  });
});
