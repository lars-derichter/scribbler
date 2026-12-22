import { describe, expect, it } from 'vitest';
import {
  isRelativeDestination,
  linkEdits,
  normalizePath,
  rebaseFileText,
  rebaseLinks,
  relinkEdits,
  relativeDestinations,
  relativePath,
} from './links';

const up = (path: string) => `../draft/${path}`;

describe('isRelativeDestination', () => {
  it('is true only for paths relative to the file', () => {
    for (const dest of ['img/a.png', 'a.md#top', '../x.png', 'a%20b.png']) {
      expect(isRelativeDestination(dest)).toBe(true);
    }
    for (const dest of [
      '',
      '#top',
      '/abs.png',
      '//host/x',
      'https://x.org',
      'mailto:a@b.c',
      'C:/x.png',
      '?q',
    ]) {
      expect(isRelativeDestination(dest)).toBe(false);
    }
  });
});

describe('paths', () => {
  it('normalizes and relates absolute paths', () => {
    expect(normalizePath('/p/./draft/../img//a.png')).toBe('/p/img/a.png');
    expect(normalizePath('/../a')).toBe('/a');
    expect(normalizePath('a/../../b')).toBe('../b');
    expect(relativePath('/p/build', '/p/draft/img/a.png')).toBe(
      '../draft/img/a.png',
    );
    expect(relativePath('/p', '/p/draft/a.png')).toBe('draft/a.png');
    expect(relativePath('/p/draft', '/p/draft')).toBe('.');
  });
});

describe('relativeDestinations', () => {
  it('lists relative links, images and references once, not code', () => {
    const body = [
      '![Map](img/map.png) [a](a.md#x) [again](a.md#x) [web](https://x.org)',
      '[top](#top) `[code](code.md)` [ref][r]',
      '',
      '    [indented](block.md)',
      '',
      '[r]: notes.md',
      '[unused]: <other file.md>',
      '',
    ].join('\n');
    expect(relativeDestinations(body)).toEqual([
      'img/map.png',
      'a.md#x',
      'notes.md',
      'other%20file.md',
    ]);
  });
});

describe('rebaseLinks', () => {
  it('rewrites inline links and images, keeping query and fragment', () => {
    expect(
      rebaseLinks(
        'See ![A dot](img/dot.png "Title") and [notes](notes.md#part?x).\n',
        up,
      ),
    ).toEqual({
      text: 'See ![A dot](../draft/img/dot.png "Title") and [notes](../draft/notes.md#part?x).\n',
      unlocated: [],
    });
  });

  it('leaves URLs, anchors, absolute paths and code alone', () => {
    const body = [
      '[web](https://example.org) [top](#top) [abs](/x.png) [mail](mailto:a@b.c)',
      '',
      '`[code](img/a.png)`',
      '',
      '```',
      '![fence](img/a.png)',
      '```',
      '',
      '    ![indented](img/a.png)',
      '',
    ].join('\n');
    expect(rebaseLinks(body, up)).toEqual({ text: body, unlocated: [] });
  });

  it('rewrites angle brackets, parentheses and reference definitions', () => {
    const body =
      '![a](<my pic.png>) [b](a_(1).md) [c][ref] ![d][img]\n\n[ref]: chapter.md\n  [img]: <img/d d.png> "T"\n';
    expect(rebaseLinks(body, up).text).toBe(
      '![a](<../draft/my pic.png>) [b](../draft/a_(1).md) [c][ref] ![d][img]\n\n[ref]: ../draft/chapter.md\n  [img]: <../draft/img/d d.png> "T"\n',
    );
  });

  it('rewrites links in headings, quotes and lists', () => {
    expect(
      rebaseLinks('# [T](t.md)\n\n> ![q](q.png)\n\n- [l](l.md)\n', up).text,
    ).toBe(
      '# [T](../draft/t.md)\n\n> ![q](../draft/q.png)\n\n- [l](../draft/l.md)\n',
    );
  });

  it('leaves a destination it cannot tell apart, and says so', () => {
    const body = 'A [link](a.md) and `see ](a.md)` here.\n';
    expect(rebaseLinks(body, up)).toEqual({
      text: body,
      unlocated: ['a.md'],
    });
    const split = '[link](\na.md)\n';
    expect(rebaseLinks(split, up)).toEqual({
      text: split,
      unlocated: ['a.md'],
    });
    const table = '| a |\n| - |\n| ![x](x.png) |\n';
    expect(rebaseLinks(table, up).unlocated).toEqual(['x.png']);
    const quoted = '[x][r]\n\n> [r]: r.md\n';
    expect(rebaseLinks(quoted, up)).toEqual({
      text: quoted,
      unlocated: ['r.md'],
    });
  });
});

describe('linkEdits', () => {
  it('lists only the edits that change something, in order', () => {
    const body = '[a](a.md) [b](b.md)\n\n[r]: a.md\n';
    const keepB = (path: string) => (path === 'a.md' ? 'x/a.md' : path);
    expect(linkEdits(body, keepB)).toEqual({
      edits: [
        { line: 0, start: 4, end: 8, text: 'x/a.md' },
        { line: 2, start: 5, end: 9, text: 'x/a.md' },
      ],
      unlocated: [],
    });
  });
});

