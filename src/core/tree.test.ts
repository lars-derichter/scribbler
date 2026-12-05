import { describe, expect, it } from 'vitest';
import type { ScribbleNode, Section } from './manifest/types';
import {
  ancestors,
  collectIds,
  findNode,
  findSection,
  flatten,
  indent,
  insertNodes,
  moveDown,
  moveNodes,
  moveUp,
  nodeLocations,
  outdent,
  removeNodes,
  restoreNodes,
  sectionChanges,
  sectionFiles,
  subtreeIds,
  trashNodes,
  trashSection,
  type TreeResult,
  updateNode,
  walk,
} from './tree';

/** Builds a node tree from `a(b c(d)) e` notation; files are `<id>.md`. */
function nodes(spec: string): ScribbleNode[] {
  const tokens = spec.match(/[^\s()]+|[()]/g) ?? [];
  let position = 0;
  const parseList = (): ScribbleNode[] => {
    const list: ScribbleNode[] = [];
    while (position < tokens.length && tokens[position] !== ')') {
      const id = tokens[position++] as string;
      const node: ScribbleNode = { id, file: `${id}.md` };
      if (tokens[position] === '(') {
        position++;
        node.children = parseList();
        position++; // ')'
      }
      list.push(node);
    }
    return list;
  };
  return parseList();
}

function outline(draft: string, notes = '', trash = ''): Section[] {
  return [
    { id: 'draft', title: 'Draft', folder: 'draft', children: nodes(draft) },
    { id: 'notes', title: 'Notes', folder: 'notes', children: nodes(notes) },
    {
      id: 'trash',
      title: 'Trash',
      folder: 'trash',
      kind: 'trash',
      children: nodes(trash),
    },
  ];
}

/** Renders sections back to `draft: a(b c) | notes: | trash:` notation. */
function show(sections: readonly Section[]): string {
  const list = (items: readonly ScribbleNode[]): string =>
    items
      .map((node) =>
        node.children ? `${node.id}(${list(node.children)})` : node.id,
      )
      .join(' ');
  return sections
    .map((section) => `${section.id}: ${list(section.children)}`.trimEnd())
    .join(' | ');
}

function ok(result: TreeResult): Section[] {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.sections;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

const sample = () => deepFreeze(outline('a(b c(d)) e', 'n1', 'old'));

describe('queries', () => {
  it('finds a node with its location', () => {
    const location = findNode(sample(), 'd');
    expect(location).toMatchObject({
      node: { id: 'd', file: 'd.md' },
      sectionId: 'draft',
      parentId: 'c',
      index: 0,
      depth: 3,
    });
    expect(location?.path.map((n) => n.id)).toEqual(['a', 'c', 'd']);
    expect(findNode(sample(), 'e')).toMatchObject({
      parentId: null,
      index: 1,
      depth: 1,
    });
    expect(findNode(sample(), 'nope')).toBeUndefined();
  });

  it('maps every node to the location findNode gives', () => {
    const sections = sample();
    const locations = nodeLocations(sections);
    expect([...locations.keys()]).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
      'n1',
      'old',
    ]);
    for (const [id, location] of locations) {
      expect(location).toEqual(findNode(sections, id));
    }
  });

  it('walks in outline order', () => {
    expect(flatten(sample()).map((l) => l.node.id)).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
      'n1',
      'old',
    ]);
  });

  it('skips children when the visitor returns false', () => {
    const seen: string[] = [];
    walk(sample(), ({ node }) => {
      seen.push(node.id);
      return node.id !== 'a';
    });
    expect(seen).toEqual(['a', 'e', 'n1', 'old']);
  });

  it('lists ancestors and subtrees', () => {
    expect(ancestors(sample(), 'd').map((n) => n.id)).toEqual(['a', 'c']);
    expect(ancestors(sample(), 'a')).toEqual([]);
    expect(ancestors(sample(), 'nope')).toEqual([]);
    expect(subtreeIds(sample(), 'a')).toEqual(['a', 'b', 'c', 'd']);
    expect(subtreeIds(sample(), 'e')).toEqual(['e']);
    expect(subtreeIds(sample(), 'nope')).toEqual([]);
  });

  it('collects ids and files', () => {
    expect([...collectIds(sample())].sort()).toEqual(
      ['a', 'b', 'c', 'd', 'e', 'n1', 'old', 'draft', 'notes', 'trash'].sort(),
    );
    expect([...sectionFiles(sample()[0]!)]).toEqual([
      'a.md',
      'b.md',
      'c.md',
      'd.md',
      'e.md',
    ]);
  });

  it('finds sections', () => {
    expect(findSection(sample(), 'notes')?.title).toBe('Notes');
    expect(trashSection(sample())?.id).toBe('trash');
    expect(trashSection(sample().slice(0, 2))).toBeUndefined();
  });

  it('reports nodes that changed section', () => {
    const before = sample();
    const after = ok(
      moveNodes(before, ['c', 'e'], {
        sectionId: 'notes',
        parentId: null,
        index: 0,
      }),
    );
    const changes = [
      { id: 'c', from: 'draft', to: 'notes', fromFile: 'c.md', toFile: 'c.md' },
      { id: 'd', from: 'draft', to: 'notes', fromFile: 'd.md', toFile: 'd.md' },
      { id: 'e', from: 'draft', to: 'notes', fromFile: 'e.md', toFile: 'e.md' },
    ];
    expect(sectionChanges(before, after)).toEqual(changes);
  });

  it('reports renamed files within a section', () => {
    const before = sample();
    const after = updateNode(before, 'b', (node) => ({
      ...node,
      file: 'x.md',
    }));
    expect(sectionChanges(before, after)).toEqual([
      { id: 'b', from: 'draft', to: 'draft', fromFile: 'b.md', toFile: 'x.md' },
    ]);
  });
});

