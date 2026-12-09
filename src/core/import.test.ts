import { describe, expect, it } from 'vitest';
import { splitFrontMatter } from './frontmatter';
import {
  describeImport,
  type ImportEntry,
  type ImportOptions,
  importNodes,
  importQuestion,
  isIgnoredName,
  MANY_FILES,
  newImportScan,
  naturalCompare,
  planDocument,
  planImport,
  plannedScribbles,
  samePlan,
  scanImport,
  skippedFiles,
  titleFromName,
} from './import';
import { getTitleHeading } from './markdown';
import { isMarkdownName } from './util';

const ROOT = '/home/writer/notes';
const TARGET = {
  label: 'Draft',
  folderPath: '/home/writer/novel/draft',
  folderLabel: 'draft/',
};

function file(name: string, text?: string, dir = ROOT): ImportEntry {
  const entry: ImportEntry = { name, path: `${dir}/${name}`, kind: 'file' };
  if (text !== undefined) {
    entry.text = text;
  }
  return entry;
}

function folder(
  name: string,
  children: (dir: string) => ImportEntry[],
  dir = ROOT,
): ImportEntry {
  const path = `${dir}/${name}`;
  return { name, path, kind: 'folder', children: children(path) };
}

/** A random source that counts up, so ids are predictable. */
function counter(): () => number {
  let n = 0;
  return () => {
    n = (n + 7) % 36;
    return n / 36;
  };
}

function plan(entries: ImportEntry[], options: Partial<ImportOptions> = {}) {
  return planImport(entries, {
    titleMode: 'heading',
    mode: 'copy',
    target: TARGET,
    existingNames: new Set(),
    takenIds: new Set(),
    random: counter(),
    ...options,
  });
}

/** Titles, files and nesting: `Title=file(Child=file)`. */
function shape(result: ReturnType<typeof plan>): string {
  const write = (scribbles: typeof result.scribbles): string =>
    scribbles
      .map(
        (s) =>
          `${s.title}=${s.file}${s.children.length > 0 ? `(${write(s.children)})` : ''}`,
      )
      .join(' ');
  return write(result.scribbles);
}

function textOf(result: ReturnType<typeof plan>, file: string): string {
  const found = plannedScribbles(result).find((s) => s.file === file);
  if (!found) {
    throw new Error(`No scribble ${file}`);
  }
  return found.text;
}

describe('names', () => {
  it('recognizes markdown and ignored names', () => {
    for (const name of ['a.md', 'B.MD', 'c.markdown', 'd.Markdown']) {
      expect(isMarkdownName(name)).toBe(true);
    }
    for (const name of ['a.txt', 'md', 'a.mdx', 'a.md.bak']) {
      expect(isMarkdownName(name)).toBe(false);
    }
    for (const name of ['.git', '.obsidian', '.DS_Store', 'node_modules']) {
      expect(isIgnoredName(name)).toBe(true);
    }
    expect(isIgnoredName('notes')).toBe(false);
  });

  it('sorts naturally', () => {
    const names = ['10-x.md', '2-x.md', 'B.md', 'a.md', '1-x', 'a.md'];
    expect([...names].sort(naturalCompare)).toEqual([
      '1-x',
      '2-x.md',
      '10-x.md',
      'a.md',
      'a.md',
      'B.md',
    ]);
    expect(naturalCompare('A.md', 'a.md')).not.toBe(0);
  });

  it('derives titles from names, without numeric prefixes', () => {
    expect(titleFromName('01-the-storm.md', 'file')).toBe('The storm');
    expect(titleFromName('01_the_storm.markdown', 'file')).toBe('The storm');
    expect(titleFromName('1. Opening.md', 'file')).toBe('Opening');
    expect(titleFromName('2.intro.md', 'file')).toBe('Intro');
    expect(titleFromName('1984.md', 'file')).toBe('1984');
    expect(titleFromName('1984 notes.md', 'file')).toBe('1984 notes');
    expect(titleFromName('1.5 draft.md', 'file')).toBe('1.5 draft');
    expect(titleFromName('03-.md', 'file')).toBe('03');
    expect(titleFromName('---.md', 'file')).toBe('Untitled');
    expect(titleFromName('v1.2', 'folder')).toBe('V1.2');
    expect(titleFromName('02 - part two', 'folder')).toBe('Part two');
  });

  it('keeps a date prefix whole and drops a zero-padded number before a space', () => {
    expect(titleFromName('2024-05-03-meeting.md', 'file')).toBe(
      '2024-05-03 meeting',
    );
    expect(titleFromName('2024-05-03_meeting_notes.md', 'file')).toBe(
      '2024-05-03 meeting notes',
    );
    expect(titleFromName('2024-05-03 Meeting.md', 'file')).toBe(
      '2024-05-03 Meeting',
    );
    expect(titleFromName('2024-05-03.md', 'file')).toBe('2024-05-03');
    expect(titleFromName('01 Intro.md', 'file')).toBe('Intro');
    expect(titleFromName('007 the end', 'folder')).toBe('The end');
    expect(titleFromName('01 .md', 'file')).toBe('01');
    expect(titleFromName('1984 notes.md', 'file')).toBe('1984 notes');
    expect(titleFromName('100 days.md', 'file')).toBe('100 days');
  });
});