/** `text` with the edits made. */
function applied(text: string, edits: ReturnType<typeof linkEdits>['edits']) {
  const lines = text.split('\n');
  for (const edit of [...edits].reverse()) {
    const line = lines[edit.line] ?? '';
    lines[edit.line] =
      line.slice(0, edit.start) + edit.text + line.slice(edit.end);
  }
  return lines.join('\n');
}

describe('rebaseFileText', () => {
  it('writes links from the new folder, front matter and endings kept', () => {
    const text =
      '---\nstatus: draft\n---\r\n# Ideas\r\n\r\n![Map](img/map.png) [storm](../draft/storm.md#top) [web](https://x.org)\r\n';
    expect(
      rebaseFileText(text, '/p/notes/ideas.md', '/p/draft/storm.md'),
    ).toEqual({
      // A link that still works stays as written.
      text: '---\nstatus: draft\n---\r\n# Ideas\r\n\r\n![Map](../notes/img/map.png) [storm](../draft/storm.md#top) [web](https://x.org)\r\n',
      unlocated: 0,
    });
  });

  it('keeps the text in the same folder', () => {
    const text = '[a](a.md)\n';
    expect(rebaseFileText(text, '/p/draft/b.md', '/p/draft/c.md').text).toBe(
      text,
    );
  });

  it('counts a link it cannot tell apart, and leaves it', () => {
    const text = '[a](a.md) and `[a](a.md)`\n';
    expect(rebaseFileText(text, '/p/notes/b.md', '/p/draft/c.md')).toEqual({
      text,
      unlocated: 1,
    });
  });

  it('leaves the text alone across Windows drives', () => {
    const text = '[a](a.md)\n';
    expect(rebaseFileText(text, '/d:/notes/b.md', '/c:/p/c.md').text).toBe(
      text,
    );
    expect(rebaseFileText(text, '/c:/notes/b.md', '/c:/p/c.md').text).toBe(
      '[a](../notes/a.md)\n',
    );
  });
});