describe('updateNode', () => {
  it('replaces one node', () => {
    const sections = sample();
    const updated = updateNode(sections, 'd', (node) => ({
      ...node,
      file: 'renamed.md',
    }));
    expect(findNode(updated, 'd')?.node.file).toBe('renamed.md');
    expect(findNode(sections, 'd')?.node.file).toBe('d.md');
  });

  it('returns the input for unknown ids', () => {
    const sections = sample();
    expect(updateNode(sections, 'nope', (n) => n)).toBe(sections);
  });
});

describe('insertNodes', () => {
  it('inserts at a position', () => {
    const result = insertNodes(sample(), nodes('x y(z)'), {
      sectionId: 'draft',
      parentId: 'a',
      index: 1,
    });
    expect(show(ok(result))).toBe(
      'draft: a(b x y(z) c(d)) e | notes: n1 | trash: old',
    );
  });

  it('creates a children list and clamps the index', () => {
    expect(
      show(
        ok(
          insertNodes(sample(), nodes('x'), {
            sectionId: 'draft',
            parentId: 'e',
            index: 99,
          }),
        ),
      ),
    ).toBe('draft: a(b c(d)) e(x) | notes: n1 | trash: old');
    expect(
      show(
        ok(
          insertNodes(sample(), nodes('x'), {
            sectionId: 'notes',
            parentId: null,
            index: -3,
          }),
        ),
      ),
    ).toBe('draft: a(b c(d)) e | notes: x n1 | trash: old');
  });

  it('rejects ids in use, unknown targets and parents in other sections', () => {
    const target = { sectionId: 'draft', parentId: null, index: 0 };
    expect(insertNodes(sample(), nodes('d'), target)).toEqual({
      ok: false,
      error: "The id 'd' is already in use",
    });
    expect(insertNodes(sample(), nodes('x(x)'), target)).toEqual({
      ok: false,
      error: "The id 'x' is already in use",
    });
    expect(
      insertNodes(sample(), nodes('x'), { ...target, sectionId: 'nope' }),
    ).toEqual({ ok: false, error: "Unknown section 'nope'" });
    expect(
      insertNodes(sample(), nodes('x'), { ...target, parentId: 'nope' }),
    ).toEqual({ ok: false, error: "Unknown scribble 'nope'" });
    expect(
      insertNodes(sample(), nodes('x'), { ...target, parentId: 'n1' }),
    ).toEqual({ ok: false, error: "Scribble 'n1' is not in section 'draft'" });
  });
});

