import {
  chmodSync,
  existsSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { promises as fs } from 'node:fs';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { githubAuthEnv, gitSubcommand } from './env';
import {
  GitProject,
  identityEmailProblem,
  identityNameProblem,
  REFUSALS,
  repositoryScope,
} from './project';
import {
  GitIncomplete,
  type GitResult,
  type GitRunner,
  GitRefusal,
  GitSpawnError,
} from './runner';
import {
  cleanup,
  git,
  manifest,
  nodeHost,
  nodeRunner,
  repoWith,
  tempFolder,
  writeFiles,
} from './testkit';

// Every test runs dozens of git commands. Windows starts a process several
// times slower than Linux or macOS, so tests of 1 to 3 s there take 4 to 6 s
// on the Windows runner, past Vitest's default of 5 s. Elsewhere the
// default stays, so a test that slows down still shows.
if (process.platform === 'win32') {
  vi.setConfig({ testTimeout: 20_000 });
}

let root: string;

beforeEach(() => {
  root = tempFolder();
});

afterEach(() => {
  cleanup(root);
});

const book = (...parts: string[]) => join(root, 'book', ...parts);
const read = (path: string) => readFileSync(path, 'utf8');

/** A novel in `book/` next to code in `code/`. */
async function novelInCode(run?: GitRunner): Promise<GitProject> {
  return repoWith(
    root,
    {
      'book/scribbler.yaml': manifest([
        { id: 'aaaa', file: 'one.md' },
        { id: 'bbbb', file: 'two.md' },
      ]),
      'book/draft/one.md': '# One\n\nFirst words here.\n',
      'book/draft/two.md': '# Two\n\nSecond.\n',
      'code/main.c': 'int main;\n',
      'code/util.c': 'int util;\n',
    },
    'book',
    run,
  );
}

/** The state of everything outside the project: index entries and files. */
function outside(): string {
  return [
    git(root, 'diff', '--cached', '--', 'code'),
    git(root, 'diff', '--', 'code'),
    git(root, 'ls-files', '-s', '--', 'code'),
    read(join(root, 'code/main.c')),
    read(join(root, 'code/util.c')),
  ].join('\n---\n');
}

/** Subjects along the history, newest first. */
const subjects = () => git(root, 'log', '--format=%s').split('\n');

async function refusal(promise: Promise<unknown>): Promise<GitRefusal> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof GitRefusal) {
      return error;
    }
    throw error;
  }
  throw new Error('Expected a refusal');
}

describe('locating the repository', () => {
  it('finds the project as a subfolder of a larger repository', async () => {
    const project = await novelInCode();
    const location = await project.locate();
    expect(location?.prefix).toBe('book/');
    expect(location?.projectPath).toBe('book');
    expect(location?.gitDir).toMatch(/\.git$/);
    expect(await project.isWholeRepo()).toBe(false);
  });

  it('never uses a repository above the project folder unless allowed', async () => {
    const outer = await novelInCode();
    const project = new GitProject(nodeHost(), outer.folder);
    expect(await project.locate()).toBeUndefined();
    expect((await refusal(project.autosave())).reason).toBe('notRepo');
    expect(await project.outerRepository()).toBe(
      git(root, 'rev-parse', '--show-toplevel'),
    );
    project.useOuterRepository = true;
    expect((await project.locate())?.prefix).toBe('book/');
  });

  it('is not misled by a dotfiles repository that ignores everything', async () => {
    const home = await repoWith(root, {
      '.gitignore': '*\n!.gitignore\n',
    });
    await writeFiles(root, {
      'Documents/novel/scribbler.yaml': manifest([]),
    });
    const project = new GitProject(nodeHost(), join(root, 'Documents/novel'));
    expect(await project.locate()).toBeUndefined();
    await project.init();
    await project.savePoint('Start', '');
    expect(
      git(join(root, 'Documents/novel'), 'ls-tree', '--name-only', 'HEAD'),
    ).toBe('scribbler.yaml');
    expect(git(home.folder, 'log', '--format=%s')).toBe('First');
  });

  it('finds the project at the top of its repository', async () => {
    const project = await repoWith(root, { 'scribbler.yaml': manifest([]) });
    expect((await project.locate())?.projectPath).toBe('.');
    expect(await project.isWholeRepo()).toBe(true);
  });

  it('says when there is no repository', async () => {
    const project = new GitProject(nodeHost(), root);
    expect(await project.locate()).toBeUndefined();
    expect((await refusal(project.autosave())).reason).toBe('notRepo');
    const history = await project.history();
    expect(history.entries).toEqual([]);
  });

  it('refuses when git is missing or too old', async () => {
    const missing: GitRunner = () =>
      Promise.reject(new GitSpawnError('notFound', 'spawn git ENOENT'));
    const error = await refusal(
      new GitProject(nodeHost(missing), root).locate(),
    );
    expect(error.reason).toBe('notInstalled');
    expect(error.message).toBe(REFUSALS.notInstalled);

    const old: GitRunner = () =>
      Promise.resolve({ stdout: 'git version 2.20.1\n', stderr: '', code: 0 });
    const tooOld = await refusal(new GitProject(nodeHost(old), root).locate());
    expect(tooOld.reason).toBe('tooOld');
    expect(tooOld.message).toContain('2.20.1');

    const broken: GitRunner = () =>
      Promise.resolve({ stdout: '', stderr: 'boom', code: 1 });
    expect(
      (await refusal(new GitProject(nodeHost(broken), root).locate())).reason,
    ).toBe('notInstalled');

    const timeout: GitRunner = () =>
      Promise.reject(new GitSpawnError('timeout', 'timed out'));
    await expect(
      new GitProject(nodeHost(timeout), root).locate(),
    ).rejects.toThrow('timed out');
  });

  it('refuses, rather than offering a new repository, when git cannot tell', async () => {
    const project = await novelInCode();
    const run = nodeRunner();
    const dubious: GitRunner = (args, options) =>
      args[0] === 'rev-parse' && args[1] === '--show-toplevel'
        ? Promise.resolve({
            stdout: '',
            stderr: 'fatal: detected dubious ownership in repository',
            code: 128,
          })
        : run(args, options);
    const error = await refusal(
      new GitProject(nodeHost(dubious), project.folder).locate(),
    );
    expect(error.reason).toBe('error');
    expect(error.detail).toContain('dubious ownership');
  });
});

describe('autosave', () => {
  it('commits only the project folder and leaves everything else as it was', async () => {
    const project = await novelInCode();
    // The user's own work outside the project: one staged, one not.
    writeFileSync(join(root, 'code/main.c'), 'int main = 1;\n');
    git(root, 'add', 'code/main.c');
    writeFileSync(join(root, 'code/main.c'), 'int main = 2;\n');
    writeFileSync(join(root, 'code/util.c'), 'int util = 3;\n');
    const before = outside();

    await writeFiles(root, {
      'book/draft/one.md': '# One\n\nMore words now.\n',
      'book/draft/three.md': '# Three\n',
    });
    await fs.rm(book('draft/two.md'));
    const result = await project.autosave();

    expect(result?.indexSynced).toBe(true);
    expect(subjects()[0]).toBe('Autosave');
    expect(
      git(
        root,
        'log',
        '-1',
        '--format=%(trailers:key=Scribbler-Autosave,valueonly)',
      ),
    ).toBe('book');
    expect(
      git(root, 'show', '--name-status', '--format=', 'HEAD').split('\n'),
    ).toEqual([
      'M\tbook/draft/one.md',
      'A\tbook/draft/three.md',
      'D\tbook/draft/two.md',
    ]);
    expect(outside()).toBe(before);
    // The project is clean against the new commit, in the index too.
    expect(git(root, 'status', '--porcelain', '--', 'book')).toBe('');
    expect(await project.hasChanges()).toBe(false);
  });

  it('does nothing when nothing changed', async () => {
    const project = await novelInCode();
    writeFileSync(join(root, 'code/main.c'), 'changed outside\n');
    expect(await project.autosave()).toBeUndefined();
    expect(subjects()).toEqual(['First']);
  });

  it('does nothing when the only change is already committed in the index', async () => {
    const project = await novelInCode();
    // Staged and then undone on disk: status shows it, the tree is HEAD's.
    writeFileSync(book('draft/one.md'), 'staged\n');
    git(root, 'add', 'book/draft/one.md');
    writeFileSync(book('draft/one.md'), '# One\n\nFirst words here.\n');
    expect(await project.hasChanges()).toBe(true);
    expect(await project.autosave()).toBeUndefined();
  });

  it('commits the first files of a repository without commits', async () => {
    git(root, 'init', '-q', '-b', 'main');
    await writeFiles(root, { 'scribbler.yaml': manifest([]) });
    const project = new GitProject(nodeHost(), root);
    expect(await project.head()).toBeUndefined();
    expect(await project.autosave()).toBeDefined();
    expect(subjects()).toEqual(['Autosave']);
  });
});

