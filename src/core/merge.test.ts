import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ScribbleNode, Section } from './manifest/types';
import { mergeBodies, mergeNodes, mergeTexts } from './merge';

function fixture(name: string): string {
  return readFileSync(join(__dirname, '__fixtures__/merge', name), 'utf8');
}

const crlf = (text: string) => text.replace(/\n/g, '\r\n');
const others = () => [
  { text: fixture('calm.md'), title: 'Calm', name: 'calm.md' },
  { text: fixture('gulls.md'), title: 'Gulls', name: 'gulls.md' },
  { text: fixture('empty.md'), title: 'Empty', name: 'empty.md' },
];
const heading = { titleMode: 'heading' } as const;

describe('mergeTexts', () => {
  it('keeps titles as headings one level down (golden)', () => {
    expect(
      mergeTexts(fixture('target.md'), others(), {
        ...heading,
        keepTitles: true,
      }),
    ).toEqual({ ok: true, text: fixture('keep.md') });
  });

  it('keeps footnotes with the same name apart', () => {
    const merge = (target: string, text: string) =>
      mergeTexts(target, [{ text, title: 'B', name: 'b.md' }], {
        ...heading,
        keepTitles: false,
      });
    const a = '# A\n\nOne[^1]\n\n[^1]: first\n';
    const b = '# B\n\nTwo[^1]\n\n[^1]: second\n';
    const merged = `${a}\nTwo[^1-2]\n\n[^1-2]: second\n`;
    expect(merge(a, b)).toEqual({ ok: true, text: merged });
    expect(merge(crlf(a), crlf(b))).toEqual({ ok: true, text: crlf(merged) });
  });

  it('drops title headings without keepTitles (golden)', () => {
    expect(
      mergeTexts(fixture('target.md'), others(), {
        ...heading,
        keepTitles: false,
      }),
    ).toEqual({ ok: true, text: fixture('discard.md') });
  });

  it('writes the target line endings', () => {
    const result = mergeTexts(crlf(fixture('target.md')), others(), {
      ...heading,
      keepTitles: true,
    });
    expect(result).toEqual({ ok: true, text: crlf(fixture('keep.md')) });
  });

  it('takes the line ending from the whole target, CR included', () => {
    const other = [{ text: '# X\n\nx\n', title: 'X', name: 'x.md' }];
    const options = { ...heading, keepTitles: false };
    // A one-line body says nothing; the front matter does.
    expect(
      mergeTexts('---\r\nstatus: x\r\n---\r\nOne line', other, options),
    ).toEqual({
      ok: true,
      text: '---\r\nstatus: x\r\n---\r\nOne line\r\n\r\nx\r\n',
    });
    expect(mergeTexts('# T\r\rBody\r', other, options)).toEqual({
      ok: true,
      text: '# T\r\rBody\r\rx\r',
    });
  });

  it('never opens a text without front matter with a --- line', () => {
    const scene = {
      text: '# Interlude\n\n---\n\nShe left: the end\n\n---\n',
      title: 'Interlude',
      name: 'i.md',
    };
    const options = { ...heading, keepTitles: false };
    expect(mergeTexts('', [scene], options)).toEqual({
      ok: true,
      text: '\n---\n\nShe left: the end\n\n---\n',
    });
    expect(mergeTexts('\uFEFF', [scene], options)).toMatchObject({
      ok: true,
      text: expect.not.stringMatching(/^\uFEFF?---/) as unknown,
    });
    // With front matter of its own, the target's head comes first.
    expect(mergeTexts('---\na: 1\n---\n', [scene], options)).toEqual({
      ok: true,
      text: '---\na: 1\n---\n---\n\nShe left: the end\n\n---\n',
    });
  });

  it('refuses front matter without a closing fence', () => {
    expect(
      mergeTexts(
        fixture('target.md'),
        [{ text: '---\nstatus: x\n\nText\n', title: 'X', name: 'x.md' }],
        { ...heading, keepTitles: true },
      ),
    ).toEqual({
      ok: false,
      message:
        'The front matter of x.md has no closing --- line. Add the closing --- line first.',
    });
    expect(
      mergeTexts('---\nopen\n', [], { ...heading, keepTitles: true }),
    ).toMatchObject({ ok: false, message: /the first scribble/ });
  });
});

describe('mergeBodies', () => {
  it('uses titles from the front matter in frontmatter mode', () => {
    const options = { titleMode: 'frontmatter', keepTitles: true } as const;
    expect(
      mergeBodies(
        'Target text.\n',
        [{ body: '# Inside\n\nText.\n', title: 'Second' }],
        options,
      ),
    ).toBe('Target text.\n\n## Second\n\n## Inside\n\nText.\n');
    expect(
      mergeBodies(
        'Target text.\n',
        [{ body: '# Inside\n\nText.\n', title: 'Second' }],
        { ...options, keepTitles: false },
      ),
    ).toBe('Target text.\n\n# Inside\n\nText.\n');
  });

  it('puts titles below a deeper target title and clamps at level 6', () => {
    expect(
      mergeBodies(
        '##### Deep target\n',
        [{ body: '# Other\n\n## Sub\n', title: 'Other' }],
        { ...heading, keepTitles: true },
      ),
    ).toBe('##### Deep target\n\n###### Other\n\n###### Sub\n');
  });

  it('handles empty bodies', () => {
    expect(
      mergeBodies('', [{ body: '', title: 'Nothing' }], {
        ...heading,
        keepTitles: false,
      }),
    ).toBe('');
    expect(
      mergeBodies('', [{ body: 'Text.', title: 'T' }], {
        ...heading,
        keepTitles: false,
      }),
    ).toBe('Text.\n');
    expect(
      mergeBodies('# Target\n', [{ body: '', title: 'Take #' }], {
        ...heading,
        keepTitles: true,
      }),
    ).toBe('# Target\n\n## Take \\#\n');
  });
});