describe('removeNodes', () => {
  it('removes nodes with their subtrees in outline order', () => {
    const { sections, removed } = removeNodes(sample(), ['e', 'c', 'n1']);
    expect(show(sections)).toBe('draft: a(b) | notes: | trash: old');
    expect(removed.map((n) => n.id)).toEqual(['c', 'e', 'n1']);
    expect(removed[0]?.children?.[0]?.id).toBe('d');
  });

  it('drops an emptied children list', () => {
    const { sections } = removeNodes(sample(), ['d']);
    expect(findNode(sections, 'c')?.node).toEqual({ id: 'c', file: 'c.md' });
  });

  it('removes a selected ancestor only once', () => {
    const { removed } = removeNodes(sample(), ['d', 'a', 'b']);
    expect(removed.map((n) => n.id)).toEqual(['a']);
  });

  it('returns the input for unknown ids', () => {
    const sections = sample();
    expect(removeNodes(sections, ['nope'])).toEqual({ sections, removed: [] });
    expect(removeNodes(sections, ['nope']).sections).toBe(sections);
  });
});

describe('moveNodes', () => {
  it('moves to another parent', () => {
    expect(
      show(
        ok(
          moveNodes(sample(), ['e'], {
            sectionId: 'draft',
            parentId: 'c',
            index: 0,
          }),
        ),
      ),
    ).toBe('draft: a(b c(e d)) | notes: n1 | trash: old');
  });

  it('keeps the outline order of a multi-selection', () => {
    expect(
      show(
        ok(
          moveNodes(sample(), ['e', 'b', 'd'], {
            sectionId: 'notes',
            parentId: null,
            index: 1,
          }),
        ),
      ),
    ).toBe('draft: a(c) | notes: n1 b d e | trash: old');
  });

  it('moves only the ancestor when a descendant is selected too', () => {
    expect(
      show(
        ok(
          moveNodes(sample(), ['d', 'c'], {
            sectionId: 'draft',
            parentId: null,
            index: 2,
          }),
        ),
      ),
    ).toBe('draft: a(b) e c(d) | notes: n1 | trash: old');
  });

  it('adjusts the index when moving down within the same parent', () => {
    const sections = deepFreeze(outline('a b c d'));
    // Drop before d (index 3): a and b go between c and d.
    expect(
      show(
        ok(
          moveNodes(sections, ['a', 'b'], {
            sectionId: 'draft',
            parentId: null,
            index: 3,
          }),
        ),
      ),
    ).toBe('draft: c a b d | notes: | trash:');
    expect(
      show(
        ok(
          moveNodes(sections, ['d'], {
            sectionId: 'draft',
            parentId: null,
            index: 1,
          }),
        ),
      ),
    ).toBe('draft: a d b c | notes: | trash:');
    expect(
      show(
        ok(
          moveNodes(sections, ['a', 'c'], {
            sectionId: 'draft',
            parentId: null,
            index: 2,
          }),
        ),
      ),
    ).toBe('draft: b a c d | notes: | trash:');
  });

  it('rejects moving a node into itself or its own subtree', () => {
    const error = {
      ok: false,
      error: 'A scribble cannot be moved into itself or its own children',
    };
    expect(
      moveNodes(sample(), ['a'], {
        sectionId: 'draft',
        parentId: 'd',
        index: 0,
      }),
    ).toEqual(error);
    expect(
      moveNodes(sample(), ['e', 'c'], {
        sectionId: 'draft',
        parentId: 'c',
        index: 0,
      }),
    ).toEqual(error);
  });

  it('rejects unknown targets', () => {
    expect(
      moveNodes(sample(), ['a'], { sectionId: 'x', parentId: null, index: 0 }),
    ).toEqual({ ok: false, error: "Unknown section 'x'" });
  });

  it('returns the input when nothing is selected', () => {
    const sections = sample();
    const result = moveNodes(sections, ['nope'], {
      sectionId: 'draft',
      parentId: null,
      index: 0,
    });
    expect(result.ok && result.sections).toBe(sections);
  });

  it('records trashedFrom when moving into the trash and clears it when moving out', () => {
    const trashed = ok(
      moveNodes(sample(), ['c'], {
        sectionId: 'trash',
        parentId: null,
        index: 0,
      }),
    );
    expect(findNode(trashed, 'c')?.node.trashedFrom).toEqual({
      section: 'draft',
      parent: 'a',
      index: 1,
    });
    const within = ok(
      moveNodes(trashed, ['c'], {
        sectionId: 'trash',
        parentId: null,
        index: Infinity,
      }),
    );
    expect(findNode(within, 'c')?.node.trashedFrom).toEqual({
      section: 'draft',
      parent: 'a',
      index: 1,
    });
    const back = ok(
      moveNodes(trashed, ['c'], {
        sectionId: 'notes',
        parentId: null,
        index: 0,
      }),
    );
    expect(findNode(back, 'c')?.node.trashedFrom).toBeUndefined();
  });

  it('does not mutate its input', () => {
    const sections = sample();
    const copy = structuredClone(sections);
    ok(
      moveNodes(sections, ['b', 'e'], {
        sectionId: 'notes',
        parentId: 'n1',
        index: 0,
      }),
    );
    expect(sections).toEqual(copy);
  });
});