describe('keeping the files in the history before a delete', () => {
  it('commits the files as a before-delete entry and returns it', async () => {
    const project = await novelInCode();
    writeFileSync(
      book('draft/two.md'),
      '# Two\n\nWritten after the save point.\n',
    );
    const kept = await project.keepInHistory("'Two'");
    expect(kept).toBe(git(root, 'rev-parse', 'HEAD'));
    expect(subjects()).toEqual(["Before deleting 'Two'", 'First']);
    expect(git(root, 'log', '-1', '--format=%B')).toBe(
      "Before deleting 'Two'\n\nScribbler-Before-Delete: book",
    );
    expect(git(root, 'show', `${kept}:book/draft/two.md`)).toBe(
      '# Two\n\nWritten after the save point.',
    );
    expect(git(root, 'status', '--porcelain', '--', 'book')).toBe('');
  });

  it('replaces the autosaves directly below it, as a save point does', async () => {
    const project = await novelInCode();
    writeFileSync(book('draft/two.md'), '# Two\n\nAutosaved.\n');
    await project.autosave();
    const kept = await project.keepInHistory('2 scribbles');
    expect(kept).toBe(git(root, 'rev-parse', 'HEAD'));
    expect(subjects()).toEqual(['Before deleting 2 scribbles', 'First']);
    expect(git(root, 'show', `${kept}:book/draft/two.md`)).toBe(
      '# Two\n\nAutosaved.',
    );
  });

  it('makes the entry even when nothing changed since the last commit', async () => {
    const project = await novelInCode();
    await project.savePoint('A', '');
    const kept = await project.keepInHistory("'Two'");
    expect(kept).toBe(git(root, 'rev-parse', 'HEAD'));
    expect(subjects()).toEqual(["Before deleting 'Two'", 'A', 'First']);
  });

  it('keeps the text through the next save point, restorable', async () => {
    const project = await novelInCode();
    await project.savePoint('A', '');
    await writeFiles(root, {
      'book/draft/storm.md': '# Storm\n\nFirst words.\n',
    });
    await project.autosave();
    writeFileSync(book('draft/storm.md'), '# Storm\n\nThe last words.\n');
    const kept = await project.keepInHistory("'Storm'");
    await fs.rm(book('draft/storm.md'));
    writeFileSync(book('draft/one.md'), '# One\n\nAfter the delete.\n');
    await project.autosave();

    const result = await project.savePoint('B', '');

    expect(result.squashed).toBe(1);
    expect(subjects()).toEqual(['B', "Before deleting 'Storm'", 'A', 'First']);
    expect(
      git(root, 'rev-list', '--first-parent', 'HEAD').split('\n'),
    ).toContain(kept);
    expect(git(root, 'show', `${kept}:book/draft/storm.md`)).toBe(
      '# Storm\n\nThe last words.',
    );

    const history = await project.history();
    expect(history.lastSavePoint?.name).toBe('B');
    expect(history.lastSaved?.name).toBe('B');
    const entry = history.entries.find((e) => e.sha === kept);
    expect(entry).toMatchObject({
      kind: 'beforeDelete',
      name: "Before deleting 'Storm'",
      description: '',
    });
    expect(entry?.autosaves).toEqual([]);
    expect(
      history.entries.filter((e) => e.kind === 'savePoint').map((e) => e.name),
    ).toEqual(['B', 'A']);

    // Later save points fold their own autosaves; none stays pinned.
    writeFileSync(book('draft/one.md'), '# One\n\nLater.\n');
    await project.autosave();
    await project.savePoint('C', '');
    expect(subjects()).toEqual([
      'C',
      'B',
      "Before deleting 'Storm'",
      'A',
      'First',
    ]);

    await project.restoreTo(kept, "Restored before deleting 'Storm'");
    expect(read(book('draft/storm.md'))).toBe('# Storm\n\nThe last words.\n');
  });

  it('is not a save point for Go Back', async () => {
    const project = await novelInCode();
    await project.savePoint('A', '');
    writeFileSync(book('draft/one.md'), '# One\n\nChanged.\n');
    await project.savePoint('B', '');
    await project.keepInHistory("'Two'");
    await fs.rm(book('draft/two.md'));
    const { undone, restoredTo } = await project.undoLastSavePoint();
    expect([undone, restoredTo]).toEqual(['B', 'A']);
  });

  it('is refused when git cannot write', async () => {
    const project = await novelInCode();
    writeFileSync(book('draft/two.md'), 'changed\n');
    writeFileSync(
      join(root, '.git/MERGE_HEAD'),
      git(root, 'rev-parse', 'HEAD'),
    );
    await expect(project.keepInHistory("'Two'")).rejects.toBeInstanceOf(
      GitRefusal,
    );
  });
});

describe('save points', () => {
  it('replaces a run of autosaves with one save point', async () => {
    const project = await novelInCode();
    const first = git(root, 'rev-parse', 'HEAD');
    for (const words of ['a', 'a b', 'a b c']) {
      writeFileSync(book('draft/one.md'), `# One\n\n${words}\n`);
      await project.autosave();
    }
    writeFileSync(book('draft/two.md'), '# Two\n\nPending words.\n');
    const tree = git(root, 'write-tree');

    const result = await project.savePoint(
      'Chapter 1',
      'Rewrote "one".\nAll of it.',
    );

    expect(result.squashed).toBe(3);
    expect(subjects()).toEqual(['Chapter 1', 'First']);
    expect(git(root, 'rev-parse', 'HEAD^')).toBe(first);
    expect(git(root, 'log', '-1', '--format=%B')).toBe(
      'Chapter 1\n\nRewrote "one".\nAll of it.\n\nScribbler-Save-Point: book',
    );
    // Everything on disk is in it, the pending change too.
    expect(git(root, 'status', '--porcelain')).toBe('');
    expect(git(root, 'rev-parse', 'HEAD^{tree}')).not.toBe(tree);
    expect(read(book('draft/two.md'))).toBe('# Two\n\nPending words.\n');
  });

  it('is a normal commit, even an empty one, without autosaves to replace', async () => {
    const project = await novelInCode();
    const result = await project.savePoint('Nothing new', '');
    expect(result.squashed).toBe(0);
    expect(subjects()).toEqual(['Nothing new', 'First']);
    expect(git(root, 'rev-parse', 'HEAD^{tree}')).toBe(
      git(root, 'rev-parse', 'HEAD^^{tree}'),
    );
  });

  it('leaves staged and unstaged work outside the project as it was', async () => {
    const project = await novelInCode();
    writeFileSync(book('draft/one.md'), 'a\n');
    await project.autosave();
    writeFileSync(join(root, 'code/util.c'), 'staged\n');
    git(root, 'add', 'code/util.c');
    writeFileSync(join(root, 'code/main.c'), 'unstaged\n');
    const before = outside();
    writeFileSync(book('draft/one.md'), 'a b\n');
    await project.savePoint('Done', '');
    expect(outside()).toBe(before);
    expect(git(root, 'show', '--name-only', '--format=', 'HEAD')).toBe(
      'book/draft/one.md',
    );
  });

  it('does not replace autosaves that are on a remote', async () => {
    const project = await novelInCode();
    const remote = join(root, '..', `${basename(root)}-remote.git`);
    git(root, 'init', '-q', '--bare', remote);
    try {
      git(root, 'remote', 'add', 'origin', remote);
      writeFileSync(book('draft/one.md'), 'a\n');
      await project.autosave();
      git(root, 'push', '-q', '-u', 'origin', 'main');
      writeFileSync(book('draft/one.md'), 'a b\n');
      await project.autosave();
      const result = await project.savePoint('Mine', '');
      expect(result.squashed).toBe(1);
      expect(subjects()).toEqual(['Mine', 'Autosave', 'First']);
    } finally {
      cleanup(remote);
    }
  });

  it('does not replace autosaves across a commit made outside Scribbler', async () => {
    const project = await novelInCode();
    writeFileSync(book('draft/one.md'), 'a\n');
    await project.autosave();
    writeFileSync(join(root, 'code/main.c'), 'x\n');
    git(root, 'commit', '-q', '-am', 'Code');
    writeFileSync(book('draft/one.md'), 'a b\n');
    await project.autosave();
    expect((await project.savePoint('SP', '')).squashed).toBe(1);
    expect(subjects()).toEqual(['SP', 'Code', 'Autosave', 'First']);
  });

  it('never replaces an amended or hand-written commit with the autosave trailer', async () => {
    const project = await novelInCode();
    await project.savePoint('Start', '');
    writeFileSync(book('draft/one.md'), 'one two\n');
    await project.autosave();
    // "Commit (Amend)" in another tool, with an outside change and a new
    // subject, keeping the trailer.
    writeFileSync(join(root, 'code/main.c'), 'int main(void);\n');
    git(root, 'add', 'code/main.c');
    git(
      root,
      'commit',
      '-q',
      '--amend',
      '-m',
      'Fix main signature\n\nScribbler-Autosave: book',
    );
    writeFileSync(book('draft/one.md'), 'one two three\n');
    await project.autosave();

    const result = await project.savePoint('Chapter', '');

    expect(result.squashed).toBe(1);
    expect(subjects()).toEqual([
      'Chapter',
      'Fix main signature',
      'Start',
      'First',
    ]);
  });

  it('never replaces an autosave message on a commit that changed files outside the project', async () => {
    const project = await novelInCode();
    await project.savePoint('Start', '');
    writeFileSync(book('draft/one.md'), 'one two\n');
    writeFileSync(join(root, 'code/main.c'), 'outside\n');
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'Autosave\n\nScribbler-Autosave: book');

    const result = await project.savePoint('Chapter', '');

    expect(result.squashed).toBe(0);
    expect(subjects()).toEqual(['Chapter', 'Autosave', 'Start', 'First']);
  });

  it("does not replace another project's autosaves", async () => {
    const project = await novelInCode();
    await writeFiles(root, { 'other/scribbler.yaml': manifest([]) });
    const other = new GitProject(nodeHost(), join(root, 'other'));
    other.useOuterRepository = true;
    writeFileSync(book('draft/one.md'), 'a\n');
    await project.autosave();
    await writeFiles(root, { 'other/draft/x.md': 'x\n' });
    await other.autosave();
    writeFileSync(book('draft/one.md'), 'a b\n');
    await project.autosave();
    expect((await project.savePoint('SP', '')).squashed).toBe(1);
    expect(subjects()).toEqual(['SP', 'Autosave', 'Autosave', 'First']);
    expect(
      git(
        root,
        'log',
        '-1',
        '--skip=1',
        '--format=%(trailers:key=Scribbler-Autosave,valueonly)',
      ),
    ).toBe('other');
  });

  it('does not replace autosaves across a merge', async () => {
    const project = await novelInCode();
    writeFileSync(book('draft/one.md'), 'a\n');
    await project.autosave();
    git(root, 'checkout', '-q', '-b', 'side', 'HEAD~1');
    writeFileSync(join(root, 'code/main.c'), 'side\n');
    git(root, 'commit', '-q', '-am', 'Side');
    git(root, 'checkout', '-q', 'main');
    git(root, 'merge', '-q', '--no-ff', '-m', 'Merge side', 'side');
    writeFileSync(book('draft/one.md'), 'a b\n');
    await project.autosave();
    expect((await project.savePoint('SP', '')).squashed).toBe(1);
    expect(
      git(root, 'log', '--first-parent', '--format=%s').split('\n'),
    ).toEqual(['SP', 'Merge side', 'Autosave', 'First']);
  });

  it('changes nothing when the history moved meanwhile', async () => {
    const run = nodeRunner();
    let sneak = false;
    const racing: GitRunner = async (args, options) => {
      if (sneak && args[0] === 'update-ref') {
        sneak = false;
        // Another program commits just before Scribbler swaps.
        const sneaky = git(
          root,
          'commit-tree',
          'HEAD^{tree}',
          '-p',
          'HEAD',
          '-m',
          'Sneaky',
        );
        git(root, 'update-ref', 'HEAD', sneaky);
      }
      return run(args, options);
    };
    const project = await novelInCode(racing);
    writeFileSync(book('draft/one.md'), 'a\n');
    git(root, 'add', 'book/draft/one.md');
    const status = git(root, 'status', '--porcelain');
    sneak = true;
    const error = await refusal(project.savePoint('Lost race', ''));
    expect(error.reason).toBe('moved');
    expect(error.message).toBe(REFUSALS.moved);
    expect(subjects()).toEqual(['Sneaky', 'First']);
    expect(git(root, 'status', '--porcelain')).toBe(status);
    expect(read(book('draft/one.md'))).toBe('a\n');
  });

  it('keeps names with quotes, newlines and non-ASCII', async () => {
    const project = await novelInCode();
    await project.savePoint(
      'Hoofdstuk "één"\nklaar',
      'Eerste regel\nTweede "regel"',
    );
    const history = await project.history();
    expect(history.lastSavePoint?.name).toBe('Hoofdstuk "één" klaar');
    expect(history.lastSavePoint?.description).toBe(
      'Eerste regel\nTweede "regel"',
    );
  });
});