describe('planImport', () => {
  it('orders files and folders together, naturally', () => {
    const result = plan([
      file('10-ten.md', '# Ten\n'),
      folder('2-two', (dir) => [file('a.md', '# A\n', dir)]),
      file('1-one.md', '# One\n'),
    ]);
    expect(shape(result)).toBe('One=one.md Two=two.md(A=a.md) Ten=ten.md');
  });

  it('takes a folder text from index.md, README.md or _index.md', () => {
    const result = plan([
      folder('part-one', (dir) => [
        file('README.md', '# Readme\n', dir),
        file('index.md', '# Part One\n\nIntro.\n', dir),
        file('scene.md', '# Scene\n', dir),
      ]),
      folder('part-two', (dir) => [
        file('readme.markdown', 'About part two.\n', dir),
        file('_index.md', '# Not this\n', dir),
      ]),
      folder('part-three', (dir) => [file('_INDEX.md', '# Three\n', dir)]),
    ]);
    expect(shape(result)).toBe(
      'Part One=part-one.md(Readme=readme.md Scene=scene.md) Three=three.md Part two=part-two.md(Not this=not-this.md)',
    );
    expect(textOf(result, 'part-one.md')).toBe('# Part One\n\nIntro.\n');
    expect(textOf(result, 'part-two.md')).toBe(
      '# Part two\n\nAbout part two.\n',
    );
    expect(result.files).toBe(6);
  });

  it('gives a folder without index file a new scribble with only a title', () => {
    const heading = plan([
      folder('01-chapter_one', (dir) => [file('a.md', '# A\n', dir)]),
    ]);
    expect(textOf(heading, 'chapter-one.md')).toBe('# Chapter one\n\n');
    const [chapter] = heading.scribbles;
    expect(chapter?.source).toBeUndefined();
    // Escaped for the plan, a markdown document.
    expect(chapter?.from).toBe('01-chapter\\_one/');
    expect(heading.files).toBe(1);

    const frontmatter = plan(
      [folder('chapter', (dir) => [file('a.md', 'x\n', dir)])],
      { titleMode: 'frontmatter' },
    );
    expect(textOf(frontmatter, 'chapter.md')).toBe(
      '---\ntitle: Chapter\n---\n\n',
    );
  });

  it('skips folders without markdown, at any depth, and reports their files', () => {
    const result = plan([
      folder('images', (dir) => [
        file('map.png', undefined, dir),
        folder('more', () => [], dir),
      ]),
      folder('hidden-only', (dir) => [file('.draft.md', '# H\n', dir)]),
      folder('deep', (dir) => [
        folder('deeper', (inner) => [file('x.md', '# X\n', inner)], dir),
      ]),
    ]);
    expect(shape(result)).toBe('Deep=deep.md(Deeper=deeper.md(X=x.md))');
    expect(result.skipped).toEqual([
      {
        path: 'hidden-only/',
        kind: 'folder',
        reason: 'no markdown files inside',
      },
      { path: 'images/map.png', kind: 'file', reason: 'not markdown' },
      {
        path: 'images/more/',
        kind: 'folder',
        reason: 'no markdown files inside',
      },
      { path: 'images/', kind: 'folder', reason: 'no markdown files inside' },
    ]);
    expect(result.hidden).toBe(1);
    expect(skippedFiles(result)).toBe(1);
  });

  it('imports a hidden folder or file that was picked on purpose', () => {
    const notes = {
      ...folder('.notes', (dir) => [
        file('a.md', '# A\n', dir),
        file('.draft.md', '# Draft\n', dir),
      ]),
      picked: true as const,
    };
    const draft = { ...file('.draft.md', '# Hidden\n'), picked: true as const };
    const result = plan([notes, draft]);
    expect(shape(result)).toBe('Hidden=hidden.md Notes=notes.md(A=a.md)');
    // What is inside a picked folder still follows the rule.
    expect(result.hidden).toBe(1);
    expect(shape(plan([file('.draft.md', '# Hidden\n')]))).toBe('');
  });

  it('skips other kinds with a reason, hidden ones silently', () => {
    const result = plan([
      file('notes.txt'),
      file('latin1.md'),
      { ...file('bad.md'), encodingError: true },
      { ...file('huge.md'), skipped: 'larger than 10 MB' },
      {
        name: 'linked',
        path: `${ROOT}/linked`,
        kind: 'folder',
        skipped: 'a link to a folder; Scribbler does not follow links',
      },
      file('.DS_Store'),
      folder('.git', (dir) => [file('HEAD', undefined, dir)]),
      folder('node_modules', (dir) => [file('readme.md', '# R\n', dir)]),
      file('ok.md', '# Ok\n'),
    ]);
    expect(shape(result)).toBe('Ok=ok.md');
    expect(result.skipped.map((s) => `${s.path}: ${s.reason}`)).toEqual([
      'bad.md: not UTF-8',
      'huge.md: larger than 10 MB',
      'latin1.md: could not be read',
      'linked/: a link to a folder; Scribbler does not follow links',
      'notes.txt: not markdown',
    ]);
    expect(result.hidden).toBe(3);
  });

  describe('titles in heading mode', () => {
    it('names a file after its heading without suggestions or comments', () => {
      const result = plan([
        file('01-x.md', '# The {~~Storm~>Gale~~}{>>Hmm<<}\n\nRain.\n'),
      ]);
      expect(shape(result)).toBe('The Storm=the-storm.md');
    });

    it('keeps a title heading and adds one from the name', () => {
      const result = plan([
        file('01-storm.md', '<!-- note -->\n\n## The Storm\n\nRain.\n'),
        file('02-calm.md', 'Calm.\n\n# Later heading\n'),
        file('03_empty.md', ''),
        file('04-hash.md', '#\n\nText.\n'),
      ]);
      expect(shape(result)).toBe(
        'The Storm=the-storm.md Calm=calm.md Empty=empty.md Hash=hash.md',
      );
      expect(textOf(result, 'the-storm.md')).toBe(
        '<!-- note -->\n\n## The Storm\n\nRain.\n',
      );
      expect(textOf(result, 'calm.md')).toBe(
        '# Calm\n\nCalm.\n\n# Later heading\n',
      );
      expect(textOf(result, 'empty.md')).toBe('# Empty\n');
      expect(textOf(result, 'hash.md')).toBe('# Hash\n\nText.\n');
      expect(plannedScribbles(result).map((s) => s.titleAdded)).toEqual([
        false,
        true,
        true,
        true,
      ]);
    });

    it('adds the heading below front matter, which stays as it is', () => {
      const result = plan([
        file('a.md', '---\nstatus: draft\n# keep\n---\nBody.\n'),
        file('b.md', '---\nstatus: draft\n---\n'),
        file('c.md', '---\r\nstatus: draft\r\n---\r\n'),
      ]);
      expect(shape(result)).toBe('A=a.md B=b.md C=c.md');
      expect(textOf(result, 'a.md')).toBe(
        '---\nstatus: draft\n# keep\n---\n# A\n\nBody.\n',
      );
      expect(textOf(result, 'b.md')).toBe('---\nstatus: draft\n---\n# B\n');
      expect(textOf(result, 'c.md')).toBe(
        '---\r\nstatus: draft\r\n---\r\n# C\r\n',
      );
    });

    it('puts the heading on its own line after a final closing fence', () => {
      const result = plan([
        file('a.md', '---\ntags: [a]\n---'),
        file('b.md', '---\r\ntags: [a]\r\n---'),
        file('c.md', '---\ntags: [a]\n...'),
        file('d.md', '\uFEFF---\ntags: [a]\n---'),
      ]);
      expect(textOf(result, 'a.md')).toBe('---\ntags: [a]\n---\n# A\n');
      expect(textOf(result, 'b.md')).toBe('---\r\ntags: [a]\r\n---\r\n# B\r\n');
      expect(textOf(result, 'c.md')).toBe('---\ntags: [a]\n...\n# C\n');
      expect(textOf(result, 'd.md')).toBe('\uFEFF---\ntags: [a]\n---\n# D\n');
      for (const scribble of plannedScribbles(result)) {
        const { body, data, error } = splitFrontMatter(
          scribble.text.replace(/^\uFEFF/, ''),
        );
        expect(error).toBeUndefined();
        expect(data).toEqual({ tags: ['a'] });
        expect(getTitleHeading(body)?.text).toBe(scribble.title);
      }
    });

    it('keeps the byte order mark and CRLF line endings', () => {
      const result = plan([
        file('bom.md', '\uFEFF# Bom\r\n\r\nText.\r\n'),
        file('crlf-note.md', 'Line one.\r\nLine two.\r\n'),
        file('bom-plain.md', '\uFEFFText.\n'),
      ]);
      expect(textOf(result, 'bom.md')).toBe('\uFEFF# Bom\r\n\r\nText.\r\n');
      expect(textOf(result, 'crlf-note.md')).toBe(
        '# Crlf note\r\n\r\nLine one.\r\nLine two.\r\n',
      );
      expect(textOf(result, 'bom-plain.md')).toBe(
        '\uFEFF# Bom plain\n\nText.\n',
      );
      const bom = result.scribbles.find((s) => s.file === 'bom.md');
      expect(bom?.source).toEqual({
        path: `${ROOT}/bom.md`,
        text: '\uFEFF# Bom\r\n\r\nText.\r\n',
      });
    });
    it('takes a front matter title before the file name, as a heading', () => {
      const text = '---\ntitle: "Act 1: Storm"\ntags: [a]\n---\nRain.\n';
      const result = plan([file('01-draft.md', text)]);
      expect(shape(result)).toBe('Act 1: Storm=act-1-storm.md');
      expect(textOf(result, 'act-1-storm.md')).toBe(
        '---\ntitle: "Act 1: Storm"\ntags: [a]\n---\n# Act 1: Storm\n\nRain.\n',
      );
      // A heading still wins, and nothing is added.
      const both = plan([file('x.md', '---\ntitle: Front\n---\n# Head\n')]);
      expect(shape(both)).toBe('Head=head.md');
      expect(textOf(both, 'head.md')).toBe('---\ntitle: Front\n---\n# Head\n');
    });
  });

  describe('titles in frontmatter mode', () => {
    const frontmatter = { titleMode: 'frontmatter' } as const;

    it('prefers the front matter title, then the heading, then the name', () => {
      const result = plan(
        [
          file('a.md', '---\ntitle: From Front Matter\n---\n# Heading\n'),
          file('b.md', '# From Heading\n\nText.\n'),
          file('03-c.md', 'Text.\n'),
          file('d.md', '---\ntitle: 1984\n---\n'),
        ],
        frontmatter,
      );
      expect(shape(result)).toBe(
        'C=c.md From Front Matter=from-front-matter.md From Heading=from-heading.md 1984=1984.md',
      );
      expect(textOf(result, 'from-front-matter.md')).toBe(
        '---\ntitle: From Front Matter\n---\n# Heading\n',
      );
      expect(textOf(result, 'from-heading.md')).toBe(
        '---\ntitle: From Heading\n---\n# From Heading\n\nText.\n',
      );
      expect(textOf(result, 'c.md')).toBe('---\ntitle: C\n---\nText.\n');
    });

    it('keeps other front matter keys, comments, BOM and CRLF', () => {
      const result = plan(
        [
          file(
            'a.md',
            '\uFEFF---\r\n# my notes\r\nstatus: draft\r\ntags: [x, y]\r\n---\r\nText.\r\n',
          ),
        ],
        frontmatter,
      );
      expect(textOf(result, 'a.md')).toBe(
        '\uFEFF---\r\n# my notes\r\nstatus: draft\r\ntags: [x, y]\r\ntitle: A\r\n---\r\nText.\r\n',
      );
    });

    it('adds the title as one line, leaving every other byte alone', () => {
      const odd =
        '---\n# Obsidian properties\naliases:   [x, "y"]\ntags:\n    - a\n    - b\nnote: >\n  folded\n  text\nempty:\nquote: \'single\'  # why\n---\nBody\n';
      const result = plan(
        [
          file('01-odd.md', odd),
          file('02-crlf.md', '---\r\nstatus:  draft\r\n---\r\nBody\r\n'),
          file('03-cr only.md', 'line one\rline two\r'),
          file('04-empty.md', '---\n---\nBody\n'),
          file('05-final.md', '---\ntags: [a]\n---'),
          file('06-quote.md', '# Act 1: The "Storm"\n'),
        ],
        frontmatter,
      );
      expect(textOf(result, 'odd.md')).toBe(
        odd.replace('why\n---', 'why\ntitle: Odd\n---'),
      );
      expect(textOf(result, 'crlf.md')).toBe(
        '---\r\nstatus:  draft\r\ntitle: Crlf\r\n---\r\nBody\r\n',
      );
      expect(textOf(result, 'cr-only.md')).toBe(
        '---\ntitle: Cr only\n---\nline one\rline two\r',
      );
      expect(textOf(result, 'empty.md')).toBe('---\ntitle: Empty\n---\nBody\n');
      expect(textOf(result, 'final.md')).toBe(
        '---\ntags: [a]\ntitle: Final\n---',
      );
      const quoted = textOf(result, 'act-1-the-storm.md');
      expect(quoted).toBe(
        '---\ntitle: \'Act 1: The "Storm"\'\n---\n# Act 1: The "Storm"\n',
      );
      expect(splitFrontMatter(quoted).data).toEqual({
        title: 'Act 1: The "Storm"',
      });
    });

    it('rewrites the front matter when a line cannot be added', () => {
      const result = plan(
        [
          file('a.md', '---\ntitle:\nstatus: draft\n---\n'),
          file('b.md', '---\n{status: draft}\n---\n'),
        ],
        frontmatter,
      );
      expect(textOf(result, 'a.md')).toBe(
        '---\ntitle: A\nstatus: draft\n---\n',
      );
      expect(splitFrontMatter(textOf(result, 'b.md')).data).toEqual({
        status: 'draft',
        title: 'B',
      });
    });

    it('imports unreadable front matter unchanged, with a warning', () => {
      const result = plan(
        [
          file('broken.md', '---\ntitle: [unclosed\n---\nText.\n'),
          file('open.md', '---\nno closing fence\n'),
        ],
        frontmatter,
      );
      expect(shape(result)).toBe('Broken=broken.md Open=open.md');
      expect(textOf(result, 'broken.md')).toBe(
        '---\ntitle: [unclosed\n---\nText.\n',
      );
      expect(plannedScribbles(result).map((s) => s.titleAdded)).toEqual([
        false,
        false,
      ]);
      expect(result.warnings).toEqual([
        "broken.md has front matter Scribbler can't read, so its title was not written to it: fix the front matter, then set the title",
        "open.md has front matter Scribbler can't read, so its title was not written to it: fix the front matter, then set the title",
      ]);
    });
  });

  it('makes file names unique against existing names and each other', () => {
    const result = plan(
      [
        file('a.md', '# The Storm\n'),
        file('b.md', '# The storm\n'),
        folder('the-storm', (dir) => [file('c.md', '# Calm\n', dir)]),
        file('d.md', '# Calm\n'),
      ],
      { existingNames: new Set(['The-Storm.md', 'calm.md']) },
    );
    expect(shape(result)).toBe(
      'The Storm=the-storm-2.md The storm=the-storm-3.md Calm=calm-2.md The storm=the-storm-4.md(Calm=calm-3.md)',
    );
  });

  it('never makes a hidden file name or one with a path in it', () => {
    const nasty = [
      '../../etc/passwd',
      '.hidden',
      '..',
      'a/b\\c',
      '/absolute',
      'C:\\Windows',
      '   ',
      '.',
      '\u0000',
      '…',
    ];
    const result = plan(
      nasty.map((title, i) => file(`n${i}.md`, `# ${title}\n`)),
    );
    for (const scribble of plannedScribbles(result)) {
      expect(scribble.file).toMatch(/^[a-z0-9][a-z0-9-]*\.md$/);
    }
    expect(plannedScribbles(result).map((s) => s.file)).toContain(
      'etc-passwd.md',
    );
  });

  it('gives every scribble a new id', () => {
    const result = plan(
      [file('a.md', '# A\n'), folder('b', (dir) => [file('c.md', 'C', dir)])],
      { takenIds: new Set(['draft', 'notes']) },
    );
    const ids = plannedScribbles(result).map((s) => s.id);
    expect(new Set(ids).size).toBe(3);
    for (const id of ids) {
      expect(['draft', 'notes']).not.toContain(id);
    }
    expect(importNodes(result)).toEqual([
      { id: ids[0], file: 'a.md' },
      { id: ids[1], file: 'b.md', children: [{ id: ids[2], file: 'c.md' }] },
    ]);
  });

  it('warns about relative links and images that will not resolve', () => {
    const result = plan([
      file(
        'a.md',
        '# A\n\n![Map](images/map.png) [Other](../other.md) [Web](https://x.org) [Top](#top)\n\n`[code](x.md)`\n',
      ),
      file('b.md', '# B\n\n[ref]: notes.md\n\nSee [the notes][ref].\n'),
      file('c.md', '# C\n\n[x](1.md) [y](2.md) [z](3.md) [w](4.md)\n'),
      file('d.md', '# D\n\n![Same](same.png)\n', TARGET.folderPath),
      file('e.md', '# E\n\n[Abs](/x.md)\n'),
    ]);
    expect(result.warnings).toEqual([
      'a.md: the links to images/map.png and ../other.md will not resolve from draft/; copy what they point to or fix the links',
      'b.md: the link to notes.md will not resolve from draft/; copy what it points to or fix the link',
      'c.md: the links to 1.md, 2.md, 3.md and 1 more will not resolve from draft/; copy what they point to or fix the links',
    ]);
  });

  it('warns about wikilinks only when no scribble has their title', () => {
    const text =
      '# A\n\nSee [[Other note]], [[Third|alias]] and [[other  NOTE]].\n';
    const result = plan([
      file('a.md', text),
      file('b.md', '# B\n\n[[b]] and [[D’s note]]\n'),
      file('c.md', '# C\n\n[[\n]] `[[code]]` ![[embed.png]]\n'),
      file('d.md', "# D's note\n"),
    ]);
    expect(textOf(result, 'a.md')).toBe(text);
    expect(result.warnings).toEqual([
      "a.md: no scribble is called 'Other note' and 'Third', so the wikilinks to them lead nowhere",
    ]);
    expect(
      plan([file('a.md', text)], { existingTitles: ['third'] }).warnings,
    ).toEqual([
      "a.md: no scribble is called 'Other note', so the wikilink to it leads nowhere",
    ]);
    expect(
      plan([file('a.md', text)], { existingTitles: ['Third', 'Other Note'] })
        .warnings,
    ).toEqual([]);
  });

  it('warns once for all files past three with wikilinks that lead nowhere', () => {
    const files = ['a', 'b', 'c', 'd', 'e'].map((name) =>
      file(`${name}.md`, `# ${name}\n\n[[Gone ${name}]] and [[gone A]]\n`),
    );
    expect(plan(files.slice(0, 3)).warnings).toHaveLength(3);
    expect(plan(files).warnings).toEqual([
      "Wikilinks in 5 files lead nowhere: no scribble is called 'Gone a', 'Gone b', 'Gone c' and 2 more (in a.md, b.md, c.md and 2 more)",
    ]);
  });

  it('warns about lines that look like Scroll markers', () => {
    const result = plan([
      file('a.md', '# A\n\nText.\n<!-- scribble:old -->\n'),
      file('b.md', '# B\n\nA scribble is a note.\n'),
      folder('sub', (dir) => [file('c.md', '# C\r\nx <!--scribble\r\n', dir)]),
    ]);
    expect(textOf(result, 'a.md')).toBe(
      '# A\n\nText.\n<!-- scribble:old -->\n',
    );
    expect(result.warnings).toEqual([
      "a.md can't be shown in the Scroll until its line 4 is changed: it looks like a Scroll marker (<!-- scribble...)",
      "sub/c.md can't be shown in the Scroll until its line 2 is changed: it looks like a Scroll marker (<!-- scribble...)",
    ]);
  });
});