describe('moveUp and moveDown', () => {
  const flat = () => deepFreeze(outline('a b c d e'));

  it('swaps with the previous or next sibling', () => {
    expect(show(moveUp(flat(), ['c']))).toBe(
      'draft: a c b d e | notes: | trash:',
    );
    expect(show(moveDown(flat(), ['c']))).toBe(
      'draft: a b d c e | notes: | trash:',
    );
  });

  it('is a no-op at the edges', () => {
    const sections = flat();
    expect(moveUp(sections, ['a'])).toBe(sections);
    expect(moveDown(sections, ['e'])).toBe(sections);
    expect(moveUp(sections, ['nope'])).toBe(sections);
  });

  it('moves a run of selected siblings together', () => {
    expect(show(moveUp(flat(), ['c', 'd']))).toBe(
      'draft: a c d b e | notes: | trash:',
    );
    expect(show(moveDown(flat(), ['b', 'c']))).toBe(
      'draft: a d b c e | notes: | trash:',
    );
    expect(show(moveUp(flat(), ['b', 'd']))).toBe(
      'draft: b a d c e | notes: | trash:',
    );
  });

  it('keeps a run blocked at the edge in place', () => {
    const sections = flat();
    expect(moveUp(sections, ['a', 'b'])).toBe(sections);
    expect(show(moveUp(sections, ['a', 'b', 'd']))).toBe(
      'draft: a b d c e | notes: | trash:',
    );
    expect(moveDown(sections, ['d', 'e'])).toBe(sections);
  });

  it('works within nested siblings and across parents at once', () => {
    expect(show(moveDown(sample(), ['b', 'a']))).toBe(
      'draft: e a(b c(d)) | notes: n1 | trash: old',
    );
    const nested = deepFreeze(outline('a(b c) d(e f)'));
    expect(show(moveDown(nested, ['b', 'e']))).toBe(
      'draft: a(c b) d(f e) | notes: | trash:',
    );
  });
});

describe('indent and outdent', () => {
  it('makes a node the last child of its previous sibling', () => {
    expect(show(indent(sample(), ['e']))).toBe(
      'draft: a(b c(d) e) | notes: n1 | trash: old',
    );
    expect(show(indent(sample(), ['c']))).toBe(
      'draft: a(b(c(d))) e | notes: n1 | trash: old',
    );
  });

  it('does not indent the first sibling', () => {
    const sections = sample();
    expect(indent(sections, ['a'])).toBe(sections);
    expect(indent(sections, ['b'])).toBe(sections);
  });

  it('indents a run of siblings under the same parent', () => {
    const flat = deepFreeze(outline('a b c d'));
    expect(show(indent(flat, ['b', 'c']))).toBe(
      'draft: a(b c) d | notes: | trash:',
    );
  });

  it('makes a node the sibling after its former parent', () => {
    expect(show(outdent(sample(), ['d']))).toBe(
      'draft: a(b c d) e | notes: n1 | trash: old',
    );
    expect(show(outdent(sample(), ['b']))).toBe(
      'draft: a(c(d)) b e | notes: n1 | trash: old',
    );
  });

  it('does not outdent direct children of a section', () => {
    const sections = sample();
    expect(outdent(sections, ['a', 'e'])).toBe(sections);
  });

  it('outdents several siblings in order and leaves later siblings with the parent', () => {
    const nested = deepFreeze(outline('p(a b c) q'));
    expect(show(outdent(nested, ['a', 'b']))).toBe(
      'draft: p(c) a b q | notes: | trash:',
    );
    expect(show(outdent(nested, ['a', 'b', 'c']))).toBe(
      'draft: p a b c q | notes: | trash:',
    );
  });
});