describe('ignored project files', () => {
  it('refuses a save point or an autosave that would leave them out', async () => {
    const project = await novelInCode();
    project.requiredFiles = () => [
      'scribbler.yaml',
      'draft/one.md',
      'draft/new.md',
      'draft/also.md',
    ];
    await writeFiles(root, {
      '.gitignore':
        'book/draft/new.md\nbook/draft/also.md\nbook/draft/one.md\n',
      'book/draft/new.md': 'new\n',
      'book/draft/also.md': 'also\n',
    });
    const head = git(root, 'rev-parse', 'HEAD');

    const refused = await refusal(project.savePoint('Chapter', ''));
    expect(refused.reason).toBe('ignoredFiles');
    // one.md is tracked, so its ignore line does not apply.
    expect(refused.message).toMatch(
      /^'draft\/new\.md' and 1 more of the project's files are ignored/,
    );
    writeFileSync(book('draft/one.md'), 'changed\n');
    expect((await refusal(project.autosave())).reason).toBe('ignoredFiles');
    expect(git(root, 'rev-parse', 'HEAD')).toBe(head);

    await fs.rm(join(root, '.gitignore'));
    expect((await project.savePoint('Chapter', '')).sha).toBeDefined();
  });

  it('is fine with ignored files the project does not need', async () => {
    const project = await novelInCode();
    project.requiredFiles = () => ['scribbler.yaml', 'draft/one.md'];
    await writeFiles(root, {
      '.gitignore': 'book/build/\n',
      'book/build/out.docx': 'export',
    });
    await project.savePoint('Chapter', '');
    expect(
      git(root, 'ls-tree', '-r', '--name-only', 'HEAD', 'book'),
    ).not.toContain('build');
  });
});

describe('preconditions', () => {
  it('refuses on a detached HEAD', async () => {
    const project = await novelInCode();
    git(root, 'checkout', '-q', '--detach');
    const error = await refusal(project.savePoint('x', ''));
    expect(error.reason).toBe('detached');
    expect(error.message).not.toMatch(/HEAD|branch|commit/);
  });

  it('refuses during a merge, rebase, cherry-pick or revert', async () => {
    const project = await novelInCode();
    for (const name of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD']) {
      const file = join(root, '.git', name);
      writeFileSync(file, `${git(root, 'rev-parse', 'HEAD')}\n`);
      const error = await refusal(project.autosave());
      expect(error.reason).toBe('inProgress');
      expect(error.detail).toContain(name);
      await fs.rm(file);
    }
    await fs.mkdir(join(root, '.git', 'rebase-merge'));
    expect((await refusal(project.restoreTo('HEAD', 'x'))).reason).toBe(
      'inProgress',
    );
  });

  it('refuses without a name and email', async () => {
    const noIdentity = nodeRunner({
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
    });
    const project = await novelInCode(noIdentity);
    writeFileSync(book('draft/one.md'), 'a\n');
    const error = await refusal(project.autosave());
    expect(error.reason).toBe('noIdentity');
    expect(error.message).toBe(REFUSALS.noIdentity);
    expect(subjects()).toEqual(['First']);
  });

  it('accepts a name and email from the repository config', async () => {
    const project = await novelInCode(
      nodeRunner({ GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }),
    );
    git(root, 'config', 'user.name', 'Repo Writer');
    git(root, 'config', 'user.email', 'repo@example.com');
    expect(await project.hasIdentity()).toBe(true);
    expect(await project.userName()).toBe('Repo Writer');
    await project.savePoint('Mine', '');
    expect(git(root, 'log', '-1', '--format=%an')).toBe('Repo Writer');
  });

  it('has no user name when git has none', async () => {
    const project = await novelInCode(
      nodeRunner({ GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }),
    );
    expect(await project.userName()).toBeUndefined();
  });
});