describe('mergeNodes', () => {
  const node = (id: string, children?: ScribbleNode[]): ScribbleNode =>
    children ? { id, file: `${id}.md`, children } : { id, file: `${id}.md` };
  const sections = (): Section[] => [
    {
      id: 'draft',
      title: 'Draft',
      folder: 'draft',
      children: [
        node('a', [node('a1')]),
        node('b', [node('b1'), node('c', [node('c1')])]),
        node('d'),
      ],
    },
    {
      id: 'notes',
      title: 'Notes',
      folder: 'notes',
      children: [node('n', [node('n1')]), node('e')],
    },
    {
      id: 'trash',
      title: 'Trash',
      folder: 'trash',
      kind: 'trash',
      children: [],
    },
  ];
  const shape = (nodes: readonly ScribbleNode[]): string =>
    nodes
      .map((n) => (n.children ? `${n.id}(${shape(n.children)})` : n.id))
      .join(' ');

  it('reparents the children of merged scribbles and trashes them', () => {
    const result = mergeNodes(sections(), 'a', ['b', 'c']);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const [draft, , trash] = result.sections;
    expect(shape(draft?.children ?? [])).toBe('a(a1 b1 c1) d');
    expect(shape(trash?.children ?? [])).toBe('b(c)');
    expect(trash?.children[0]?.trashedFrom).toEqual({
      section: 'draft',
      parent: null,
      index: 1,
    });
    expect(result.changes.map((change) => `${change.id}>${change.to}`)).toEqual(
      ['b>trash', 'c>trash'],
    );
  });

  it('moves children from another section, renaming taken files', () => {
    const input = sections();
    const notes = input[1] as Section;
    (notes.children[0] as ScribbleNode).children = [{ id: 'x', file: 'a1.md' }];
    const result = mergeNodes(input, 'a', ['n']);
    expect(result.ok && shape(result.sections[0]?.children ?? [])).toBe(
      'a(a1 x) b(b1 c(c1)) d',
    );
    expect(result.ok && result.changes).toEqual([
      {
        id: 'x',
        from: 'notes',
        to: 'draft',
        fromFile: 'a1.md',
        toFile: 'a1-2.md',
      },
      { id: 'n', from: 'notes', to: 'trash', fromFile: 'n.md', toFile: 'n.md' },
    ]);
  });

  it('merges a child into its parent', () => {
    const result = mergeNodes(sections(), 'b', ['c']);
    expect(result.ok && shape(result.sections[0]?.children ?? [])).toBe(
      'a(a1) b(b1 c1) d',
    );
  });

  it('puts the children of a nested merged scribble in its place', () => {
    const draft = (children: ScribbleNode[]): Section[] => [
      { id: 'draft', title: 'Draft', folder: 'draft', children },
      {
        id: 'trash',
        title: 'Trash',
        folder: 'trash',
        kind: 'trash',
        children: [],
      },
    ];
    const merge = (children: ScribbleNode[], target: string, ids: string[]) => {
      const result = mergeNodes(draft(children), target, ids);
      return result.ok
        ? shape(result.sections[0]?.children ?? [])
        : result.error;
    };
    // Reading order A, B, C, X, Y stays C, X, Y.
    expect(
      merge([node('a', [node('b', [node('c'), node('x')]), node('y')])], 'a', [
        'b',
      ]),
    ).toBe('a(c x y)');
    // A merged scribble inside another one: both make way, in place.
    expect(
      merge(
        [node('t'), node('m', [node('p'), node('n', [node('q')]), node('r')])],
        't',
        ['m', 'n'],
      ),
    ).toBe('t(p q r)');
    expect(
      merge(
        [
          node('a', [
            node('b', [node('n', [node('q')]), node('c')]),
            node('d'),
          ]),
        ],
        'a',
        ['b', 'n'],
      ),
    ).toBe('a(q c d)');
  });

  it('refuses unknown, trashed and ancestor scribbles', () => {
    expect(mergeNodes(sections(), 'zz', ['a'])).toMatchObject({ ok: false });
    expect(mergeNodes(sections(), 'a', ['zz'])).toMatchObject({ ok: false });
    expect(mergeNodes(sections(), 'c1', ['b'])).toMatchObject({
      ok: false,
      error: 'A scribble cannot be merged into one of its own children',
    });
    const trashed = mergeNodes(sections(), 'a', ['d']);
    const after = trashed.ok ? trashed.sections : [];
    expect(mergeNodes(after, 'a', ['d'])).toMatchObject({
      ok: false,
      error: 'Scribbles in the Trash cannot be merged',
    });
  });
});