/** Sets a node's file name, for collision tests. */
function withFile(sections: Section[], id: string, file: string): Section[] {
  return updateNode(sections, id, (node) => ({ ...node, file }));
}

describe('file name collisions', () => {
  it('renames a file that collides in the trash (QC repro)', () => {
    // Two different scribbles called chapter.md, one already trashed.
    let sections = outline('a', '', 'b');
    sections = withFile(
      withFile(sections, 'a', 'chapter.md'),
      'b',
      'chapter.md',
    );
    const result = trashNodes(deepFreeze(sections), ['a']);
    expect(result.ok && result.changes).toEqual([
      {
        id: 'a',
        from: 'draft',
        to: 'trash',
        fromFile: 'chapter.md',
        toFile: 'chapter-2.md',
      },
    ]);
    const files = [...sectionFiles(ok(result)[2]!)];
    expect(files).toEqual(['chapter.md', 'chapter-2.md']);
  });

  it('compares case-insensitively and keeps the extension', () => {
    let sections = outline('a', 'b');
    sections = withFile(withFile(sections, 'a', 'Notes.TXT'), 'b', 'notes.txt');
    const result = moveNodes(sections, ['a'], {
      sectionId: 'notes',
      parentId: null,
      index: 0,
    });
    expect(findNode(ok(result), 'a')?.node.file).toBe('Notes-2.TXT');
  });

  it('renames descendants and nodes that collide with each other', () => {
    let sections = outline('a(b) c', 'n1', '');
    sections = withFile(sections, 'b', 'n1.md');
    sections = withFile(sections, 'c', 'a.md');
    const result = moveNodes(sections, ['a', 'c'], {
      sectionId: 'notes',
      parentId: null,
      index: Infinity,
    });
    const moved = ok(result);
    expect(['a', 'b', 'c'].map((id) => findNode(moved, id)?.node.file)).toEqual(
      ['a.md', 'n1-2.md', 'a-2.md'],
    );
    expect(result.ok && result.changes.map((c) => c.toFile)).toEqual([
      'a.md',
      'n1-2.md',
      'a-2.md',
    ]);
  });

  it('avoids unlisted files on disk', () => {
    const result = moveNodes(
      outline('a'),
      ['a'],
      { sectionId: 'notes', parentId: null, index: 0 },
      {
        extraTaken: (sectionId) =>
          sectionId === 'notes' ? new Set(['a.md', 'a-2.md']) : new Set(),
      },
    );
    expect(findNode(ok(result), 'a')?.node.file).toBe('a-3.md');
  });

  it('never renames files that stay in their section', () => {
    const sections = outline('a(b) c');
    const result = moveNodes(
      sections,
      ['b'],
      { sectionId: 'draft', parentId: null, index: 0 },
      { extraTaken: () => new Set(['b.md']) },
    );
    expect(findNode(ok(result), 'b')?.node.file).toBe('b.md');
    expect(result.ok && result.changes).toEqual([]);
  });

  it('keeps names of nodes moving within a section when others arrive', () => {
    let sections = outline('a', 'b');
    sections = withFile(sections, 'b', 'a.md');
    const result = moveNodes(sections, ['b', 'a'], {
      sectionId: 'draft',
      parentId: null,
      index: 0,
    });
    const moved = ok(result);
    expect(findNode(moved, 'a')?.node.file).toBe('a.md');
    expect(findNode(moved, 'b')?.node.file).toBe('a-2.md');
  });

  it('renames on restore when the original name was taken meanwhile', () => {
    let sections = ok(trashNodes(deepFreeze(outline('a b')), ['a']));
    sections = withFile(sections, 'b', 'a.md');
    const result = restoreNodes(sections, ['a'], {
      extraTaken: () => new Set(['a-2.md']),
    });
    expect(findNode(ok(result), 'a')?.node.file).toBe('a-3.md');
    expect(result.ok && result.changes).toEqual([
      {
        id: 'a',
        from: 'trash',
        to: 'draft',
        fromFile: 'a.md',
        toFile: 'a-3.md',
      },
    ]);
  });
});