describe('restore and undo', () => {
  async function withSavePoints(): Promise<GitProject> {
    const project = await novelInCode();
    await project.savePoint('Start', '');
    writeFileSync(book('draft/one.md'), '# One\n\nChanged.\n');
    await writeFiles(root, { 'book/draft/new.md': '# New\n' });
    await fs.rm(book('draft/two.md'));
    await project.savePoint('Second', '');
    return project;
  }

  it('restores the project to a save point as a new commit', async () => {
    const project = await withSavePoints();
    writeFileSync(join(root, 'code/main.c'), 'outside, unstaged\n');
    writeFileSync(join(root, 'code/util.c'), 'outside, staged\n');
    git(root, 'add', 'code/util.c');
    const before = outside();
    await writeFiles(root, { 'book/draft/pending.md': 'not saved yet\n' });
    const start = (await project.history()).entries.find(
      (e) => e.name === 'Start',
    );

    const result = await project.restoreTo(
      start?.sha ?? '',
      'Restored "Start"',
    );

    expect(result).toMatchObject({ kind: 'restored', captured: true });
    expect(
      git(
        root,
        'log',
        '-1',
        '--format=%(trailers:key=Scribbler-Save-Point,valueonly)',
      ),
    ).toBe('book');
    expect(subjects()).toEqual([
      'Restored "Start"',
      'Autosave',
      'Second',
      'Start',
      'First',
    ]);
    expect(read(book('draft/one.md'))).toBe('# One\n\nFirst words here.\n');
    expect(read(book('draft/two.md'))).toBe('# Two\n\nSecond.\n');
    expect(existsSync(book('draft/new.md'))).toBe(false);
    expect(existsSync(book('draft/pending.md'))).toBe(false);
    // The pending file is kept in the autosave below.
    expect(git(root, 'show', 'HEAD^:book/draft/pending.md')).toBe(
      'not saved yet',
    );
    expect(outside()).toBe(before);
    expect(git(root, 'status', '--porcelain', '--', 'book')).toBe('');
  });

  it('says when the project already matches', async () => {
    const project = await withSavePoints();
    const head = git(root, 'rev-parse', 'HEAD');
    expect(await project.restoreTo(head, 'Restored')).toEqual({
      kind: 'unchanged',
    });
    expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
  });

  it('restores a project at the top of its repository', async () => {
    const project = await repoWith(root, {
      'scribbler.yaml': manifest([{ id: 'aaaa', file: 'a.md' }]),
      'draft/a.md': 'one\n',
    });
    await project.savePoint('Start', '');
    const start = git(root, 'rev-parse', 'HEAD');
    await writeFiles(root, { 'draft/a.md': 'two\n', 'draft/b.md': 'b\n' });
    await project.restoreTo(start, 'Restored "Start"');
    expect(read(join(root, 'draft/a.md'))).toBe('one\n');
    expect(existsSync(join(root, 'draft/b.md'))).toBe(false);
  });

  /**
   * After a restore, the export records in `at` are as they were on disk
   * before it (Restore Project to Save Point and Go Back alike).
   */
  async function keepsRecords(project: GitProject, at: string) {
    const record = (name: string) => `${at}.scribbler/exports/${name}.json`;
    await writeFiles(root, { [record('old')]: '{"old":1}' });
    await project.savePoint('Start', '');
    const start = git(root, 'rev-parse', 'HEAD');
    // After the save point: an export, and the old record changed.
    await writeFiles(root, {
      [record('new')]: '{"new":1}',
      [record('old')]: '{"old":2}',
      [`${at}draft/one.md`]: 'changed\n',
    });
    await project.savePoint('Exported', '');
    await project.restoreTo(start, 'Restored "Start"');
    expect(read(join(root, record('new')))).toBe('{"new":1}');
    expect(read(join(root, record('old')))).toBe('{"old":2}');
    expect(read(join(root, `${at}draft/one.md`))).not.toBe('changed\n');
    expect(git(root, 'status', '--porcelain')).toBe('');
    // A record removed since stays removed.
    await fs.rm(join(root, record('new')));
    await project.restoreTo(start, 'Restored "Start" again');
    expect(existsSync(join(root, record('new')))).toBe(false);
  }

  it('leaves the export records as they are on disk', async () => {
    const project = await repoWith(root, {
      'scribbler.yaml': manifest([{ id: 'aaaa', file: 'one.md' }]),
      'draft/one.md': 'one\n',
    });
    await keepsRecords(project, '');
  });

  it('leaves the export records as they are, in a folder of a repository', async () => {
    await keepsRecords(await novelInCode(), 'book/');
  });

  it('keeps ignored files that are not in the way', async () => {
    const project = await novelInCode();
    await writeFiles(root, { '.gitignore': 'book/build/\n' });
    await project.savePoint('Start', '');
    const start = git(root, 'rev-parse', 'HEAD');
    await writeFiles(root, {
      'book/build/out.docx': 'export',
      'book/draft/three.md': 'three\n',
    });
    await project.savePoint('Three', '');
    await project.restoreTo(start, 'Restored "Start"');
    expect(read(book('build/out.docx'))).toBe('export');
    expect(existsSync(book('draft/three.md'))).toBe(false);
  });

  /**
   * A save point "With notes" holding `paths`, then a history where they
   * are gone and ignored, and ignored files on disk at `ignoredFiles`.
   */
  async function ignoredLater(
    paths: Record<string, string>,
    ignore: string,
    ignoredFiles: Record<string, string>,
  ): Promise<{ project: GitProject; withNotes: string }> {
    const project = await novelInCode();
    await writeFiles(root, paths);
    await project.savePoint('With notes', '');
    const withNotes = git(root, 'rev-parse', 'HEAD');
    git(root, 'rm', '-r', '-q', '--', ...Object.keys(paths));
    await writeFiles(root, { '.gitignore': ignore });
    git(root, 'add', '.gitignore');
    git(root, 'commit', '-q', '-m', 'Ignore notes');
    await writeFiles(root, ignoredFiles);
    return { project, withNotes };
  }

  it.each<{
    what: string;
    paths: Record<string, string>;
    ignore: string;
    ignored: Record<string, string>;
    named: string;
  }>([
    {
      what: 'a file where the save point has a file',
      paths: { 'book/notes.txt': 'tracked\n' },
      ignore: 'book/notes.txt\n',
      ignored: { 'book/notes.txt': 'PRIVATE\n' },
      named: "'notes.txt'",
    },
    {
      what: 'a file where the save point has a folder',
      paths: { 'book/notes/a.md': 'tracked\n' },
      ignore: 'book/notes\n',
      ignored: { 'book/notes': 'PRIVATE\n' },
      named: "'notes'",
    },
    {
      what: 'a file inside an ignored folder where the save point has one',
      paths: { 'book/build/keep.md': 'tracked\n' },
      ignore: 'book/build/\n',
      ignored: {
        'book/build/keep.md': 'PRIVATE\n',
        'book/build/other.md': 'other\n',
      },
      named: "'build/keep.md'",
    },
    {
      what: 'a folder of ignored files where the save point has a file',
      paths: { 'book/cache': 'tracked\n' },
      ignore: 'book/cache\n',
      ignored: { 'book/cache/a.txt': 'PRIVATE\n' },
      named: "'cache/a.txt'",
    },
  ])(
    'refuses, changing nothing, when an ignored file is in the way: $what',
    async ({ paths, ignore, ignored, named }) => {
      const { project, withNotes } = await ignoredLater(paths, ignore, ignored);
      writeFileSync(book('draft/one.md'), 'not in the history yet\n');
      const head = git(root, 'rev-parse', 'HEAD');
      const status = git(root, 'status', '--porcelain', '--ignored');

      const refused = await refusal(
        project.restoreTo(withNotes, 'Restored "With notes"'),
      );

      expect(refused.reason).toBe('ignoredInTheWay');
      expect(refused.message).toContain(named);
      expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
      expect(git(root, 'status', '--porcelain', '--ignored')).toBe(status);
      for (const [path, text] of Object.entries(ignored)) {
        expect(read(join(root, path))).toBe(text);
      }
      expect(read(book('draft/one.md'))).toBe('not in the history yet\n');
    },
  );

  it('refuses a commit that does not hold the project', async () => {
    const project = await novelInCode();
    git(root, 'commit', '-q', '--allow-empty', '-m', 'x');
    const orphan = git(
      root,
      'commit-tree',
      git(root, 'rev-parse', 'HEAD:code'),
      '-m',
      'only code',
    );
    expect((await refusal(project.restoreTo(orphan, 'R'))).reason).toBe(
      'notInSavePoint',
    );
  });

  it('keeps a file saved during the restore, and the history as it was', async () => {
    const run = nodeRunner();
    let typist = false;
    const racing: GitRunner = async (args, options) => {
      if (typist && args[0] === 'read-tree' && args[1] === '-m') {
        typist = false;
        writeFileSync(book('draft/one.md'), 'Saved at the last moment.\n');
      }
      return run(args, options);
    };
    const project = await novelInCode(racing);
    await project.savePoint('Start', '');
    const start = git(root, 'rev-parse', 'HEAD');
    writeFileSync(book('draft/one.md'), 'Later.\n');
    await project.savePoint('Later', '');
    const later = git(root, 'rev-parse', 'HEAD');
    typist = true;
    await expect(project.restoreTo(start, 'R')).rejects.toThrow(/read-tree/);
    expect(read(book('draft/one.md'))).toBe('Saved at the last moment.\n');
    expect(git(root, 'rev-parse', 'HEAD')).toBe(later);
  });

  /** A project whose runner fails `read-tree -m` once `failing` is set. */
  async function failingRestore(
    rollback: (
      args: readonly string[],
      calls: readonly string[][],
    ) => GitResult | undefined,
  ) {
    const run = nodeRunner();
    const calls: string[][] = [];
    let failing = false;
    const runner: GitRunner = async (args, options) => {
      if (failing) {
        calls.push([...args]);
        if (args[0] === 'read-tree' && args[1] === '-m') {
          return { stdout: '', stderr: 'error: disk full', code: 128 };
        }
        const answer = rollback(args, calls);
        if (answer) {
          return answer;
        }
      }
      return run(args, options);
    };
    const project = await novelInCode(runner);
    await project.savePoint('Start', '');
    const start = git(root, 'rev-parse', 'HEAD');
    writeFileSync(book('draft/one.md'), 'Later.\n');
    await project.savePoint('Later', '');
    const later = git(root, 'rev-parse', 'HEAD');
    writeFileSync(book('draft/one.md'), 'Not in the history yet.\n');
    failing = true;
    return { project, start, later, calls };
  }

  it('puts the branch back when a restore fails, retrying a locked index', async () => {
    let locked = true;
    const { project, start, calls } = await failingRestore((args, seen) => {
      const rollingBack = seen.some(
        (call) => call[0] === 'read-tree' && call[1] === '-m',
      );
      if (args[0] === 'reset' && rollingBack && locked) {
        locked = false;
        return {
          stdout: '',
          stderr: "fatal: Unable to create '.git/index.lock': File exists.",
          code: 128,
        };
      }
      return undefined;
    });
    await expect(project.restoreTo(start, 'R')).rejects.toThrow(/read-tree/);
    // The branch is at the autosave of the text that was not in history.
    expect(subjects().slice(0, 2)).toEqual(['Autosave', 'Later']);
    expect(git(root, 'show', 'HEAD:book/draft/one.md')).toBe(
      'Not in the history yet.',
    );
    expect(read(book('draft/one.md'))).toBe('Not in the history yet.\n');
    // One reset before the read-tree, two (one locked) in the rollback.
    expect(calls.filter((args) => args[0] === 'reset')).toHaveLength(3);
    expect(git(root, 'status', '--porcelain', '--', 'book')).toBe('');
  });

  it('says what state things are in when the branch cannot be put back', async () => {
    const { project, start, later } = await failingRestore((args) =>
      args[0] === 'update-ref' && !args.includes('-m')
        ? { stdout: '', stderr: 'fatal: cannot lock ref', code: 128 }
        : undefined,
    );
    const error = await project.restoreTo(start, 'R').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GitIncomplete);
    const restore = git(root, 'rev-parse', 'HEAD');
    const base = git(root, 'rev-parse', 'HEAD^');
    expect(base).not.toBe(later);
    expect(git(root, 'show', `${base}:book/draft/one.md`)).toBe(
      'Not in the history yet.',
    );
    const message = (error as Error).message;
    expect(message).toContain(
      "The branch 'main' points to the restore that failed, not to your text.",
    );
    // The entry is named as the Save Points view shows it, not by sha.
    expect(message).toMatch(
      /Your text from before the restore is in the autosave of .+ in the Save Points view: restore it to get back to it\.$/,
    );
    expect(message).not.toContain(restore.slice(0, 7));
    expect(message).not.toContain(base.slice(0, 7));
    expect((error as GitIncomplete).detail).toContain('cannot lock ref');
    expect((error as GitIncomplete).detail).toContain(base);
  });

  it('says so when the index cannot be put back', async () => {
    const calls: string[][] = [];
    const { project, start } = await failingRestore((args) => {
      calls.push([...args]);
      return args[0] === 'reset' &&
        calls.some((call) => call[0] === 'read-tree')
        ? { stdout: '', stderr: 'fatal: broken index', code: 128 }
        : undefined;
    });
    const error = await project.restoreTo(start, 'R').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GitIncomplete);
    const base = git(root, 'rev-parse', 'HEAD');
    const message = (error as Error).message;
    expect(message).toContain("'main' is back where it was");
    expect(message).toContain('so the git status command may show changes');
    expect(message).not.toContain('`');
    expect(message).toContain('is in the autosave of ');
    expect(message).not.toContain(base.slice(0, 7));
  });

  it('refuses to move a branch HEAD no longer points to', async () => {
    const run = nodeRunner();
    let switchBranch = false;
    const runner: GitRunner = async (args, options) => {
      if (switchBranch && args[0] === 'write-tree') {
        switchBranch = false;
        git(root, 'branch', 'other');
        git(root, 'symbolic-ref', 'HEAD', 'refs/heads/other');
      }
      return run(args, options);
    };
    const project = await novelInCode(runner);
    await project.savePoint('Start', '');
    const start = git(root, 'rev-parse', 'HEAD');
    writeFileSync(book('draft/one.md'), 'Later.\n');
    await project.savePoint('Later', '');
    const later = git(root, 'rev-parse', 'HEAD');
    switchBranch = true;
    expect((await refusal(project.restoreTo(start, 'R'))).reason).toBe('moved');
    expect(git(root, 'rev-parse', 'main')).toBe(later);
    expect(git(root, 'rev-parse', 'other')).toBe(later);
    expect(read(book('draft/one.md'))).toBe('Later.\n');
  });

  it('undoes the last save point, keeping it in the history', async () => {
    const project = await withSavePoints();
    await writeFiles(root, { 'book/draft/one.md': 'pending\n' });
    const result = await project.undoLastSavePoint();
    expect(result.undone).toBe('Second');
    expect(result.restoredTo).toBe('Start');
    expect(subjects().slice(0, 3)).toEqual([
      "Back to 'Start'",
      'Autosave',
      'Second',
    ]);
    expect(read(book('draft/one.md'))).toBe('# One\n\nFirst words here.\n');
    expect(existsSync(book('draft/new.md'))).toBe(false);
    // Going back again brings the last save point back.
    const again = await project.undoLastSavePoint();
    expect(again.undone).toBe("Back to 'Start'");
    expect(again.restoredTo).toBe('Second');
    expect(read(book('draft/one.md'))).toBe('# One\n\nChanged.\n');
  });

  it('refuses to undo without an earlier save point', async () => {
    const project = await novelInCode();
    expect((await refusal(project.undoLastSavePoint())).reason).toBe(
      'noEarlierSavePoint',
    );
    await project.savePoint('Only one', '');
    const error = await refusal(project.undoLastSavePoint());
    expect(error.message).toBe(REFUSALS.noEarlierSavePoint);
  });

  it('refuses to restore before the first commit', async () => {
    git(root, 'init', '-q', '-b', 'main');
    const project = new GitProject(nodeHost(), root);
    expect((await refusal(project.restoreTo('HEAD', 'x'))).reason).toBe(
      'unbornHead',
    );
  });
});