describe('samePlan', () => {
  const entries = () => [file('a.md', '# A\n'), file('b.md', '# B\n')];

  it('ignores ids', () => {
    expect(
      samePlan(plan(entries()), plan(entries(), { random: Math.random })),
    ).toBe(true);
  });

  it('sees another mode, file name or warning', () => {
    const shown = plan(entries());
    expect(samePlan(shown, plan(entries(), { mode: 'move' }))).toBe(false);
    expect(
      samePlan(shown, plan(entries(), { existingNames: new Set(['a.md']) })),
    ).toBe(false);
    expect(
      samePlan(
        shown,
        plan([file('a.md', '# A\n\n[[Wiki]]\n'), file('b.md', '# B\n')]),
      ),
    ).toBe(false);
  });
});

describe('scanning once', () => {
  const entries = () => [
    folder('chapter', (dir) => [
      file('index.md', '# Chapter\n', dir),
      file('a.md', 'A [link](a.png) <!-- scribble:zz -->\n', dir),
      file('map.png', undefined, dir),
    ]),
    file('b.md', 'B.\n'),
    file('.hidden.md', 'H.\n'),
  ];

  it('scans each file once across the copy plan, the move plan and the write', async () => {
    const scans = new Map<string, number>();
    const scan = newImportScan('heading', TARGET.folderPath, (entry) =>
      scans.set(entry.path, (scans.get(entry.path) ?? 0) + 1),
    );
    const read = entries();
    expect(await scanImport(read, scan, { isCancelled: () => false })).toBe(
      true,
    );
    const copy = plan(read, { scan });
    const move = plan(read, { scan, mode: 'move' });
    const write = plan(read, {
      scan,
      mode: 'move',
      existingNames: new Set(['b.md']),
      takenIds: new Set(['zz']),
    });
    expect([...scans.values()]).toEqual([1, 1, 1]);
    expect([...scans.keys()].sort()).toEqual([
      `${ROOT}/b.md`,
      `${ROOT}/chapter/a.md`,
      `${ROOT}/chapter/index.md`,
    ]);
    // The same plans as without the scan; names and ids still per plan.
    expect(shape(copy)).toBe(shape(plan(entries())));
    expect(shape(move)).toBe(shape(plan(entries(), { mode: 'move' })));
    expect(shape(write)).toBe('B=b-2.md Chapter=chapter.md(A=a.md)');
    expect(copy.warnings).toEqual(plan(entries()).warnings);
    expect(write.warnings).toEqual(
      plan(entries(), { takenIds: new Set(['zz']) }).warnings,
    );
    expect(write.warnings.some((w) => w.includes('Scroll marker'))).toBe(true);
  });

  it('fills the scan while planning, and ignores one for another mode or folder', () => {
    let count = 0;
    const scan = newImportScan('heading', TARGET.folderPath, () => count++);
    plan(entries(), { scan });
    expect(count).toBe(3);
    const read = entries();
    plan(read, { scan });
    plan(read, { scan });
    expect(count).toBe(6);
    const other = plan(read, { scan, titleMode: 'frontmatter' });
    expect(textOf(other, 'b.md')).toBe('---\ntitle: B\n---\nB.\n');
    plan(read, { scan, target: { ...TARGET, folderPath: '/elsewhere' } });
    expect(count).toBe(6);
  });

  it('stops when cancelled', async () => {
    const scan = newImportScan('heading', TARGET.folderPath);
    expect(await scanImport(entries(), scan, { isCancelled: () => true })).toBe(
      false,
    );
  });
});