describe('trash and restore', () => {
  it('moves nodes to the end of the trash with their origin', () => {
    const trashed = ok(trashNodes(sample(), ['d', 'e']));
    expect(show(trashed)).toBe('draft: a(b c) | notes: n1 | trash: old d e');
    expect(findNode(trashed, 'd')?.node.trashedFrom).toEqual({
      section: 'draft',
      parent: 'c',
      index: 0,
    });
    expect(findNode(trashed, 'e')?.node.trashedFrom).toEqual({
      section: 'draft',
      parent: null,
      index: 1,
    });
  });

  it('records sequential indexes for siblings trashed together', () => {
    const trashed = ok(trashNodes(deepFreeze(outline('x a b c')), ['a', 'b']));
    expect(
      ['a', 'b'].map((id) => findNode(trashed, id)?.node.trashedFrom?.index),
    ).toEqual([1, 1]);
    expect(show(ok(restoreNodes(trashed, ['a', 'b'])))).toBe(
      'draft: x a b c | notes: | trash:',
    );
  });

  it('restores nodes trashed at different times', () => {
    let sections: Section[] = deepFreeze(outline('x a b c'));
    sections = ok(trashNodes(sections, ['a']));
    sections = ok(trashNodes(sections, ['c']));
    expect(show(sections)).toBe('draft: x b | notes: | trash: a c');
    expect(show(ok(restoreNodes(sections, ['a', 'c'])))).toBe(
      'draft: x a b c | notes: | trash:',
    );
  });

  it('round-trips a nested node', () => {
    const before = sample();
    const trashed = ok(trashNodes(before, ['c']));
    const restored = ok(restoreNodes(trashed, ['c']));
    expect(restored).toEqual(before);
    expect(findNode(restored, 'c')?.node.trashedFrom).toBeUndefined();
  });

  it('ignores nodes already in the trash', () => {
    const sections = sample();
    const result = trashNodes(sections, ['old']);
    expect(result.ok && result.sections).toBe(sections);
  });

  it('fails without a trash section', () => {
    expect(trashNodes(sample().slice(0, 2), ['a'])).toEqual({
      ok: false,
      error: 'This project has no trash section',
    });
  });

  it('restores to the end of the original section when the parent is gone', () => {
    let sections = ok(trashNodes(sample(), ['d']));
    sections = removeNodes(sections, ['c']).sections;
    expect(show(ok(restoreNodes(sections, ['d'])))).toBe(
      'draft: a(b) e d | notes: n1 | trash: old',
    );
  });

  it('restores to the end of the original section when the parent is in the trash', () => {
    let sections = ok(trashNodes(sample(), ['d']));
    sections = ok(trashNodes(sections, ['c']));
    expect(show(ok(restoreNodes(sections, ['d'])))).toBe(
      'draft: a(b) e d | notes: n1 | trash: old c',
    );
  });

  it('restores a parent first when both come back together', () => {
    let sections = ok(trashNodes(sample(), ['d']));
    sections = ok(trashNodes(sections, ['c']));
    // d was trashed first, so it is restored last; c must wait for nothing.
    expect(show(ok(restoreNodes(sections, ['d', 'c'])))).toBe(
      'draft: a(b c(d)) e | notes: n1 | trash: old',
    );
    // Trash order reversed: d (restored first) waits for c.
    const reordered = ok(
      moveNodes(sections, ['d'], {
        sectionId: 'trash',
        parentId: null,
        index: Infinity,
      }),
    );
    expect(show(reordered)).toBe('draft: a(b) e | notes: n1 | trash: old c d');
    expect(show(ok(restoreNodes(reordered, ['c', 'd'])))).toBe(
      'draft: a(b c(d)) e | notes: n1 | trash: old',
    );
  });

  it('falls back to the first non-trash section when the section is gone', () => {
    const trashed = ok(trashNodes(sample(), ['e']));
    const withoutDraft = trashed.filter((s) => s.id !== 'draft');
    expect(show(ok(restoreNodes(withoutDraft, ['e'])))).toBe(
      'notes: n1 e | trash: old',
    );
  });

  it('restores a node without trashedFrom to the first section', () => {
    expect(show(ok(restoreNodes(sample(), ['old'])))).toBe(
      'draft: a(b c(d)) e old | notes: n1 | trash:',
    );
  });

  it('falls back when a waiting parent never comes back', () => {
    // Hand-edited origins that point at each other: neither can go first.
    const sections = outline('a', '', 'p q');
    const trash = sections[2]!;
    trash.children[0]!.trashedFrom = {
      section: 'draft',
      parent: 'q',
      index: 0,
    };
    trash.children[1]!.trashedFrom = {
      section: 'draft',
      parent: 'p',
      index: 0,
    };
    expect(show(ok(restoreNodes(deepFreeze(sections), ['p', 'q'])))).toBe(
      'draft: a q p | notes: | trash:',
    );
  });

  it('records no origin for a node moved below a trashed node (QC repro)', () => {
    let sections = ok(trashNodes(sample(), ['a']));
    sections = ok(
      moveNodes(sections, ['e'], {
        sectionId: 'trash',
        parentId: 'a',
        index: 0,
      }),
    );
    expect(findNode(sections, 'e')?.node.trashedFrom).toBeUndefined();
    sections = ok(restoreNodes(sections, ['a']));
    expect(show(sections)).toBe('draft: a(e b c(d)) | notes: n1 | trash: old');
    expect(flatten(sections).some((l) => l.node.trashedFrom)).toBe(false);
    sections = ok(trashNodes(sections, ['e']));
    expect(findNode(sections, 'e')?.node.trashedFrom).toEqual({
      section: 'draft',
      parent: 'a',
      index: 0,
    });
  });

  it('drops the origin of a trash root indented under another (QC repro)', () => {
    let sections = ok(trashNodes(sample(), ['e']));
    sections = ok(trashNodes(sections, ['a']));
    sections = indent(sections, ['a']);
    expect(show(sections)).toBe('draft: | notes: n1 | trash: old e(a(b c(d)))');
    expect(findNode(sections, 'a')?.node.trashedFrom).toBeUndefined();
    sections = ok(restoreNodes(sections, ['e']));
    expect(show(sections)).toBe('draft: e(a(b c(d))) | notes: n1 | trash: old');
    expect(flatten(sections).some((l) => l.node.trashedFrom)).toBe(false);
  });

  it('drops origins from restored descendants and outdented trash children', () => {
    const sections = outline('', '', 'p(q)');
    sections[2]!.children[0]!.trashedFrom = {
      section: 'draft',
      parent: null,
      index: 0,
    };
    sections[2]!.children[0]!.children![0]!.trashedFrom = {
      section: 'notes',
      parent: null,
      index: 0,
    };
    const restored = ok(restoreNodes(deepFreeze(sections), ['p']));
    expect(findNode(restored, 'q')?.node.trashedFrom).toBeUndefined();
    const plain = outline('', '', 'p(q)');
    plain[2]!.children[0]!.trashedFrom = {
      section: 'draft',
      parent: null,
      index: 0,
    };
    const outdented = outdent(deepFreeze(plain), ['q']);
    expect(findNode(outdented, 'q')?.node.trashedFrom).toBeUndefined();
    expect(findNode(outdented, 'p')?.node.trashedFrom).toBeDefined();
  });

  it('drops origins from inserted nodes outside the trash root', () => {
    const inserted = ok(
      insertNodes(
        sample(),
        [
          {
            id: 'x',
            file: 'x.md',
            trashedFrom: { section: 'a', parent: null, index: 0 },
          },
        ],
        { sectionId: 'draft', parentId: null, index: 0 },
      ),
    );
    expect(findNode(inserted, 'x')?.node.trashedFrom).toBeUndefined();
  });

  it('returns the input when nothing in the selection is trashed', () => {
    const sections = sample();
    const result = restoreNodes(sections, ['a']);
    expect(result.ok && result.sections).toBe(sections);
  });

  it('fails when there is no section to restore into', () => {
    const onlyTrash = sample().filter((s) => s.kind === 'trash');
    expect(restoreNodes(onlyTrash, ['old'])).toEqual({
      ok: false,
      error: 'There is no section to restore into',
    });
  });
});