describe('a folder with a repository of its own', () => {
  it('is no change of the project, before and after its first autosave', async () => {
    const project = await novelInCode();
    await project.savePoint('Start', '');
    const research = book('research');
    await writeFiles(root, { 'book/research/a.md': 'a\n' });
    git(research, 'init', '-q', '-b', 'main');
    git(research, 'add', '-A');
    git(research, 'commit', '-q', '-m', 'r');

    expect(await project.status()).toEqual([]);
    expect((await project.changes()).nested).toEqual(['book/research']);
    expect(await project.autosave()).toBeUndefined();

    // Once the repository holds the folder, its new files still don't count.
    git(root, 'add', 'book/research');
    git(root, 'commit', '-q', '-m', 'Research link');
    writeFileSync(join(research, 'b.md'), 'b\n');
    expect(await project.status()).toEqual([]);
    expect((await project.changes()).nested).toEqual(['book/research']);
  });
});

describe('a moved project', () => {
  it('says where its earlier save points were, and never commits the old folder going', async () => {
    const project = await novelInCode();
    await project.savePoint('Start', '');
    writeFileSync(book('draft/one.md'), 'one two three\n');
    await project.savePoint('Chapter 1', '');
    await fs.rename(book(), join(root, 'My Novel'));
    const moved = new GitProject(nodeHost(), join(root, 'My Novel'));
    moved.useOuterRepository = true;

    const history = await moved.history();
    expect(history.entries).toEqual([]);
    expect(history.movedFrom).toBe('book');

    await moved.savePoint('After the move', '');
    expect((await moved.history()).movedFrom).toBeUndefined();
    expect(
      git(root, 'ls-tree', '-r', '--name-only', 'HEAD', '--', 'book'),
    ).toContain('book/scribbler.yaml');
  });

  it('is not confused by another project that is still there', async () => {
    const project = await novelInCode();
    await project.savePoint('Start', '');
    await writeFiles(root, { 'other/scribbler.yaml': manifest([]) });
    const other = new GitProject(nodeHost(), join(root, 'other'));
    other.useOuterRepository = true;
    expect((await other.history()).movedFrom).toBeUndefined();
  });
});

describe('versions and words', () => {
  it('finds a scribble by id across a rename', async () => {
    const project = await novelInCode();
    await project.savePoint('Start', '');
    const start = git(root, 'rev-parse', 'HEAD');
    await fs.rename(book('draft/one.md'), book('draft/renamed.md'));
    writeFileSync(book('draft/renamed.md'), '# Renamed\n\nNew text.\n');
    writeFileSync(
      book('scribbler.yaml'),
      manifest([
        { id: 'aaaa', file: 'renamed.md' },
        { id: 'bbbb', file: 'two.md' },
      ]),
    );
    await project.savePoint('Renamed', '');
    const renamed = git(root, 'rev-parse', 'HEAD');
    const versions = await project.scribbleVersions('aaaa', [
      renamed,
      start,
      'f'.repeat(40),
    ]);
    expect(versions.get(start)).toEqual({
      path: 'book/draft/one.md',
      text: '# One\n\nFirst words here.\n',
      utf8: true,
    });
    expect(versions.get(renamed)?.path).toBe('book/draft/renamed.md');
    expect(versions.size).toBe(2);
    expect((await project.scribbleVersions('zzzz', [start])).size).toBe(0);
  });

  it('marks a version that is not UTF-8', async () => {
    const project = await novelInCode();
    writeFileSync(book('draft/one.md'), Buffer.from([0x23, 0x20, 0xff, 0x0a]));
    await project.savePoint('Latin', '');
    const head = git(root, 'rev-parse', 'HEAD');
    const version = (await project.scribbleVersions('aaaa', [head])).get(head);
    expect(version?.utf8).toBe(false);
    expect(version?.text).toBe('# �\n');
    expect((await project.fileAt(head, 'book/draft/one.md'))?.utf8).toBe(false);
    expect(await project.fileAt(head, 'book/draft/none.md')).toBeUndefined();
    expect((await project.fileAt(head, 'book/draft/two.md'))?.text).toBe(
      '# Two\n\nSecond.\n',
    );
  });

  it('counts the words of the project in a commit, without the trash', async () => {
    const project = await repoWith(
      root,
      {
        'book/scribbler.yaml': manifest(
          [
            { id: 'aaaa', file: 'one.md' },
            { id: 'cccc', file: 'missing.md' },
          ],
          [{ id: 'tttt', file: 'gone.md' }],
        ),
        'book/draft/one.md': '---\ntitle: x\n---\n# One\n\nThree more words.\n',
        'book/trash/gone.md': 'these words do not count\n',
      },
      'book',
    );
    const head = git(root, 'rev-parse', 'HEAD');
    expect(await project.commitWords(head)).toBe(4);
    writeFileSync(book('scribbler.yaml'), 'not: [a valid manifest\n');
    git(root, 'commit', '-q', '-am', 'Broken');
    expect(await project.commitWords(git(root, 'rev-parse', 'HEAD'))).toBe(0);
  });

  it('counts only the sections in the word count in a commit', async () => {
    const withNotes = (extra: string) => `version: 1
title: Test
${extra}sections:
  - { id: draft, title: Draft, folder: draft, children: [{ id: aaaa, file: one.md }] }
  - { id: notes, title: Notes, folder: notes, children: [{ id: nnnn, file: idea.md }] }
  - { id: trash, title: Trash, folder: trash, kind: trash, children: [] }
`;
    const project = await repoWith(root, {
      'scribbler.yaml': withNotes(''),
      'draft/one.md': 'one two\n',
      'notes/idea.md': 'three four five\n',
    });
    expect(await project.commitWords(git(root, 'rev-parse', 'HEAD'))).toBe(2);
    writeFileSync(
      join(root, 'scribbler.yaml'),
      withNotes('inWordCount: [draft, notes]\n'),
    );
    git(root, 'commit', '-q', '-am', 'Count notes');
    expect(await project.commitWords(git(root, 'rev-parse', 'HEAD'))).toBe(5);
  });

  it('lists the files that changed between commits and on disk', async () => {
    const project = await novelInCode();
    const first = git(root, 'rev-parse', 'HEAD');
    writeFileSync(book('draft/one.md'), 'changed\n');
    await writeFiles(root, { 'book/draft/new.md': 'new\n', 'code/x.c': 'x\n' });
    expect(await project.changedFiles(first, undefined)).toEqual([
      { status: 'added', path: 'book/draft/new.md' },
      { status: 'modified', path: 'book/draft/one.md' },
    ]);
    await project.savePoint('SP', '');
    const sp = git(root, 'rev-parse', 'HEAD');
    expect(await project.changedFiles(first, sp)).toEqual([
      { status: 'added', path: 'book/draft/new.md' },
      { status: 'modified', path: 'book/draft/one.md' },
    ]);
    expect(
      (await project.changedFiles(undefined, first)).map((c) => c.status),
    ).toEqual(['added', 'added', 'added']);
  });

  it('reads no object whose name has a line break', async () => {
    const project = await novelInCode();
    expect(await project.readObjects(['HEAD:a\nb'])).toEqual([
      { name: 'HEAD:a\nb' },
    ]);
    const [found, missing] = await project.readObjects([
      'HEAD:book/draft/two.md',
      'HEAD:nope',
    ]);
    expect(found?.type).toBe('blob');
    expect(missing).toEqual({ name: 'HEAD:nope' });
  });
});

describe('starting a history', () => {
  it('starts a repository and refuses inside an existing one', async () => {
    const project = new GitProject(nodeHost(), root);
    await project.init();
    expect(existsSync(join(root, '.git'))).toBe(true);
    await writeFiles(root, { 'scribbler.yaml': manifest([]) });
    await project.savePoint('Start', '');
    expect(subjects()).toEqual(['Start']);
    expect((await refusal(project.init())).reason).toBe('alreadyRepo');

    await fs.mkdir(join(root, 'nested'));
    const nested = new GitProject(nodeHost(), join(root, 'nested'));
    nested.useOuterRepository = true;
    expect((await refusal(nested.init())).reason).toBe('alreadyRepo');
    expect(existsSync(join(root, 'nested', '.git'))).toBe(false);
  });

  it('starts a repository of its own inside one it may not use', async () => {
    await new GitProject(nodeHost(), root).init();
    await writeFiles(root, { 'book/scribbler.yaml': manifest([]) });
    const project = new GitProject(nodeHost(), book());
    expect(await project.outerRepository()).toBeDefined();
    await project.init();
    expect(existsSync(book('.git'))).toBe(true);
    expect((await project.locate())?.prefix).toBe('');
    expect(await project.outerRepository()).toBeUndefined();
  });

  it('refuses to start without a name and email, before writing anything', async () => {
    const project = new GitProject(
      nodeHost(
        nodeRunner({
          GIT_CONFIG_GLOBAL: '/dev/null',
          GIT_CONFIG_NOSYSTEM: '1',
        }),
      ),
      root,
    );
    expect((await refusal(project.init())).reason).toBe('noIdentity');
    expect(existsSync(join(root, '.git'))).toBe(false);
  });

  it('starts with a name and email of its own when given one', async () => {
    const project = new GitProject(
      nodeHost(
        nodeRunner({
          GIT_CONFIG_GLOBAL: '/dev/null',
          GIT_CONFIG_NOSYSTEM: '1',
        }),
      ),
      root,
    );
    writeFileSync(join(root, 'scribbler.yaml'), manifest([]));
    await project.init({ name: ' Anna ', email: 'anna@example.com' });
    expect(git(root, 'config', '--local', 'user.name')).toBe('Anna');
    expect(await project.hasIdentity()).toBe(true);
    await project.savePoint('Start', '');
    expect(git(root, 'log', '-1', '--format=%an <%ae>')).toBe(
      'Anna <anna@example.com>',
    );
  });
});