describe('relinkEdits', () => {
  const stay = (path: string) => ({ from: path, to: path });

  it("writes a moved file's links from its new folder", () => {
    const text =
      '# Opening\n\n![Map](../notes/img/map.png) ![Sea](img/sea.png) [calm](calm.md#after)\n[self](#top) [web](https://x.org/a.md)\n';
    const move = { from: 'draft/opening.md', to: 'notes/opening.md' };
    const { edits, unlocated } = relinkEdits(text, move, [move]);
    expect(unlocated).toBe(0);
    expect(applied(text, edits)).toBe(
      '# Opening\n\n![Map](../notes/img/map.png) ![Sea](../draft/img/sea.png) [calm](../draft/calm.md#after)\n[self](#top) [web](https://x.org/a.md)\n',
    );
  });

  it('points links to a moved file at its new place, suffix kept', () => {
    const text = 'See [the calm](calm.md#after) and [q](./calm.md?x=1).\n';
    const moves = [{ from: 'draft/calm.md', to: 'trash/calm.md' }];
    const { edits } = relinkEdits(text, stay('draft/storm.md'), moves);
    expect(applied(text, edits)).toBe(
      'See [the calm](../trash/calm.md#after) and [q](../trash/calm.md?x=1).\n',
    );
    const back = relinkEdits(
      applied(text, edits),
      stay('draft/storm.md'),
      moves.map((move) => ({ from: move.to, to: move.from })),
    );
    expect(applied(applied(text, edits), back.edits)).toBe(
      'See [the calm](calm.md#after) and [q](calm.md?x=1).\n',
    );
  });

  it('follows a rename in the same folder, and a self link', () => {
    const text = '[me](old.md#x) [other](other.md)\n';
    const move = { from: 'draft/old.md', to: 'draft/new.md' };
    expect(applied(text, relinkEdits(text, move, [move]).edits)).toBe(
      '[me](new.md#x) [other](other.md)\n',
    );
  });

  it('knows all moves of a change together', () => {
    const text = '[b](b.md)\n';
    const moves = [
      { from: 'draft/a.md', to: 'notes/a.md' },
      { from: 'draft/b.md', to: 'notes/b.md' },
    ];
    expect(relinkEdits(text, moves[0]!, moves).edits).toEqual([]);
  });

  it('leaves files without a link to a moved file alone', () => {
    const text = '[x](x.md) [[Calm]]\n';
    const moves = [{ from: 'draft/calm.md', to: 'notes/calm.md' }];
    expect(relinkEdits(text, stay('draft/a.md'), moves).edits).toEqual([]);
    expect(relinkEdits('no links', stay('a.md'), moves).edits).toEqual([]);
  });

  it('keeps the encoding a destination was written in', () => {
    const text = '[a](my%20note.md) [b](<my note.md>)\n';
    const moves = [{ from: 'draft/my note.md', to: 'notes/my note.md' }];
    expect(
      applied(text, relinkEdits(text, stay('draft/x.md'), moves).edits),
    ).toBe('[a](../notes/my%20note.md) [b](<../notes/my note.md>)\n');
    const angled = '[a](<a.md#x>)\n';
    const odd = [{ from: 'draft/a.md', to: 'notes/a (1) #2.md' }];
    expect(
      applied(angled, relinkEdits(angled, stay('draft/x.md'), odd).edits),
    ).toBe('[a](<../notes/a (1) %232.md#x>)\n');
    const plain = '[a](a.md)\n';
    const spaced = [{ from: 'draft/a.md', to: 'notes/a (1).md' }];
    expect(
      applied(plain, relinkEdits(plain, stay('draft/x.md'), spaced).edits),
    ).toBe('[a](../notes/a%20%281%29.md)\n');
  });

  it('finds percent-encoded names, hex digits in either case', () => {
    const moves = [
      { from: 'draft/café.md', to: 'notes/café.md' },
      { from: 'draft/a[1].md', to: 'notes/a[1].md' },
    ];
    for (const text of [
      '[c](caf%C3%A9.md) [a](a%5B1%5D.md)\n',
      '[c](caf%c3%a9.md) [a](a%5b1%5d.md)\n',
    ]) {
      expect(
        applied(text, relinkEdits(text, stay('draft/x.md'), moves).edits),
      ).toBe('[c](../notes/caf%C3%A9.md) [a](../notes/a%5B1%5D.md)\n');
    }
  });

  it('matches paths whatever their case only with foldCase', () => {
    const text = '[c](Calm.md)\n';
    const moves = [{ from: 'draft/calm.md', to: 'notes/calm.md' }];
    expect(relinkEdits(text, stay('draft/x.md'), moves).edits).toEqual([]);
    expect(
      relinkEdits(text, stay('draft/x.md'), moves, { foldCase: true }).edits,
    ).toEqual([{ line: 0, start: 4, end: 11, text: '../notes/calm.md' }]);
  });

  it('skips front matter, counts lines from the top, ignores a BOM', () => {
    const text = '\uFEFF---\nsee: "[x](calm.md)"\n---\r\n[c](calm.md)\r\n';
    const moves = [{ from: 'calm.md', to: 'notes/calm.md' }];
    expect(relinkEdits(text, stay('a.md'), moves).edits).toEqual([
      { line: 3, start: 4, end: 11, text: 'notes/calm.md' },
    ]);
  });

  it('keeps a trailing slash and links that leave the project', () => {
    const text = '[up](../../shared/) [img](../img/)\n';
    const move = { from: 'draft/a.md', to: 'draft/sub/a.md' };
    expect(applied(text, relinkEdits(text, move, [move]).edits)).toBe(
      '[up](../../../shared/) [img](../../img/)\n',
    );
  });

  it('fixes links in footnotes, which markdown-it reads as definitions', () => {
    const text =
      'Text.[^1] More.[^long]\n\n[^1]: [c](calm.md) and [o](other.md).\n[^long]: First.\n\n    Then [c](calm.md#after).\n\nAfter [c](calm.md).\n';
    const moves = [{ from: 'draft/calm.md', to: 'notes/calm.md' }];
    const { edits, unlocated } = relinkEdits(text, stay('draft/x.md'), moves);
    expect(unlocated).toBe(0);
    expect(applied(text, edits)).toBe(
      'Text.[^1] More.[^long]\n\n[^1]: [c](../notes/calm.md) and [o](other.md).\n[^long]: First.\n\n    Then [c](../notes/calm.md#after).\n\nAfter [c](../notes/calm.md).\n',
    );
    // The footnote's own text, not its marker, says where it leads.
    const moved = { from: 'draft/x.md', to: 'notes/x.md' };
    expect(
      applied(text, relinkEdits(text, moved, [moved]).edits).split('\n')[0],
    ).toBe('Text.[^1] More.[^long]');
  });

  it('counts a footnote link it cannot tell from code', () => {
    const text = 'A.[^1]\n\n[^1]: `[c](calm.md)` and [c](calm.md).\n';
    const moves = [{ from: 'draft/calm.md', to: 'notes/calm.md' }];
    expect(relinkEdits(text, stay('draft/x.md'), moves)).toEqual({
      edits: [],
      unlocated: 1,
    });
  });

  it('reads backslash-escaped parentheses in a destination', () => {
    const text = '[c](calm\\(1\\).md) and [d](draft\\(2\\).md#x)\n';
    const moves = [
      { from: 'draft/calm(1).md', to: 'notes/calm(1).md' },
      { from: 'draft/draft(2).md', to: 'draft/draft(2).md' },
    ];
    expect(
      applied(text, relinkEdits(text, stay('draft/x.md'), moves).edits),
    ).toBe('[c](../notes/calm%281%29.md) and [d](draft\\(2\\).md#x)\n');
  });

  it('counts the links it could not tell apart and needed a change', () => {
    const text =
      '[c](calm.md) and `[c](calm.md)`, [o](other.md) `[o](other.md)`\n';
    const moves = [{ from: 'draft/calm.md', to: 'notes/calm.md' }];
    expect(relinkEdits(text, stay('draft/x.md'), moves)).toEqual({
      edits: [],
      unlocated: 1,
    });
  });
});
