import { describe, expect, it } from 'vitest';
import { gitEnvironment, TEST_GIT_ENV } from './env';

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