describe('the name and email for save points', () => {
  it('offers the repository scope as the larger repository when the project is inside one', async () => {
    const project = await novelInCode();
    const location = await project.locate();
    const name = basename(root);
    expect(repositoryScope(location)).toEqual({
      label: `Only the repository in '${name}'`,
      detail: `Covers everything in that repository, not only this project: git keeps them in the settings of the repository in ${location?.top}.`,
    });
    // That is where the repository scope writes: the larger repository.
    await project.setIdentity(
      { name: 'Anna', email: 'anna@example.com' },
      'repository',
    );
    expect(git(root, 'config', '--local', 'user.email')).toBe(
      'anna@example.com',
    );
  });

  it('offers the repository scope as this project when the project is the repository', async () => {
    const project = await repoWith(
      root,
      { 'scribbler.yaml': manifest([]) },
      '.',
    );
    expect(repositoryScope(await project.locate()).label).toBe(
      'Only this project',
    );
    expect(repositoryScope(undefined).label).toBe('Only this project');
  });

  it('writes them to the global config or to the repository', async () => {
    const globalConfig = join(root, 'global.gitconfig');
    writeFileSync(globalConfig, '');
    const run = nodeRunner({
      GIT_CONFIG_GLOBAL: globalConfig,
      GIT_CONFIG_NOSYSTEM: '1',
    });
    const project = await novelInCode(run);
    await project.setIdentity(
      { name: 'Anna', email: 'anna@example.com' },
      'global',
    );
    expect(read(globalConfig)).toMatch(/name = Anna/);
    expect(read(globalConfig)).toMatch(/email = anna@example.com/);

    writeFileSync(globalConfig, '');
    expect(await project.hasIdentity()).toBe(false);
    await project.setIdentity(
      { name: 'Bo', email: 'bo@example.com' },
      'repository',
    );
    expect(read(globalConfig)).toBe('');
    expect(git(root, 'config', '--local', 'user.email')).toBe('bo@example.com');
    expect(await project.hasIdentity()).toBe(true);
  });

  it('needs a repository for a repository identity, and a valid one', async () => {
    const project = new GitProject(nodeHost(nodeRunner()), root);
    expect(
      (
        await refusal(
          project.setIdentity({ name: 'A', email: 'a@b.c' }, 'repository'),
        )
      ).reason,
    ).toBe('notRepo');
    await expect(
      project.setIdentity({ name: 'A', email: 'nope' }, 'global'),
    ).rejects.toThrow(/email address/);
  });

  it('checks names and emails as git would take them', () => {
    expect(identityNameProblem("Anna O'Brien")).toBeUndefined();
    expect(identityNameProblem('  ')).toMatch(/Enter your name/);
    expect(identityNameProblem('Anna <a>')).toMatch(/</);
    expect(identityNameProblem('Anna\nB')).toMatch(/line break/);
    expect(identityEmailProblem(' anna@example.com ')).toBeUndefined();
    expect(identityEmailProblem('anna')).toMatch(/email address/);
    expect(identityEmailProblem('an na@example.com')).toMatch(/email/);
    expect(identityEmailProblem('<a@b>')).toMatch(/email/);
  });
});

describe('the remote', () => {
  let remote: string;
  let other: string;

  beforeEach(() => {
    remote = tempFolder();
    other = tempFolder();
  });

  afterEach(() => {
    cleanup(remote);
    cleanup(other);
  });

  /** A project at the top of a repository whose main tracks a bare remote. */
  async function tracked(): Promise<GitProject> {
    git(remote, 'init', '-q', '--bare', '-b', 'main');
    const project = await repoWith(root, {
      'scribbler.yaml': manifest([{ id: 'aaaa', file: 'a.md' }]),
      'draft/a.md': 'one\n',
    });
    git(root, 'remote', 'add', 'origin', remote);
    git(root, 'push', '-q', '-u', 'origin', 'main');
    git(other, 'clone', '-q', remote, '.');
    return project;
  }

  it('has no upstream without a remote', async () => {
    const project = await repoWith(root, { 'scribbler.yaml': manifest([]) });
    expect(await project.upstream()).toBeUndefined();
    const { sha } = await project.savePoint('Here', '');
    const gone = {
      branch: 'refs/heads/main',
      remote: 'origin',
      remoteRef: 'refs/heads/main',
      trackingRef: 'refs/remotes/origin/main',
      url: remote,
      pushUrl: remote,
    };
    expect(await project.push(sha, gone)).toEqual({ kind: 'noUpstream' });
    expect(await project.pull()).toEqual({ kind: 'noUpstream' });
  });

  it('pushes a save point, never forcing', async () => {
    const project = await tracked();
    const upstream = await project.upstream();
    expect(upstream).toEqual({
      branch: 'refs/heads/main',
      remote: 'origin',
      remoteRef: 'refs/heads/main',
      trackingRef: 'refs/remotes/origin/main',
      url: remote,
      pushUrl: remote,
    });
    const pushed = await project.savePoint('Pushed', '');
    expect(await project.push(pushed.sha, upstream!)).toEqual({
      kind: 'pushed',
    });
    expect(git(remote, 'log', '-1', '--format=%s', 'main')).toBe('Pushed');

    // The other computer moves on; this one's push is rejected.
    git(other, 'pull', '-q');
    writeFileSync(join(other, 'draft/a.md'), 'other\n');
    git(other, 'commit', '-q', '-am', 'Elsewhere');
    git(other, 'push', '-q');
    const local = await project.savePoint('Local', '');
    const result = await project.push(local.sha, upstream!);
    expect(result).toMatchObject({ kind: 'failed', problem: 'rejected' });
    expect(git(remote, 'log', '-1', '--format=%s', 'main')).toBe('Elsewhere');
  });

  it('sends the save point it was given, to the push address it showed', async () => {
    const project = await tracked();
    const pushTo = tempFolder();
    try {
      git(pushTo, 'init', '-q', '--bare', '-b', 'main');
      git(root, 'config', 'remote.origin.pushurl', pushTo);
      const upstream = await project.upstream();
      expect(upstream).toMatchObject({ url: remote, pushUrl: pushTo });

      const first = await project.savePoint('First', '');
      writeFileSync(join(root, 'draft/a.md'), 'later\n');
      const autosave = await project.autosave();
      expect(autosave).toBeDefined();
      expect(await project.push(first.sha, upstream!)).toEqual({
        kind: 'pushed',
      });
      // The save point, not the autosave on top of it; to the push address.
      expect(git(pushTo, 'rev-parse', 'main')).toBe(first.sha);
      expect(git(remote, 'rev-parse', 'main')).not.toBe(first.sha);

      // A destination that changed after it was shown sends nothing.
      const second = await project.savePoint('Second', '');
      git(root, 'config', 'remote.origin.pushurl', remote);
      expect(await project.push(second.sha, upstream!)).toEqual({
        kind: 'changed',
      });
      expect(git(pushTo, 'rev-parse', 'main')).toBe(first.sha);
      git(root, 'config', 'remote.origin.pushurl', pushTo);

      // A save point the remote has already (a newer one went first).
      const third = await project.savePoint('Third', '');
      expect(await project.push(third.sha, upstream!)).toEqual({
        kind: 'pushed',
      });
      expect(await project.push(second.sha, upstream!)).toEqual({
        kind: 'pushed',
      });
      expect(git(pushTo, 'rev-parse', 'main')).toBe(third.sha);
    } finally {
      cleanup(pushTo);
    }
  });

  it('fast-forwards to the remote, and is up to date afterwards', async () => {
    const project = await tracked();
    writeFileSync(join(other, 'draft/a.md'), 'from the other computer\n');
    git(other, 'commit', '-q', '-am', 'Elsewhere');
    git(other, 'push', '-q');
    expect(await project.pull()).toMatchObject({ kind: 'fastForwarded' });
    expect(read(join(root, 'draft/a.md'))).toBe('from the other computer\n');
    expect(await project.pull()).toEqual({ kind: 'upToDate' });
    await project.savePoint('Ahead', '');
    expect(await project.pull()).toEqual({ kind: 'ahead' });
  });

  it('stops before changing files when beforeApply says no, keeping what it fetched', async () => {
    const project = await tracked();
    writeFileSync(join(other, 'draft/a.md'), 'from the other computer\n');
    git(other, 'commit', '-q', '-am', 'Elsewhere');
    git(other, 'push', '-q');
    const theirs = git(other, 'rev-parse', 'HEAD');
    const head = git(root, 'rev-parse', 'HEAD');
    let asked = 0;
    const stopped = await project.pull({
      beforeApply: () => {
        asked += 1;
        // Fetched already, files not changed yet.
        expect(git(root, 'rev-parse', 'origin/main')).toBe(theirs);
        expect(read(join(root, 'draft/a.md'))).toBe('one\n');
        return false;
      },
    });
    expect(stopped).toEqual({ kind: 'stopped' });
    expect(asked).toBe(1);
    expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
    expect(read(join(root, 'draft/a.md'))).toBe('one\n');
    expect(git(root, 'status', '--porcelain')).toBe('');
    expect(git(root, 'rev-parse', 'origin/main')).toBe(theirs);

    // The next pull moves forward to it.
    expect(await project.pull({ beforeApply: () => true })).toMatchObject({
      kind: 'fastForwarded',
      to: theirs,
    });
    expect(read(join(root, 'draft/a.md'))).toBe('from the other computer\n');
  });

  it('refuses to move forward when HEAD switched branch during the fetch', async () => {
    const run = nodeRunner();
    let switchOnFetch = false;
    const runner: GitRunner = async (args, options) => {
      const result = await run(args, options);
      if (switchOnFetch && args[0] === 'fetch') {
        switchOnFetch = false;
        // Another tool switches branch while the download runs.
        git(root, 'checkout', '-q', 'side');
      }
      return result;
    };
    git(remote, 'init', '-q', '--bare', '-b', 'main');
    const project = await repoWith(
      root,
      { 'scribbler.yaml': manifest([]), 'draft/a.md': 'one\n' },
      '.',
      runner,
    );
    git(root, 'remote', 'add', 'origin', remote);
    git(root, 'push', '-q', '-u', 'origin', 'main');
    git(root, 'branch', 'side');
    git(other, 'clone', '-q', remote, '.');
    writeFileSync(join(other, 'draft/a.md'), 'from elsewhere\n');
    git(other, 'commit', '-q', '-am', 'Elsewhere');
    git(other, 'push', '-q');
    const before = git(root, 'rev-parse', 'main');
    switchOnFetch = true;
    const refused = await project.pull({ beforeApply: () => true }).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(refused).toBeInstanceOf(GitRefusal);
    expect((refused as GitRefusal).reason).toBe('moved');
    expect((refused as GitRefusal).message).toBe(REFUSALS.movedDuringPull);
    expect(git(root, 'symbolic-ref', 'HEAD')).toBe('refs/heads/side');
    expect(git(root, 'rev-parse', 'side')).toBe(before);
    expect(git(root, 'rev-parse', 'main')).toBe(before);
    expect(read(join(root, 'draft/a.md'))).toBe('one\n');
  });

  it('stops on diverged histories and on local changes in the way', async () => {
    const project = await tracked();
    writeFileSync(join(other, 'draft/a.md'), 'theirs\n');
    git(other, 'commit', '-q', '-am', 'Theirs');
    git(other, 'push', '-q');

    writeFileSync(join(root, 'draft/a.md'), 'unsaved mine\n');
    const blocked = await project.pull();
    expect(blocked).toMatchObject({ kind: 'blocked' });
    expect(read(join(root, 'draft/a.md'))).toBe('unsaved mine\n');

    await project.savePoint('Mine', '');
    const head = git(root, 'rev-parse', 'HEAD');
    expect(await project.pull()).toEqual({ kind: 'diverged' });
    expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
    expect(read(join(root, 'draft/a.md'))).toBe('unsaved mine\n');
  });

  it('in a larger repository, moves forward only when only the project changed', async () => {
    git(remote, 'init', '-q', '--bare', '-b', 'main');
    const project = await repoWith(
      root,
      {
        'book/scribbler.yaml': manifest([{ id: 'aaaa', file: 'a.md' }]),
        'book/draft/a.md': 'one\n',
        'code.txt': 'code\n',
      },
      'book',
    );
    git(root, 'remote', 'add', 'origin', remote);
    git(root, 'push', '-q', '-u', 'origin', 'main');
    git(other, 'clone', '-q', remote, '.');
    writeFileSync(join(other, 'book/draft/a.md'), 'two\n');
    git(other, 'commit', '-q', '-am', 'Book only');
    git(other, 'push', '-q');
    expect(await project.pull()).toMatchObject({ kind: 'fastForwarded' });
    expect(read(join(root, 'book/draft/a.md'))).toBe('two\n');

    writeFileSync(join(other, 'book/draft/a.md'), 'three\n');
    writeFileSync(join(other, 'code.txt'), 'changed code\n');
    git(other, 'commit', '-q', '-am', 'Book and code');
    git(other, 'push', '-q');
    const head = git(root, 'rev-parse', 'HEAD');
    expect(await project.pull()).toEqual({
      kind: 'outside',
      paths: ['code.txt'],
    });
    expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
    expect(read(join(root, 'code.txt'))).toBe('code\n');
    expect(read(join(root, 'book/draft/a.md'))).toBe('two\n');
  });

  it('refuses to move forward over an ignored file, changing nothing', async () => {
    const project = await tracked();
    await writeFiles(root, { '.gitignore': 'draft/private.md\n' });
    git(root, 'add', '.gitignore');
    git(root, 'commit', '-q', '-m', 'Ignore private');
    git(root, 'push', '-q');
    writeFileSync(join(root, 'draft/private.md'), 'MY PRIVATE NOTES\n');
    git(other, 'pull', '-q');
    await writeFiles(other, {
      '.gitignore': '',
      'draft/private.md': 'from the other computer\n',
    });
    git(other, 'add', '-A');
    git(other, 'commit', '-q', '-m', 'Private, shared');
    git(other, 'push', '-q');
    const head = git(root, 'rev-parse', 'HEAD');

    const refused = await refusal(project.pull());

    expect(refused.reason).toBe('ignoredInTheWay');
    expect(refused.message).toContain("'draft/private.md'");
    expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
    expect(read(join(root, 'draft/private.md'))).toBe('MY PRIVATE NOTES\n');
  });

  it('waits while another program holds the index, then says it is busy', async () => {
    const project = await tracked();
    writeFileSync(join(other, 'draft/a.md'), 'theirs\n');
    git(other, 'commit', '-q', '-am', 'Theirs');
    git(other, 'push', '-q');
    const lock = join(root, '.git', 'index.lock');

    writeFileSync(lock, '');
    setTimeout(() => void fs.rm(lock), 300);
    expect(await project.pull()).toMatchObject({ kind: 'fastForwarded' });

    writeFileSync(join(other, 'draft/a.md'), 'theirs again\n');
    git(other, 'commit', '-q', '-am', 'Theirs again');
    git(other, 'push', '-q');
    writeFileSync(lock, '');
    const head = git(root, 'rev-parse', 'HEAD');
    const refused = await refusal(project.pull());
    expect(refused.reason).toBe('busy');
    expect(refused.message).toBe(REFUSALS.busy);
    expect(git(root, 'rev-parse', 'HEAD')).toBe(head);
    await fs.rm(lock);
  }, 15_000);

  it('reports a remote it cannot reach', async () => {
    const project = await tracked();
    git(root, 'remote', 'set-url', 'origin', join(root, 'no-such-remote'));
    const pulled = await project.pull();
    expect(pulled.kind).toBe('failed');
    const { sha } = await project.savePoint('x', '');
    const upstream = await project.upstream();
    expect((await project.push(sha, upstream!)).kind).toBe('failed');
  });
});