describe('describing the plan', () => {
  const entries = () => [
    folder('chapter', (dir) => [
      file('index.md', '# Chapter\n', dir),
      file('a.md', '# A\n', dir),
      file('b.md', 'B.\n', dir),
      file('map.png', undefined, dir),
    ]),
    folder('ideas', (dir) => [file('x.md', '# X\n', dir)]),
    file('notes.txt'),
    file('.DS_Store'),
  ];

  it('counts files, scribbles, nested scribbles and skipped files', () => {
    expect(describeImport(plan(entries()))).toBe(
      'Import 4 files into Draft as 2 scribbles with 3 nested scribbles. 2 files will be skipped.',
    );
    expect(
      describeImport(plan([file('a.md', '# A\n')], { mode: 'move' })),
    ).toBe('Move 1 file into Draft as 1 scribble.');
    expect(
      describeImport(
        plan([folder('f', (dir) => [file('a.md', '# A\n', dir)])], {
          target: { ...TARGET, label: "'Chapter One'" },
        }),
      ),
    ).toBe(
      "Import 1 file into 'Chapter One' as 1 scribble with 1 nested scribble.",
    );
  });

  it('keeps names and titles from forging plan lines or links', () => {
    const result = plan([
      file(
        'x\n## Skipped\n- evil.md',
        '# [Undo](command:workbench.action.reloadWindow)\n\n[see](../other[1].md)\n',
      ),
      file('img\r\n- fake: line.png'),
      folder('dir\u2028x', (dir) => [file('a.md', 'A [[w]].\n', dir)]),
    ]);
    const document = planDocument(result);
    expect(document).not.toMatch(/\]\(command:/);
    expect(document).toContain(
      '- \\[Undo\\]\\(command:workbench.action.reloadWindow): undo-command-workbench-action-reloadwindow.md (from x\uFFFD## Skipped\uFFFD- evil.md)',
    );
    expect(document).toContain(
      '- img\uFFFD\uFFFD- fake: line.png: not markdown',
    );
    expect(document).toContain(
      'the link to ../other%5B1%5D.md will not resolve',
    );
    expect(document).toContain(
      "dir\uFFFDx/a.md: no scribble is called 'w', so the wikilink to it leads nowhere",
    );
    // One line per scribble, skipped file and warning: none forged.
    expect(
      document.split('\n').filter((line) => line.startsWith('- ')),
    ).toHaveLength(5);
  });

  it('asks the question once the plan is open', () => {
    expect(importQuestion(plan([file('a.md', '# A\n')]))).toBe(
      'Import 1 file into Draft?',
    );
    expect(
      importQuestion(
        plan([file('a.md', '# A\n'), file('b.md', 'B\n')], { mode: 'move' }),
      ),
    ).toBe('Move 2 files into Draft?');
  });

  it('counts nested scribbles at every depth', () => {
    const deep = plan([
      folder('part', (dir) => [
        folder('chapter', (sub) => [file('scene.md', '# Scene\n', sub)], dir),
      ]),
    ]);
    expect(shape(deep)).toBe(
      'Part=part.md(Chapter=chapter.md(Scene=scene.md))',
    );
    expect(describeImport(deep)).toBe(
      'Import 1 file into Draft as 1 scribble with 2 nested scribbles.',
    );
  });

  it('says when there are many files', () => {
    const many = Array.from({ length: MANY_FILES + 1 }, (_, i) =>
      file(`${i}.md`, `# N${i}\n`),
    );
    expect(describeImport(plan(many, { random: Math.random }))).toBe(
      'Import 501 files into Draft as 501 scribbles. That is more than 500 files: check the plan before you go on.',
    );
  });

  it('writes the plan as a document', () => {
    const result = plan([...entries(), file('w.md', 'Text [[wiki]].\n')]);
    expect(planDocument(result)).toBe(
      [
        '# Import plan',
        '',
        'Import 5 files into Draft as 3 scribbles with 3 nested scribbles. 2 files will be skipped.',
        '',
        'New files go into draft/; the originals are not changed.',
        '',
        '## Scribbles',
        '',
        '- Chapter: chapter.md (from chapter/index.md)',
        '  - A: a.md (from chapter/a.md)',
        '  - B: b.md (from chapter/b.md, title added)',
        '- Ideas: ideas.md (from ideas/, new file)',
        '  - X: x.md (from ideas/x.md)',
        '- W: w.md (from w.md, title added)',
        '',
        '## Skipped',
        '',
        '- chapter/map.png: not markdown',
        '- notes.txt: not markdown',
        '',
        'Left out without a mention: 1 hidden file or folder (names that start with a dot, and node_modules).',
        '',
        '## Check afterwards',
        '',
        "- w.md: no scribble is called 'wiki', so the wikilink to it leads nowhere",
        '',
      ].join('\n'),
    );
    expect(planDocument(plan([file('a.md', '# A\n')], { mode: 'move' }))).toBe(
      [
        '# Import plan',
        '',
        'Move 1 file into Draft as 1 scribble.',
        '',
        'The files move into draft/ and get new names; the folders they were in stay where they are.',
        '',
        '## Scribbles',
        '',
        '- A: a.md (from a.md)',
        '',
      ].join('\n'),
    );
  });
});