describe('connecting to a server', () => {
  let remote: string;
  let copies: string;

  beforeEach(() => {
    remote = tempFolder();
    copies = tempFolder();
  });

  afterEach(() => {
    cleanup(remote);
    cleanup(copies);
  });

  const project = () =>
    repoWith(root, {
      'scribbler.yaml': manifest([{ id: 'aaaa', file: 'a.md' }]),
      'draft/a.md': 'one\n',
    });

  it('tells an empty repository from one with history', async () => {
    const book = await project();
    git(remote, 'init', '-q', '--bare', '-b', 'main');
    expect(await book.probe(remote)).toEqual({ kind: 'empty' });
    git(root, 'push', '-q', remote, 'main');
    expect(await book.probe(remote)).toEqual({ kind: 'hasHistory' });
    expect(await book.probe(join(root, 'nowhere'))).toMatchObject({
      kind: 'failed',
    });
  });

  it('refuses an address git could read as an option', async () => {
    const book = await project();
    for (const url of ['', '--upload-pack=touch x', 'a b']) {
      const refused = await refusal(book.probe(url));
      expect(refused.reason).toBe('badAddress');
      expect((await refusal(book.connect(url))).reason).toBe('badAddress');
    }
  });

  it('adds the server, sends the branch and tracks it', async () => {
    const book = await project();
    git(remote, 'init', '-q', '--bare', '-b', 'main');
    const result = await book.connect(remote);
    expect(result).toEqual({
      kind: 'connected',
      upstream: {
        branch: 'refs/heads/main',
        remote: 'origin',
        remoteRef: 'refs/heads/main',
        trackingRef: 'refs/remotes/origin/main',
        url: remote,
        pushUrl: remote,
      },
    });
    expect(git(remote, 'log', '-1', '--format=%s', 'main')).toBe('First');
    expect(await book.connect(remote)).toMatchObject({
      kind: 'alreadyConnected',
    });
  });

  it('never forces: a server with history refuses, and the remote goes again', async () => {
    const book = await project();
    git(remote, 'init', '-q', '--bare', '-b', 'main');
    git(copies, 'init', '-q', '-b', 'main');
    writeFileSync(join(copies, 'readme'), 'theirs\n');
    git(copies, 'add', '-A');
    git(copies, 'commit', '-q', '-m', 'Readme');
    git(copies, 'push', '-q', remote, 'main');
    const result = await book.connect(remote);
    expect(result).toMatchObject({ kind: 'failed', problem: 'rejected' });
    expect(git(remote, 'log', '-1', '--format=%s', 'main')).toBe('Readme');
    expect(git(root, 'remote')).toBe('');
  });

  it('removes the remote it added when the server cannot be reached', async () => {
    const book = await project();
    const result = await book.connect(join(root, 'nowhere'));
    expect(result.kind).toBe('failed');
    expect(git(root, 'remote')).toBe('');
  });

  it('uses an origin with the same address, and keeps one with another', async () => {
    const book = await project();
    git(remote, 'init', '-q', '--bare', '-b', 'main');
    git(root, 'remote', 'add', 'origin', remote);
    expect((await book.connect(remote)).kind).toBe('connected');

    git(root, 'branch', '--unset-upstream');
    expect(await book.connect(join(root, 'elsewhere'))).toEqual({
      kind: 'otherServer',
      url: remote,
    });
    expect(git(root, 'remote', 'get-url', 'origin')).toBe(remote);
  });

  it('refuses before the first save point', async () => {
    git(root, 'init', '-q', '-b', 'main');
    await writeFiles(root, { 'scribbler.yaml': manifest([]) });
    const book = new GitProject(nodeHost(), root);
    git(remote, 'init', '-q', '--bare', '-b', 'main');
    expect((await refusal(book.connect(remote))).reason).toBe('unbornHead');
  });

  it('copies a repository without template hooks, files checked out', async () => {
    await project();
    git(remote, 'init', '-q', '--bare', '-b', 'main');
    git(root, 'push', '-q', remote, 'main');
    const target = join(copies, 'novel');
    expect(await GitProject.clone(nodeHost(), remote, target)).toEqual({
      kind: 'cloned',
    });
    expect(read(join(target, 'draft/a.md'))).toBe('one\n');
    expect(git(target, 'status', '--porcelain')).toBe('');
    expect(existsSync(join(target, '.git', 'hooks'))).toBe(false);

    const refused = await refusal(GitProject.clone(nodeHost(), remote, target));
    expect(refused.reason).toBe('folderExists');
    expect(refused.message).toContain("'novel'");
  });

  it('copies an empty repository, and reports one it cannot reach', async () => {
    git(remote, 'init', '-q', '--bare', '-b', 'main');
    const target = join(copies, 'empty');
    expect(await GitProject.clone(nodeHost(), remote, target)).toEqual({
      kind: 'cloned',
    });
    expect(
      await GitProject.clone(
        nodeHost(),
        join(copies, 'nowhere'),
        join(copies, 'x'),
      ),
    ).toMatchObject({ kind: 'failed' });
  });

  it('remembers how it signs in, in the repository only', async () => {
    const book = await project();
    expect(await book.signIn()).toBeUndefined();
    await book.setSignIn('github');
    expect(await book.signIn()).toBe('github');
    expect(git(root, 'config', '--local', 'scribbler.signIn')).toBe('github');
  });
});

describe('the GitHub sign-in stays where it belongs', () => {
  const token = 'gho_secret_token_123';
  let remote: string;
  let hooks: string;
  let noHooks: string;

  beforeEach(() => {
    remote = tempFolder();
    hooks = tempFolder();
    noHooks = tempFolder();
  });

  afterEach(() => {
    for (const dir of [remote, hooks, noHooks]) {
      cleanup(dir);
    }
  });

  /** A project tracking a bare remote. */
  async function tracked(): Promise<GitProject> {
    git(remote, 'init', '-q', '--bare', '-b', 'main');
    const project = await repoWith(root, {
      'scribbler.yaml': manifest([{ id: 'aaaa', file: 'a.md' }]),
      'draft/a.md': 'one\n',
    });
    git(root, 'remote', 'add', 'origin', remote);
    git(root, 'push', '-q', '-u', 'origin', 'main');
    return project;
  }

  function commit(text: string): void {
    writeFileSync(join(root, 'draft/a.md'), text);
    git(root, 'commit', '-q', '-am', text.trim());
  }

  it('runs no hook while git carries it', async () => {
    await tracked();
    const marker = join(hooks, 'ran');
    for (const name of ['pre-push', 'reference-transaction']) {
      const hook = join(hooks, name);
      writeFileSync(
        hook,
        `#!/bin/sh\nenv >> "${marker.replace(/\\/g, '/')}"\n`,
      );
      chmodSync(hook, 0o755);
    }
    git(root, 'config', 'core.hooksPath', hooks);
    const run = nodeRunner();
    const env = githubAuthEnv(token, { hooksPath: noHooks });

    commit('two\n');
    rmSync(marker, { force: true });
    expect(
      (await run(['push', '-q', 'origin', 'main'], { cwd: root, env })).code,
    ).toBe(0);
    expect(
      (await run(['fetch', '-q', 'origin'], { cwd: root, env })).code,
    ).toBe(0);
    expect(existsSync(marker)).toBe(false);
    expect(git(remote, 'log', '-1', '--format=%s', 'main')).toBe('two');

    // The hooks are real: without the sign-in they run.
    commit('three\n');
    rmSync(marker, { force: true });
    expect(
      (await run(['push', '-q', 'origin', 'main'], { cwd: root })).code,
    ).toBe(0);
    expect(existsSync(marker)).toBe(true);
    expect(read(marker)).not.toContain(token);
  });

  it('is not sent on when a server redirects to another host', async () => {
    const seen: { server: string; headers: IncomingHttpHeaders }[] = [];
    const listen = (server: Server) =>
      new Promise<number>((resolve) => {
        server.listen(0, () => resolve((server.address() as AddressInfo).port));
      });
    const other = createServer((request, response) => {
      seen.push({ server: 'other', headers: request.headers });
      response.writeHead(404).end();
    });
    let otherPort = 0;
    const first = createServer((request, response) => {
      seen.push({ server: 'first', headers: request.headers });
      response
        .writeHead(301, {
          Location: `http://localhost:${otherPort}${request.url ?? '/'}`,
        })
        .end();
    });
    try {
      otherPort = await listen(other);
      const firstPort = await listen(first);
      const origin = `http://127.0.0.1:${firstPort}/`;
      const result = await nodeRunner()(
        ['ls-remote', '--', `${origin}novel.git`],
        {
          cwd: root,
          env: githubAuthEnv(token, { hooksPath: noHooks, origin }),
        },
      );
      expect(result.code).not.toBe(0);
      const at = (server: string) => seen.filter((s) => s.server === server);
      expect(at('first').length).toBeGreaterThan(0);
      expect(at('first')[0]?.headers.authorization).toMatch(/^Basic /);
      expect(at('other').length).toBeGreaterThan(0);
      for (const { headers } of at('other')) {
        expect(headers.authorization).toBeUndefined();
      }
    } finally {
      first.close();
      other.close();
    }
  });

  /** Records whether network commands were marked for the sign-in. */
  function spy(): { run: GitRunner; marked: (string | undefined)[] } {
    const marked: (string | undefined)[] = [];
    const real = nodeRunner();
    const run: GitRunner = async (args, options = {}) => {
      if (
        options.network &&
        ['push', 'fetch', 'clone'].includes(gitSubcommand(args))
      ) {
        marked.push(`${gitSubcommand(args)}:${options.signIn ?? '-'}`);
        return {
          code: 128,
          stdout: '',
          stderr: 'fatal: unable to access (test)',
        };
      }
      return real(args, options);
    };
    return { run, marked };
  }

  // Seven rounds of save, send and get: about 5 s on a slow Mac, the default
  // limit.
  it('is marked only for GitHub https addresses Scribbler connected', async () => {
    await tracked();
    const github = 'https://github.com/writer/novel.git';
    const { run, marked } = spy();
    const project = new GitProject(nodeHost(run), root);
    const sendAndGet = async () => {
      const { sha } = await project.savePoint('x', '');
      const upstream = await project.upstream();
      await project.push(sha, upstream!);
      await project.pull();
    };

    git(root, 'remote', 'set-url', 'origin', github);
    await sendAndGet();
    expect(marked.splice(0)).toEqual(['push:-', 'fetch:-']);

    await project.setSignIn('github');
    await sendAndGet();
    expect(marked.splice(0)).toEqual(['push:github', 'fetch:github']);

    git(root, 'remote', 'set-url', '--push', 'origin', remote);
    await sendAndGet();
    expect(marked.splice(0)).toEqual(['push:-', 'fetch:-']);

    git(root, 'config', '--unset', 'remote.origin.pushurl');
    for (const url of [
      'git@github.com:writer/novel.git',
      'http://github.com/writer/novel.git',
      'https://writer@github.com/writer/novel.git',
      'https://gitlab.com/writer/novel.git',
    ]) {
      git(root, 'remote', 'set-url', 'origin', url);
      await sendAndGet();
      expect(marked.splice(0), url).toEqual(['push:-', 'fetch:-']);
    }
  }, 20_000);

  it('is marked for a clone or a first send only to GitHub over https', async () => {
    const { run, marked } = spy();
    const host = nodeHost(run);
    const target = join(remote, 'copy');
    await GitProject.clone(
      host,
      'https://github.com/w/n.git',
      target,
      'github',
    );
    await GitProject.clone(
      host,
      'https://gitlab.com/w/n.git',
      target,
      'github',
    );
    await GitProject.clone(host, 'https://github.com/w/n.git', target);
    expect(marked.splice(0)).toEqual(['clone:github', 'clone:-', 'clone:-']);

    await repoWith(root, { 'scribbler.yaml': manifest([]) });
    const project = new GitProject(host, root);
    await project.setSignIn('github');
    await project.connect('https://github.com/w/n.git');
    await project.connect('https://gitlab.com/w/n.git');
    expect(marked.splice(0)).toEqual(['push:github', 'push:-']);
  });
});

describe('beyond the history window', () => {
  /** `count` commits that change only the code next to the novel. */
  function codeCommits(count: number): void {
    for (let i = 0; i < count; i++) {
      writeFileSync(join(root, 'code/main.c'), `int main${i};\n`);
      git(root, 'commit', '-q', '-am', `Code ${i}`);
    }
  }

  // Characters git's patterns read specially; Windows allows no `*` in a
  // file name.
  it.each(['book', process.platform === 'win32' ? 'a[b].^$+' : 'a[b]*.^$'])(
    'looks further than one page of matching trailers (%s)',
    async (dir) => {
      const project = await repoWith(
        root,
        {
          [`${dir}/scribbler.yaml`]: manifest([]),
          [`${dir}/draft/a.md`]: 'a\n',
          'code/main.c': '1\n',
        },
        dir,
      );
      project.historyLimit = 3;
      const mine = await project.savePoint('Mine', '');
      // More text matches than one page holds, none of them this project's.
      for (let i = 0; i < 120; i++) {
        git(
          root,
          'commit',
          '-q',
          '--allow-empty',
          '-m',
          `Other ${i}\n\nScribbler-Save-Point: ${dir}/old`,
        );
      }
      git(
        root,
        'commit',
        '-q',
        '--allow-empty',
        '-m',
        `In the body\n\nScribbler-Save-Point: ${dir}\nnot a trailer line`,
      );
      codeCommits(5);
      const history = await project.history();
      expect(history.truncated).toBe(true);
      expect(history.lastSavePoint).toMatchObject({
        sha: mine.sha,
        name: 'Mine',
      });
    },
    60_000,
  );

  it('finds the last save point behind more commits than it reads', async () => {
    const project = await novelInCode();
    project.historyLimit = 5;
    await project.savePoint('Draft one', '');
    writeFileSync(book('draft/one.md'), '# One\n\nMore words.\n');
    const second = await project.savePoint('Draft two', '');
    // A save point that names another project folder is not this one's.
    git(
      root,
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'Elsewhere\n\nScribbler-Save-Point: book/old',
    );
    codeCommits(8);

    const history = await project.history();
    expect(history.entries.map((entry) => entry.name)).toEqual([]);
    expect(history.lastSavePoint).toMatchObject({
      sha: second.sha,
      name: 'Draft two',
      kind: 'savePoint',
    });
    expect(history.truncated).toBe(true);
    expect(history.lastSaved?.sha).toBe(second.sha);
    // Pickers and lookups by sha get the save points beyond the window.
    expect(history.recentSavePoints?.map((entry) => entry.name)).toEqual([
      'Draft two',
      'Draft one',
    ]);
    expect(
      (await project.newestSavePoints(2)).map((entry) => entry.name),
    ).toEqual(['Draft two', 'Draft one']);

    // Go Back reaches them too.
    const undone = await project.undoLastSavePoint();
    expect(undone).toMatchObject({
      undone: 'Draft two',
      restoredTo: 'Draft one',
    });
    expect(read(book('draft/one.md'))).toBe('# One\n\nFirst words here.\n');

    // A larger window shows them in the list.
    project.historyLimit = 20;
    const more = await project.history();
    expect(more.truncated).toBe(false);
    expect(more.recentSavePoints).toBeUndefined();
    expect(more.entries.map((entry) => entry.name)).toEqual([
      "Back to 'Draft one'",
      'Draft two',
      'Draft one',
      'First',
    ]);
  });
});
